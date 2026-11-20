// Where the ground is what (code-health D, split from world/terrain.ts): the painted zones with their organic,
// warped edges (paint only: gameplay keeps the authored shapes), the flat pads of built places, the wet ground, the
// piers'
// decks, the grotto, and each point's distance to land.
import * as THREE from "three";
import { PLACED } from "./map/grove";
import { ROADS } from "./map/road-paint";
import { ZONES } from "./map/zones";
import { UNDER_X, LAND, PIERS, PIER_Y } from "./map/outline";
import { polySigned, segDist, inPoly, type EdgeKind } from "./map/types";
import { edgeDist, overDist } from "./grid-outline";
import { fbm } from "./noise";

export const sstep = THREE.MathUtils.smoothstep;
export const FLAT = ZONES.filter((z) => z.flat).map((z) => ({ z, bb: bbox(z.pts, 4) }));
// Organic zone edges (2026-11-16, Moo: "the separation between areas too in the map, more organic instead of straight
// lines, like Duckov"). Zones are authored as rectangles and ovals; their paint (and the swamp's water line) now reads
// through a domain warp: the sample point is pushed about by a slow noise (up to WARP_MAX u, about 0.2x the zone's
// smaller side, over 30-40 u), plus a finer ripple, so grass runs into dirt and sand along wandering, irregular edges
// instead of ruler seams. Paint only: zone names, the scatter's biomes, the flat building pads and every collider keep
// the authored shapes (gameplay is unchanged).
type ZoneDef = (typeof ZONES)[number];
/** the zone-edge warp (looks only, tuned by eye against the Duckov Ground Zero frames,
 *  research/duckov-footage m-map) */
export const WARP = {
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
export function warpOf(z: ZoneDef) {
  const xs = z.pts.map((p) => p[0]);
  const zs = z.pts.map((p) => p[1]);
  const side = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
  return Math.min(WARP.max, WARP.share * side);
}
/** a zone's signed distance (> 0 inside) at a warped point: the organic edge */
export function zoneSd(z: ZoneDef, amp: number, x: number, y: number) {
  if (amp <= 0) return polySigned(z.pts, x, y);
  const f = WARP.freq;
  const wx = x + amp * (fbm(x * f + 71, y * f + 5) - 0.5) * WARP.gain;
  const wy = y + amp * (fbm(x * f + 13, y * f + 91) - 0.5) * WARP.gain;
  const ripple = (fbm(x * WARP.rippleFreq + 3, y * WARP.rippleFreq + 29) - 0.5) * 2;
  return polySigned(z.pts, wx, wy) + amp * WARP.ripple * ripple;
}
export const WET = ZONES.filter((z) => z.water !== undefined).map((z) => ({
  z,
  bb: bbox(z.pts, WARP.wetPad),
  amp: Math.min(WARP.waterMax, warpOf(z)),
}));
export const HOUSES = PLACED.filter((p) => p.k.startsWith("building:")),
  POOLS = PLACED.filter((p) => p.k === "pool");
export function bbox(pts: [number, number][], pad: number) {
  const xs = pts.map((p) => p[0]),
    zs = pts.map((p) => p[1]);
  return [Math.min(...xs) - pad, Math.max(...xs) + pad, Math.min(...zs) - pad, Math.max(...zs) + pad];
}
export const inBB = (bb: number[], x: number, z: number) => x >= bb[0] && x <= bb[1] && z >= bb[2] && z <= bb[3];
export const info = { kind: "jungle" as EdgeKind | "cave" },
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
export const grottoAt = (x: number, z: number) => x > UNDER_X && z < GROTTO_MAX_Z;
export function landDist(x: number, z: number, out: { kind: EdgeKind | "cave" }) {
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
export function deckAt(x: number, z: number, ground: number): number | null {
  for (const p of PIERS) {
    const root = p.id === "dock" ? 2.5 : 0;
    if (x < p.x0 - 0.45 || x > p.x1 + 0.45 || z < p.z0 - 0.3 || z > p.z1 + root) continue;
    const along = root ? 1 - sstep(z, p.z1, p.z1 + root) : 1,
      side = 1 - sstep(Math.max(p.x0 - x, x - p.x1), 0, 0.45);
    return ground + (PIER_Y - ground) * along * side;
  }
  return null;
}
