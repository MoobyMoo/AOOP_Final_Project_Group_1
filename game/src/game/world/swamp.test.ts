// The mangrove pools (npm run test:swamp): the deep middles are swim water the player can enter and nothing else
// paths through, the wading band and the planks over and beside them stay walkable and shallow, the crocs lurk on
// the band, and the boardwalks still join everything a pool sits between.
import type { BuildingDef } from "../contracts";
import manifest from "../../../public/models/build/manifest.json";
import { SWAMP_POOLS, POOL_BED } from "./map/swamp-pools";
import { FAUNA_SPAWNS } from "./map/wildlife";
import { ROADS } from "./map/road-paint";
import { PLACED } from "./map/grove";
import { SHOAL_MAX, SWAMP_WATER, poolLand } from "./swamp";
import { SWIM } from "../actors/swim-data";
import { SWIM_DEPTH } from "./terrain";
import { waterDepth, waterSurface } from "./terrain-height";
import { initGrid, waterCell } from "./grid";
import { walkable } from "./grid-core";
import { path } from "./grid-path";
import { canBeAt, waterAt } from "../actors/swim";

let passed = 0;
function check(ok: boolean, what: string) {
  if (!ok) throw new Error(`FAIL ${what}`);
  passed++;
}
const prefabs = manifest.groups.prefab.assets;
initGrid((p) => JSON.parse(prefabs[p.k.slice(9) as keyof typeof prefabs].def) as BuildingDef);

check(SHOAL_MAX < SWIM_DEPTH - SWIM.swimHold, `the band (${SHOAL_MAX} u) is shallower than where swimming stops`);
check(POOL_BED.deep >= SWIM_DEPTH + 0.5, `the pools' middles (${POOL_BED.deep} u) are plainly swim-deep`);
const boards = ROADS.filter((r) => r.ground === "plank");
for (const p of SWAMP_POOLS) {
  // the deep middle (away from any plank): swim water. Sampled every 1 u over the pool
  const deep: number[][] = [];
  for (let x = p.x - p.r; x <= p.x + p.r; x++)
    // a grid cell (1 u) clear of the edge
    for (let z = p.z - p.r; z <= p.z + p.r; z++) if (poolLand(x, z) < -1) deep.push([x, z]);
  console.log(`${p.id}: ${deep.length} m² of swim water`);
  check(deep.length >= 6, `${p.id} has open swim water`);
  for (const [x, z] of deep) {
    const w = waterAt(x, z);
    check(w.state === "swim", `${p.id} (${x.toFixed(1)}, ${z.toFixed(1)}): ${w.depth.toFixed(2)} u deep swims`);
    check(!walkable(x, z), `${p.id} (${x}, ${z}): the deep middle is not ground the AI walks`);
    const tree = PLACED.some((q) => q.k === "mangrove" && Math.hypot(q.x - x, q.z - z) < 2.4);
    if (tree) continue; // a mangrove standing in the pool: its roots block like any trunk
    check(waterCell(x, z), `${p.id} (${x}, ${z}): the deep middle is a water cell`);
    check(canBeAt(x, z, false), `${p.id}: the player can be in it`);
    check(!canBeAt(x, z, true), `${p.id}: the bot never swims it`);
    check(waterSurface(x, z) === SWAMP_WATER, `${p.id}: a swimmer floats on the pool's surface, not the sea's`);
  }
  // the wading band just inside the rim: walkable, shallower than swimming
  let band = 0;
  for (let a = 0; a < 16; a++) {
    const q = p.r - POOL_BED.wade * 0.5;
    const x = p.x + Math.cos((a * Math.PI) / 8) * q;
    const z = p.z + Math.sin((a * Math.PI) / 8) * q;
    if (!walkable(x, z)) continue; // the forest's wobble takes a bite out of some rims
    band++;
    // (the height field is bilinear on a 1 u lattice: next to the water's shelving edge a band point reads a little
    // deeper than SHOAL_MAX, still under where a swimmer stops swimming)
    const release = SWIM_DEPTH - SWIM.swimHold;
    check(waterDepth(x, z) < release, `${p.id}: the band at (${x.toFixed(1)}, ${z.toFixed(1)}) wades`);
  }
  check(band >= 6, `${p.id}: a wading band you can walk round (${band}/16 points)`);
}
// every plank over or beside a pool: walkable and never swim-deep
for (const r of boards)
  for (let i = 0; i < r.pts.length - 1; i++)
    for (let t = 0; t <= 1; t += 0.1) {
      const x = r.pts[i][0] + (r.pts[i + 1][0] - r.pts[i][0]) * t;
      const z = r.pts[i][1] + (r.pts[i + 1][1] - r.pts[i][1]) * t;
      if (!SWAMP_POOLS.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + 1)) continue;
      check(walkable(x, z) && waterDepth(x, z) < SWIM_DEPTH, `${r.id} at (${x.toFixed(1)}, ${z.toFixed(1)}) is dry`);
    }
// the crocs lurk on the band (ai/fauna.ts spawns them on walkable ground within 3.5 u of a point)
const crocs = FAUNA_SPAWNS.find((f) => f.id === "croc")!;
for (const [x, z] of crocs.points) {
  check(walkable(x, z), `croc point (${x}, ${z}) is on walkable ground`);
  check(
    SWAMP_POOLS.some((p) => Math.hypot(x - p.x, z - p.z) < p.r),
    `croc point (${x}, ${z}) is in a pool's water`,
  );
}
// the boardwalks still join the swamp round the pools (the bot and the AI take them)
const hub = boards[0].pts[0];
const swampBoards = boards.filter((r) =>
  r.pts.some(([x, z]) => SWAMP_POOLS.some((p) => Math.hypot(x - p.x, z - p.z) < 25)),
);
for (const r of swampBoards) {
  const end = r.pts[r.pts.length - 1];
  check(
    path(hub[0], hub[1], end[0], end[1]).length > 0,
    `${r.id}'s end is reachable on foot from the boardwalk's start`,
  );
}
console.log(`swamp: ${passed} checks passed`);
