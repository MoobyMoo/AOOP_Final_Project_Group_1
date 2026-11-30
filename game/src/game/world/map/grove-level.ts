// Banana Grove's placements: the level pass: outcrops, tree lines, the new sites and planks, the cleared roads, and the
// plugs in the demo border.
// world/map/grove.ts calls these in order (split from it, code-health D). The place calls draw from the map's seeded
// stream (grove-kit.ts rnd) in this order: keep it.
import type { Placed } from "../../contracts";
import { segDist, type Pt } from "./types";
import { pinVariant } from "./colliders";
import { plugGaps } from "./seal";
import { NODES, EDGES } from "./roads";
import { TREE_LINES } from "./level";
import { FOREST_BANDS, OUTCROPS } from "./level-forest";
import { outcrop, treeLine, planks, stream, clearRoads } from "./build";
import { sitePieces } from "./sites";
import { OVER } from "./outline";
import { NETWORK } from "./road-paint";
import { P } from "./grove-kit";
import { DEMO, WEST_SEAL } from "./grove-demo";

/** the foreman's yard: the boss worker's arena, its props stay exactly where they are */
const BOSS_YARD = (x: number, z: number) => x > -16 && x < 18 && z > 39 && z < 60;
/** lines whose gaps a monkey must not squeeze through (seal.ts plugs them with the demo border) */
const LEVEL_SEALS: Pt[][] = [
  ...OUTCROPS.filter((o) => o.seal).map((o) => o.pts),
  ...TREE_LINES.filter((t) => t.seal).map((t) => t.pts),
];
/** the demo's border, west to east, as one line that must be closed: the west seal, the camp's north wall (its gate is
 *  the barricade), the north-east seal, the central ridge with the rockslide in its gap, the ridge end to the colony,
 *  the colony's west and south walls (the rockfall and the fallen arch in their gates), the east seal. Ridges authored
 *  for looks had gaps a monkey fits through; seal.ts finds them and plugs them with more rock */
export const DEMO_BORDER: Pt[] = [
  [-103.5, 10.5],
  ...WEST_SEAL.slice(1, -1),
  [-78.6, 12.2],
  [-78, 12],
  [-46, 12],
  [-45, 5.5],
  [-44.2, -1.4],
  [-44, -2],
  [-30, -3],
  [-16, -1],
  [-4.6, -2.4],
  [-1.6, -3.4],
  [1.4, -3.0],
  [4.4, -2.2],
  [18, -1],
  [32, -3],
  [44, -6],
  [47.4, -7.4],
  [50, -8],
  [50, -0.6],
  [53, -0.6],
  [53, 4.4],
  [50, 4.4],
  [50, 14],
  [86, 14],
  [94, 15.4],
  [103.5, 14.4],
];

/** under one of the beach's palm groves (map/level-forest.ts): the dune line's rocks there are deep inside the
 *  forest now, sunk in its berm with nothing to show (level pass 3) */
function underGrove(x: number, z: number) {
  return FOREST_BANDS.some(
    (b) =>
      b.id.startsWith("beach-grove") &&
      b.pts.slice(1).some((q, i) => segDist(x, z, b.pts[i][0], b.pts[i][1], q[0], q[1]) < b.w / 2 + 1),
  );
}
export function placeLevelPass() {
  /** worn footpaths (ground decals, dress.ts): where feet go every day. Drawn darker and patchy on the dirt */
  // ================================================================ the level pass
  // (research/look/level/DEMO_LEVEL_DESIGN.md)
  // Outcrops and tree lines instead of boulder rows, the new sites and landmarks, the planks of the new boardwalk
  // spurs.
  // Their own rng stream: the authored list above keeps its rolls
  {
    const lr = stream(160451);
    for (const o of OUTCROPS)
      P.push(
        ...outcrop(o.pts, lr, o.id === "ferry-spur" ? 1.4 : 1.55, o.id.startsWith("dune")).filter(
          (q) => !underGrove(q.x, q.z),
        ),
      );
    for (const t of TREE_LINES) P.push(...treeLine(t.pts, lr));
    P.push(...sitePieces());
    for (const e of EDGES.filter((q) => q.id === "keeper-spur" || q.id === "rootwalk")) {
      P.push(...planks([NODES[e.a], ...e.via, NODES[e.b]], lr));
    }
    // the great mangrove stands where one of the swamp's ordinary mangroves did
    for (let i = P.length - 1; i >= 0; i--)
      if (P[i].k === "mangrove" && Math.hypot(P[i].x - 71.6, P[i].z - 61.6) < 4.5) P.splice(i, 1);
  }
  clearRoads(
    P,
    NETWORK.filter((r) => r.cls !== "board" && r.cls !== "trail"),
    BOSS_YARD,
  );
  P.forEach(pinVariant); // multi-rock and leaning nature pieces get a fixed variant (colliders.ts)
  const BORDER_PLUGS: Placed[] = DEMO
    ? (() => {
        let ps = 902011;
        return plugGaps(P, [DEMO_BORDER, ...LEVEL_SEALS], OVER, () => (ps = (ps * 16807) % 2147483647) / 2147483647);
      })()
    : [];
  P.push(...BORDER_PLUGS);
}
