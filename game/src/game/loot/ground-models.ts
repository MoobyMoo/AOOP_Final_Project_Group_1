// The models of items on the ground: one template per item from its GLB (or the gun model, or a wearable), laid
// flat or upright and scaled to read, with one lit material and an outline hull. Split from loot/ground.ts
// (code-health C).
import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { patch } from "../render/shading";
import { buildWearable, WEARABLES } from "../actors/wearables";
import { KIT_GUN_IDS } from "../combat/guns";
import { storyPartModel } from "./story-part-model";

/** guns on the ground (combat/gunmodels.ts gunPickupModel, set by main.ts so node tests never load three's GLB code) */
export const groundHooks = { gunModel: null as null | ((id: string) => THREE.Object3D) };
/** a gun lies on its side at its in-hand scale (core/raid.ts GUN_SCALE), so a machine gun looks bigger than a pistol */
const GUN_GROUND_SCALE = 0.65;
export const GLBS = [
  "ammo",
  "ammo_plasma",
  "ammo_rifle",
  "ammo_shell",
  "ammo_sniper",
  "aviators",
  "bandage",
  "banditmask",
  "beanie",
  "bigpack",
  "boomerang",
  "bottle_note",
  "bowler",
  "bunch",
  "cap",
  "coconut",
  "compass",
  "cratepack",
  "crown",
  "empty_bottle",
  "extmag",
  "eyepatch",
  "fedora",
  "firstaid",
  "gear",
  "goggles",
  "golden",
  "hardhat",
  "heartglasses",
  "hide",
  "honey",
  "idol",
  "ink",
  "key",
  "lockbox_epic",
  "lockbox_fine",
  "lockbox_rare",
  "lockbox_uncommon",
  "machine_parts",
  "mango",
  "meat",
  "monocle",
  "paper",
  "pith",
  "plank",
  "premium_bunch",
  "radio_key",
  "rope",
  "satchel",
  "shades",
  "smoothie",
  "spring",
  "suit",
  "tophat",
  "voucher",
  "warden_crate",
];
/** the kit guns (public/models/guns/<gunId>.glb, tools/blender/guns): a gun on the ground is its own model, lying on
 *  its side at the size it has in the hand (core/raid.ts GUN_SCALE) */
export const GUN_GLBS = KIT_GUN_IDS;
const GUNS = new Set(GUN_GLBS),
  GUN_SCALE = 0.65;
/** flat things stood upright in their GLB (a jacket, a magazine, a monocle): they lie on their back on the ground */
const LIE = new Set(["suit", "extmag", "monocle", "satchel", "firstaid", "att_mag_ext"]);
const MIN_SIDE = 0.42,
  MAX_SIDE = 0.78,
  MAX_SCALE = 3.2,
  MIN_SCALE = 1.25;
type Tmpl = {
  meshes: { geo: THREE.BufferGeometry; mat: THREE.Material }[];
  hull: THREE.BufferGeometry;
  foot: number;
  h: number;
};
const TMPL = new Map<string, Tmpl>();
export const RAW = new Map<string, THREE.Object3D>();
/** one lit material for every item GLB: albedo in the vertex colour, roughness and metalness per vertex (aRM), so a
 *  model with matte, satin, gloss and metal parts is still one mesh */
let ITEM_MAT: THREE.MeshStandardMaterial | null = null;
function itemMaterial() {
  if (ITEM_MAT) return ITEM_MAT;
  const m = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 }), {
    rim: 0.55,
    grade: "pop",
  });
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    base.call(m, sh, r);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 aRM;\nvarying vec2 vRM;")
      .replace("#include <color_vertex>", "#include <color_vertex>\n  vRM = aRM;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vRM;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vRM.x;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vRM.y;");
  };
  const key = m.customProgramCacheKey;
  m.customProgramCacheKey = () => key.call(m) + "itemRM";
  return (ITEM_MAT = m);
}
/** lay a template on the ground: lie flat things down, scale small ones up, base on y 0, centred on x/z */
/** which way a model's outside faces: + when most of its surface looks up (a hat right side up), - when it looks
 *  down */
function upness(geos: THREE.BufferGeometry[]) {
  let up = 0;
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3(),
    n = new THREE.Vector3();
  for (const g0 of geos) {
    const g = g0.index ? g0.toNonIndexed() : g0,
      p = g.getAttribute("position");
    for (let i = 0; i + 2 < p.count; i += 3) {
      a.fromBufferAttribute(p, i);
      b.fromBufferAttribute(p, i + 1);
      c.fromBufferAttribute(p, i + 2);
      n.subVectors(c, b).cross(a.sub(b));
      up += -n.y;
    }
  }
  return up;
}
function ground(geos: THREE.BufferGeometry[], lie: boolean, wear = false, fixed = 0) {
  const box = new THREE.Box3();
  for (const g of geos) {
    g.computeBoundingBox();
    box.union(g.boundingBox!);
  }
  const size = box.getSize(new THREE.Vector3()),
    m = new THREE.Matrix4();
  // a wearable built for a socket stands however it was worn: anything much taller than it is wide lies down
  const flat = lie || size.y > Math.max(size.x, size.z) * 1.35;
  if (flat) m.makeRotationX(-Math.PI / 2);
  for (const g of geos) g.applyMatrix4(m);
  // a helmet authored hanging from the head socket can come out upside down: turn it so its outside faces up
  if (wear && upness(geos) < 0) {
    const f = new THREE.Matrix4().makeRotationX(Math.PI);
    for (const g of geos) g.applyMatrix4(f);
  }
  const b2 = new THREE.Box3();
  for (const g of geos) {
    g.computeBoundingBox();
    b2.union(g.boundingBox!);
  }
  const s2 = b2.getSize(new THREE.Vector3()),
    side = Math.max(s2.x, s2.z, 1e-3),
    k = fixed || Math.min(MAX_SCALE, MAX_SIDE / side, Math.max(MIN_SCALE, MIN_SIDE / side));
  const c = b2.getCenter(new THREE.Vector3()),
    t = new THREE.Matrix4().makeScale(k, k, k).multiply(new THREE.Matrix4().makeTranslation(-c.x, -b2.min.y, -c.z));
  for (const g of geos) {
    g.applyMatrix4(t);
    g.computeBoundingSphere();
  }
  return { foot: Math.max(s2.x, s2.z) * k, h: s2.y * k };
}
function hullOf(geos: THREE.BufferGeometry[]) {
  const pos = geos.map((g) => {
    const src = g.index ? g.toNonIndexed() : g,
      q = new THREE.BufferGeometry();
    q.setAttribute("position", src.getAttribute("position").clone());
    return q;
  });
  const merged = mergeVertices(mergeGeometries(pos, false)!, 1e-3);
  merged.computeVertexNormals();
  return merged;
}
export function template(key: string): Tmpl {
  let t = TMPL.get(key);
  if (t) return t;
  const [kind, name] = key.split(":");
  if (kind === "glb") {
    const geos: THREE.BufferGeometry[] = [];
    RAW.get(name)!.updateMatrixWorld(true);
    RAW.get(name)!.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mat = mesh.material as THREE.MeshStandardMaterial,
        g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld),
        n = g.getAttribute("position").count;
      const rm = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        rm[i * 2] = mat.roughness ?? 0.7;
        rm[i * 2 + 1] = mat.metalness ?? 0;
      }
      g.setAttribute("aRM", new THREE.BufferAttribute(rm, 2));
      if (!g.getAttribute("color")) {
        const c = new Float32Array(n * 3);
        const col = mat.color ?? new THREE.Color(1, 1, 1);
        for (let i = 0; i < n; i++) c.set([col.r, col.g, col.b], i * 3);
        g.setAttribute("color", new THREE.BufferAttribute(c, 3));
      }
      for (const a of Object.keys(g.attributes))
        if (!["position", "normal", "color", "aRM"].includes(a)) g.deleteAttribute(a);
      if (g.getAttribute("color").itemSize === 4) {
        const c4 = g.getAttribute("color"),
          c3 = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) c3.set([c4.getX(i), c4.getY(i), c4.getZ(i)], i * 3);
        g.setAttribute("color", new THREE.BufferAttribute(c3, 3));
      }
      geos.push(g.index ? g.toNonIndexed() : g);
    });
    const f = ground(geos, LIE.has(name), false, GUNS.has(name) ? GUN_SCALE : 0),
      geo = mergeGeometries(geos, false)!;
    t = { meshes: [{ geo, mat: itemMaterial() }], hull: hullOf([geo]), ...f };
  } else if (kind === "gun" || kind === "part") {
    const src = kind === "part" ? storyPartModel(name) : groundHooks.gunModel!(name),
      meshes: { geo: THREE.BufferGeometry; mat: THREE.Material }[] = [];
    src.updateMatrixWorld(true);
    const side = new THREE.Matrix4().makeRotationZ(kind === "part" ? 0 : -Math.PI / 2);
    src.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && mesh.visible)
        meshes.push({
          geo: mesh.geometry.clone().applyMatrix4(mesh.matrixWorld).applyMatrix4(side),
          mat: Array.isArray(mesh.material) ? mesh.material[0] : mesh.material,
        });
    });
    for (const m of meshes)
      for (const a of Object.keys(m.geo.attributes))
        if (a === "skinIndex" || a === "skinWeight") m.geo.deleteAttribute(a);
    const f = ground(
      meshes.map((q) => q.geo),
      false,
      false,
      GUN_GROUND_SCALE,
    );
    t = { meshes, hull: hullOf(meshes.map((q) => q.geo)), ...f };
  } else {
    const src = buildWearable(name),
      meshes: { geo: THREE.BufferGeometry; mat: THREE.Material }[] = [];
    src.updateMatrixWorld(true);
    src.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh)
        meshes.push({
          geo: mesh.geometry.clone().applyMatrix4(mesh.matrixWorld),
          mat: mesh.material as THREE.Material,
        });
    });
    // body armour and bags are tubes and shells round the torso: on the ground they lie on their back, front up
    const slot = WEARABLES.find((w) => w.id === name)?.slot,
      f = ground(
        meshes.map((q) => q.geo),
        slot === "body" || slot === "back",
        true,
      );
    t = { meshes, hull: hullOf(meshes.map((q) => q.geo)), ...f };
  }
  TMPL.set(key, t);
  return t;
}
