// Glitch check 9, the coast (organic coast pass, 2026-11-16): walkable sea and dry holes along the shore.
import { SWIM_DEPTH } from "../../world/terrain";
import { SEA_Y, groundHeight, waterAt, waterDepth, seaAt, terrainHeight } from "../../world/terrain-height";
import { inPool } from "../../world/swamp";
import { edgeDist } from "../../world/grid-outline";
import { walkable } from "../../world/grid-core";
import { r2, add } from "./core";
import { START, POI, CONTAINER_SOCKETS, CRATES, SPAWNS, SUPPLY_DROPS, STORY_SOCKETS } from "../../world/map/grove";
import { UNDER_X } from "../../world/map/outline";
import { FAUNA_SPAWNS } from "../../world/map/wildlife";
import { BOSS_ENCOUNTER } from "../../world/map/boss-encounter";
import { ENCOUNTERS } from "../../world/map/encounters";

// ---------------------------------------------------------------- 7. the coast (organic coast pass, 2026-11-16)
/** Along every sea and river edge: (a) walkable water: an open nav cell you can stand on with the sea or the river more
 *  than ankle-deep over it (0.1 u) is a bug (the outline let you walk into the sea); (b) holes: ground under the sea's
 *  level next to the coast with no sea drawn over it (the sea bed shows dry, as it did west of the cove) is visible.
 *  The swamp is wadeable by design and the pool is inland: only the sea and the river are tested. */
/** the coast scan: the surface from the north river to past the south sea, at 0.5 u; points within `inland` u inside
 *  or `out` u outside a sea or river edge. The river's water reaches south to RIVER_Z (z -98) */
const COAST_SCAN = { x0: -130, x1: 128, z0: -124, z1: 170, step: 0.5, inland: 6, out: 26, riverZ: -98 };
/** ankle-deep (u): deeper than this on an open cell is walkable water; a hole is ground this far under the sea's
 *  level, counted per 4 u cell, and reported from `holeMin` samples (1 m2) */
const COAST_LIMIT = { ankle: 0.1, hole: 0.03, holeCell: 4, holeMin: 4 };
type Hole = { n: number; x: number; z: number; d: number };
/** walkable water at one point: a bug */
function wadeCheck(x: number, z: number) {
  const depth = SEA_Y - groundHeight(x, z);
  if (depth <= COAST_LIMIT.ankle || !walkable(x, z)) return;
  const water = z < COAST_SCAN.riverZ ? "river" : "sea";
  const what = `walkable water: an open cell at ${r2(x)}, ${r2(z)} stands ${r2(depth)} u under the ${water}`;
  add("coast", "bug", x, z, "coast", what, depth);
}
/** a dry dip at one point: counted into its 4 u cell, keeping the deepest sample */
function holeCount(holes: Map<string, Hole>, x: number, z: number, t: number) {
  const k = `${Math.floor(x / COAST_LIMIT.holeCell)},${Math.floor(z / COAST_LIMIT.holeCell)}`;
  const c = holes.get(k) ?? holes.set(k, { n: 0, x, z, d: 0 }).get(k)!;
  c.n++;
  if (SEA_Y - t <= c.d) return;
  c.d = SEA_Y - t;
  c.x = x;
  c.z = z;
}
/** every place something is put down for the player (spawns, extracts, loot, story items, animals, the start): never
 *  in water you have to swim in (the sea, 2026-11-16: "no spawn, extract or loot sits in deep water") */
function socketPoints(): [string, number, number][] {
  const pts: [string, number, number][] = [["start", START.x, START.z]];
  for (const [k, v] of Object.entries(POI)) pts.push([`poi ${k}`, v.x, v.z]);
  for (const c of CONTAINER_SOCKETS) if (!c.in) pts.push([`container ${c.id}`, c.x, c.z]);
  for (const c of CRATES) if (!c.in) pts.push([`crate ${c.tier}`, c.x, c.z]);
  for (const s of SPAWNS.flat()) pts.push([`spawn ${s.kind}`, s.x, s.z]);
  for (const s of BOSS_ENCOUNTER.spawns) pts.push([`boss ${s.tag}`, s.x, s.z]);
  for (const e of ENCOUNTERS) for (const [x, z] of e.points) pts.push([`encounter ${e.id}`, x, z]);
  for (const f of FAUNA_SPAWNS) for (const [x, z] of f.points) pts.push([`fauna ${f.id}`, x, z]);
  for (const d of SUPPLY_DROPS) pts.push([`drop ${d.area}`, d.x, d.z]);
  for (const c of STORY_SOCKETS.caches) pts.push([`cache ${c.id}`, c.x, c.z]);
  for (const it of STORY_SOCKETS.items) {
    if (it.x !== undefined && it.z !== undefined) pts.push([`story ${it.item}`, it.x, it.z]);
  }
  return pts;
}
function deepSockets() {
  for (const [what, x, z] of socketPoints()) {
    if (x > UNDER_X) continue;
    // measured from what you stand on there: a pier deck over the river (the raft's ring) is dry footing
    // (a mangrove pool's water is the swamp's, not the sea's: world/swamp.ts)
    const depth = waterDepth(x, z) <= 0 ? 0 : inPool(x, z) ? waterDepth(x, z) : SEA_Y - groundHeight(x, z);
    if (depth <= SWIM_DEPTH) continue;
    const why = `${what} sits in deep water (${r2(depth)} u): it can only be reached swimming`;
    add("coast", "bug", x, z, "socket", why, depth);
  }
}
export function coast() {
  deepSockets();
  const S = COAST_SCAN;
  const info = { kind: "jungle" as string };
  const holes = new Map<string, Hole>();
  for (let z = S.z0; z < S.z1; z += S.step) {
    for (let x = S.x0; x < S.x1; x += S.step) {
      const d = edgeDist(x, z, info as never);
      if (d < -S.out || d > S.inland || (info.kind !== "coast" && info.kind !== "river")) continue;
      const wet = z < S.riverZ || seaAt(x, z);
      if (d > 0 && wet) wadeCheck(x, z);
      const t = terrainHeight(x, z);
      // the swamp's pools and shallows have their own water over them (world/swamp.ts): not a hole
      if (!wet && !waterAt(x, z) && t < SEA_Y - COAST_LIMIT.hole) holeCount(holes, x, z, t);
    }
  }
  for (const [, c] of holes) {
    if (c.n < COAST_LIMIT.holeMin) continue;
    const what = `hole: the ground dips ${r2(c.d)} u under the sea's level by the coast with no water over it`;
    add("coast", "visible", c.x, c.z, "coast", `${what} (${c.n * 0.25} m2)`, c.d);
  }
}
