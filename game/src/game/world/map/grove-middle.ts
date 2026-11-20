// Banana Grove's placements: the Old Plantation, the central ridge and the radio shack, the Mangrove Boardwalk and the
// Penal Colony.
// world/map/grove.ts calls these in order (split from it, code-health D). The place calls draw from the map's seeded
// stream (grove-kit.ts rnd) in this order: keep it.
import { RETIRED, rr, H, put, group, wall, enclosure, ridge, rows, boardwalk } from "./grove-kit";

export function placeMiddle() {
  // ------------------------- Old Plantation (farmhouse + barn, fields, tractor, the molasses vat, the zipline lookout)
  enclosure(
    "fence",
    -18,
    3,
    26,
    40,
    [
      { side: "s", at: -2, w: 3.2, gate: true },
      { side: "n", at: 0, w: 3.2, gate: true },
      { side: "w", at: 24, w: 3.2, gate: true },
      { side: "e", at: 12, w: 3.2, gate: true },
      { side: "s", at: 16, w: 4.5 },
      { side: "w", at: 9, w: 3.5 }, // broken stretches: fences are low cover, not locks
      // two more broken stretches (organic zone pass): the pens sag and gap
      { side: "e", at: 33, w: 2.6 },
      { side: "n", at: 15, w: 2.4 },
      // the south run faces the foreman's yard and the banana rows: it stays as it was
    ],
    "",
    { sides: "new", amp: 0.8, seed: 4402 },
  );
  put("building:farmhouse", -6.5, 11.5, 0, 1, undefined, "farmhouse");
  put("building:barn", 17.5, 24.5, -H, 1, { open: true }, "barn");
  put("tractor", 6, 31, 0.4, 1, undefined, "tractor");
  // the asset base sits 0.54 u under its origin: lifted so the staves stand on the ground
  put("vat", -9, 31, 0, 1, { lift: 0.4 }, "vat");
  put("zip_tower", 21, 8, 0, 1, undefined, "zip-tower");
  rows(-16, 22, -12, 27);
  rows(8, 34, 23, 38.5);
  rows(-16, 34.5, -4, 38.5, 2.4, 2.2);
  group(2, 22, 0, [
    ["barrel_wood", 3.5, -2.5],
    ["barrel_wood", 4.4, -1.8],
    ["sack_pile", 4.2, 0.4, 1.4],
    ["log_bench", -3, 3.5, 0.2],
    ["lantern_post", -3.2, -2.6, 1],
    ["crate_wood_b", 5.6, 3.2, 0.3],
    ["banana_stash", -4.5, 0.4, 1.2],
  ]);
  // The foreman's loading yard (G1.5 boss arena): the stretch of road between the fork and the plantation's south gate,
  // where Foreman Knucklebark checks every bunch that leaves. Cover in a loose ring 6-10 u out so a throw can be broken
  // (two crate stacks and the cart load are tall; the sandbags and logs are waist-high and shots pass), the road itself
  // kept clear (x -2..2), the yard open to the south so you can back out toward the fork and the west trail.
  group(1, 50, 0, [
    // the two sandbag runs are per-raid now (BOSS_PROPS): his charge bursts them
    ["crate_stack", -9, -3.4, 0.25],
    ["crate_stack", 8.6, 3.4, -0.3],
    ["barrel_rust", 10.2, -2.6],
    ["barrel_wood", 11.1, -1.7],
    ["crate_green", -10.6, 3.4, 0.4],
    ["barrel_teal", -11.9, 2.1],
    ["log", 4.2, 9.2, 1.35],
    ["stump", 6.6, 9.8],
    ["log_bench", 12.6, 6.4, -0.4],
    ["lantern_post", 12.4, 4.6, 2.2],
    ["sack_pile", -12.8, -2.4, 0.5],
    ["banana_stash", -4.6, -6.6, 0.1],
    ["banana_stash", 4.4, -7.4, -0.2],
    ["signpost_a", 2.8, 10.6, 0.2],
    ["rockm", -13.6, 8.4],
    ["bush", -14.4, 10.2],
    ["banana", 15.6, 0.6],
    ["banana", 14.8, -4.2],
    ["fern", -15.2, 4.6],
  ]);
  // a stack waiting to be loaded at the yard's east side, clear of the porch-to-barn path and the fighting lane (G1.5
  // council track C: the yard read as a bare square)
  group(9, 13.5, 0.2, [
    ["crate_stack", 0, 0, 0.3],
    ["crate_wood_b", 1.7, 0.9, 0.6],
    ["sack", -1.4, 0.9, 0.4],
  ]);
  group(6, 31, 0, [
    ["barrel_rust", 3, 1.6],
    ["sack", -2.6, 1.2],
    ["crate_wood", -2.8, -1.8, 0.5],
    ["log", 1, 3.6, 0.3],
  ]);
  group(-9, 31, 0, [
    ["barrel_wood", 3.2, -2.4],
    ["barrel_wood", 3.9, -1.5],
    ["barrel_rust", 3.6, 3.4],
  ]);
  group(21, 8, 0, [
    ["barrel_wood", -3, 1.5],
    ["sack_pile", -3.2, -1.6, 0.4],
    ["signpost_a", 2.6, 3, 0.2],
    ["crate_wood_b", 3, -2, 0.2],
  ]);
  group(-6.5, 18.5, 0, [
    ["log_bench", -2.4, 0.4],
    ["barrel_teal", 3.6, 0.2],
    ["lantern_post", 1.6, 1.8, 1],
    ["sack", -4.4, 0.6],
  ]);
  group(-22, 23, 0, [
    ["signpost_a", 0.6, -2.4, 1.2],
    ["banana_stash", 0.4, 2.2],
    ["barrel_wood", -1.2, 2.8],
  ]);
  group(38, 9, 0, [
    ["barrel_wood", -0.6, 2.4],
    ["barrel_rust", 0.4, 3.2],
    ["lantern_post", 1.6, -2.4, 0.4],
    ["log_bench", -2.4, -2.6, 0.2],
    ["rockl", 3.6, 3.4, 0, 1.3],
    ["rockl", -4.4, -4.2, 0, 1.2],
    ["sack", 1.4, 2.4],
  ]); // the halfway post on the colony road
  // --------------------------------------------------- the central ridge (north of the plantation) and the radio shack
  // the central ridge: an outcrop the terrain lifts behind (level pass, below), not a boulder row
  ridge(
    [
      [-44, -2],
      [-30, -3],
      [-16, -1],
      [-4, -2],
    ],
    2.1,
    RETIRED,
  );
  ridge(
    [
      [4, -2],
      [18, -1],
      [32, -3],
      [44, -6],
    ],
    2.1,
    RETIRED,
  );
  put("building:radio_shack", -27.5, -15.5, 0, 1, undefined, "radio");
  group(-27.5, -15.5, 0, [
    ["barrel_rust", 4.2, 0.6],
    ["barrel_rust", 4.4, -0.6],
    ["crate_wood_b", -4.4, 1.4, 0.3],
    ["lantern_post", 2.4, 3.6, 1],
    ["signpost_a", 5.5, 4, 0.6],
    ["sack_pile", -4.2, -1.4, 1.2],
    ["wall_palisade_post", -1.6, -3.4, 0, 1.5],
    ["rockl", -6.5, 3.5, 0, 1.2],
    ["log_bench_b", 0.4, 4.4, 0.1],
  ]);
  group(-2, -12, 0, [
    ["signpost_raft", 2.6, 0.6, -0.3],
    ["rockm", -3.2, 1.6],
    ["log", 3.6, -2.4, 0.9],
    ["stump", -3.4, -2.2],
  ]);
  put("bridge", 0, -28, H); // a plank bridge over the dry creek
  group(0, -28, 0, [
    ["rockl", -4.2, 0.6, 0, 1.3],
    ["rockl", 4.4, -0.4, 0, 1.2],
    ["rockm", -5.6, -2.4],
    ["rockm", 5.8, 2.2],
    ["reeds", -3, 2.6],
    ["reeds", 3.2, -2.8],
    ["log", 6.5, -3, 0.4],
  ]);
  group(1, -40, 0, [
    ["signpost_a", -2.8, 0.6, 2.6],
    ["rockl", 3.4, 1.4, 0, 1.3],
    ["stump", -3.6, -1.6],
    ["stump", 3, -2.6],
    ["log", -4.6, 2.6, 1],
  ]); // the warning before the hollow
  // ---------------------------------------- Mangrove Boardwalk (causeway over the swamp; wade off it at your own risk)
  boardwalk([
    [30, 58],
    [48, 54],
  ]);
  boardwalk([
    [48, 54],
    [56, 50],
  ]);
  boardwalk([
    [56, 50],
    [66, 42],
  ]);
  boardwalk([
    [66, 42],
    [68, 32],
  ]);
  boardwalk([
    [48, 54],
    [44, 64],
  ]);
  boardwalk([
    [44, 64],
    [46, 70],
  ]);
  put("boardwalk_ramp", 27.4, 58.6, 0.22, 1, { deck: true });
  put("boardwalk_ramp", 68, 29.4, H, 1, { deck: true });
  for (const [x, z, s] of [
    [38, 62, 1.1],
    [36, 50, 1],
    [44.6, 48.4, 1.2],
    [54, 58, 1.1],
    [60, 54, 1],
    [52, 44, 1.1],
    [62, 46, 0.9],
    [72, 46, 1.2],
    [62, 36, 1],
    [74, 36, 1.1],
    [40, 70, 1.2],
    [52, 68, 1],
    [50, 74, 1.1],
    [80, 56, 1.2],
    [70, 62, 1],
    [84, 44, 1.1],
    [34, 66, 1],
    [60, 68, 1.2],
    [88, 64, 1],
    [78, 70, 1.1],
    [66, 74, 1],
  ])
    // (44.6, 48.4 was 44, 48: its stilt feet closed a 4-cell nav pocket with the two scatter trees west of it)
    put("mangrove", x + rr(-0.6, 0.6), z + rr(-0.6, 0.6), rr(0, 6.28), s);
  group(48, 54, 0, [
    ["barrel_teal", 1.5, -2.0],
    ["sack", -1.6, -1.9],
    ["lantern_post", 2.2, 1.9, 2],
  ]);
  group(46, 70, 0, [
    ["barrel_wood", 1.3, 1.2],
    ["crate_wood_b", -1.4, 1.5, 0.3],
    ["lantern_post", 1.6, -1.4, 1],
  ]);
  group(66, 42, 0, [
    ["barrel_rust", 1.9, 1.4],
    ["sack_pile", -2.2, -1.2, 0.5],
  ]);
  group(68, 24, 0, [
    ["signpost_a", 2.6, 1.4, 0.2],
    ["rockm", -3, 0.6],
    ["log", 3.4, -2.6, 1.2],
    ["barrel_wood", -2.6, -2.4],
  ]);
  // ------------------------------------- Penal Colony (stone compound, the cellblock, the cracked wall, the vine door)
  enclosure("stone", 50, -22, 86, 14, [
    { side: "s", at: 68, w: 4.4, posts: "pillar_a" },
    { side: "w", at: 2, w: 4.4, posts: "pillar_b" },
    { side: "n", at: 71, w: 4.0, posts: "pillar_b" },
    { side: "n", at: 80, w: 5.2 }, // the vine door stands in the north wall
    { side: "e", at: 4, w: 5.0 }, // the east wall has fallen in: rubble you can climb round, and a view of the swamp
  ]);
  put("building:cellblock", 66.5, -7.5, 0, 1, { open: ["block_door", "cell2"] }, "cellblock");
  put("vine_door", 80, -22, 0, 1, undefined, "vine-door");
  put("vault", 81.2, -27.4, 0, 1, undefined, "vault");
  put("fusebox", 84.2, -21, -0.4, 1, undefined, "fusebox");
  for (let i = 0; i < 4; i++)
    for (let k = 0; k < 2; k++)
      put(`ruin_floor_${"abc"[(i + k) % 3]}`, 60 + i * 4.1, 2.4 + k * 4.1, (i + k) % 2 ? H : 0);
  group(68, 6, 0, [
    ["pillar_a", -9.6, -3.4],
    ["pillar_b", -3.2, -3.8],
    ["pillar_c", 3.4, -3.6, 0.2],
    ["pillar_a", 9.8, -3.2],
    ["pillar_b", -9.8, 5.4],
    ["pillar_a", 9.6, 5.2],
    ["rubble_pile", 5.6, 1.4, 0.6],
    ["barrel_wood", -6.0, 3.4],
    ["crate_wood_b", -5.2, 1.9, 0.3],
    ["ruin_wall_broken", -13, 4.6, H],
    ["rubble_pile", -11.5, -1.6],
    ["lantern_post", 2.6, 6.2, 1],
    ["barrel_rust", 12.6, 2.4],
    ["sack_pile", 13.2, -2.6, 1.2],
  ]);
  put("ruin_arch", 68, 14.2, 0);
  put("ruin_steps", 68, 16.2, Math.PI);
  group(86, 4, 0, [
    ["rubble_pile_rock", -0.6, -1.6],
    ["rubble_pile", 0.4, 1.4, 1],
    ["rubble_pile_rock", 1.2, -0.2, 2],
    ["rockl", 2.6, 3.6, 0, 1.2],
    ["pillar_c", -2.4, 2.6, 1.9],
  ]);
  group(53, -16, 0, [
    ["rubble_pile", -1.4, -2.6],
    ["barrel_wood", 0.6, -3.6],
    ["pillar_b", 0.4, 2.6],
  ]);
  group(72, -17, 0, [
    ["ruin_wall_broken", 2.4, 1.6, 0.3],
    ["crate_wood", -2.5, -2.8, 0.2],
    ["rubble_pile", 5, -2.6, 1],
    ["pillar_a", 9.5, 1.8],
    ["barrel_rust", 12.6, -2.2],
  ]);
  group(80, -22, 0, [
    ["rubble_pile", -4.2, 2.2],
    ["lantern_post", -3.4, 1.6, 1],
    ["pillar_b", 3.6, 3.2],
  ]);
  // the secret shrine: a walled court behind the cellblock. The only way in is through the cracked back wall of cell 1
  wall("stone", 56.5, -22, 56.5, -11.7);
  wall("stone", 66.5, -22, 66.5, -11.7);
  put("statue", 61.5, -18.6, 0, 1, undefined, "statue");
  put("ruin_floor_c", 61.5, -18.4, 0);
  group(61.5, -17, 0, [
    ["pillar_b", -3.6, -3.6],
    ["pillar_b", 3.6, -3.6],
    ["rubble_pile", -3.2, 3.6],
    ["lantern", -1.6, 0.4],
    ["lantern", 1.6, 0.4],
    ["banana_stash", 3.2, 3.4, 1],
    ["fern", -3.6, 0.6],
    ["bigleaf", 3.8, 0.2],
  ]);
  // the vault's own walls: the rock it is cut into (west side low so the camera sees in)
  ridge(
    [
      [75.6, -24.2],
      [75.2, -31.6],
    ],
    1.25,
  );
}
