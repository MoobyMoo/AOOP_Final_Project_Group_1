// Loading the character GLBs (rig v2): the model and its clips, merging its parts into few meshes, the armour
// pieces. actors/rig.ts builds the rigs from these. Split from actors/rig.ts (code-health C).
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { regionBytes } from "./charmat";
import { wearableGeos } from "./wearables";

const FPS = 30;
export const ST = 7,
  MORPHS = ["blink", "eyeWide", "browTilt", "build"];
export type Clip = { frames: number; data: Float32Array };
type Part = {
  n: number;
  pos: Float32Array;
  nrm: Float32Array;
  ra: Uint8Array;
  si: Uint16Array;
  sw: Float32Array;
  idx: ArrayLike<number>;
  morph: (Float32Array | null)[];
};
export type Model = {
  tmpl: THREE.Object3D;
  names: string[];
  bi: Record<string, number>;
  inverses: THREE.Matrix4[];
  bind: THREE.Matrix4;
  rest: Float32Array;
  clips: Record<string, Clip>;
  parts: Map<string, Part>;
  merged: Map<string, THREE.BufferGeometry>;
  radius: number;
};
function f32(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, size: number): Float32Array {
  const out = new Float32Array(a.count * size);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) out[i * size + k] = a.getComponent(i, k);
  return out;
}
export async function loadModel(url: string, radius: number): Promise<Model> {
  const gltf = await new GLTFLoader().loadAsync(url);
  gltf.scene.updateMatrixWorld(true);
  const meshes: THREE.SkinnedMesh[] = [];
  gltf.scene.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh);
  });
  if (!meshes.length) throw new Error(`no skinned meshes in ${url}`);
  const skel = meshes[0].skeleton,
    names = skel.bones.map((b) => b.name);
  const parts = new Map<string, Part>();
  for (const m of meshes) {
    const g = m.geometry,
      n = g.getAttribute("position").count,
      si = g.getAttribute("skinIndex"),
      dict = m.morphTargetDictionary ?? {};
    const siOut = new Uint16Array(n * 4);
    for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) siOut[i * 4 + k] = si.getComponent(i, k);
    parts.set(m.name.replace(/^p_/, ""), {
      n,
      pos: f32(g.getAttribute("position"), 3),
      nrm: f32(g.getAttribute("normal"), 3),
      ra: regionBytes(g.getAttribute("uv") as THREE.BufferAttribute),
      si: siOut,
      sw: f32(g.getAttribute("skinWeight"), 4),
      idx: g.index!.array,
      morph: MORPHS.map((nm) =>
        nm in dict && g.morphAttributes.position
          ? f32(g.morphAttributes.position[dict[nm]] as THREE.BufferAttribute, 3)
          : null,
      ),
    });
  }
  // template = the armature without its meshes
  let rootBone: THREE.Object3D = skel.bones[0];
  while ((rootBone.parent as THREE.Bone | null)?.isBone) rootBone = rootBone.parent!;
  const tmpl = rootBone.parent ?? rootBone;
  for (const m of meshes) m.removeFromParent();
  tmpl.removeFromParent();
  const nb = names.length,
    rest = new Float32Array(nb * ST),
    bi: Record<string, number> = {};
  skel.bones.forEach((b, i) => {
    bi[b.name] = i;
    rest.set(
      [b.position.x, b.position.y, b.position.z, b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w],
      i * ST,
    );
  });
  // pre-sample every clip at 30 fps: [frame][bone][px py pz qx qy qz qw]
  const clips: Record<string, Clip> = {};
  for (const c of gltf.animations) {
    const frames = Math.max(2, Math.round(c.duration * FPS) + 1),
      data = new Float32Array(frames * nb * ST);
    for (let f = 0; f < frames; f++) data.set(rest, f * nb * ST);
    for (const tr of c.tracks) {
      const dot = tr.name.lastIndexOf("."),
        b = bi[tr.name.slice(0, dot)],
        prop = tr.name.slice(dot + 1);
      if (b === undefined || prop === "scale") continue;
      const size = tr.getValueSize(),
        it = (tr as unknown as { createInterpolant(r: Float32Array): THREE.Interpolant }).createInterpolant(
          new Float32Array(size),
        ),
        off = prop === "position" ? 0 : 3;
      for (let f = 0; f < frames; f++) {
        const v = it.evaluate(Math.min(c.duration, f / FPS)) as Float32Array;
        for (let k = 0; k < size; k++) data[(f * nb + b) * ST + off + k] = v[k];
      }
    }
    clips[c.name] = { frames, data };
  }
  return {
    tmpl,
    names,
    bi,
    inverses: skel.boneInverses,
    bind: meshes[0].bindMatrix.clone(),
    rest,
    clips,
    parts,
    merged: new Map(),
    radius,
  };
}
/** one geometry for a set of parts (cached per combination, shared by every instance that uses it) */
export function merge(model: Model, names: string[]): THREE.BufferGeometry {
  const key = names.join("|");
  let g = model.merged.get(key);
  if (g) return g;
  const ps = names.map((n) => model.parts.get(n)).filter((p): p is Part => !!p);
  let nv = 0,
    ni = 0;
  for (const p of ps) {
    nv += p.n;
    ni += p.idx.length;
  }
  const pos = new Float32Array(nv * 3),
    nrm = new Float32Array(nv * 3),
    ra = new Uint8Array(nv * 2),
    si = new Uint16Array(nv * 4),
    sw = new Float32Array(nv * 4);
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni),
    morph = MORPHS.map(() => new Float32Array(nv * 3));
  let vo = 0,
    io = 0;
  for (const p of ps) {
    pos.set(p.pos, vo * 3);
    nrm.set(p.nrm, vo * 3);
    ra.set(p.ra, vo * 2);
    si.set(p.si, vo * 4);
    sw.set(p.sw, vo * 4);
    for (let k = 0; k < p.idx.length; k++) idx[io + k] = p.idx[k] + vo;
    p.morph.forEach((mm, i) => {
      if (mm) morph[i].set(mm, vo * 3);
    });
    vo += p.n;
    io += p.idx.length;
  }
  g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
  g.setAttribute("aRA", new THREE.BufferAttribute(ra, 2, false));
  g.setAttribute("skinIndex", new THREE.BufferAttribute(si, 4));
  g.setAttribute("skinWeight", new THREE.BufferAttribute(sw, 4));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.morphAttributes.position = morph.map((mm) => new THREE.BufferAttribute(mm, 3));
  g.morphTargetsRelative = true;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, model.radius * 0.4, 0), model.radius);
  g.boundingBox = new THREE.Box3(
    new THREE.Vector3(-model.radius, -0.5, -model.radius),
    new THREE.Vector3(model.radius, model.radius * 1.4, model.radius),
  );
  model.merged.set(key, g);
  return g;
}
// ---------------------------------------------------------------- body armour (G1-23)
// Body armour is worn over the suit. Its mesh comes from wearables.glb in body-socket space (origin = the chest joint)
// and is skinned here with the torso's own weights (hips / spine / chest by height, monkey_parts.py w_torso) and the
// torso's "build" shape key (build_morph), then merged into the one character mesh like any other part. So it bends,
// breathes and fattens exactly as the suit under it does, and costs no draw call. A rigid piece on the chest bone
// could not do that: the aim twist alone turns the chest up to 75 degrees against the hips.
const BODY_SOCKET_Y = 0.78;
// in head-bone space: the point between the two ears
export function armorPart(model: Model, id: string): string | null {
  const key = "armor_" + id;
  if (model.parts.has(key)) return key;
  const geos = wearableGeos(id);
  let n = 0,
    ni = 0;
  for (const g of geos) {
    n += g.getAttribute("position").count;
    ni += g.index!.count;
  }
  if (!n) return null;
  const pos = new Float32Array(n * 3),
    nrm = new Float32Array(n * 3),
    ra = new Uint8Array(n * 2),
    si = new Uint16Array(n * 4),
    sw = new Float32Array(n * 4);
  const idx = new Uint32Array(ni),
    build = new Float32Array(n * 3),
    hips = model.bi.hips,
    spine = model.bi.spine,
    chest = model.bi.chest;
  let vo = 0,
    io = 0;
  for (const g of geos) {
    const p = g.getAttribute("position"),
      nn = g.getAttribute("normal"),
      a = g.getAttribute("aRA"),
      ix = g.index!;
    for (let i = 0; i < p.count; i++) {
      const o = vo + i,
        x = p.getX(i),
        y = p.getY(i) + BODY_SOCKET_Y,
        z = p.getZ(i);
      pos[o * 3] = x;
      pos[o * 3 + 1] = y;
      pos[o * 3 + 2] = z;
      nrm[o * 3] = nn.getX(i);
      nrm[o * 3 + 1] = nn.getY(i);
      nrm[o * 3 + 2] = nn.getZ(i);
      ra[o * 2] = a.getX(i);
      ra[o * 2 + 1] = a.getY(i);
      const h = 1 - smooth(0.45, 0.63, y),
        c = smooth(0.66, 0.86, y);
      si[o * 4] = hips;
      si[o * 4 + 1] = spine;
      si[o * 4 + 2] = chest;
      sw[o * 4] = h;
      sw[o * 4 + 1] = Math.max(0, 1 - h - c);
      sw[o * 4 + 2] = c;
      const k = smooth(0.36, 0.56, y) * (1 - smooth(0.66, 0.98, y));
      build[o * 3] = x * 0.18 * k;
      build[o * 3 + 2] = z * 0.18 * k + (z > 0 ? 0.022 * k : 0);
    }
    for (let k = 0; k < ix.count; k++) idx[io + k] = ix.getX(k) + vo;
    vo += p.count;
    io += ix.count;
  }
  model.parts.set(key, { n, pos, nrm, ra, si, sw, idx, morph: [null, null, null, build] });
  return key;
}
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
