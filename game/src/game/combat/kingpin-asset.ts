// Loading the Kingpin: kingpin45.glb's parts merged into one skinned body, its fire and reload clips baked into
// tables (100 fps) and sampled by normalised time, its sockets, and the attachments file (code-health D, split from
// combat/kingpin.ts). preloadKingpin() loads both files once at boot.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { AttSlot } from "../contracts";
import { MODEL_LIKE } from "../loot/attachments";
import { itemType } from "../loot/instances";
import { gunMat } from "./kingpin-mat";

const KINGPIN_URL = `${import.meta.env.BASE_URL}models/kingpin45.glb`;
/** gun attachments (G1.5 row 36): one node per attachment id (att_sight_holo ...), each modelled with its mount point
 *  at its origin, +z forward like the gun. Optional: with no file, or no node for an id, the attachment has no
 *  visual. */
const ATTACH_URL = `${import.meta.env.BASE_URL}models/attachments.glb`;
/** which named empty in kingpin45.glb each attachment slot mounts on */
export const SOCKET_OF: Record<AttSlot, string> = {
  sight: "socket_sight",
  muzzle: "socket_muzzle",
  mag: "socket_mag",
  laser: "socket_rail",
  grip: "socket_grip",
  stock: "socket_stock",
};
export const sstep = (x: number) => {
  x = x < 0 ? 0 : x > 1 ? 1 : x;
  return x * x * (3 - 2 * x);
};
// ------------------------------------------------------------------------------------------------ the asset
export const PARTS = ["body", "slide", "hammer", "trigger", "mag"];
// the animated nodes, in table order
export const SLIDE = 1,
  NP = PARTS.length,
  S7 = 7;
// per sample: px py pz qx qy qz qw
export const SKIN = ["frame", "slide", "hammer", "trigger"];
// merged into the skinned body; bone i moves part i
/** a clip resampled to a uniform table: data[(part * n + i) * 7] */
type Clip = { n: number; has: boolean[]; data: Float32Array };
type Asset = {
  body: THREE.BufferGeometry;
  mag: THREE.BufferGeometry;
  magExt: THREE.BufferGeometry;
  sphere: THREE.Sphere;
  rest: Float32Array;
  restInv: THREE.Quaternion[];
  boneInv: THREE.Matrix4[];
  fire: Clip;
  reload: Clip;
  muzzle: THREE.Vector3;
  eject: THREE.Vector3;
  map: THREE.Texture;
  orm: THREE.Texture;
  /** reloadT: the old magazine dissolves over [0], [1]; the new one appears over [2], [3] */ magFade: number[];
  slideMin: number;
  /** attachment sockets found in the GLB (body space), and the attachment models by item id (both may be empty) */
  sockets: Partial<Record<AttSlot, { m: THREE.Matrix4; rides: string }>>;
  atts: Map<string, AttModel>;
};
/** one attachment model: its meshes (palette parts use the gun's material at mount time), the flash point of a muzzle
 *  device (extras.muzzle) and the beam origin of a laser (extras.emit), both in the model's frame */
export type AttModel = { obj: THREE.Object3D; tip: THREE.Vector3 | null; emit: THREE.Vector3 | null };
export let ASSET: Asset | null = null;
let loading: Promise<void> | null = null;
let bodyMat: THREE.Material | null = null;
function table(clip: THREE.AnimationClip, rest: Float32Array): Clip {
  const n = Math.round(clip.duration * 100) + 1,
    data = new Float32Array(NP * n * S7),
    has = PARTS.map(() => false);
  for (let p = 0; p < NP; p++)
    for (let i = 0; i < n; i++) data.set(rest.subarray(p * S7, p * S7 + S7), (p * n + i) * S7);
  for (const tr of clip.tracks) {
    const dot = tr.name.lastIndexOf("."),
      p = PARTS.indexOf(tr.name.slice(0, dot)),
      prop = tr.name.slice(dot + 1);
    if (p < 0 || (prop !== "position" && prop !== "quaternion")) continue;
    has[p] = true;
    const off = prop === "position" ? 0 : 3,
      len = prop === "position" ? 3 : 4,
      T = tr.times,
      V = tr.values;
    for (let i = 0, j = 0; i < n; i++) {
      // the keys are dense (one per baked frame), so linear between them is exact enough for both
      const t = (clip.duration * i) / (n - 1);
      while (j < T.length - 2 && T[j + 1] < t) j++;
      const j1 = Math.min(j + 1, T.length - 1),
        f = T[j1] > T[j] ? Math.min(1, Math.max(0, (t - T[j]) / (T[j1] - T[j]))) : 0;
      for (let k = 0; k < len; k++)
        data[(p * n + i) * S7 + off + k] = V[j * len + k] + (V[j1 * len + k] - V[j * len + k]) * f;
    }
  }
  for (let i = 0; i < NP * n; i++) {
    // renormalise the rotations
    const o = i * S7 + 3,
      l = Math.hypot(data[o], data[o + 1], data[o + 2], data[o + 3]) || 1;
    for (let k = 0; k < 4; k++) data[o + k] /= l;
  }
  return { n, has, data };
}
/** table lookup at normalised time t: lerp the position, nlerp the rotation along the short way */
export function sample(c: Clip, p: number, t: number, out: Float32Array) {
  const x = (t <= 0 ? 0 : t >= 1 ? 1 : t) * (c.n - 1),
    i = Math.min(c.n - 2, x | 0),
    f = x - i,
    o = (p * c.n + i) * S7,
    d = c.data;
  for (let k = 0; k < 3; k++) out[k] = d[o + k] + (d[o + S7 + k] - d[o + k]) * f;
  const sg = d[o + 3] * d[o + 10] + d[o + 4] * d[o + 11] + d[o + 5] * d[o + 12] + d[o + 6] * d[o + 13] < 0 ? -1 : 1;
  let l = 0;
  for (let k = 3; k < 7; k++) {
    out[k] = d[o + k] + (sg * d[o + S7 + k] - d[o + k]) * f;
    l += out[k] * out[k];
  }
  l = 1 / Math.sqrt(l);
  for (let k = 3; k < 7; k++) out[k] *= l;
}
async function load(): Promise<void> {
  const gltf = await new GLTFLoader().loadAsync(KINGPIN_URL);
  const node = (name: string) => {
    const o = gltf.scene.getObjectByName(name);
    if (!o) throw new Error(`kingpin45.glb: no node "${name}"`);
    return o;
  };
  const mesh = (name: string) => {
    const o = node(name) as THREE.Mesh;
    if (!o.isMesh) throw new Error(`kingpin45.glb: "${name}" is not a mesh`);
    return o;
  };
  const clip = (name: string) => {
    const c = gltf.animations.find((a) => a.name === name);
    if (!c) throw new Error(`kingpin45.glb: no clip "${name}"`);
    return c;
  };
  const rest = new Float32Array(NP * S7),
    restInv: THREE.Quaternion[] = [];
  PARTS.forEach((name, p) => {
    const o = node(name);
    o.position.toArray(rest, p * S7);
    o.quaternion.toArray(rest, p * S7 + 3);
    restInv.push(o.quaternion.clone().invert());
  });
  // the rigid parts, each brought into body space at rest and tagged with its bone
  const boneInv: THREE.Matrix4[] = [];
  const body = mergeGeometries(
    SKIN.map((name, bone) => {
      const o = mesh(name),
        g = o.geometry.clone();
      o.updateMatrix();
      g.applyMatrix4(o.matrix);
      boneInv.push(o.matrix.clone().invert());
      const n = g.attributes.position.count,
        si = new Uint16Array(n * 4),
        sw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        si[i * 4] = bone;
        sw[i * 4] = 1;
      }
      g.setAttribute("skinIndex", new THREE.BufferAttribute(si, 4));
      g.setAttribute("skinWeight", new THREE.BufferAttribute(sw, 4));
      return g;
    }),
    false,
  );
  if (!body) throw new Error("kingpin45.glb: the body parts do not merge (attribute sets differ)");
  body.computeBoundingSphere();
  const sphere = body.boundingSphere!.clone();
  sphere.radius += 0.25; // room for the slide, hammer and recoil
  const src = mesh("frame").material as THREE.MeshStandardMaterial,
    map = src.map,
    orm = src.metalnessMap;
  if (!map || !orm) throw new Error("kingpin45.glb: palette textures missing");
  for (const t of [map, orm]) {
    t.magFilter = t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
  } // flat palette cells: no filtering across them
  const extras = node("kingpin45").userData as { magFade?: number[]; slideTravel?: number };
  // attachment sockets: named empties anywhere under the gun, brought into the gun root's space
  const sockets: Asset["sockets"] = {},
    gunRoot = node("kingpin45");
  gunRoot.updateMatrixWorld(true);
  const rootInv = gunRoot.matrixWorld.clone().invert();
  // extras.rides names the part a socket moves with ("slide": the sight rides the slide when it cycles; "body", "mag")
  for (const [slot, name] of Object.entries(SOCKET_OF) as [AttSlot, string][]) {
    const o = gltf.scene.getObjectByName(name);
    if (o)
      sockets[slot] = {
        m: rootInv.clone().multiply(o.matrixWorld),
        rides: String((o.userData as { rides?: string }).rides ?? "body"),
      };
  }
  const atts = await loadAttachments();
  ASSET = {
    body,
    mag: mesh("mag").geometry,
    magExt: mesh("mag_ext").geometry,
    sphere,
    rest,
    restInv,
    boneInv,
    fire: table(clip("fire"), rest),
    reload: table(clip("reload"), rest),
    muzzle: node("muzzle").position.clone(),
    eject: node("eject").position.clone(),
    map,
    orm,
    magFade: extras.magFade ?? [0.27, 0.42, 0.45, 0.5],
    slideMin: rest[SLIDE * S7 + 2] - (extras.slideTravel ?? 0.13),
    sockets,
    atts,
  };
}
/** attachments.glb (Fable, de35941): one root node per attachment id, its mount point at its origin, axes as the gun's.
 *  Palette parts use MAT_Kingpin with the gun's palette UVs and AO in COLOR_0, so the Kingpin's own material goes on at
 *  mount time (userData.palette marks them); untextured parts (the sight dot, the laser lens) stay flat emissive
 *  colour. Missing file = no attachment visuals. */
async function loadAttachments(): Promise<Asset["atts"]> {
  const out: Asset["atts"] = new Map();
  let gltf: Awaited<ReturnType<GLTFLoader["loadAsync"]>>;
  try {
    gltf = await new GLTFLoader().loadAsync(ATTACH_URL);
  } catch {
    return out;
  }
  const glows = new Map<string, THREE.Material>();
  const v3 = (a: unknown) =>
    Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)
      ? new THREE.Vector3().fromArray(a as number[])
      : null;
  for (const top of [...gltf.scene.children, ...gltf.scene.children.flatMap((c) => c.children)]) {
    if (!/^att_[a-z0-9_]+$/.test(top.name) || out.has(top.name)) continue;
    const obj = top.clone(true);
    obj.position.set(0, 0, 0);
    obj.quaternion.identity();
    obj.scale.setScalar(1);
    obj.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const src = m.material as THREE.MeshStandardMaterial;
      if (!src.map) {
        // a glowing part: its emissive colour, unlit
        const glow =
          src.emissive && src.emissive.getHex() !== 0
            ? src.emissive.clone().multiplyScalar(Math.max(1, src.emissiveIntensity ?? 1) * 2.5)
            : src.color.clone();
        let mat = glows.get(glow.getHexString());
        if (!mat) {
          mat = new THREE.MeshBasicMaterial({ color: glow, toneMapped: false });
          glows.set(glow.getHexString(), mat);
        }
        m.material = mat;
        m.castShadow = false;
        return;
      }
      if (!m.geometry.attributes.color) {
        const n = m.geometry.attributes.position.count;
        m.geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
      }
      m.userData.palette = true;
      m.castShadow = true;
      m.receiveShadow = true;
    });
    const ud = top.userData as { muzzle?: unknown; emit?: unknown };
    out.set(top.name, { obj, tip: v3(ud.muzzle), emit: v3(ud.emit) });
  }
  return out;
}
/** Load the Kingpin's GLB (once). Await this at boot, before the first createKingpin(). */
export function preloadKingpin(): Promise<void> {
  return (loading ??= load());
}
/** the attachment model for an attachment item id (instance ids too), with MODEL_LIKE stand-ins, as createKingpin
 *  mounts it; undefined with no model (or before preloadKingpin()). Palette parts are marked userData.palette: put
 *  gunMaterial() on them (or a fading copy on a magazine). Clone obj before adding it to a scene. */
export function attachmentAsset(id: string | null): AttModel | undefined {
  if (!id || !ASSET) return undefined;
  const t = itemType(id);
  return ASSET.atts.get(t) ?? (MODEL_LIKE[t] ? ASSET.atts.get(MODEL_LIKE[t]) : undefined);
}
/** The Kingpin's palette material (the one attachments.glb parts are painted for). "none": the shared one; "uniform": a
 *  new copy that dissolves with its own userData.uFade.value (a magazine). Await preloadKingpin() first. */
export function gunMaterial(fade: "none" | "uniform" = "none"): THREE.Material {
  if (!ASSET) throw new Error("gunMaterial(): await preloadKingpin() first");
  return fade === "uniform" ? gunMat(0.4, "uniform", ASSET) : (bodyMat ??= gunMat(0.4, "none", ASSET));
}
