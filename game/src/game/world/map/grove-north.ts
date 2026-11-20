// Banana Grove's placements: the Bomber Wreck, the Sleeper's Hollow, the Waterfall Pool, the north ridge and Raft
// Landing, and the grotto.
// world/map/grove.ts calls these in order (split from it, code-health D). The place calls draw from the map's seeded
// stream (grove-kit.ts rnd) in this order: keep it.
import { PIER_Y } from "./outline";
import { rnd, rr, H, put, group, breakable, ridge, fence } from "./grove-kit";

// The landing: a pier on piles over the river. Sections are 4 u; the deck rides PIER_Y above the water line, a ramp
// brings it down to the sand. The west arm broke off years ago: one section hangs on, its piles march on into the bay.
export const DOCK = { y: PIER_Y - 0.1 };

export function placeNorth() {
  // (two runs here, 73.7-76.4 and 83.6-86, doubled the compound's own north wall in the same place: coplanar stone,
  // removed G1.5-12)

  // ---------------------------------------------------------------- Bomber Wreck (EGG ep03) and the road from the camp
  put("bomber", -66, -44, 0.3, 1, undefined, "bomber");
  group(-66, -44, 0.3, [
    ["rubble_pile_rock", -7.6, 1.2],
    ["rubble_pile_rock", -8.4, -1.4, 1],
    ["barrel_rust", 3.4, 3.2],
    ["barrel_rust", 5.0, 4.6],
    ["crate_wood_b", 2.2, -3.4, 0.4],
    ["sack_pile", 5.6, -3.2, 0.3],
    ["stump", -4.4, 5.6],
    ["stump", -6.4, -4.0],
    ["log", 9.5, 5, 0.6],
    ["tarp", 9, -5.5, 0.4],
    ["bedroll_a", 9.2, -5.6, 1],
    ["campfire", 6.5, -8.5],
    ["log_bench_b", 4.6, -9.6, 0.4],
    ["rockl", -10, 6, 0, 1.3],
    ["lantern_post", 11.5, -2.4, 2],
  ]);
  put("bomber_debris_a", -56.4, -46.2, 0.8);
  put("bomber_debris_b", -59.6, -51.6, 2.1);
  put("bomber_debris_c", -70.6, -51.4, 0.4);
  put("bomber_debris_a", -70.4, -38.4, 3.6);
  put("bomber_debris_c", -52.6, -48.8, 1.4);
  put("bomber_debris_b", -47.6, -51.2, 0.3);
  group(-58, -40, 0, [
    ["rubble_pile_rock", 0, 0],
    ["stump", 2.4, 1.6],
    ["stump", -1.6, 2.6],
    ["log", 3.6, -1.6, 0.6],
    ["rockm", -3.2, -1.4],
    ["barrel_rust", 1.2, -2.8],
    ["sack", -2.4, -2.6],
    ["rubble_pile_rock", 4.6, 2.6, 1],
  ]); // what the bomber shed along its furrow
  group(-70, -6, 0, [
    ["tarp", 0, 0, 1.1],
    ["crate_wood_b", 0.4, 0.2, 0.3],
    ["barrel_wood", -2.6, 1.6],
    ["sack_pile", 2.4, -2, 0.4],
    ["bedroll_b", -0.6, -0.8, 1.2],
    ["lantern_post", 3.4, 2.4, 1],
    ["rockl", -4.5, -2.5, 0, 1.2],
  ]); // a smuggler stash on the way
  group(-64, -22, 0, [
    ["log", -3.6, 0.6, 0.2],
    ["log", 3.4, -0.4, -0.2],
    ["stump", -5.2, -1.8],
    ["rockl", 5.6, 2, 0, 1.3],
    ["rockm", -6, 2.4],
    ["signpost_a", 2.4, 2.6, 0.5],
  ]); // a log barricade
  ridge(
    [
      [-48, -30],
      [-40, -38],
      [-32, -42],
    ],
    1.8,
  );
  group(-36, -53, 0, [
    ["stump", -2, 1.4],
    ["stump", 1.4, 2.2],
    ["stump", 3, -1.2],
    ["stump", -3.4, -2.2],
    ["log", 0.4, -3.2, 0.3],
    ["log", -1, 3.8, 1.2],
    ["sack_pile", 4.6, 1.8, 0.4],
    ["crate_wood_b", -4.8, 0.4, 0.2],
    ["barrel_wood", 5.2, -2.6],
  ]); // the logging site
  // ---------------------------------------- The Sleeper's Hollow (giant tree, the audit notice, roots into the grotto)
  put("giant", -6, -66, 0, 1, undefined, "giant-tree");
  put("audit", -6, -63.1, 0, 1, undefined, "audit");
  put("portal_roots", -15, -68, 0.5, 1, undefined, "hollow-roots");
  for (const [x, z, s] of [
    [-17, -50, 1.5],
    [-20, -60, 1.3],
    [16, -48, 1.4],
    [20, -58, 1.5],
    [17, -68, 1.3],
    [10, -72, 1.2],
    [-8, -74, 1.4],
    [8, -45, 1.2],
    [-9, -45, 1.3],
  ])
    put(rnd() < 0.35 ? "boulders" : "rockl", x, z, rr(0, 6.28), s);
  for (const [x, z] of [
    [-13, -47],
    [13, -45],
    [22, -52],
    [21, -64],
    [14, -71],
    [-2, -74],
    [-21, -55],
    [-19, -64],
    [4, -48],
  ])
    put("tree", x + rr(-0.5, 0.5), z + rr(-0.5, 0.5), rr(0, 6.28), rr(1.0, 1.25));
  group(2, -58, 0, [
    ["bedroll_b", 0, 0.6, 0.3, 2.2],
    ["banana_stash", 3.4, 2.2, 0.5],
    ["barrel_wood", -4.6, 3.4],
    ["sack_pile", 4.2, -2.4, 1],
    ["stump", -3.4, -3.2],
    ["log", 6.5, 4.4, 0.4],
    ["rockm", -7, 0.4],
  ]);
  // ---------------------------------- Waterfall Pool (walk through the falls to the nook) and the road from the colony
  put("waterfall", 66, -72, 0, 1, undefined, "falls");
  put("pool", 66, -63.5, 0, 1, { r: 6.4 });
  ridge(
    [
      [74.5, -71.5],
      [84, -70],
      [96, -69],
    ],
    2.4,
  );
  ridge(
    [
      [57.5, -71.5],
      [52.5, -73],
    ],
    2.2,
  );
  group(66, -62, 0, [
    ["rockl", -8.5, 1.5, 0, 1.4],
    ["rockl", 8.8, 2.4, 0, 1.3],
    ["rockm", -7, 5.4],
    ["rockm", 6.6, 6],
    ["reeds", -6, -2],
    ["reeds", 6.4, -1.6],
    ["reeds", 4.6, 5.2],
    ["lily", -2.4, 1.6],
    ["lily", 2.6, -0.8],
    ["lily", 0.4, 3.6],
    ["log", -10.5, -3.5, 0.6],
    ["flowers", -9, 7],
    ["flowers", 9.5, 6.5],
    ["banana", 11, -2],
    ["bigleaf", -11, 3.5],
  ]);
  group(66, -81, 0, [
    ["lantern", -3.4, 1.2],
    ["barrel_wood", 4.2, -2.4],
    ["sack_pile", -4, -3, 0.4],
    ["bedroll_a", 3, 1.6, 0.4],
    ["rockm", 5, 2.4],
    ["crystal", -5, -1.2],
  ]);
  group(69, -36, 0, [
    ["pillar_c", -3, 0.6, 0.4],
    ["pillar_b", 3.2, -1.4],
    ["rubble_pile", 1, 2.4],
    ["ruin_wall_broken", -4.4, -3.2, 0.5],
    ["barrel_wood", 4.4, 2.6],
    ["stump", -5.4, 3.4],
  ]); // a fallen colonnade
  group(36, -61, 0, [
    ["mushroom", -2.4, 1.4, 0, 1.6],
    ["mushroom", 2.2, 2.4, 0, 1.4],
    ["mushroom", 0.4, -2.8, 0, 1.8],
    ["rockl", -4.4, -2, 0, 1.3],
    ["log", 3.8, -1.6, 0.6],
    ["stump", -3.4, 3.4],
    ["flowers", 4.6, 3.4],
  ]); // the mushroom ring
  // -------------------------------------------- the north ridge, the river checkpoint, Raft Landing (boathouse + dock)
  ridge(
    [
      [-60, -84],
      [-44, -82],
      [-28, -84],
      [-12, -82],
      [1, -84],
    ],
    2.2,
  );
  ridge(
    [
      [17.4, -84.6],
      [28, -82],
      [40, -84],
      [50, -86],
    ],
    2.2,
  ); // starts clear of the north hut (its first boulder stood in the hut corner)
  fence(2.4, -84.5, 6.4, -84.5);
  put("gate", 8, -84.5, 0, 1, { open: true });
  fence(9.6, -84.5, 15, -84.5);
  put("building:guard_hut", 13.5, -88.5, -H, 1, undefined, "hut-north");
  group(8, -86, 0, [
    ["signpost_raft", -3.6, 3.4, 0.2],
    ["barrel_wood", 2.6, 3.6],
    ["lantern_post", -2.8, -2.2, 2],
    ["sack_pile", -4.4, -3.6, 0.4],
    ["log_bench", 3.4, -5.6, 0.3],
    ["barrel_rust", -5.6, -2.2],
  ]);
  put("building:boathouse", -6.5, -110.5, Math.PI, 1, { open: true }, "boathouse");
  put("boardwalk_ramp", 17, -102.3, -H, 1, DOCK);
  put("dock_a", 17, -105.6, H, 1, DOCK);
  put("dock_b", 17, -109.6, H, 1, DOCK);
  put("dock_a", 17, -113.6, H, 1, DOCK);
  put("dock_broken", 13.55, -108, Math.PI, 1, DOCK);
  put("dock_piles", 9.2, -108.1, 0.1, 1, DOCK);
  put("dock_piles", 5.4, -108.5, -0.25, 1, DOCK);
  put("raft", 17, -118.1, 0, 1, { y: -0.34 }, "raft");
  group(17, -102, 0, [
    ["barrel_teal", 3.0, 0.3],
    ["barrel_teal", 3.8, -0.6],
    ["barrel_rust", 3.4, 1.3],
    ["sack_pile", -3.4, 0.5, 0.4],
    ["lantern_post", 2.4, -2.5, 1],
    ["crate_stack", -2.8, 3.6, 0.5],
    ["signpost_raft", -2.3, 1.9, 0.3],
    ["log_bench", 5.6, 2.4, 0.3],
    ["sandbags", 6.0, -0.8, 0.5],
  ]);
  // what the river leaves on the high-water line (the wrack line the ground shader paints runs through these)
  for (const [x, z, yaw] of [
    [5.6, -104.6, 0.4],
    [9.4, -105.0, 2.1],
    [12.6, -105.1, 1.2],
    [21.6, -103.9, 0.2],
    [25.2, -104.2, 2.6],
    [28.8, -104.6, 0.9],
    [33.5, -105.6, 1.7],
    [38.5, -107.3, 0.3],
  ])
    group(x, z, yaw, [
      ["driftwood", 0, 0, 0, rr(1.0, 1.4)],
      ["shells", 0.9, 0.3],
      ["pebbles", -0.8, 0.4],
      ["rocks", 0.3, -0.7, rr(0, 6), rr(0.8, 1.2)],
    ]);
  group(7.6, -103.4, 0, [
    ["rockm", 0, 0, 0.4, 1.1],
    ["beachgrass", 1.6, 1.2],
    ["rockl", -3.4, 0.9, 1, 1.1],
    ["beachgrass", -2.0, 2.2, 2],
  ]);
  group(26, -102, 0, [
    ["palmlean", 0, 0, 3.4],
    ["rockm", 2.4, 0.6],
    ["beachgrass", -1.6, 1.4],
    ["crate_wood_b", 3.6, -1.2, 0.4],
    ["barrel_wood", 4.5, -0.4],
  ]);
  group(-6.5, -104.5, 0, [
    ["barrel_wood", 5.6, 0.4],
    ["barrel_rust", 6.2, 1.4],
    ["driftwood", -7, -2, 1, 1.4],
    ["log_bench", 0, -1.6, 0.1],
    ["lantern_post", -5.2, -1.2, 1],
    ["sack_pile", -7, 2.4, 1.3],
    ["palmlean", 8.6, 1.2, 2],
  ]);
  group(36, -100, 0, [
    ["palm", 0, 0],
    ["rockl", 3.4, 2.4, 0, 1.3],
    ["driftwood", -2.6, -3.4, 0.3, 1.3],
    ["beachgrass", 2, -2],
    ["barrel_wood", -3.2, 1.6],
    ["shells", 0.6, 3.4],
  ]);
  group(-30, -103, 0, [
    ["palmlean", 0, 0, 1],
    ["driftwood", 3, -2, 1.2, 1.3],
    ["rockm", -3, 1.6],
    ["beachgrass", 2.4, 2.6],
    ["crate_wood_b", -1.6, -2.6, 0.5],
    ["barrel_wood", -2.8, -1.6],
  ]);
  group(-56, -98, 0, [
    ["rockl", 0, 0, 0, 1.4],
    ["rockl", 3.4, -2.6, 0, 1.2],
    ["palm", -3.6, 2.6],
    ["driftwood", 2.4, 3.4, 0.6],
    ["beachgrass", -2, -3],
  ]);
  group(-74, -74, 0, [
    ["log", 0, 0, 0.3],
    ["rockl", 3.6, 2.4, 0, 1.3],
    ["stump", -2.6, -2.4],
    ["fern", 2, -3],
    ["signpost_a", -3, 2.6, 0.4],
  ]); // the west path's marker
  // ------------------------------------ the grotto (underground): mouth, smugglers' hall, root chamber, the tunnel out
  put("portal_cave_dark", 141.5, 63, H, 1, undefined, "cove-cave-back");
  put("portal_roots", 150, -31.4, 0, 1, undefined, "hollow-roots-back");
  breakable("grotto-rubble", "rock", 184.6, 32.4, 180.6, 37.2, 10, true, "The Smuggler Tunnel: a new way home");
  // (G1.5 council fix round, track C: the halls' loose barrels, boxes and sacks grouped into working clusters, a supply
  // stack, a camp, a store, with soil, spills and the trodden ways between them painted under them in dress.ts)
  group(150, 62, 0, [
    ["crate_wood_b", 5.2, -3.6, 0.4],
    ["barrel_wood", 6.2, 2.4],
    ["lantern", 3.4, 3.6],
    ["stalagmite", -2.4, -5.2, 0, 1.2],
    ["mushroom", 1.6, 5.4],
    ["crystal", -4.4, 4.6],
    ["sack", 4.3, -2.7],
  ]);
  group(168, 26, 0, [
    ["tarp", -6.5, -4.5, 0.4],
    ["bedroll_a", -6.4, -4.8, 0.6],
    ["barrel_rust", 6.4, -5.6],
    ["barrel_wood", 7.4, -4.6],
    ["crate_green", 5.2, 5.4, 0.3],
    ["sack_pile", 5.0, -6.6, 0.4],
    ["campfire", -1.6, 1.4],
    ["log_bench_b", -3.6, 2.6, 1.2],
    ["lantern_post", 8.4, 1.4, 2],
    ["stalagmite", 2.4, -7.4, 0, 1.3],
    ["stalagmite", -10.5, -1.4],
    ["crystal", 9.6, 6.4],
    ["banana_stash", 0.6, -4.4, 0.4],
    ["caverock", -9.5, 6.5, 0, 1.2],
  ]);
  group(154, -24, 0, [
    ["roots", -4.4, -5.4],
    ["roots", 5.2, -4.6, 2],
    ["roots", 6.4, 3.2, 4],
    ["mushroom", -5.6, 3.4, 0, 1.4],
    ["mushroom", 2.4, 5.6],
    ["crystal", -6.4, -1.2],
    ["barrel_wood", -0.9, 6.6],
    ["sack_pile", -3, 5.6, 0.4],
    ["stalagmite", 7.6, -1.2],
  ]);
  group(192, 44, 0, [
    ["barrel_wood", -3.4, 2.4],
    ["lantern", 2.4, -2.6],
    ["crate_wood_b", -2.6, -2.8, 0.4],
    ["crystal", 3.6, 2.4],
  ]);
  for (const [x, z] of [
    [155.6, 50],
    [160.4, 40],
    [162.6, 8],
    [157.4, -6],
  ])
    group(x, z, rr(0, 6), [
      ["stalagmite", 1.7, 0.4, 0, rr(0.8, 1.2)],
      ["mushroom", -1.6, -0.6, 0, rr(0.9, 1.5)],
      ["crystal", -1.9, 1.2],
    ]);
}
