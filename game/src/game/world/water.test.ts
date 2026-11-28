// No water you can't see (npm run test:water; Moo's item 51, 2026-11-29: "this spot on the map has water effects for
// some reason": Banana Creek's water was never drawn, so you waded and splashed through grass). Every walkable cell
// that the game treats as water (the swim system wades or swims it, or a shot or a step splashes there) must lie
// under a drawn water surface: the sea, the creek's ribbon, the swamp's plane (over its zone's box), the waterfall
// pool's disc, or a mangrove pool (under the swamp's plane).
import type { BuildingDef } from "../contracts";
import manifest from "../../../public/models/build/manifest.json";
import { initGrid } from "./grid";
import { walkable } from "./grid-core";
import { seaAt, terrainHeight, waterAt, POOL_Y } from "./terrain-height";
import { WET, POOLS, inBB } from "./terrain-zones";
import { CREEK_WET_HALF, creekLevel, creekRibbon } from "./creekbed";
import { creekWaterMesh } from "./terrain";
import { inPoly, type Pt } from "./map/types";
import { inPool } from "./swamp";
import { inSlice } from "./forest";
import { waterAt as swimWater } from "../actors/swim";

let passed = 0;
function check(ok: boolean, what: string) {
  if (!ok) throw new Error(`FAIL ${what}`);
  passed++;
}
const prefabs = manifest.groups.prefab.assets;
initGrid((p) => JSON.parse(prefabs[p.k.slice(9) as keyof typeof prefabs].def) as BuildingDef);
terrainHeight(0, 0); // builds the height field, and with it the creek's levels

// the creek's drawn ribbon reaches as far as its water counts (terrain.ts creekWater draws CREEK_WET_HALF + 0.3)
const ribbon = creekRibbon();
check(!!ribbon && ribbon.pts.length > 10, "the creek has a line and levels to draw");
// the drawn ribbon as quads (pairs of left/right edge points along the line)
const mesh = creekWaterMesh();
check(!!mesh, "the creek's water is drawn");
check(mesh!.geometry.getAttribute("normal").getY(0) > 0.9, "the creek's water faces up (its lit side to the camera)");
const pos = mesh!.geometry.getAttribute("position");
const quads: Pt[][] = [];
for (let i = 0; i + 3 < pos.count; i += 2)
  quads.push([
    [pos.getX(i), pos.getZ(i)],
    [pos.getX(i + 1), pos.getZ(i + 1)],
    [pos.getX(i + 3), pos.getZ(i + 3)],
    [pos.getX(i + 2), pos.getZ(i + 2)],
  ]);
/** a creek cell counts as water only under the drawn ribbon */
const underCreek = (x: number, z: number) => creekLevel(x, z) !== null && quads.some((q) => inPoly(q, x, z));
const underSwamp = (x: number, z: number) => WET.some((w) => inBB(w.bb, x, z));
const underFallsPool = (x: number, z: number) =>
  POOLS.some((p) => Math.hypot(x - p.x, z - p.z) < Number(p.o?.r ?? 6) + 1.2 && terrainHeight(x, z) < POOL_Y);
const bare: string[] = [];
let wet = 0;
for (let z = -12; z < 124; z += 0.5)
  for (let x = -112; x < 106; x += 0.5) {
    if (!inSlice(x, z) || !walkable(x, z)) continue;
    const swim = swimWater(x, z).state;
    if (swim === "dry" && !waterAt(x, z)) continue;
    wet++;
    if (seaAt(x, z) || underCreek(x, z) || underSwamp(x, z) || inPool(x, z) || underFallsPool(x, z)) continue;
    bare.push(`${x},${z} (${swim})`);
  }
check(
  !bare.length,
  `every wet walkable cell lies under drawn water (${wet} wet cells): ${bare.slice(0, 12).join("; ")}`,
);
check(CREEK_WET_HALF > 1, "the creek's wet band is wider than a hairline");
console.log(`water: ${passed} checks passed; ${wet} wet walkable cells, all under drawn water`);
