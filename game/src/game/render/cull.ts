// Scene-graph and shadow-pass cost cuts (1-3 in the raid scene, 4-5 everywhere) (research/perf/PERF_PLAN.md, engine wins 1-7). They change no pixel:
//  1. Frozen statics. The world's merged chunks, grass, terrain tiles, decals and water never move after buildWorld
//     (world/dress.ts, world/terrain.ts), but three recomposed every one of their matrices each frame (21% of the
//     frame's JS in the yard profile). They are frozen once: matrixAutoUpdate off, matrices computed one last time.
//  2. Hidden top-level objects skip the matrix walk. A parked enemy's rig (ai/enemies.ts hides it past 48 u) is a
//     skeleton of bones three still updated every frame. Skipped while hidden; flagged so it catches up when shown.
//  3. Pre-cull. three tests every mesh against the camera and again against the shadow camera, walking the whole
//     tree twice. Each frozen static is one bounding sphere: outside both frusta, it is hidden for the length of the
//     render call and restored right after, so the rest of the game never sees the flag change. Every mesh it hides
//     would have been culled by three anyway (its sphere sits inside its group's), so the image is the same.
//  4. Matrix cache (every scene). three recomposes each object's matrix from position, rotation and scale every frame,
//     moved or not, and that forces its world matrix (and every child's) to be multiplied again. updateMatrix() now
//     remembers what it composed from and skips both when position, quaternion, scale and parent are all unchanged.
//     Removing an object from its parent clears the cache, so a reparented object gets a fresh world matrix; objects with
//     a pivot always recompose. Anything that sets a matrix by hand already turns matrixAutoUpdate off (actors/dash.ts) and is untouched.
// A dev check (?perf) re-composes a sample of frozen matrices and reports any frozen object that moved.
import * as THREE from "three";

/** ?perfoff turns every cut in this file off (A/B runs in tools/perfgate.mjs; a fallback if one ever misbehaves) */
export const PERF_OFF = typeof location !== "undefined" && new URLSearchParams(location.search).has("perfoff");
type Cached = THREE.Object3D & { __mc?: Float64Array; __mp?: THREE.Object3D | null };
const compose = THREE.Object3D.prototype.updateMatrix;
if (!PERF_OFF) THREE.Object3D.prototype.updateMatrix = function (this: Cached) {
  const p = this.position, q = this.quaternion, s = this.scale, c = this.__mc;
  if (c && this.__mp === this.parent && this.pivot === null && c[0] === p.x && c[1] === p.y && c[2] === p.z && c[3] === q.x && c[4] === q.y && c[5] === q.z && c[6] === q.w && c[7] === s.x && c[8] === s.y && c[9] === s.z) return;
  compose.call(this);
  const m = this.__mc ??= new Float64Array(10);
  m[0] = p.x; m[1] = p.y; m[2] = p.z; m[3] = q.x; m[4] = q.y; m[5] = q.z; m[6] = q.w; m[7] = s.x; m[8] = s.y; m[9] = s.z; this.__mp = this.parent;
};
// a removed object forgets its cache: its old parent may move while it is out of the tree, so on re-adding (to the same
// parent or another) it recomposes and gets a fresh world matrix
const remove = THREE.Object3D.prototype.remove;
if (!PERF_OFF) THREE.Object3D.prototype.remove = function (this: THREE.Object3D, ...objects: THREE.Object3D[]) {
  for (const o of objects) (o as Cached).__mc = undefined;
  return remove.apply(this, objects);
};

// 5. Shadow depth variants (every scene). three draws every sun-shadow caster with one shared MeshDepthMaterial. The
//    rigs are skinned with morph targets, the bullets and brass are instanced, the rest is plain, and they interleave
//    in scene order, so that one material's program flips variant over and over; each flip re-runs three's program
//    lookup (parameters + cache key: 25% of the yard frame's JS in the unminified profile). A skinned, instanced or
//    morphing caster now gets its own depth material per variant, so the shared one only ever sees plain meshes.
//    Casters whose material needs three's own per-material depth clone (alpha test, displacement, clipping) and any
//    explicit customDepthMaterial are left as they were. Same shader, same depth: the shadow map is unchanged.
type DepthHost = THREE.Object3D & { __cdm?: THREE.Material; isSkinnedMesh?: boolean; isInstancedMesh?: boolean; instanceColor?: unknown; geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] };
const depthVariants = new Map<number, THREE.MeshDepthMaterial>();
const needsOwnDepth = (m: THREE.Material & { alphaMap?: unknown; map?: unknown; displacementMap?: unknown; displacementScale?: number; clippingPlanes?: unknown[] | null }) =>
  !!m && ((m.alphaTest > 0 && (m.alphaMap || m.map)) || (m.displacementMap && m.displacementScale !== 0) || m.alphaToCoverage || (Array.isArray(m.clippingPlanes) && m.clippingPlanes.length > 0));
if (!PERF_OFF) Object.defineProperty(THREE.Object3D.prototype, "customDepthMaterial", {
  configurable: true,
  set(this: DepthHost, v: THREE.Material | undefined) { this.__cdm = v; },
  get(this: DepthHost) {
    if (this.__cdm) return this.__cdm;
    const g = this.geometry, morph = g?.morphAttributes.position?.length ?? 0;
    if (!this.isSkinnedMesh && !this.isInstancedMesh && !morph) return undefined;
    const mats = Array.isArray(this.material) ? this.material : [this.material];
    if (mats.some((m) => m && needsOwnDepth(m as never))) return undefined;
    const key = (this.isSkinnedMesh ? 1 : 0) | (this.isInstancedMesh ? 2 : 0) | (this.instanceColor ? 4 : 0) | (g?.morphAttributes.normal ? 8 : 0) | (g?.morphAttributes.color ? 16 : 0) | (morph << 5);
    let d = depthVariants.get(key); if (!d) depthVariants.set(key, d = new THREE.MeshDepthMaterial());
    return d;
  },
});

// 7. Small casters (Low): with smallCasters off (graphics preset), any mesh under SMALL_R u of bounding radius in the
//    world (container lids, pickups, hats, gun parts, bottles) skips the sun shadow pass. Read through the castShadow
//    accessor, so meshes made later in a raid follow the setting too. The flag each object was given is kept.
export const shadowCut = { small: false };
const SMALL_R = 0.55;
type CastHost = THREE.Object3D & { __cast?: boolean; __r?: number; geometry?: THREE.BufferGeometry };
const ws = new THREE.Vector3();
if (!PERF_OFF) Object.defineProperty(THREE.Object3D.prototype, "castShadow", {
  configurable: true,
  set(this: CastHost, v: boolean) { this.__cast = v; },
  get(this: CastHost) {
    if (!this.__cast || !shadowCut.small || !this.geometry) return !!this.__cast;
    if (this.__r === undefined) { const g = this.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); this.updateWorldMatrix(true, false); ws.setFromMatrixScale(this.matrixWorld); this.__r = (g.boundingSphere?.radius ?? 1) * Math.max(ws.x, ws.y, ws.z); }
    return this.__r >= SMALL_R;
  },
});

/** top-level kinds built once and never moved (by name, as world/dress.ts and world/terrain.ts make them) */
const STATIC_NAMES = new Set(["chunk", "grass", "terrain", "decals", "water"]);
type Entry = { o: THREE.Object3D; s: THREE.Sphere; shown: boolean };
const entries: Entry[] = [];
const camFr = new THREE.Frustum(), pv = new THREE.Matrix4(), box = new THREE.Box3();
let scene: THREE.Scene | null = null;
export const cullStats = { frozen: 0, objects: 0, culled: 0, moved: [] as string[] };

/** freeze and index the static world in `s` (after buildWorld); idempotent */
export function freezeStatics(s: THREE.Scene) {
  if (scene === s || PERF_OFF) return; scene = s; entries.length = 0;
  for (const o of s.children) {
    if (!STATIC_NAMES.has(o.name) || o.userData.perRaid) continue;
    let cullable = true, n = 0;
    o.traverse((c) => { c.updateMatrix(); c.matrixAutoUpdate = false; n++; if ((c as THREE.Mesh).isMesh && !c.frustumCulled) cullable = false; });
    o.updateMatrixWorld(true); o.userData.frozen = true; cullStats.objects += n;
    // 6. the ground decals are transparent and double-sided, and three draws such a material in two passes (back faces,
    //    then front) flagging it for a program re-check before each: 12 full program lookups a frame in the yard. A flat
    //    decal sheet has nothing to sort between its two sides, so one pass draws the same pixels
    if (o.name === "decals") for (const m of [(o as THREE.Mesh).material].flat()) m.forceSinglePass = true;
    if (!cullable) continue;
    box.makeEmpty();
    o.traverse((c) => {
      const m = c as THREE.Mesh; if (!m.isMesh) return;
      if ((m as THREE.InstancedMesh).isInstancedMesh) { const im = m as THREE.InstancedMesh; if (!im.boundingSphere) im.computeBoundingSphere(); const sp = im.boundingSphere!.clone().applyMatrix4(im.matrixWorld); box.expandByPoint(sp.center.clone().addScalar(sp.radius)); box.expandByPoint(sp.center.clone().addScalar(-sp.radius)); return; }
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      const sp = m.geometry.boundingSphere!.clone().applyMatrix4(m.matrixWorld); box.expandByPoint(sp.center.clone().addScalar(sp.radius)); box.expandByPoint(sp.center.clone().addScalar(-sp.radius));
    });
    if (box.isEmpty()) continue;
    entries.push({ o, s: box.getBoundingSphere(new THREE.Sphere()), shown: true });
  }
  cullStats.frozen = entries.length;
  // 1 + 2: the raid scene's own matrix walk skips frozen and hidden top-level subtrees
  s.updateMatrixWorld = function (force?: boolean) {
    if (this.matrixAutoUpdate) this.updateMatrix();
    if (this.matrixWorldNeedsUpdate || force) { this.matrixWorld.copy(this.matrix); this.matrixWorldNeedsUpdate = false; force = true; }
    const ch = this.children;
    for (let i = 0; i < ch.length; i++) {
      const c = ch[i];
      if (c.userData.frozen && !force) continue;
      if (!c.visible) { if (force) c.matrixWorldNeedsUpdate = true; continue; }
      c.updateMatrixWorld(force);
    }
  };
}

/** 3: before the render call. Needs the camera and the sun (its shadow camera follows sun and target) */
export function preCull(s: THREE.Scene, cam: THREE.Camera, sun: THREE.DirectionalLight, shadowPass = true) {
  if (s !== scene || !entries.length) return;
  cam.updateMatrixWorld(); pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); camFr.setFromProjectionMatrix(pv);
  let shFr: THREE.Frustum | null = null;
  // no shadow pass this frame (half-rate shadows): the shadow matrix must stay the one the old map was drawn with
  if (shadowPass && sun.castShadow && sun.visible) { sun.updateMatrixWorld(); sun.target.updateMatrixWorld(); sun.shadow.updateMatrices(sun); shFr = sun.shadow.getFrustum(); }
  let culled = 0;
  for (const e of entries) {
    if (!e.o.visible) { e.shown = false; continue; } // someone else hid it: leave it alone
    e.shown = true;
    if (camFr.intersectsSphere(e.s) || (shFr && shFr.intersectsSphere(e.s))) continue;
    e.o.visible = false; culled++;
  }
  cullStats.culled = culled;
}
/** after the render call: everything pre-cull hid is shown again */
export function postCull() { for (const e of entries) if (e.shown) e.o.visible = true; }

/** dev check: recompose every frozen matrix and report the objects that moved since they were frozen */
export function checkFrozen() {
  if (!scene) return cullStats.moved;
  const m = new THREE.Matrix4();
  for (const o of scene.children) if (o.userData.frozen) o.traverse((c) => { m.compose(c.position, c.quaternion, c.scale); if (!m.equals(c.matrix) && cullStats.moved.length < 20) cullStats.moved.push(`${o.name}/${c.name || c.type}`); });
  return cullStats.moved;
}
