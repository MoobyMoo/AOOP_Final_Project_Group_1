// The ground's height (code-health D, split from world/terrain.ts): gentle rolls on open ground, flat inside built
// places and along roads, the beach sloping into the sea, the berm under the jungle edge and the rock rise under the
// cliffs, the causeway over the swamp, the water levels, and the cached height field the mesh and the game sample.
import * as THREE from "three";
import { PLACED, BORDER_BANDS } from "./map/grove";
import { BOUNDS, RIVER_Z, LAND, PIERS } from "./map/outline";
import { polySigned, segDist, type EdgeKind } from "./map/types";
import { roadDist } from "./grid";
import { initCreekLevels, creekCarve, creekLevel } from "./creekbed";
import { MOUNDS } from "./map/level";
import { SWAMP_WATER, inPool, poolBed } from "./swamp";
import { fbm } from "./noise";
import {
  FLAT,
  HOUSES,
  POOLS,
  WET,
  deckAt,
  grottoAt,
  inBB,
  info,
  landDist,
  rinfo,
  sstep,
  zoneSd,
} from "./terrain-zones";
/** the authored height at a point (slow: the 1 u field below caches it). carve: cut Banana Creek's bed into it */
function rawHeight(x: number, z: number, carve = true) {
  const d = landDist(x, z, info),
    kind = info.kind;
  if (grottoAt(x, z)) {
    if (d > 0) return (fbm(x * 0.3, z * 0.3) - 0.5) * 0.16;
    return sstep(-d, 0, 2.6) * 3.4 + (fbm(x * 0.2, z * 0.2) - 0.5) * 0.8;
  }
  let flat = 0;
  for (const f of FLAT) if (inBB(f.bb, x, z)) flat = Math.max(flat, sstep(polySigned(f.z.pts, x, z), -3.5, 0.5));
  for (const h of HOUSES) {
    const q = Math.hypot(x - h.x, z - h.z);
    if (q < 11) flat = Math.max(flat, 1 - sstep(q, 6.5, 11));
  }
  const rd = roadDist(x, z, rinfo),
    road = rinfo.road;
  let h = (fbm(x * 0.045 + 7, z * 0.045) - 0.5) * 1.5 * (1 - flat) * (0.3 + 0.7 * sstep(rd, 0, 3.5));
  for (const w of WET) {
    if (!inBB(w.bb, x, z)) continue;
    const sw = zoneSd(w.z, w.amp, x, z);
    h -= 0.62 * sstep(sw, -1, 4);
    // past the swamp's edge the ground never dips under its water (the plane is a rectangle: a low spot on the beach
    // beside it showed a puddle of swamp water, glitch zfight at 64.5, 87.5)
    if (sw < -1.5) h = Math.max(h, w.z.water! + 0.04 * sstep(-sw, 1.5, 2.5));
  }
  for (const p of POOLS) {
    const r = Number(p.o?.r ?? 6),
      q = Math.hypot(x - p.x, z - p.z);
    if (q < r + 2) h -= 0.7 * (1 - sstep(q, r * 0.5, r + 1));
  }
  if (road?.raise !== undefined) h = THREE.MathUtils.lerp(h, road.raise, 1 - sstep(rd, -0.2, 1.3));
  // a mound's top is level (its height replaces the ground's rolls there), its ring eases back down to them
  for (const m of MOUNDS) {
    const k = (1 - sstep(Math.hypot(x - m.x, z - m.z), m.r * m.flat, m.r)) * (1 - flat);
    h = h * (1 - k) + m.h * k;
  }
  if (carve) h = creekCarve(x, z, h);
  // a pool's deep middle is a river-edged hole in the outline (world/swamp.ts): its bed is the pool's, not a river's
  if (kind === "river" && inPool(x, z)) return poolBed(x, z, h);
  if (kind === "coast" || kind === "river") return shoreHeight(x, z, d, kind, h);
  // the mangrove pools' beds cut last, under any berm (world/swamp.ts; the planks' causeways keep their shoal)
  if (d > 0) return poolBed(x, z, h + bandRise(x, z) * (1 - flat));
  return poolBed(x, z, h + edgeRise(x, z, -d, kind));
}
/** sand heaped against the foot of the pier ramp */
function pierBerm(x: number, z: number) {
  const p = PIERS[0];
  return 0.2 * (1 - sstep(Math.hypot(x - (p.x0 + p.x1) / 2, z - (p.z1 + 2.2)), 1.2, 4.6));
}
/** height by a sea or river edge: the beach inland, the river bed, or the sea floor */
function shoreHeight(x: number, z: number, d: number, kind: EdgeKind | "cave", h: number) {
  // inland the sand never dips under the sea's level (a dry hollow below the waterline read as a hole, glitch "coast")
  if (d > 0) return Math.max(SEA_Y + 0.1, h * sstep(d, 0, 9) + 0.02 + pierBerm(x, z) * sstep(d, 0, 2));
  if (kind === "river") return Math.max(-1.7, d * 0.22);
  return seaFloor(-d);
}
/** the sea floor u past the waterline (swimming, 2026-11-16): a wadeable shelf out to SHELF u, then a drop into deep
 *  water. The drop is the line where wading turns into swimming, and the water's colour changes over it */
function seaFloor(out: number) {
  const shelf = Math.max(SHELF_Y, -out * SHELF_SLOPE);
  if (out < SHELF) return shelf;
  return shelf + (DEEP_Y - shelf) * sstep(out, SHELF, SHELF + SHELF_DROP);
}
/** past a jungle or cliff edge: the berm or the cliff, and beyond it rolling hills under the out-of-bounds canopy
 *  (organic coast pass: the world ended on the berm's flat top, a straight line from the gameplay camera) */
function edgeRise(x: number, z: number, out: number, kind: EdgeKind | "cave") {
  const hills = sstep(out, 7, 30) * (1.2 + 5.2 * fbm(x * 0.024 + 13, z * 0.024 - 7));
  if (kind !== "cliff") return hills + sstep(out, 0, 7) * 2.4;
  return hills + sstep(out, 0.2, 3.2) * 4.4 + (fbm(x * 0.21, z * 0.21) - 0.5) * 1.2 * sstep(out, 1, 4);
}
/** the rock band behind a border line (grove BORDER_BANDS: the west seal, the central ridge): its height here, only on
 *  the line's closed (left) side, the highest band winning */
function bandRise(x: number, z: number) {
  let rise = 0;
  for (const b of BORDER_BANDS) {
    const fx = b.fadeX ? 1 - sstep(x, b.fadeX[0], b.fadeX[1]) : 1;
    if (fx <= 0) continue;
    let q = 1e9;
    let side = 0;
    let past = false;
    const last = b.pts.length - 2;
    for (let i = 0; i <= last; i++) {
      const [ax, az] = b.pts[i];
      const [bx, bz] = b.pts[i + 1];
      const e = segDist(x, z, ax, az, bx, bz);
      if (e >= q) continue;
      q = e;
      side = (bx - ax) * (z - az) - (bz - az) * (x - ax);
      // beyond the line's two ends there is no band (it used to spill round the end of a line onto the open side)
      const t = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2 || 1);
      past = (i === 0 && t < 0) || (i === last && t > 1);
    }
    if (side < 0 && !past && q < 40) rise = Math.max(rise, sstep(q, 0.8, 7.5) * fx * b.rise);
  }
  return rise * (0.7 + 0.6 * fbm(x * 0.11 + 5, z * 0.11));
}
// Water planes are flat; where the ground runs nearly level within a couple of cm of one, the two fight over a wide
// band (G1.5-12: the swamp shallows and the river bank). The ground steps 2.5 cm clear of any water level it would
// graze, so the shoreline is a clean line. A 5 cm step at the waterline is under the water's edge and changes no walk
// height.
/** the sea's level (the sea and the river are one water at -0.32) */
export const SEA_Y = -0.32;
// The sea floor (swimming, 2026-11-16, Moo: "get into the ocean and start drowning if we go too far"). Ours, not
// Duckov's (its maps have no sea to swim): a shelf you wade, then a drop where swimming starts, sized so the shelf
// reads as a turquoise band 4-5 u wide off every beach at the gameplay camera.
/** how far past the waterline the shelf runs (u) */
export const SHELF = 4.6;
/** the shelf's floor: 0.54 u of water, wading */
const SHELF_Y = -0.86;
/** the floor past the drop */
export const DEEP_Y = -2.1;
/** how steeply the shelf falls from the waterline (u down per u out) and how wide the drop is (u) */
const SHELF_SLOPE = 0.2;
const SHELF_DROP = 2.2;
const WATER_LEVELS = (x: number, z: number, coastal = false) => {
  const out: number[] = [];
  if (coastal || z < RIVER_Z + 16 || seaAt(x, z)) out.push(SEA_Y);
  for (const w of WET) if (inBB(w.bb, x, z)) out.push(w.z.water!);
  for (const p of POOLS) if (Math.hypot(x - p.x, z - p.z) < Number(p.o?.r ?? 6) + 1.3) out.push(POOL_Y);
  const creek = creekLevel(x, z);
  if (creek !== null) out.push(creek);
  return out;
};
/** is there open water over the ground here (sea, river, swamp shallows, the waterfall pool)? bullet impacts and
 *  splashes */
export function waterAt(x: number, z: number) {
  const h = terrainHeight(x, z);
  return WATER_LEVELS(x, z).some((w) => w > h + 0.02);
}
function clearOfWater(x: number, z: number, h: number, coastal: boolean) {
  for (const w of WATER_LEVELS(x, z, coastal)) {
    if (Math.abs(h - w) < 0.025) h = h >= w ? w + 0.025 : w - 0.025;
  }
  return h;
}
// ---- the 1 u height field (bilinear): what groundHeight() reads at runtime. It runs out past the playable outline on
// the west and south so the hills and the sea floor continue under the out-of-bounds tiles (organic coast pass): from
// x -196 (under the westmost tile at -192) and on south to z 180 (the last tile row ends at 176)
export const FX0 = -196;
export const FZ0 = BOUNDS.minZ - 16;
export const FW = BOUNDS.maxX + 17 - FX0;
export const FH = 180 - FZ0;
let field: Float32Array | null = null;
let building = false;
function ensureField() {
  if (field) return field;
  field = new Float32Array(FW * FH);
  building = true;
  initCreekLevels((x, z) => rawHeight(x, z, false));
  for (let r = 0; r < FH; r++) {
    for (let c = 0; c < FW; c++) {
      const x = FX0 + c;
      const z = FZ0 + r;
      const h = rawHeight(x, z);
      // rawHeight leaves the nearest edge's kind in info
      field[r * FW + c] = grottoAt(x, z) ? h : clearOfWater(x, z, h, info.kind === "coast");
    }
  }
  building = false;
  return field;
}
// ---- the sea's extent (organic coast pass). It was one plane from z 108 south: a ruler-straight waterline whatever
// the coast did, with dry sea bed showing where the land stepped back from it (the cove's west side). Now the sea is
// the water a flood from the open sea reaches: 2 u cells whose ground dips under the sea's level, joined to the south
// edge. Inland dips (the swamp, the pool, a hollow) are never joined, so they keep their own water or none. The river
// keeps its plane. world/sea.ts draws it.
/** the sea's grid: 2 u cells from x FX0 and z -40 (the river keeps its own plane north of that) */
export const SEA_GRID = {
  cell: 2,
  x0: FX0,
  z0: -40,
  nx: Math.floor(FW / 2),
  nz: Math.floor((FZ0 + FH - 1 - -40) / 2),
  /** past the drawn tiles (east of x 128, south of the grotto's tiles at z 80) there is no ground: open water */
  openX: 128,
  openZ: 80,
};
/** where the river's water starts (its plane reaches south into the landing bay to z -98) */
const RIVER_WATER_Z = -98;
let sea: Uint8Array | null = null;
/** the field height at the nearest node (the flood only needs which side of the sea level a corner is on) */
function nodeHeight(f: Float32Array, x: number, z: number) {
  const c = Math.min(FW - 1, Math.max(0, Math.round(x - FX0)));
  const r = Math.min(FH - 1, Math.max(0, Math.round(z - FZ0)));
  return f[r * FW + c];
}
/** a sea cell whose ground dips under the sea's level at any corner (or which has no ground under it) */
function lowCell(f: Float32Array, i: number, j: number) {
  const S = SEA_GRID;
  const x = S.x0 + i * S.cell;
  const z = S.z0 + j * S.cell;
  if (x >= S.openX && z >= S.openZ) return true;
  let m = 1e9;
  for (const [dx, dz] of [
    [0, 0],
    [S.cell, 0],
    [0, S.cell],
    [S.cell, S.cell],
  ]) {
    m = Math.min(m, nodeHeight(f, x + dx, z + dz));
  }
  return m < SEA_Y + 0.02;
}
/** the flood: every low cell joined to the field's south edge, four-connected */
export function ensureSea() {
  if (sea) return sea;
  const S = SEA_GRID;
  const mask = new Uint8Array(S.nx * S.nz);
  const f = ensureField();
  const q: number[] = [];
  for (let i = 0; i < S.nx; i++) {
    const k = (S.nz - 1) * S.nx + i;
    if (!lowCell(f, i, S.nz - 1)) continue;
    mask[k] = 1;
    q.push(k);
  }
  while (q.length) {
    const k = q.pop()!;
    const i = k % S.nx;
    const j = (k - i) / S.nx;
    for (const [di, dj] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const a = i + di;
      const b = j + dj;
      if (a < 0 || b < 0 || a >= S.nx || b >= S.nz) continue;
      const n = b * S.nx + a;
      if (mask[n] || !lowCell(f, a, b)) continue;
      mask[n] = 1;
      q.push(n);
    }
  }
  sea = mask;
  return sea;
}
/** the surface of the water a swimmer is in at a point: a mangrove pool's (the swamp's plane), else the sea's */
export const waterSurface = (x: number, z: number) => (inPool(x, z) ? SWAMP_WATER : SEA_Y);
/** how deep the sea, the river, Banana Creek or a mangrove pool is over a point (0 where there is none) */
export function waterDepth(x: number, z: number) {
  if (inPool(x, z)) return Math.max(0, SWAMP_WATER - terrainHeight(x, z));
  if (!(z < RIVER_WATER_Z || seaAt(x, z))) {
    const creek = creekLevel(x, z);
    return creek === null ? 0 : Math.max(0, creek - terrainHeight(x, z));
  }
  return Math.max(0, SEA_Y - terrainHeight(x, z));
}
/** is the open sea over this point's cell (the flood above; south of the field it is all sea) */
export function seaAt(x: number, z: number) {
  // while the field is still being built (clearOfWater) the coastal kind decides instead. Asked first (before any
  // height was read, e.g. a self-test), it builds the field rather than answering "no sea" (swim.test.ts caught it)
  if (building) return false;
  const S = SEA_GRID;
  if (z >= S.z0 + S.nz * S.cell) return true;
  const i = Math.floor((x - S.x0) / S.cell);
  const j = Math.floor((z - S.z0) / S.cell);
  if (i < 0 || j < 0 || i >= S.nx) return false;
  return ensureSea()[j * S.nx + i] === 1;
}
/** low platforms you step up onto (the hatch's 0.33 u plinth, radius 1.15): actors stand on them (standHeight), props
 *  and decals keep using the ground under them. Without this the hero's feet sank into the plinth at every extraction
 *  (G1.5-12) */
const PADS = PLACED.filter((p) => p.k === "hatch").map((p) => ({ x: p.x, z: p.z, r: 1.15, top: 0.33 }));
/** where an actor's feet are: groundHeight, or on top of a pad, eased over its 0.25 u rim */
export function standHeight(x: number, z: number) {
  const g = groundHeight(x, z);
  for (const p of PADS) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < p.r + 0.25)
      return Math.max(g, terrainHeight(p.x, p.z) - 0.04 + p.top * (1 - sstep(d, p.r - 0.05, p.r + 0.25)));
  }
  return g;
}
/** where things stand and walk: the terrain, or a pier deck over it */
export function groundHeight(x: number, z: number) {
  const h = terrainHeight(x, z);
  return deckAt(x, z, h) ?? h;
}
/** bilinear sample on the 1 u height/turf grid */
export function sampleField(f: Float32Array, x: number, z: number) {
  const fx = Math.max(0, Math.min(FW - 1.001, x - FX0)),
    fz = Math.max(0, Math.min(FH - 1.001, z - FZ0)),
    c = Math.floor(fx),
    r = Math.floor(fz),
    u = fx - c,
    v = fz - r,
    i = r * FW + c;
  return (f[i] * (1 - u) + f[i + 1] * u) * (1 - v) + (f[i + FW] * (1 - u) + f[i + FW + 1] * u) * v;
}
/** the terrain surface itself (the mesh, decals, anything that lies on the ground under a deck) */
export function terrainHeight(x: number, z: number) {
  return sampleField(ensureField(), x, z);
}
/** the terrain surface as drawn: the tiles below are 0.8 u PlaneGeometry triangles on one lattice from (-128, -144),
 *  each cell split along its b-d diagonal (u + v = 1). terrainHeight() is the smooth 1 u field; on curved ground the
 *  two differ by a few cm, which is the whole of a decal's lift. Anything that has to lie a set distance above the
 *  ground as seen (decals, puddles, floor plates) measures from this (G1.5-12: Moo's flickering molasses puddle) */
export function meshHeight(x: number, z: number) {
  const fx = (x + 128) / 0.8,
    fz = (z + 144) / 0.8,
    c = Math.floor(fx),
    r = Math.floor(fz),
    u = fx - c,
    v = fz - r;
  const x0 = -128 + c * 0.8,
    z0 = -144 + r * 0.8,
    ha = terrainHeight(x0, z0),
    hb = terrainHeight(x0, z0 + 0.8),
    hc = terrainHeight(x0 + 0.8, z0 + 0.8),
    hd = terrainHeight(x0 + 0.8, z0);
  return u + v <= 1 ? ha + (hd - ha) * u + (hb - ha) * v : hc + (hb - hc) * (1 - u) + (hd - hc) * (1 - v);
}
/** the highest drawn terrain within r of a point (a flat sheet laid over it at this height never dips under it) */
export function meshHeightMax(x: number, z: number, r = 0.45) {
  let h = meshHeight(x, z);
  for (let a = 0; a < 6; a++) h = Math.max(h, meshHeight(x + Math.cos(a * 1.047) * r, z + Math.sin(a * 1.047) * r));
  return h;
}
// ---- ground paint (G1 council fix round 1, F2 item 2). The ground is two layers and a mask: the bare surface (dirt,
// sand, stone, rock), the turf, and how much turf there is. The mask is a linear ramp across each edge (0.5 on the
// edge itself), so the shader can cut a crisp, ragged turf line through it per pixel instead of the old half-metre
// airbrushed blend between vertices. A second field carries the distance from the waterline for the shore bands.
/** signed distance to the nearest sea or river edge of the outline (> 0 on land), 9 when none is near */
export function coastDist(x: number, z: number, d: number) {
  // signed even when far: +9 next to -9 under water made the shader's foam/wet/wrack contours draw staircase seams
  // across the bay (G1 council r2)
  if (Math.abs(d) > 9) return d > 0 ? 9 : -9;
  let q = 9;
  for (let i = 0, j = LAND.length - 1; i < LAND.length; j = i++) {
    const k = LAND[j][2];
    if (k !== "coast" && k !== "river") continue;
    q = Math.min(q, segDist(x, z, LAND[j][0], LAND[j][1], LAND[i][0], LAND[i][1]));
  }
  return d > 0 ? Math.min(q, 9) : -Math.min(q, 9);
}
/** water level of the waterfall pool (the falls object stands at this height so its foam sits on the water) */
export const POOL_Y = -0.2;
