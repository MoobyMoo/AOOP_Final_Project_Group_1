// Raid-scene graph cuts (research/perf/PERF_PLAN.md changes 1, 2, 3 and 6). None changes a pixel:
//  1. Frozen statics. The world's merged chunks, grass, terrain tiles, decals and water never move after buildWorld
//     (world/dress.ts, world/terrain.ts), yet three recomposed their matrices every frame (21% of the yard frame's JS).
//     They are frozen once: matrixAutoUpdate off, matrices computed one last time.
//  2. Hidden top-level objects skip the matrix walk (a parked enemy's skeleton, ai/enemies.ts hides it past 48 u);
//     flagged so they catch up the frame they show. Game code reads world positions through getWorldPosition, which
//     updates its own chain.
//  3. Pre-cull. three tests every mesh against the camera and again against the shadow camera. Each frozen static is
//     one bounding sphere: outside both frusta it sits out that render call and is shown again right after, so the rest
//     of the game never sees the flag change. Every mesh it hides would have been culled by three anyway.
//  6. Single-pass decals. The ground decals are transparent and double-sided, which three draws in two passes with a
//     program re-check before each (12 lookups a frame in the yard). A flat sheet draws the same pixels in one pass.
// The patches that apply to every scene are in render/three_patches.ts.
import * as THREE from "three";
import { PERF_OFF } from "./three_patches";

/** top-level kinds built once and never moved (by name, as world/dress.ts and world/terrain.ts make them) */
const STATIC_NAMES = new Set(["chunk", "grass", "terrain", "decals", "water"]);
const MOVED_REPORT_MAX = 20;
type Entry = { o: THREE.Object3D; s: THREE.Sphere; shown: boolean };
const entries: Entry[] = [];
const camFr = new THREE.Frustum();
const pv = new THREE.Matrix4();
const box = new THREE.Box3();
const sphere = new THREE.Sphere();
const corner = new THREE.Vector3();
let scene: THREE.Scene | null = null;
export const cullStats = { frozen: 0, objects: 0, culled: 0, moved: [] as string[] };

function localSphere(m: THREE.Mesh): THREE.Sphere {
  const im = m as THREE.InstancedMesh;
  if (im.isInstancedMesh) {
    if (!im.boundingSphere) im.computeBoundingSphere();
    return im.boundingSphere!;
  }
  if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
  return m.geometry.boundingSphere!;
}
/** grow `box` by a mesh's world bounding sphere */
function addMeshBounds(m: THREE.Mesh) {
  const s = sphere.copy(localSphere(m)).applyMatrix4(m.matrixWorld);
  box.expandByPoint(corner.copy(s.center).addScalar(s.radius));
  box.expandByPoint(corner.copy(s.center).addScalar(-s.radius));
}
function singlePass(m: THREE.Mesh) {
  const mats = Array.isArray(m.material) ? m.material : [m.material];
  for (const mat of mats) mat.forceSinglePass = true;
}
/** freeze one top-level static; returns its world bounds, or null if a mesh in it must always draw */
function freeze(o: THREE.Object3D): THREE.Sphere | null {
  let cullable = true;
  o.traverse((c) => {
    c.updateMatrix();
    c.matrixAutoUpdate = false;
    cullStats.objects++;
    if ((c as THREE.Mesh).isMesh && !c.frustumCulled) cullable = false;
  });
  o.updateMatrixWorld(true);
  o.userData.frozen = true;
  if (o.name === "decals") singlePass(o as THREE.Mesh);
  if (!cullable) return null;
  box.makeEmpty();
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) addMeshBounds(c as THREE.Mesh);
  });
  return box.isEmpty() ? null : box.getBoundingSphere(new THREE.Sphere());
}
/** 1 + 2: the raid scene's matrix walk skips frozen and hidden top-level subtrees */
function sceneMatrixWalk(this: THREE.Scene, force?: boolean) {
  if (this.matrixAutoUpdate) this.updateMatrix();
  if (this.matrixWorldNeedsUpdate || force) {
    this.matrixWorld.copy(this.matrix);
    this.matrixWorldNeedsUpdate = false;
    force = true;
  }
  const ch = this.children;
  for (let i = 0; i < ch.length; i++) {
    const c = ch[i];
    if (c.userData.frozen && !force) continue;
    if (!c.visible) {
      if (force) c.matrixWorldNeedsUpdate = true;
      continue;
    }
    c.updateMatrixWorld(force);
  }
}

/** freeze and index the static world in `s` (after buildWorld); once per scene */
export function freezeStatics(s: THREE.Scene) {
  if (scene === s || PERF_OFF) return;
  scene = s;
  entries.length = 0;
  for (const o of s.children) {
    if (!STATIC_NAMES.has(o.name) || o.userData.perRaid) continue;
    const bounds = freeze(o);
    if (bounds) entries.push({ o, s: bounds, shown: true });
  }
  cullStats.frozen = entries.length;
  s.updateMatrixWorld = sceneMatrixWalk;
}

/** 3: before the render call. Without a shadow pass this frame (half-rate shadows) the shadow matrix must stay the one
 *  the old map was drawn with, so the shadow frustum is left alone and only the camera's counts */
export function preCull(s: THREE.Scene, cam: THREE.Camera, sun: THREE.DirectionalLight, shadowPass = true) {
  if (s !== scene || !entries.length) return;
  cam.updateMatrixWorld();
  pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  camFr.setFromProjectionMatrix(pv);
  let shFr: THREE.Frustum | null = null;
  if (shadowPass && sun.castShadow && sun.visible) {
    sun.updateMatrixWorld();
    sun.target.updateMatrixWorld();
    sun.shadow.updateMatrices(sun);
    shFr = sun.shadow.getFrustum();
  }
  let culled = 0;
  for (const e of entries) {
    e.shown = e.o.visible; // someone else hid it: leave it alone
    if (!e.shown) continue;
    if (camFr.intersectsSphere(e.s) || shFr?.intersectsSphere(e.s)) continue;
    e.o.visible = false;
    culled++;
  }
  cullStats.culled = culled;
}
/** after the render call: everything pre-cull hid is shown again */
export function postCull() {
  for (const e of entries) if (e.shown) e.o.visible = true;
}

/** dev check (?perf): recompose every frozen matrix and report the objects that moved since they were frozen */
export function checkFrozen() {
  if (!scene) return cullStats.moved;
  const m = new THREE.Matrix4();
  for (const o of scene.children) {
    if (!o.userData.frozen) continue;
    o.traverse((c) => {
      m.compose(c.position, c.quaternion, c.scale);
      const moved = !m.equals(c.matrix);
      if (moved && cullStats.moved.length < MOVED_REPORT_MAX) cullStats.moved.push(`${o.name}/${c.name}`);
    });
  }
  return cullStats.moved;
}
