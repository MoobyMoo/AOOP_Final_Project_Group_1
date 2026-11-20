// Capture-only layers for the M map (map v6, organic coast pass, 2026-11-16). mapbake.ts adds them to the scene for
// its one overhead render and removes them again, so the map reads like Duckov's Ground Zero frames
// (research/duckov-footage/frames/m-map) without changing the world:
//   - the road network: every dirt and sand road as one warm dirt ribbon of one width, lying on the ground under trees
//     and roofs (Duckov's paths are the clearest thing on its map; ours were paint that vanished on sand and in yards);
//   - canopy crowns: each broadleaf tree's foliage as a round faceted clump (dress.ts crowns), so woods read as forest
//     mass with soft depth shading instead of scattered leaf cards.
import * as THREE from "three";
import { crowns } from "../world/dress-pieces";
import { groundHeight } from "../world/terrain-height";
import { ROADS } from "../world/map/road-paint";
import { UNDER_X } from "../world/map/outline";
import type { MapFrame } from "./mapshape";

/** the ribbons: one width for every road, a soft darker verge under a warm dirt core, lifted clear of the ground */
const ROAD = {
  width: 3.0,
  verge: 1.3,
  core: new THREE.Color("#c39a64"),
  vergeColor: new THREE.Color("#6f5434"),
  coreLift: 0.09,
  vergeLift: 0.07,
  vergeOpacity: 0.42,
  /** the round caps' segments */
  capSegments: 16,
};
/** the crowns: olive greens (the backdrop's palette), brightness jitter, and the squash floor for a flat crown */
const CROWN = {
  greens: ["#5b7b3a", "#68873f", "#527236", "#729044", "#4b6a33"],
  minHeight: 0.6,
  value: 0.9,
  valueRange: 0.2,
};
type XZ = [number, number];

/** a polyline resampled every 1 u, so a ribbon along it follows the ground */
function resample(pts: XZ[]): XZ[] {
  const q: XZ[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
    for (let k = 0; k < n; k++) q.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  q.push(pts[pts.length - 1]);
  return q;
}
/** a ribbon w u wide along a polyline, lift u over the ground, its joins mitred by the neighbours' chord */
function ribbon(pts: XZ[], w: number, lift: number) {
  const q = resample(pts);
  const pos: number[] = [];
  const idx: number[] = [];
  q.forEach(([x, z], i) => {
    const a = q[Math.max(0, i - 1)];
    const b = q[Math.min(q.length - 1, i + 1)];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / l;
    const nz = (b[0] - a[0]) / l;
    for (const sd of [-1, 1]) {
      const px = x + (nx * sd * w) / 2;
      const pz = z + (nz * sd * w) / 2;
      pos.push(px, groundHeight(px, pz) + lift, pz);
    }
    if (!i) return;
    const k = (i - 1) * 2;
    idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}
function roadMaterial(color: THREE.Color, opacity: number) {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: opacity < 1,
    opacity,
    depthWrite: opacity >= 1,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
}
/** off the surface frame (or underground) */
function offFrame(f: MapFrame, x: number, z: number) {
  return x > UNDER_X || x < f.minX || x > f.maxX || z < f.minZ || z > f.maxZ;
}
/** the road network as ribbons on the ground, each with round caps at its ends so road ends and joins are soft */
export function roadLayer(f: MapFrame): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  const passes: [number, THREE.Color, number, number][] = [
    [ROAD.width + ROAD.verge, ROAD.vergeColor, ROAD.vergeLift, ROAD.vergeOpacity],
    [ROAD.width, ROAD.core, ROAD.coreLift, 1],
  ];
  for (const r of ROADS) {
    if (r.ground !== "dirt" && r.ground !== "sand") continue;
    if (r.pts.every(([x, z]) => offFrame(f, x, z))) continue;
    for (const [w, col, lift, op] of passes) {
      const m = new THREE.Mesh(ribbon(r.pts, w, lift), roadMaterial(col, op));
      out.push(m);
      for (const [x, z] of [r.pts[0], r.pts[r.pts.length - 1]]) {
        const cg = new THREE.CircleGeometry(w / 2, ROAD.capSegments);
        cg.rotateX(-Math.PI / 2);
        const c = new THREE.Mesh(cg, m.material);
        c.position.set(x, groundHeight(x, z) + lift, z);
        out.push(c);
      }
    }
  }
  return out;
}
/** the canopy crowns: one shared faceted ball, instanced, with a hashed turn and shade per tree */
export function crownLayer(): THREE.Object3D[] {
  if (!crowns.length) return [];
  const geo = new THREE.IcosahedronGeometry(1, 1).toNonIndexed();
  const mat = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.95, flatShading: true });
  const im = new THREE.InstancedMesh(geo, mat, crowns.length);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const col = new THREE.Color();
  const up = new THREE.Vector3(0, 1, 0);
  const at = new THREE.Vector3();
  const size = new THREE.Vector3();
  const greens = CROWN.greens;
  crowns.forEach((c, i) => {
    const t = Math.abs(Math.sin(c.x * 12.9898 + c.z * 78.233)) % 1;
    q.setFromAxisAngle(up, t * 6.28);
    m4.compose(at.set(c.x, c.y, c.z), q, size.set(c.r, Math.max(c.h, c.r * CROWN.minHeight), c.r));
    im.setMatrixAt(i, m4);
    col.set(greens[Math.floor(t * greens.length)]).multiplyScalar(CROWN.value + t * CROWN.valueRange);
    im.setColorAt(i, col);
  });
  im.frustumCulled = false;
  return [im];
}
