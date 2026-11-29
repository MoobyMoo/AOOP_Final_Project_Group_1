// The mangrove pools' beds and their swim water (Moo, 2026-11-28: "in the water we should be swimming right?").
// Each pool (map/swamp-pools.ts) shelves from its rim through a wading band into a deep middle. The deep middle is a
// hole in the walkable outline with a river edge (world/grid-outline.ts), the way the sea is: you swim it (the swim
// rules, stamina and drowning are the sea's, actors/swim.ts), the AI and the bot can't path through it, so they keep
// to the boardwalks. Round every road and boardwalk the bed shoals, so a road always runs on wadeable ground.
import { SWAMP_POOLS, POOL_BED } from "./map/swamp-pools";
import { ZONES } from "./map/zones";
import { ROADS } from "./map/road-paint";
import { segDist } from "./map/types";

/** the swamp's water level (the mangrove zone's plane, world/terrain.ts draws it) */
export const SWAMP_WATER = ZONES.find((z) => z.id === "mangrove")?.water ?? -0.16;
/** the deepest the wading band or a shoal by a road gets: under the depth where a swimmer stops swimming
 *  (world/terrain.ts SWIM_DEPTH less actors/swim-data.ts SWIM.swimHold), so stepping onto the band you wade at once.
 *  Past the band the bed shelves on down from this depth, through the swim line within a metre (as the sea's shelf
 *  does: you wade into the water's edge, then swim), to POOL_BED.deep (world/swamp.test.ts holds the margins) */
export const SHOAL_MAX = 0.5;
/** the roads that pass near a pool (the planks and the paths round the swamp) */
const NEAR = ROADS.filter((r) => r.pts.some(([x, z]) => SWAMP_POOLS.some((p) => Math.hypot(x - p.x, z - p.z) < 40)));
/** distance from a point to the nearest road's edge (u, < 0 on the road) */
function roadEdge(x: number, z: number) {
  let d = 1e9;
  for (const r of NEAR)
    for (let i = 0; i < r.pts.length - 1; i++)
      d = Math.min(d, segDist(x, z, r.pts[i][0], r.pts[i][1], r.pts[i + 1][0], r.pts[i + 1][1]) - r.w / 2);
  return d;
}
const sstep = (x: number, a: number, b: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** the water depth a pool's bed is cut to at a point (0 outside every pool) */
export function poolDepth(x: number, z: number) {
  let best = 0;
  for (const p of SWAMP_POOLS) {
    const q = Math.hypot(x - p.x, z - p.z);
    if (q >= p.r) continue;
    const inner = p.r - POOL_BED.wade;
    // the band shelves from 0.3 u to SHOAL_MAX; inside it the bed falls on to the deep middle
    const band = 0.3 + (SHOAL_MAX - 0.3) * (1 - sstep(q, inner, p.r));
    let depth =
      q < inner ? SHOAL_MAX + (POOL_BED.deep - SHOAL_MAX) * (1 - sstep(q, inner - POOL_BED.fall, inner)) : band;
    const re = roadEdge(x, z);
    if (re < POOL_BED.roadFull) depth = Math.min(depth, SHOAL_MAX) * sstep(re, 0.3, POOL_BED.roadClear);
    best = Math.max(best, depth);
  }
  return best;
}
/** how far inside a pool's rim a point is, as a 0..1 blend (1 from 0.8 u in) */
function rimBlend(x: number, z: number) {
  let k = 0;
  for (const p of SWAMP_POOLS) k = Math.max(k, 1 - sstep(Math.hypot(x - p.x, z - p.z), p.r - 0.8, p.r));
  return k;
}
/** the ground under a pool, from the authored height h. The deep middle is never shallower than its profile; the
 *  wading band follows it, eased into the ground outside the rim, and nowhere walkable is deeper than SHOAL_MAX (the
 *  swamp's own dip runs swim-deep in places) */
export function poolBed(x: number, z: number, h: number) {
  if (!inPool(x, z)) return h;
  const depth = poolDepth(x, z);
  const bed = SWAMP_WATER - depth;
  if (depth > SHOAL_MAX) return Math.min(h, bed);
  // the band, and the shoals by the roads: never deeper than SHOAL_MAX, whatever the swamp's own dip
  const shaped = depth > 0 ? h + (bed - h) * rimBlend(x, z) : h;
  return Math.max(shaped, SWAMP_WATER - SHOAL_MAX);
}
/** is (x, z) inside a pool's clearing (where its water counts for wading and swimming)? */
export function inPool(x: number, z: number) {
  return SWAMP_POOLS.some((p) => Math.hypot(x - p.x, z - p.z) < p.r);
}
/** signed distance to the swim water's edge (u): > 0 on wadeable or dry ground, < 0 in the deep middle of a pool */
export function poolLand(x: number, z: number) {
  let land = 1e9;
  for (const p of SWAMP_POOLS) {
    const q = Math.hypot(x - p.x, z - p.z);
    if (q > p.r + 2) continue;
    land = Math.min(land, Math.max(q - (p.r - POOL_BED.wade), POOL_BED.roadFull - roadEdge(x, z)));
  }
  return land;
}
