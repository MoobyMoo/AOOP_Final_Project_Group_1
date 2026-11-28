// The wildlife's models (code-health D, split from ai/fauna.ts): each animal from fauna.glb with its clips, or a
// code-built stand-in when the file or a node is missing, rigged by animalRig for the fauna's update.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { Rig } from "../contracts";
import { FAUNA, Model, PlayOpts } from "./fauna-hostile";
import { clone as skClone } from "three/addons/utils/SkeletonUtils.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { mat, patch } from "../render/shading";
import { CONTACT_EXTRAS, contactBlob } from "../render/contact";
import { type FaunaId } from "../world/map/wildlife";

// ---------------------------------------------------------------- models: Fable's GLB if present, else stand-ins
export let GLB: THREE.Group | null = null;
let CLIPS: THREE.AnimationClip[] = [];
let tried = false;
/** load public/models/fauna.glb if it exists (Fable is building it in parallel); stand-ins otherwise */
export async function preloadFauna(url = `${import.meta.env.BASE_URL}models/fauna.glb`) {
  if (tried) return;
  tried = true;
  try {
    const head = await fetch(url, { method: "HEAD" });
    if (!head.ok) return;
    const g = await new GLTFLoader().loadAsync(url);
    GLB = g.scene;
    CLIPS = g.animations;
  } catch {
    GLB = null;
  }
}
export function animalRig(id: "boar" | "croc", m: Model): Rig {
  const d = FAUNA[id],
    head = new THREE.Object3D();
  head.position.set(0, id === "boar" ? 0.7 : 0.3, id === "boar" ? 0.75 : 0.9);
  m.root.add(head);
  const hip = new THREE.Object3D();
  m.root.add(hip);
  return {
    root: m.root,
    bounds: { radius: d.radius, height: d.height },
    sockets: { handR: hip, handL: hip, back: hip, head },
    pose(s) {
      const body = m.parts.body;
      if (s.action === "defeat") {
        if (m.glb) m.play?.("death", { once: true });
        else {
          body.rotation.z = Math.min(1, s.actionT) * (Math.PI / 2);
          body.position.y = -0.1 * s.actionT;
        }
        return;
      }
      if (m.glb) return;
      body.rotation.z = 0;
      // the stand-in's little motions: legs trot, the head dips in the windup
      const k = Math.sin(s.time * (s.speed > 5 ? 22 : 9)) * Math.min(1, s.speed / 3) * 0.6;
      for (const [n, o] of Object.entries(m.parts))
        if (n.startsWith("leg")) o.rotation.x = (n.includes("-0.4") === n.includes("-0.25") ? 1 : -1) * k;
      body.rotation.x = s.action === "windup" ? Math.sin(s.time * 30) * 0.06 + 0.12 : 0;
    },
    dispose() {
      m.root.removeFromParent();
    },
  };
}

const PATCHED = new WeakSet<THREE.Material>();
/** radius (u) of the contact shade under each animal (render/contact.ts) */
const FAUNA_SHADE: Record<FaunaId, number> = { crab: 0.4, parrot: 0.4, frog: 0.35, boar: 0.9, croc: 1.2 };
/** Fable's rig for an animal: fauna_<id> is an armature with one skinned mesh, bones <id>_<bone>, clips <id>_<clip> (30
 *  fps). SkeletonUtils.clone per instance so every animal has its own skeleton; the clips bind by bone name. Its
 *  MAT_Fauna takes COLOR_0, so the loader's own material renders it; we only add our rim light (render/shading
 *  patch) */
export function fromGlb(id: FaunaId): Model | null {
  const src = GLB?.getObjectByName(`fauna_${id}`);
  if (!src) return null;
  const root = new THREE.Group(),
    body = skClone(src) as THREE.Object3D;
  body.position.set(0, 0, 0);
  body.rotation.set(0, 0, 0);
  root.add(body);
  if (CONTACT_EXTRAS) root.add(contactBlob(FAUNA_SHADE[id]));
  // culled like any mesh (a bind-pose sphere grown for the clips' reach), and only the bigger animals cast a shadow:
  // a crab's or a frog's is a speck the shadow pass would still pay for
  body.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = id === "boar" || id === "croc" || id === "parrot";
    m.receiveShadow = true;
    m.geometry.computeBoundingSphere();
    const bs = m.geometry.boundingSphere!;
    if (!(m.geometry.userData as { grown?: boolean }).grown) {
      bs.radius *= 1.6;
      (m.geometry.userData as { grown?: boolean }).grown = true;
    }
    m.frustumCulled = true;
    for (const mt of Array.isArray(m.material) ? m.material : [m.material])
      if (!PATCHED.has(mt)) {
        patch(mt, { rim: 0.55, grade: "pop" });
        PATCHED.add(mt);
      }
  });
  const mixer = new THREE.AnimationMixer(body),
    clips = new Map(CLIPS.filter((c) => c.name.startsWith(id + "_")).map((c) => [c.name.slice(id.length + 1), c]));
  let cur: THREE.AnimationAction | null = null,
    curName = "";
  const play = (name: string, o: PlayOpts = {}) => {
    if (name === curName && !o.restart) {
      if (cur && o.speed !== undefined) cur.timeScale = (o.reverse ? -1 : 1) * o.speed;
      return;
    }
    const c = clips.get(name);
    if (!c) return;
    const act = mixer.clipAction(c);
    act.reset();
    act.setLoop(o.once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    act.clampWhenFinished = !!o.once;
    act.timeScale = (o.reverse ? -1 : 1) * (o.speed ?? 1);
    if (o.reverse) act.time = c.duration;
    act.enabled = true;
    act.setEffectiveWeight(1);
    act.play();
    if (cur && cur !== act) cur.crossFadeTo(act, o.fade ?? 0.12, false);
    cur = act;
    curName = name;
  };
  const phase = () => (cur ? Math.max(0, Math.min(1, cur.time / cur.getClip().duration)) : 0);
  play(id === "parrot" ? "perch_idle" : id === "croc" ? "lurk" : "idle");
  return { root, parts: { body }, glb: true, mixer, play, phase };
}
let VC_MAT: THREE.Material | null = null;
const M = (c: string) => mat(c, { rough: 0.7, rim: 0.6 });
function part(g: THREE.BufferGeometry, color: string, x = 0, y = 0, z = 0, parent?: THREE.Object3D) {
  const m = new THREE.Mesh(g, M(color));
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent?.add(m);
  return m;
}
/** the stand-ins: a few shapes each, sized to read at the gameplay camera (a crab is a fist, a boar knee-high to a
 *  monkey) */
export function standIn(id: FaunaId): Model {
  const root = new THREE.Group(),
    body = new THREE.Group();
  root.add(body);
  const parts: Record<string, THREE.Object3D> = { body };
  if (id === "crab") {
    part(new THREE.SphereGeometry(0.2, 10, 6).scale(1.3, 0.5, 1), "#e8613c", 0, 0.12, 0, body);
    for (const s of [-1, 1]) {
      const c = part(new THREE.SphereGeometry(0.09, 8, 5).scale(1.2, 0.7, 0.9), "#f07a4c", s * 0.3, 0.14, 0.14, body);
      parts[s < 0 ? "clawL" : "clawR"] = c;
      for (let k = 0; k < 3; k++)
        part(
          new THREE.CylinderGeometry(0.018, 0.018, 0.2, 4).rotateZ(s * 1.0),
          "#c8502f",
          s * 0.27,
          0.06,
          -0.1 + k * 0.1,
          body,
        );
    }
    for (const s of [-1, 1]) part(new THREE.SphereGeometry(0.035, 6, 4), "#1c1c1c", s * 0.07, 0.24, 0.14, body);
  } else if (id === "parrot") {
    part(new THREE.SphereGeometry(0.16, 10, 8).scale(0.85, 1.1, 1), "#d8352f", 0, 0.2, 0, body);
    part(new THREE.SphereGeometry(0.11, 10, 8), "#e04a3a", 0, 0.42, 0.04, body);
    part(new THREE.ConeGeometry(0.045, 0.1, 6).rotateX(Math.PI / 2 + 0.6), "#f2c94c", 0, 0.4, 0.15, body);
    part(new THREE.BoxGeometry(0.08, 0.04, 0.32).translate(0, 0, -0.18), "#2b6fd1", 0, 0.12, -0.08, body);
    for (const s of [-1, 1]) {
      const w = new THREE.Group();
      w.position.set(s * 0.13, 0.26, 0);
      body.add(w);
      part(new THREE.BoxGeometry(0.3, 0.03, 0.16).translate(s * 0.15, 0, 0), s < 0 ? "#2fa84f" : "#2fa84f", 0, 0, 0, w);
      parts[s < 0 ? "wingL" : "wingR"] = w;
    }
  } else if (id === "frog") {
    part(new THREE.SphereGeometry(0.16, 10, 6).scale(1, 0.6, 1.15), "#4fae3c", 0, 0.1, 0, body);
    for (const s of [-1, 1]) {
      part(new THREE.SphereGeometry(0.05, 8, 5), "#f2f2d0", s * 0.08, 0.2, 0.1, body);
      part(new THREE.SphereGeometry(0.06, 8, 5).scale(1.4, 0.5, 1.6), "#3f8f30", s * 0.15, 0.04, -0.06, body);
    }
  } else if (id === "boar") {
    part(new THREE.SphereGeometry(0.5, 12, 8).scale(0.9, 0.85, 1.35), "#6b4a34", 0, 0.62, 0, body);
    part(new THREE.SphereGeometry(0.3, 10, 8).scale(0.9, 0.9, 1.1), "#5e402c", 0, 0.62, 0.68, body);
    part(new THREE.CylinderGeometry(0.13, 0.14, 0.12, 10).rotateX(Math.PI / 2), "#c98f7a", 0, 0.56, 0.98, body);
    for (const s of [-1, 1]) {
      part(new THREE.ConeGeometry(0.04, 0.18, 6).rotateX(-0.6), "#f4ecd8", s * 0.12, 0.52, 0.92, body);
      part(new THREE.ConeGeometry(0.08, 0.16, 5), "#4a3222", s * 0.17, 0.92, 0.6, body);
    }
    part(new THREE.BoxGeometry(0.06, 0.18, 0.7), "#2e2018", 0, 1.02, 0.05, body); // the bristle ridge
    for (const [x, z] of [
      [-0.25, 0.4],
      [0.25, 0.4],
      [-0.25, -0.4],
      [0.25, -0.4],
    ]) {
      const l = part(new THREE.CylinderGeometry(0.07, 0.06, 0.4, 6), "#4a3222", x, 0.2, z, body);
      parts[`leg${x}${z}`] = l;
    }
  } else {
    part(new THREE.BoxGeometry(0.62, 0.3, 1.5), "#4f6b3a", 0, 0.2, 0, body);
    part(new THREE.BoxGeometry(0.42, 0.2, 0.75).translate(0, 0, 0.35), "#5a7a42", 0, 0.18, 0.8, body);
    const jaw = part(new THREE.BoxGeometry(0.38, 0.08, 0.7).translate(0, 0, 0.35), "#e9e2c6", 0, 0.06, 0.82, body);
    parts.jaw = jaw;
    part(new THREE.ConeGeometry(0.22, 1.3, 6).rotateX(-Math.PI / 2), "#4f6b3a", 0, 0.2, -1.35, body);
    for (const s of [-1, 1]) part(new THREE.SphereGeometry(0.06, 8, 5), "#e7d34a", s * 0.13, 0.33, 0.95, body);
    for (const [x, z] of [
      [-0.36, 0.45],
      [0.36, 0.45],
      [-0.36, -0.45],
      [0.36, -0.45],
    ])
      part(new THREE.BoxGeometry(0.16, 0.1, 0.22), "#3e5a2e", x, 0.05, z, body);
  }
  // the small ones a little larger than life, like the ground items (loot/ground.ts): a fist-sized crab still has to
  // read
  body.scale.setScalar({ crab: 1.4, parrot: 1.7, frog: 1.4, boar: 1, croc: 1 }[id]);
  // one draw call for everything that doesn't move on its own: the shapes merged into one vertex-coloured mesh
  const moving = new Set(
    Object.entries(parts)
      .filter(([n]) => n !== "body" && (n.startsWith("wing") || n.startsWith("leg")))
      .map(([, o]) => o),
  );
  const stat = body.children.filter((c) => (c as THREE.Mesh).isMesh && !moving.has(c)) as THREE.Mesh[];
  if (stat.length > 1) {
    const geos = stat.map((m) => {
      m.updateMatrix();
      const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrix);
      const col = (m.material as THREE.MeshStandardMaterial).color ?? new THREE.Color(1, 1, 1),
        n = g.getAttribute("position").count,
        c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c.set([col.r, col.g, col.b], i * 3);
      g.setAttribute("color", new THREE.BufferAttribute(c, 3));
      for (const a of Object.keys(g.attributes)) if (!["position", "normal", "color"].includes(a)) g.deleteAttribute(a);
      return g;
    });
    for (const m of stat) m.removeFromParent();
    const merged = new THREE.Mesh(
      mergeGeometries(geos, false)!,
      (VC_MAT ??= mat("#ffffff", { rough: 0.7, rim: 0.6, vc: true })),
    );
    merged.castShadow = true;
    merged.receiveShadow = true;
    body.add(merged);
    for (const [n, o] of Object.entries(parts)) if (o !== body && !moving.has(o)) delete parts[n];
  }
  return { root, parts, glb: false };
}
