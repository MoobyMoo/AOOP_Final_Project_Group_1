// Banana Grove's placements: Exile Beach and the hatch, the Prison Ferry, Smuggler's Cove and the coast's rocky points.
// world/map/grove.ts calls these in order (split from it, code-health D). The place calls draw from the map's seeded
// stream (grove-kit.ts rnd) in this order: keep it.
import { BOW_HATCH } from "./sites";
import { RETIRED, WALLS_, rnd, rr, H, put, group, breakable, ridge } from "./grove-kit";
import { HATCH } from "./grove-data";

/** [x, z, how many rocks, their scale] for each rocky point */
export const POINT_ROCKS: [number, number, number, number][] = [
  [-105.8, 122.8, 5, 0.9],
  [-112.6, 110.6, 3, 0.7],
  [-67.6, 120.8, 4, 0.8],
  [-47.8, 123.2, 5, 0.9],
  [-43.6, 122.4, 2, 0.7],
  [31.8, 121.4, 4, 0.9],
  [35.8, 120.4, 2, 0.7],
  [92.8, 116.6, 3, 0.8],
];

export function placeCoast() {
  // ================================================================ the places
  // ---------------------------------------------------------------- Exile Beach + the hatch
  put("hatch", HATCH.x, HATCH.z, 0, 1, undefined, "hatch");
  group(HATCH.x, HATCH.z, 0, [
    ["barrel_teal", 3.4, 2.2],
    ["sack", 3.9, 1.1, 0.6],
    ["driftwood", -4, 3, 0.4, 1.2],
    ["palmlean", -5.5, -3.5, 2.2],
    ["shells", 2.5, 4.5],
    ["beachgrass", -3.5, -1.5],
    ["beachgrass", 5.5, -2.5, 1],
    ["rockm", 6.5, 3.5, 0.3],
  ]);
  put("bottle", -34, 108.5, 0.4, 1, undefined, "bottle");
  // cargo the tide brought in, up the beach from the hatch (G1.5 council track C). Build assets only: nature pieces
  // draw
  // the dressing rng, and adding them would move the rule scatter everywhere after them
  group(-28, 108.4, 0.5, [
    ["crate_wood_b", 0, 0, 0.3],
    ["barrel_wood", 1.4, 0.6],
    ["sack", -1.1, 0.8, 0.4],
  ]);
  group(-34, 107, 0, [
    ["driftwood", 2.5, -0.5, 1.1, 1.3],
    ["shells", -2, 0.5],
    ["rockm", -3.5, -2, 0, 1.1],
    ["beachgrass", 1.5, -3],
  ]);
  // a beached rowboat's worth of flotsam at each end of the sand: the reason to walk the beach
  group(-40, 100, 0.3, [
    ["crate_wood_b", 2.2, 0.6, 0.5],
    ["barrel_wood", -1.6, 1.2],
    ["sack_pile", 0.4, -2.0, 0.2],
    ["driftwood", 3, 2.6, 2],
    ["palm", -3.5, -2.6],
    ["rockl", -5.2, 0.8, 1, 1.1],
    ["beachgrass", 4.5, -1.5],
  ]);
  group(34, 104, -0.2, [
    ["barrel_rust", 1.8, 0.4],
    ["barrel_teal", 2.6, 1.2],
    ["driftwood", -2.5, 1.5, 0.7, 1.4],
    ["log", -0.5, -2.4, 1.3],
    ["palmlean", 3.5, -3, 4],
    ["rockm", -4, -0.5],
    ["shells", 0.5, 2.8],
  ]);
  group(1, 95, 0.2, [
    ["driftwood", -2.4, 0.6, 0.4, 1.3],
    ["rockm", 2.6, 1.4],
    ["crate_wood_b", 3.4, -1.6, 0.5],
    ["barrel_rust", -3.6, -1.4],
    ["log", 0.4, -3.2, 1.1],
    ["rockl", -5.5, 2.5, 0, 1.1],
    ["sack", 2.2, -2.6],
  ]); // what the tide left by the hatch road
  group(-12, 97, 0, [
    ["rockm", -1.4, 1.2],
    ["driftwood", 1.6, -1.2, 2, 1.2],
    ["palm", -3.4, -2.4],
    ["rocks", 2.4, 2.2, 0, 1.3],
    ["barrel_wood", -4.6, 1.6],
  ]);
  put("zip_end", 20, 99, 0, 1, undefined, "zip-end");
  group(20, 99, 0, [
    ["barrel_wood", 3.2, 1.5],
    ["signpost_a", -2.6, 1.8, 0.4],
    ["rockm", 4.5, -1.5],
    ["beachgrass", -3.5, -1],
  ]);
  for (const [x, z] of [
    [-58, 104],
    [-22, 96],
    [10, 106],
    [46, 97],
    [78, 104],
    [-66, 108],
    [56, 108],
    [-14, 108],
    [86, 99],
  ])
    group(x, z, rr(0, 6), [
      [rnd() < 0.5 ? "palmlean" : "palm", 0, 0, rr(0, 6), rr(0.9, 1.2)],
      ["beachgrass", 1.6, 0.8],
      ["rockm", -1.8, 1.2, rr(0, 6), rr(0.8, 1.2)],
      ["driftwood", 0.5, -2.2, rr(0, 6)],
    ]);
  // --------------------------------------------------------- The Prison Ferry (enterable hull; the stern boards break)
  put("ferry", 64, 101, 0, 1, undefined, "ferry");
  breakable("hull-boards", "hull", 60, 98.5, 60, 103.5, 4, false, "The ferry's hold"); // broken stays broken for the raid
  WALLS_.push(BOW_HATCH); // shortcut S3: the planks between the bow and the rocks (map/sites.ts)
  group(64, 101, 0, [
    ["barrel_rust", 2.25, -0.9],
    ["sack_pile", 2.0, 5.2, 0.2],
    ["crate_wood_b", -1.6, -0.6, 0.3],
    /* off the bow deck and the drifts; the sacks sat under the hold's planks */ ["barrel_teal", -6.6, -3.4],
    ["barrel_teal", -7.4, 2.6],
    ["driftwood", -8.5, 0.5, 1.4, 1.5],
    ["rockl", 9.5, 2, 0, 1.4],
    ["rockl", 8.5, -4.5, 2, 1.2],
    ["rockm", -6, 5.6],
    ["log", -9, -3, 0.4],
    ["signpost_a", -7.6, -0.8, 1.2],
  ]);
  // ---------------------------------------------------------------- Smuggler's Cove (cave portal into the grotto)
  put("portal_cave", -97, 91, H, 1, undefined, "cove-cave");
  ridge(
    [
      [-66, 90],
      [-70, 96],
    ],
    1.8,
  );
  ridge(
    [
      [-71, 104],
      [-74, 109],
    ],
    1.8,
  ); // the cove's rock arms; the gap between them is the way in
  ridge(
    [
      [-92, 82],
      [-80, 84],
      [-70, 86],
    ],
    2.0,
    RETIRED,
  ); // the dune ridge replaces it (level pass, below)
  group(-82, 98, 0, [
    ["tarp", -3, -4.5, 0.3],
    ["bedroll_a", -3.2, -4.6, 0.6],
    ["barrel_wood", 3.6, -2.2],
    ["barrel_rust", 4.4, -1.4],
    ["crate_green", 5.2, -3.4, 0.4],
    ["sack_pile", 1.2, -6, 0.2],
    ["campfire", 1, -1.5],
    ["log_bench", 2.6, 0.4, 0.4],
    ["lantern_post", -5.8, -1.5, 1],
    ["driftwood", -1, 5, 0.6, 1.4],
    ["rockl", -8, 3.5, 0, 1.3],
    ["rockm", 7.5, 3.5],
    ["palmlean", -6.5, 7, 1],
    ["shells", 4, 6],
    ["banana_stash", -0.8, -5.2, 0.5],
  ]);
  // ---------------------------------------------------------------- the new coast's rocky points (organic coast pass)
  // Rocks in the water off the headland, the cove's east arm and the two rocky points of Exile Beach, so each point
  // reads as rock running out into the sea. All outside the walkable outline (their own rng stream: the rest of the
  // authored list keeps its rolls). Single rocks only: swimmers reach them, and the multi-rock boulders' mesh runs past
  // their collider (glitch "collider").
  {
    let cs = 7041;
    const cr = () => (cs = (cs * 16807) % 2147483647) / 2147483647;
    const crr = (a: number, b: number) => a + cr() * (b - a);
    for (const [x, z, n, a] of POINT_ROCKS) {
      for (let i = 0; i < n; i++) {
        const r = crr(0, 2.6);
        const t = crr(0, 6.28);
        cr(); // was the boulders-or-rock pick: drawn still, so every later rock keeps its roll
        const yaw = crr(0, 6.28);
        put("rockl", x + Math.cos(t) * r, z + Math.sin(t) * r * 0.7 + i * 0.5, yaw, a * crr(1.1, 1.6));
      }
    }
  }
}
