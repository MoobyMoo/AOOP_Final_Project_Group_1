// Ground for the raid map (map v3): painted from zones and roads, not from clearing shapes. One vertex-coloured
// heightfield cut into 32 u tiles (frustum culled), plus the sea, the river, the swamp and the waterfall pool.
// Height: gentle rolls on open ground, flat inside built places and along roads, a beach that slopes into the sea,
// a berm under the jungle edge and a rock rise under the cliffs, a causeway where a road crosses the swamp.
// Colours follow the L3 council re-grade (olive/teal greens, bright dirt, cool shade).
import * as THREE from "three";
import { ZONES, ROADS, PLACED, BOUNDS, UNDER_X, RIVER_Z, LAND, PIERS, PIER_Y, BORDER_BANDS } from "./map/grove";
import { polySigned, segDist, inPoly, type Ground, type EdgeKind } from "./map/types";
import { edgeDist, overDist, roadDist } from "./grid";
import { initCreekLevels, creekCarve, creekLevel } from "./creekbed";
import { MOUNDS } from "./map/level";
import { fbm } from "./noise";
import { patch } from "../render/shading";
import { groundDetail, DETAIL_MEAN } from "./groundtex";

const GROUND_C: Record<Ground | "jungle" | "wet" | "rock", THREE.Color> = {
  grass: new THREE.Color("#86a64e"),
  sand: new THREE.Color("#dcc08a"),
  dirt: new THREE.Color("#ceb47f"),
  stone: new THREE.Color("#c4ab84"),
  cave: new THREE.Color("#6f6458"),
  plank: new THREE.Color("#b08f62"),
  mud: new THREE.Color("#7c7f58"),
  jungle: new THREE.Color("#5e7d3e"),
  wet: new THREE.Color("#b89c6a"),
  rock: new THREE.Color("#9d8f7a"),
};
const G2 = {
  yard: new THREE.Color("#63803f"),
  loam: new THREE.Color("#6f6748"),
  grassDry: new THREE.Color("#9aa85c"),
  grassMoist: new THREE.Color("#6f8a48"),
  worn: new THREE.Color("#a99262"),
  dirtD: new THREE.Color("#bba06c"),
  caveL: new THREE.Color("#7d7062"),
  rockD: new THREE.Color("#7f7466"),
  deep: new THREE.Color("#5f8f86"),
};
const sstep = THREE.MathUtils.smoothstep;
const FLAT = ZONES.filter((z) => z.flat).map((z) => ({ z, bb: bbox(z.pts, 4) }));
// Organic zone edges (2026-11-16, Moo: "the separation between areas too in the map, more organic instead of straight
// lines, like Duckov"). Zones are authored as rectangles and ovals; their paint (and the swamp's water line) now reads
// through a domain warp: the sample point is pushed about by a slow noise (up to WARP_MAX u, about 0.2x the zone's
// smaller side, over 30-40 u), plus a finer ripple, so grass runs into dirt and sand along wandering, irregular edges
// instead of ruler seams. Paint only: zone names, the scatter's biomes, the flat building pads and every collider keep
// the authored shapes (gameplay is unchanged).
type ZoneDef = (typeof ZONES)[number];
/** the zone-edge warp (looks only, tuned by eye against the Duckov Ground Zero frames,
 *  research/duckov-footage m-map) */
const WARP = {
  /** the most an edge wanders (u), and the share of the zone's smaller side it may wander */
  max: 7,
  share: 0.2,
  /** the slow push: noise frequency (1/u) and gain (fbm runs about 0..1, so this swings about +-amp) */
  freq: 0.031,
  gain: 2.6,
  /** the fine ripple on top: frequency and its share of amp */
  rippleFreq: 0.12,
  ripple: 0.3,
  /** the swamp's water line wanders less than paint: containers and spawns sit near it */
  waterMax: 3.5,
  /** bounding-box pads (u): the swamp's dip, and paint (plus this many times the warp) */
  wetPad: 9,
  paintPad: 6,
  paintPadPerWarp: 1.4,
};
function warpOf(z: ZoneDef) {
  const xs = z.pts.map((p) => p[0]);
  const zs = z.pts.map((p) => p[1]);
  const side = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
  return Math.min(WARP.max, WARP.share * side);
}
/** a zone's signed distance (> 0 inside) at a warped point: the organic edge */
function zoneSd(z: ZoneDef, amp: number, x: number, y: number) {
  if (amp <= 0) return polySigned(z.pts, x, y);
  const f = WARP.freq;
  const wx = x + amp * (fbm(x * f + 71, y * f + 5) - 0.5) * WARP.gain;
  const wy = y + amp * (fbm(x * f + 13, y * f + 91) - 0.5) * WARP.gain;
  const ripple = (fbm(x * WARP.rippleFreq + 3, y * WARP.rippleFreq + 29) - 0.5) * 2;
  return polySigned(z.pts, wx, wy) + amp * WARP.ripple * ripple;
}
const WET = ZONES.filter((z) => z.water !== undefined).map((z) => ({
  z,
  bb: bbox(z.pts, WARP.wetPad),
  amp: Math.min(WARP.waterMax, warpOf(z)),
}));
// later = on top: first-listed zones win
const PAINT = [...ZONES]
  .reverse()
  .filter((z) => z.ground !== "grass" && !z.under)
  .map((z) => ({
    z,
    amp: warpOf(z),
    bb: bbox(z.pts, WARP.paintPad + warpOf(z) * WARP.paintPadPerWarp),
  }));
const HOUSES = PLACED.filter((p) => p.k.startsWith("building:")),
  POOLS = PLACED.filter((p) => p.k === "pool");
function bbox(pts: [number, number][], pad: number) {
  const xs = pts.map((p) => p[0]),
    zs = pts.map((p) => p[1]);
  return [Math.min(...xs) - pad, Math.max(...xs) + pad, Math.min(...zs) - pad, Math.max(...zs) + pad];
}
const inBB = (bb: number[], x: number, z: number) => x >= bb[0] && x <= bb[1] && z >= bb[2] && z <= bb[3];

const info = { kind: "jungle" as EdgeKind | "cave" },
  rinfo = { road: null as (typeof ROADS)[number] | null };
// Pier decks are part of the walkable outline but they are not land: the river bed runs under them. Near a pier the
// terrain measures its distance to the land outline instead, so the shore, the bed and the water line pass under the
// deck.
const PIER_BB = [
  Math.min(...PIERS.map((q) => q.x0)) - 14,
  Math.max(...PIERS.map((q) => q.x1)) + 14,
  Math.min(...PIERS.map((q) => q.z0)) - 14,
  Math.max(...PIERS.map((q) => q.z1)) + 14,
];
/** the grotto's own ground (x > UNDER_X) only spans its sub-level (its tiles stop at z 80, its shapes before 92);
 *  south of that the surface sea runs on east */
const GROTTO_MAX_Z = 92;
const grottoAt = (x: number, z: number) => x > UNDER_X && z < GROTTO_MAX_Z;
function landDist(x: number, z: number, out: { kind: EdgeKind | "cave" }) {
  const surfaceEast = x > UNDER_X && !grottoAt(x, z);
  const d = surfaceEast ? overDist(x, z, out) : edgeDist(x, z, out);
  if (x < PIER_BB[0] || x > PIER_BB[1] || z < PIER_BB[2] || z > PIER_BB[3]) return d;
  let q = 1e9,
    k: EdgeKind = "river";
  for (let i = 0, j = LAND.length - 1; i < LAND.length; j = i++) {
    const e = segDist(x, z, LAND[j][0], LAND[j][1], LAND[i][0], LAND[i][1]);
    if (e < q) {
      q = e;
      k = LAND[j][2];
    }
  }
  out.kind = k;
  return inPoly(LAND, x, z) ? q : -q;
}
/** walk height of a pier deck at a point, or null off the decks. The main pier ramps down to the sand at its root */
function deckAt(x: number, z: number, ground: number): number | null {
  for (const p of PIERS) {
    const root = p.id === "dock" ? 2.5 : 0;
    if (x < p.x0 - 0.45 || x > p.x1 + 0.45 || z < p.z0 - 0.3 || z > p.z1 + root) continue;
    const along = root ? 1 - sstep(z, p.z1, p.z1 + root) : 1,
      side = 1 - sstep(Math.max(p.x0 - x, x - p.x1), 0, 0.45);
    return ground + (PIER_Y - ground) * along * side;
  }
  return null;
}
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
  if (kind === "coast" || kind === "river") return shoreHeight(x, z, d, kind, h);
  if (d > 0) return h + bandRise(x, z) * (1 - flat);
  return h + edgeRise(x, z, -d, kind);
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
/** water deeper than this is swimming (actors/swim.ts); the shelf itself stays under it */
export const SWIM_DEPTH = 0.66;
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
const FX0 = -196;
const FZ0 = BOUNDS.minZ - 16;
const FW = BOUNDS.maxX + 17 - FX0;
const FH = 180 - FZ0;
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
function ensureSea() {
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
/** the flooded cells (world/sea.ts draws them) */
export const seaMask = () => ensureSea();
/** how deep the sea, the river or Banana Creek is over a point (0 where there is none) */
export function waterDepth(x: number, z: number) {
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
/** the terrain surface itself (the mesh, decals, anything that lies on the ground under a deck) */
export function terrainHeight(x: number, z: number) {
  const f = ensureField(),
    fx = Math.max(0, Math.min(FW - 1.001, x - FX0)),
    fz = Math.max(0, Math.min(FH - 1.001, z - FZ0)),
    c = Math.floor(fx),
    r = Math.floor(fz),
    u = fx - c,
    v = fz - r,
    i = r * FW + c;
  return (f[i] * (1 - u) + f[i + 1] * u) * (1 - v) + (f[i + FW] * (1 - u) + f[i + FW + 1] * u) * v;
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
const tmp = new THREE.Color();
// ---- ground paint (G1 council fix round 1, F2 item 2). The ground is two layers and a mask: the bare surface (dirt,
// sand, stone, rock), the turf, and how much turf there is. The mask is a linear ramp across each edge (0.5 on the
// edge itself), so the shader can cut a crisp, ragged turf line through it per pixel instead of the old half-metre
// airbrushed blend between vertices. A second field carries the distance from the waterline for the shore bands.
/** signed distance to the nearest sea or river edge of the outline (> 0 on land), 9 when none is near */
function coastDist(x: number, z: number, d: number) {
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
/** 0..1 across an edge: 0.5 on it, linear over 2r so the shader's threshold moves evenly */
const ramp = (sd: number, r = 1.2) => Math.max(0, Math.min(1, 0.5 + sd / (2 * r)));
type GroundMask = {
  /** turf: > 0.5 is grass */ g: number;
  /** u inland from the outline along a coast (9 = no coast near) */ shore: number;
  /** how much surface mottling the bare ground takes */ fine: number;
  /** detail layer weights (groundtex.ts): sand, stone (dirt is the rest) */ ls?: number;
  lst?: number;
};
const gm: GroundMask = { g: 1, shore: 9, fine: 1, ls: 0, lst: 0 };
const SANDY: Partial<Record<Ground, number>> = { sand: 1 },
  STONY: Partial<Record<Ground, number>> = { stone: 1, plank: 0.6, cave: 0.6 };
const FINE: Record<Ground, number> = { grass: 1, sand: 1, dirt: 1, stone: 0.55, cave: 0.5, plank: 0.3, mud: 0.6 };
/** the authored ground at a point: the bare colour, the turf colour and the masks */
function sampleGround(x: number, z: number, bare: THREE.Color, grass: THREE.Color, o: GroundMask = gm): GroundMask {
  const n = fbm(x * 0.06, z * 0.06),
    m = fbm(x * 0.45 + 9, z * 0.45),
    wob = (fbm(x * 0.21 + 40, z * 0.21) - 0.5) * 2.4;
  const d = landDist(x, z, info),
    kind = info.kind;
  o.shore = 9;
  o.fine = 1;
  o.g = 0;
  o.ls = 0;
  o.lst = 0;
  if (x > UNDER_X) {
    o.lst = 0.6;
    bare.copy(GROUND_C.cave).lerp(G2.caveL, m * 0.6);
    if (d < 0) bare.lerp(G2.rockD, sstep(-d, 0, 1.5) * 0.7).multiplyScalar(1 - sstep(-d, 1.5, 4) * 0.45);
    else bare.lerp(G2.caveL, (1 - sstep(roadDist(x, z), -0.6, 0.8)) * 0.5);
    grass.copy(bare);
    o.fine = FINE.cave;
    return o;
  }
  grass
    .copy(G2.grassMoist)
    .lerp(G2.grassDry, sstep(n, 0.35, 0.7))
    .lerp(G2.worn, sstep(m, 0.62, 0.82) * 0.3);
  bare.copy(GROUND_C.dirt).lerp(G2.dirtD, m);
  let g = 1,
    fine = 1,
    ls = 0,
    lst = 0;
  for (const p of PAINT) {
    if (!inBB(p.bb, x, z)) continue;
    const sd = zoneSd(p.z, p.amp, x, z) + wob;
    if (sd < -5.5) continue;
    // a soft colour band about 5 u wide across the edge, so ground colours fade into each other
    const gr = p.z.ground,
      kc = sstep(sd, -4.2, 0.6);
    tmp.copy(GROUND_C[gr]);
    if (gr === "dirt") tmp.lerp(G2.dirtD, m);
    else if (gr === "stone") tmp.lerp(G2.worn, m * 0.35);
    else if (gr === "sand") tmp.lerp(G2.dirtD, sstep(m, 0.6, 0.9) * 0.25);
    else if (gr === "mud") tmp.lerp(G2.deep, sstep(m, 0.3, 0.8) * 0.4);
    bare.lerp(tmp, kc);
    fine += (FINE[gr] - fine) * kc;
    ls += ((SANDY[gr] ?? 0) - ls) * kc;
    lst += ((STONY[gr] ?? 0) - lst) * kc;
    // the turf edge breaks up near the seam: patches and tufts of grass out on the bare ground, bare patches in turf
    const band = 1 - sstep(Math.abs(sd), 0.8, 5);
    let k = ramp(sd + band * (fbm(x * 0.33 + 7, z * 0.33 + 17) - 0.5) * 4.4);
    // worn yards keep islands of turf (Duckov frames: dirt and turf interleave round buildings); it grows darker and
    // moister there than the open meadow, so it parts from pale sandstone and lit dirt (Sol's "quieter grass-root
    // colour")
    if (gr === "dirt" || gr === "stone") {
      k *= 1 - grassPatch(x, z);
      grass.lerp(G2.yard, kc * 0.75);
    }
    g = Math.min(g, 1 - k);
  }
  const rd = roadDist(x, z, rinfo),
    road = rinfo.road;
  if (road && rd < 2.4) {
    const sd = -(rd + wob * 0.2),
      gr = road.ground,
      kc = sstep(sd, -1.5, 0.1) * (gr === "sand" ? 0.6 : 1);
    tmp.copy(GROUND_C[gr]);
    if (gr === "dirt") tmp.lerp(G2.dirtD, m);
    if (gr === "plank") tmp.multiplyScalar(0.8);
    bare.lerp(tmp, kc);
    fine += (FINE[gr] - fine) * kc;
    ls += ((SANDY[gr] ?? 0) - ls) * kc;
    lst += ((STONY[gr] ?? 0) - lst) * kc;
    g = Math.min(g, 1 - ramp(sd, 0.9));
  }
  if (d < 4) {
    if (kind === "coast" || kind === "river") {
      ls += (1 - ls) * sstep(-d, -3, -0.6) * 0.85;
      bare.lerp(GROUND_C.sand, sstep(-d, -3, -0.6) * 0.85).lerp(G2.deep, sstep(-d, 1.5, 5) * 0.75);
      bare.multiplyScalar(1 - sstep(-d, 3, 9) * 0.45);
      // the drop-off goes dark: the floor's own cue where wading turns into swimming
      if (kind === "coast") bare.multiplyScalar(1 - sstep(-d, SHELF - 0.2, SHELF + 1.2) * 0.5);
      g = Math.min(g, ramp(d - 2.0 + wob * 0.3));
    } else if (kind === "cliff") {
      lst += (1 - lst) * sstep(-d, -1.6, 1.0);
      bare.lerp(GROUND_C.rock, sstep(-d, -1.6, 1.0)).lerp(G2.rockD, sstep(m, 0.4, 0.8) * sstep(-d, 0, 2) * 0.6);
      g = Math.min(g, ramp(d + 0.3 + wob * 0.25));
      fine += (0.6 - fine) * sstep(-d, -1.6, 1.0);
    } else {
      const k = sstep(-d, -1.5, 3);
      grass.lerp(GROUND_C.jungle, k);
      bare.lerp(G2.loam, k);
    }
  }
  o.shore = coastDist(x, z, d);
  o.g = g;
  o.fine = fine;
  o.ls = ls;
  o.lst = lst;
  return o;
}
const cB = new THREE.Color(),
  cG = new THREE.Color();
/** 0..1 mask of the grass islands inside dirt and stone yards (off the roads) */
function grassPatch(x: number, z: number) {
  return sstep(fbm(x * 0.085 + 31, z * 0.085 + 17), 0.5, 0.74) * sstep(roadDist(x, z), 0.2, 2.4);
}
// ---- the 1 u turf field: what the grass planting and isGrass() read (bilinear, same grid as the height field)
let turf: Float32Array | null = null;
function ensureTurf() {
  if (turf) return turf;
  turf = new Float32Array(FW * FH);
  const o: GroundMask = { g: 0, shore: 9, fine: 1 };
  for (let r = 0; r < FH; r++)
    for (let c = 0; c < FW; c++) turf[r * FW + c] = sampleGround(FX0 + c, FZ0 + r, cB, cG, o).g;
  return turf;
}
/** the turf mask at a point: > 0.5 is grass, 0.5 is the edge, one unit of mask is 2.4 u of ground */
export function turfAt(x: number, z: number) {
  const f = ensureTurf(),
    fx = Math.max(0, Math.min(FW - 1.001, x - FX0)),
    fz = Math.max(0, Math.min(FH - 1.001, z - FZ0)),
    c = Math.floor(fx),
    r = Math.floor(fz),
    u = fx - c,
    v = fz - r,
    i = r * FW + c;
  return (f[i] * (1 - u) + f[i + 1] * u) * (1 - v) + (f[i + FW] * (1 - u) + f[i + FW + 1] * u) * v;
}
/** the turf colour at a point, whatever the mask says (grass tufts that spill onto the dirt keep it) */
export function grassColor(x: number, z: number, out = new THREE.Color()) {
  const n = fbm(x * 0.06, z * 0.06),
    m = fbm(x * 0.45 + 9, z * 0.45);
  out
    .copy(G2.grassMoist)
    .lerp(G2.grassDry, sstep(n, 0.35, 0.7))
    .lerp(G2.worn, sstep(m, 0.62, 0.82) * 0.3);
  // the yard tint follows the same warped, soft zone edge as the paint (a straight tuft-colour seam showed the old
  // shape)
  const yk = yardTint(x, z);
  if (yk > 0) out.lerp(G2.yard, 0.75 * yk);
  const d = edgeDist(x, z, info);
  if (d < 1.5 && info.kind === "jungle") out.lerp(GROUND_C.jungle, sstep(-d, -1.5, 3));
  return out;
}

/** 0..1: how far into a dirt or stone yard a point is, along the warped, soft zone edge */
function yardTint(x: number, z: number) {
  let yk = 0;
  for (const p of PAINT) {
    if (p.z.ground !== "dirt" && p.z.ground !== "stone") continue;
    if (!inBB(p.bb, x, z)) continue;
    yk = Math.max(yk, sstep(zoneSd(p.z, p.amp, x, z), -4.2, 0.6));
  }
  return yk;
}
/** ground-only colour controls (G1.5 council fix round, track C): saturation (1 = the authored colours) and the sand
 *  ripple contrast. ?gsat= and ?swirl= override them */
const GQ = new URLSearchParams(location.search);
// Ground tune (after track C; tools/g15/trackc.mjs `ground` + tools/g15/popstats.py): track C's 0.85 desaturation on a
// brighter sun read milky, pale grass and dirt instead of master's warm sunlit ground. Now: saturation eased to 0.9
// (bare ground) and 0.92 (turf); bare ground and turf a little deeper in value so the open areas sit back near master's
// p50 (Palm Edge 115, the yard 136; master 104-107, 127-133) while sand holds the beach (sval lifts it against the
// lower sun); and the turf leans a touch greener (less red and blue) so deeper grass stays a sunlit green, not olive.
export const GROUND_LOOK = {
  sat: { value: Number(GQ.get("gsat") ?? 0.9) },
  tsat: { value: Number(GQ.get("tsat") ?? 0.92) },
  swirl: { value: Number(GQ.get("swirl") ?? 0.65) },
  /** linear value of bare ground, sand and turf (1 = the authored colours): ?gval= ?sval= ?tval= */
  val: { value: Number(GQ.get("gval") ?? 0.82) },
  sval: { value: Number(GQ.get("sval") ?? 1.08) },
  tval: { value: Number(GQ.get("tval") ?? 0.8) },
  /** a per-channel tint on the turf (and the tufts): ?ttint=r,g,b */
  ttint: {
    value: new THREE.Vector3(
      ...((GQ.get("ttint") ?? "0.88,1,0.88").split(",").map(Number) as [number, number, number]),
    ),
  },
};
// The ground shader: runs after shading.ts's patch (it uses its world position, clock and noise).
const GROUND_GLSL = /* glsl */ `
  { vec2 wp = vWPos.xz;
    float n1 = lt_noise(wp * 0.85 + 3.0), n2 = lt_noise(wp * 3.3 + 17.0);
    // turf edge: a crisp line through the mask, pushed about by two scales of noise so it never runs ruled
    float e = vMask.x + (n1 - 0.5) * 0.3 + (n2 - 0.5) * 0.12;
    // the turf edge blends over about half a metre (0.2 of mask = 0.5 u), broken by a fine noise so the blend reads as
    // grass thinning into the soil rather than a gradient (G1.5 council: abrupt clump transitions in the yard, g05)
    float gk = smoothstep(0.4, 0.6, e + (lt_noise(wp * 6.1 + 41.0) - 0.5) * 0.16);
    vec3 bare = vColor.rgb;
    // bare ground: mid-scale mottling (plus or minus 8 percent at 3 to 5 m) and a fine grain, so no plate is one tone
    float b1 = lt_noise(wp * 0.23 + 5.0), b2 = lt_noise(wp * 0.57 + 31.0), b3 = lt_noise(wp * 4.7);
    float blot = smoothstep(0.32, 0.68, b1 * 0.62 + b2 * 0.38);
    // The swing is kept for after the lighting (gndMot, applied below): 8 percent of light is 2 percent on screen where
    // sunlit dirt sits on the tone mapper's shoulder, and far too much in shade.
    gndMot = ((blot - 0.5) * 0.26 + (b3 - 0.5) * 0.05 + (n2 - 0.5) * 0.035) * vMask.z * (1.0 - gk);
    // the soil shoulder: darker, damper earth in a narrow band under the turf edge
    float lip = smoothstep(0.31, 0.46, e) * (1.0 - gk);
    bare = mix(bare, bare * vec3(0.55, 0.58, 0.52), lip * 0.75);
    // the shore: wet sand under the lapping line, a damp margin, a wrack line of drift at the high-water mark
    float sh = vMask.y;
    if (sh < 6.0) {
      float lap = sin(uTime * 0.8 + wp.x * 0.23 + wp.y * 0.19) * 0.13;
      float sd = sh + (n1 - 0.5) * 0.8 + (n2 - 0.5) * 0.22;
      float wet = 1.0 - smoothstep(-0.5, -0.28, sd - lap);
      float damp = (1.0 - smoothstep(0.75, 1.25, sd)) * (1.0 - wet);
      bare *= mix(vec3(1.0), vec3(0.8, 0.84, 0.84), damp);
      // wet sand: a narrow darker, cooler band from the lapping line up the first metre, following the swash
      float soak = (1.0 - smoothstep(0.05, 0.9, sd - lap * 0.6)) * (1.0 - wet);
      bare *= mix(vec3(1.0), vec3(0.78, 0.8, 0.8), soak * vLayer.x);
      bare = mix(bare, bare * vec3(0.5, 0.6, 0.62), wet);
      float wr = smoothstep(0.26, 0.06, abs(sd - 1.5)) * smoothstep(0.3, 0.55, lt_noise(wp * 1.4 + 7.0));
      wr = max(wr, 0.6 * smoothstep(0.16, 0.04, abs(sd - 3.3)) * smoothstep(0.45, 0.65, lt_noise(wp * 1.1 + 23.0)));
      bare = mix(bare, bare * vec3(0.42, 0.44, 0.36), wr * 0.8);
      float foam = smoothstep(0.13, 0.03, abs(sh + (n2 - 0.5) * 0.2 - lap * 1.6 + 1.22));
      bare = mix(bare, vec3(0.9, 0.93, 0.9), foam * 0.75);
    }
    // the detail layers (groundtex.ts, POLISH_FINDINGS 7): sand ripples, dirt grit, stone joints, turf blades at a 4 m
    // repeat, plus a slower turned copy so the tile never reads. Mean-centred: texture, not light
    vec4 dt = texture2D(uDetail, wp * 0.25) - uDetailMean, dt2 = texture2D(uDetail, vec2(wp.y, -wp.x) * 0.093 + 0.37) - uDetailMean;
    float wd = max(0.0, 1.0 - vLayer.x - vLayer.y);
    // sand ripples at 65 percent of their old contrast, and a macro mask (25-60 m) that swells and flattens them so the
    // 4 m tile never lines up into a repeat (G1.5 council: repeating swirls on the beach, g01)
    float macro = smoothstep(0.25, 0.75, lt_noise(wp * 0.031 + 71.0) * 0.65 + lt_noise(wp * 0.067 + 13.0) * 0.35);
    float det = (dt.r * 0.85 + dt2.r * 0.35) * vLayer.x * uSandSwirl * mix(0.35, 1.25, macro) + (dt.g + dt2.g * 0.4) * wd + (dt.a + dt2.a * 0.3) * vLayer.y;
    bare *= 1.0 + det * 1.1 * (0.35 + 0.65 * vMask.z);
    bare *= 1.0 + (macro - 0.5) * 0.06 * vLayer.x;
    vec3 turf = vGrass * (0.95 + 0.1 * smoothstep(0.35, 0.65, lt_noise(wp * 0.31 + 11.0))) * (1.0 + (dt.b * 0.85 + dt2.b * 0.3));
    // ground only: bare ground and turf each take their own saturation and value (G1.5 council: the ground competed
    // with loot and actors), sand its own value. Luminance-kept desaturation, then a value scale
    // (the values are for the sunlit surface: the grotto's floor keeps its own, lit by its pools)
    float surf = 1.0 - step(120.0, vWPos.x);
    bare = mix(vec3(dot(bare, vec3(0.2126, 0.7152, 0.0722))), bare, uGroundSat) * mix(1.0, mix(uGroundVal, uSandVal, vLayer.x), surf);
    turf = mix(vec3(dot(turf, vec3(0.2126, 0.7152, 0.0722))), turf, uTurfSat) * mix(vec3(1.0), uTurfVal * uTurfTint, surf);
    diffuseColor.rgb *= mix(bare, turf, gk); }
`;
/** patch a ground material (after shading.ts patch()) to read the two colour layers and the masks */
function groundShader<T extends THREE.Material>(mat: T): T {
  const base = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    base.call(mat, sh, r);
    Object.assign(sh.uniforms, {
      uDetail: { value: groundDetail() },
      uDetailMean: { value: DETAIL_MEAN },
      uGroundSat: GROUND_LOOK.sat,
      uTurfSat: GROUND_LOOK.tsat,
      uSandSwirl: GROUND_LOOK.swirl,
      uGroundVal: GROUND_LOOK.val,
      uSandVal: GROUND_LOOK.sval,
      uTurfVal: GROUND_LOOK.tval,
      uTurfTint: GROUND_LOOK.ttint,
    });
    sh.vertexShader = sh.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec3 aGrass;\nattribute vec3 aMask;\nattribute vec2 aLayer;\nvarying vec3 vGrass;\nvarying vec3 vMask;\nvarying vec2 vLayer;",
      )
      .replace(
        "#include <color_vertex>",
        "#include <color_vertex>\n  vGrass = aGrass; vMask = aMask; vLayer = aLayer;",
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vGrass;\nvarying vec3 vMask;\nvarying vec2 vLayer;\nuniform sampler2D uDetail;\nuniform vec4 uDetailMean;\nuniform float uGroundSat;\nuniform float uTurfSat;\nuniform float uSandSwirl;\nuniform float uGroundVal;\nuniform float uSandVal;\nuniform float uTurfVal;\nuniform vec3 uTurfTint;\nfloat gndMot = 0.0;",
      )
      .replace("#include <color_fragment>", GROUND_GLSL)
      // after the lighting (shading.ts leaves one opaque_fragment include behind its own block): the mottling swings
      // wider the brighter the pixel, so it lands near 8 percent of displayed value in sun and in shade alike. In sun
      // only the dark half grows: the light half would push lit dirt back into clipping
      .replace(
        "#include <opaque_fragment>",
        "  { float gndLum = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b)); float gndB = smoothstep(0.35, 1.3, gndLum); outgoingLight *= 1.0 + min(gndMot, 0.0) * mix(0.75, 2.9, gndB) + max(gndMot, 0.0) * mix(0.75, 0.15, gndB); }\n#include <opaque_fragment>",
      );
  };
  mat.customProgramCacheKey = () => "ground6";
  return mat;
}

const TILE = 32,
  STEP = 0.8;
function tile(x0: number, z0: number, mat: THREE.Material) {
  const n = Math.round(TILE / STEP),
    g = new THREE.PlaneGeometry(TILE, TILE, n, n);
  g.rotateX(-Math.PI / 2);
  g.translate(x0 + TILE / 2, 0, z0 + TILE / 2);
  const pos = g.attributes.position as THREE.BufferAttribute,
    col = new Float32Array(pos.count * 3),
    gra = new Float32Array(pos.count * 3),
    msk = new Float32Array(pos.count * 3),
    lay = new Float32Array(pos.count * 2),
    c = new THREE.Color(),
    cg = new THREE.Color(),
    o: GroundMask = { g: 0, shore: 9, fine: 1, ls: 0, lst: 0 };
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      z = pos.getZ(i);
    pos.setY(i, terrainHeight(x, z));
    sampleGround(x, z, c, cg, o);
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
    gra[i * 3] = cg.r;
    gra[i * 3 + 1] = cg.g;
    gra[i * 3 + 2] = cg.b;
    msk[i * 3] = o.g;
    msk[i * 3 + 1] = o.shore;
    msk[i * 3 + 2] = o.fine;
    lay[i * 2] = o.ls ?? 0;
    lay[i * 2 + 1] = o.lst ?? 0;
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("aGrass", new THREE.BufferAttribute(gra, 3));
  g.setAttribute("aMask", new THREE.BufferAttribute(msk, 3));
  g.setAttribute("aLayer", new THREE.BufferAttribute(lay, 2));
  // normals from the height field itself, so tile seams are invisible
  const nor = g.attributes.normal as THREE.BufferAttribute,
    e = 0.6;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      z = pos.getZ(i),
      nx = terrainHeight(x - e, z) - terrainHeight(x + e, z),
      nz = terrainHeight(x, z - e) - terrainHeight(x, z + e),
      l = Math.hypot(nx, 2 * e, nz);
    nor.setXYZ(i, nx / l, (2 * e) / l, nz / l);
  }
  g.computeBoundingSphere();
  g.computeBoundingBox();
  const m = new THREE.Mesh(g, mat);
  m.receiveShadow = true;
  m.name = "terrain";
  return m;
}
export function buildTerrain(scene: THREE.Scene) {
  const mat = groundShader(patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), { rim: 0 }));
  const tiles: THREE.Mesh[] = [];
  // the surface, run out two tiles west and one south of the old -128..128 x -144..144 block (the hills and the sea
  // floor past the playable edge)
  for (let z = -144; z < 176; z += TILE) {
    for (let x = -192; x < 128; x += TILE) tiles.push(tile(x, z, mat));
  }
  for (let z = -48; z < 80; z += TILE) for (let x = 128; x < 224; x += TILE) tiles.push(tile(x, z, mat));
  scene.add(...tiles);
  // still water faces the low sun: a glossy plane throws one blinding highlight at the camera, so inland water is matte
  const water = (w: number, d: number, x: number, y: number, z: number, color: string, opacity = 0.9, rough = 0.4) => {
    const g = new THREE.PlaneGeometry(w, d);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(
      g,
      patch(new THREE.MeshStandardMaterial({ color, roughness: rough, transparent: true, opacity }), {
        rim: 0,
        water: true,
      }),
    );
    m.position.set(x, y, z);
    m.receiveShadow = true;
    m.name = "water";
    scene.add(m);
    return m;
  };
  // the river reaches south into the landing bay (z -98). The sea is world/sea.ts (built after the terrain)
  water(420, 106, 0, -0.32, RIVER_Z - 37, "#2f8296", 0.8);
  for (const w of WET) {
    const b = w.bb;
    water(b[1] - b[0], b[3] - b[2], (b[0] + b[1]) / 2, w.z.water!, (b[2] + b[3]) / 2, "#4c8f84", 0.78, 0.95);
  }
  for (const p of POOLS) {
    // the waterfall pool: a disc that sits in the dip the terrain cut for it
    const r = Number(p.o?.r ?? 6) + 1.2,
      g = new THREE.CircleGeometry(r, 40);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(
      g,
      patch(new THREE.MeshStandardMaterial({ color: "#3a9bb0", roughness: 0.95, transparent: true, opacity: 0.86 }), {
        rim: 0,
        water: true,
      }),
    );
    m.position.set(p.x, POOL_Y, p.z);
    m.receiveShadow = true;
    m.name = "water";
    scene.add(m);
  }
  return { tiles };
}
/** water level of the waterfall pool (the falls object stands at this height so its foam sits on the water) */
export const POOL_Y = -0.2;
