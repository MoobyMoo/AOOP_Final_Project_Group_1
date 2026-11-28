// The placement check's geometry (Moo, 2026-11-28: "we set the characters to stand on places that make sense ...
// they shouldnt be put into the walls"): a body is a circle on the floor with a height, tested against the world's
// own triangles. Each mesh near the body is cut at a few heights into 2D segments (as the glitch hunt's
// slicePiecesAtHeight does), so thin bars and poles count, and a body inside a closed mesh is caught by the crossing
// count, which a ray from inside a front-sided mesh would miss. Dev only, read-only, allocation is fine here.
import * as THREE from "three";

export type Body = {
  who: string;
  x: number;
  z: number;
  /** the feet: the floor the body should stand on */
  y: number;
  yaw: number;
  r: number;
  /** what it may touch or face: its own station (a counter it leans on, a chair it sits by) */
  own?: THREE.Object3D | null;
};
type Seg = { x0: number; z0: number; x1: number; z1: number; owner: string; own: boolean };
/** where on the body the cuts are made, above the feet: shins, hips, chest, head */
export const BODY_CUTS = [0.2, 0.55, 0.9, 1.25];
/** the eye line the facing ray runs along */
const EYE = 1.05;
/** no closer than this to whatever the body faces, unless it is its own station */
const FACE_ROOM = 0.8;
/** a body may lean on its own counter, belly to its back edge, but no deeper */
const LEAN = 0.15;
/** floor contact: the feet within this of the floor under them */
const FLOOR_TOL = 0.06;
/** closed meshes bigger than this across are rooms and terrain, not props: no inside test */
const INSIDE_MAX = 6;

const tri = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()],
  mtx = new THREE.Matrix4(),
  inst = new THREE.Matrix4(),
  box = new THREE.Box3();

/** the top-level thing a mesh belongs to, named for the report */
export function ownerName(o: THREE.Object3D, root: THREE.Object3D) {
  let top = o;
  while (top.parent && top.parent !== root) top = top.parent;
  const name = top.name || top.type;
  return o === top || !o.name ? name : `${name}/${o.name}`;
}
const isUnder = (o: THREE.Object3D, anc: THREE.Object3D | null | undefined) => {
  for (let q: THREE.Object3D | null = o; q && anc; q = q.parent) if (q === anc) return true;
  return false;
};
const shown = (o: THREE.Object3D) => {
  for (let q: THREE.Object3D | null = o; q; q = q.parent) if (!q.visible) return false;
  return true;
};
/** the raid's ground (the terrain mesh): what a body stands on, never what it clips. (The merged prop chunks drop their
 *  arrays once uploaded, world/dress.ts lean(), so a raid body is cleared from props by the nav colliders instead) */
export const isGround = (o: THREE.Object3D) => o.name === "terrain";
/** solid meshes a body could clip: visible, not a skinned character, not a sprite, line or particle */
export function solids(scene: THREE.Scene, skip: (o: THREE.Object3D) => boolean) {
  const out: THREE.Mesh[] = [];
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as unknown as THREE.SkinnedMesh).isSkinnedMesh || !shown(m) || skip(m)) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    if (mats.every((q) => q.transparent && q.opacity < 0.05)) return;
    out.push(m);
  });
  return out;
}
/** every triangle of a mesh in world space that comes within `reach` of (x, z) and spans [y0, y1] */
function eachTri(
  m: THREE.Mesh,
  x: number,
  z: number,
  reach: number,
  y0: number,
  y1: number,
  f: (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => void,
) {
  const g = m.geometry,
    pos = g.attributes.position as THREE.BufferAttribute | undefined,
    idx = g.index;
  if (!pos?.array) return; // a lean mesh (world/dress.ts) keeps no copy of its vertices
  const n = idx ? idx.count : pos.count;
  const im = m as unknown as THREE.InstancedMesh,
    copies = im.isInstancedMesh ? im.count : 1;
  if (!g.boundingBox) g.computeBoundingBox();
  for (let c = 0; c < copies; c++) {
    mtx.copy(m.matrixWorld);
    if (im.isInstancedMesh) mtx.multiply((im.getMatrixAt(c, inst), inst));
    box.copy(g.boundingBox!).applyMatrix4(mtx);
    if (box.max.y < y0 || box.min.y > y1) continue;
    if (box.min.x > x + reach || box.max.x < x - reach || box.min.z > z + reach || box.max.z < z - reach) continue;
    for (let k = 0; k + 2 < n; k += 3) {
      for (let j = 0; j < 3; j++) tri[j].fromBufferAttribute(pos, idx ? idx.getX(k + j) : k + j).applyMatrix4(mtx);
      const [a, b, d] = tri;
      if (Math.max(a.x, b.x, d.x) < x - reach || Math.min(a.x, b.x, d.x) > x + reach) continue;
      if (Math.max(a.z, b.z, d.z) < z - reach || Math.min(a.z, b.z, d.z) > z + reach) continue;
      f(a, b, d);
    }
  }
}
/** the meshes' outline at height h near (x, z): one segment per triangle the plane cuts */
export function cut(meshes: THREE.Mesh[], root: THREE.Object3D, b: Body, h: number, reach: number) {
  const segs: Seg[] = [];
  for (const m of meshes) {
    const owner = ownerName(m, root),
      own = isUnder(m, b.own);
    eachTri(m, b.x, b.z, reach, h, h, (a, c, d) => {
      const p: number[] = [];
      for (const [u, w] of [
        [a, c],
        [c, d],
        [d, a],
      ]) {
        if ((u.y - h) * (w.y - h) >= 0) continue;
        const t = (h - u.y) / (w.y - u.y);
        p.push(u.x + (w.x - u.x) * t, u.z + (w.z - u.z) * t);
      }
      if (p.length === 4) segs.push({ x0: p[0], z0: p[1], x1: p[2], z1: p[3], owner, own });
    });
  }
  return segs;
}
const segDist = (s: Seg, x: number, z: number) => {
  const dx = s.x1 - s.x0,
    dz = s.z1 - s.z0,
    l = dx * dx + dz * dz,
    t = l > 0 ? Math.max(0, Math.min(1, ((x - s.x0) * dx + (z - s.z0) * dz) / l)) : 0;
  return Math.hypot(s.x0 + dx * t - x, s.z0 + dz * t - z);
};
/** how far along the ray from (x, z) in (dx, dz) it first crosses a segment, or Infinity */
function rayHit(s: Seg, x: number, z: number, dx: number, dz: number) {
  const ex = s.x1 - s.x0,
    ez = s.z1 - s.z0,
    den = dx * ez - dz * ex;
  if (Math.abs(den) < 1e-9) return Infinity;
  const t = ((s.x0 - x) * ez - (s.z0 - z) * ex) / den,
    u = ((s.x0 - x) * dz - (s.z0 - z) * dx) / den;
  return t >= 0 && u >= 0 && u <= 1 ? t : Infinity;
}
/** a body inside a small closed outline: an odd number of crossings to the east, and to the north (both, so a
 *  stray open edge can't fake it) */
function insideOf(segs: Seg[], b: Body, meshes: Map<string, number>) {
  const out: string[] = [];
  for (const [owner, size] of meshes) {
    if (size > INSIDE_MAX) continue;
    let e = 0,
      n = 0;
    for (const s of segs) {
      if (s.owner !== owner) continue;
      if (rayHit(s, b.x, b.z, 1, 0) < Infinity) e++;
      if (rayHit(s, b.x, b.z, 0, 1) < Infinity) n++;
    }
    if (e % 2 === 1 && n % 2 === 1) out.push(owner);
  }
  return out;
}
const sizes = (meshes: THREE.Mesh[], root: THREE.Object3D) => {
  const m = new Map<string, number>();
  for (const q of meshes) {
    box.setFromObject(q);
    const s = Math.max(box.max.x - box.min.x, box.max.z - box.min.z),
      k = ownerName(q, root);
    m.set(k, Math.max(m.get(k) ?? 0, s));
  }
  return m;
};
/** the highest surface under the body's centre between its feet and its head (raycast down, both faces) */
function floorUnder(solid: THREE.Mesh[], ground: THREE.Mesh[], root: THREE.Object3D, b: Body) {
  const rc = new THREE.Raycaster(new THREE.Vector3(b.x, b.y + 1.6, b.z), new THREE.Vector3(0, -1, 0), 0, 3),
    meshes = [...solid, ...ground];
  const saved = meshes.map((m) => m.material);
  for (const m of meshes) m.material = DOUBLE;
  const hit = rc.intersectObjects(meshes, false)[0];
  meshes.forEach((m, i) => (m.material = saved[i]));
  return hit ? { y: hit.point.y, owner: ownerName(hit.object, root) } : null;
}
const DOUBLE = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

/** what is wrong with where a body stands, as plain sentences ([] = it stands where it makes sense) */
export function judge(b: Body, meshes: THREE.Mesh[], ground: THREE.Mesh[], root: THREE.Object3D): string[] {
  const bad: string[] = [],
    reach = Math.max(2.5, FACE_ROOM + 1),
    size = sizes(meshes, root);
  for (const h of BODY_CUTS) {
    const segs = cut(meshes, root, b, b.y + h, reach);
    let worst: { d: number; owner: string } | null = null;
    for (const s of segs) {
      // leaning on its own counter is the point of standing behind it
      const d = segDist(s, b.x, b.z),
        need = s.own ? LEAN : b.r - 0.02;
      if (d < need && (!worst || need - d > worst.d)) worst = { d: need - d, owner: s.owner };
    }
    if (worst) bad.push(`clips ${worst.owner} at ${h} u up (${worst.d.toFixed(2)} u into it)`);
    for (const o of insideOf(segs, b, size)) bad.push(`stands inside ${o} at ${h} u up`);
  }
  const f = floorUnder(meshes, ground, root, b);
  if (!f) bad.push("no floor under it");
  else if (f.y > b.y + FLOOR_TOL)
    bad.push(`has ${f.owner} over its feet at ${f.y.toFixed(2)} (feet ${b.y.toFixed(2)})`);
  else if (f.y < b.y - FLOOR_TOL) bad.push(`floats ${(b.y - f.y).toFixed(2)} u over ${f.owner}`);
  // facing: along its yaw at eye height, the first thing it looks into
  const dx = Math.sin(b.yaw),
    dz = Math.cos(b.yaw);
  let near = { t: Infinity, owner: "" };
  for (const s of cut(meshes, root, b, b.y + EYE, reach)) {
    if (s.own) continue;
    const t = rayHit(s, b.x, b.z, dx, dz);
    if (t < near.t) near = { t, owner: s.owner };
  }
  if (near.t < FACE_ROOM) bad.push(`faces ${near.owner} ${near.t.toFixed(2)} u away`);
  return bad;
}
/** how deep the body's circle goes into the meshes at its worst cut (negative: clear by that much), and into what */
export function clipDepth(b: Body, meshes: THREE.Mesh[], root: THREE.Object3D) {
  let worst = { d: -Infinity, owner: "", h: 0 };
  for (const h of BODY_CUTS)
    for (const s of cut(meshes, root, b, b.y + h, b.r + 0.5)) {
      const d = b.r - segDist(s, b.x, b.z);
      if (d > worst.d) worst = { d, owner: s.owner, h };
    }
  return worst;
}
