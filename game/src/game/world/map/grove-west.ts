// Banana Grove's placements: Palm Edge (the checkpoint), Lookout Bend and the Peel Gang Camp.
// world/map/grove.ts calls these in order (split from it, code-health D). The place calls draw from the map's seeded
// stream (grove-kit.ts rnd) in this order: keep it.
import { CAMP_RING, CAMP_GAPS } from "./level";
import { ring } from "./build";
import { P, RETIRED, WALLS_, H, put, group, ridge, fence } from "./grove-kit";

export function placeWest() {
  // ----------------------------------------------------------- Palm Edge: the checkpoint (first building, first guard)
  // the Palm Edge boulder rows: the level pass's dune ridge and the forest replace them (below)
  ridge(
    [
      [-103, 82],
      [-88, 80],
      [-70, 82],
      [-52, 80],
      [-36, 82],
      [-22, 80],
      [-11, 81],
    ],
    2.0,
    RETIRED,
  );
  ridge(
    [
      [12, 81],
      [22, 79],
      [30, 78],
    ],
    2.0,
    RETIRED,
  );
  fence(-9.6, 81, -2.4, 81);
  /* starts at the boulders' edge, not inside them */ put("gate", -0.8, 81, 0, 1, { open: true });
  fence(0.8, 81, 3.5, 81);
  put("building:guard_hut", 6.5, 78.5, -H, 1, { open: true }, "hut-south");
  group(0, 80, 0, [
    ["signpost_a", -3.4, 2.2, 0.3],
    ["barrel_wood", 3.2, 3.4],
    ["sack", 3.8, 2.6],
    ["lantern_post", -2.6, -1.6, 2],
    ["log_bench", -4.6, -3.4, 1.3],
    ["crate_wood", -5.6, 1.9, 0.2],
    ["rockm", -7.5, -2],
    ["barrel_rust", 9.6, -3.6],
    ["tarp", -7, -7, 0.2],
    ["bedroll_b", -7, -7.2, 0.4],
  ]);
  group(-14, 72, 0, [
    ["palm", 0, 0],
    ["palm", 3.5, 2.5, 1],
    ["log", 1.8, -2.2, 0.8],
    ["bush", -2, 1.6],
    ["fern", 4.5, -1],
  ]);
  group(14, 70, 0, [
    ["palm", 0, 0, 2],
    ["tree", -3.6, 2.4],
    ["rockl", 2.6, 2.4, 0, 1.2],
    ["stump", -1.6, -2.4],
    ["bigleaf", 3.6, -1.4],
  ]);
  // the fork: three ways on (rule 9: a decision, a sign, a wreck)
  group(0, 64, 0, [
    ["signpost_key", -2.8, -1.6, 0.6],
    ["signpost_raft", 2.6, -2.4, -0.4],
    ["lantern_post", 2.9, 1.9, 1],
    ["log_bench", -3.4, 2.4, 0.3],
    ["rockm", 4.5, 3.5],
  ]);
  group(-18, 66, 0.2, [
    ["crate_wood_b", 0, 0, 0.4],
    ["barrel_wood", 1.3, 0.5],
    ["barrel_wood", 1.9, -0.6],
    ["sack_pile", -2.3, 0.9, 1],
    ["log", -0.6, 2.2, 0.2],
    ["stump", 2.8, 1.9],
  ]); // a looted cart's load
  // (the overgrown middle road's logs gave way to the foreman's loading yard, G1.5: see the Old Plantation)

  // --------------------------------------------------------------- Lookout Bend (a bandit lookout over the west trail)
  group(-38, 60, 0, [
    ["campfire", 0, 0],
    ["log_bench", -2.2, 0.8, 1.2],
    ["log_bench_b", 1.4, 2.2, 0.2],
    ["tent_b", -3.5, -4.2, 0.4],
    ["barrel_wood", 3.4, -2.6],
    ["sack", 2.8, -3.4],
    ["signpost_key", 5.5, 3.5, -0.6],
    ["lantern_post", -5, 2.5, 2.4],
    ["rockl", 6, -4.5, 0, 1.3],
    ["bedroll_a", -1.4, -2.2, 0.4],
  ]);
  ridge(
    [
      [-44, 66],
      [-34, 70],
      [-24, 70],
    ],
    1.7,
    RETIRED,
  ); // the lookout tower's rise stands here now
  group(-50, 50, 0, [
    ["log", -2.2, 1.6, 0.9],
    ["rockl", 3.4, 2.6, 0, 1.4],
    ["rockl", -4, -2.6, 0, 1.2],
    ["stump", 1.2, -2.4],
    ["fern", 0, 3.4],
  ]); // the choke before the camp gate
  // -------------------------------------------- Peel Gang Camp (palisade compound; the key crate is up the watchtower)
  // the palisade follows the ground (level pass, map/level.ts CAMP_RING): a bowed west wall, a jogged south wall, the
  // breakable east stretch and a back gate toward Signal Rock; the north wall is the demo border and stays straight
  {
    const camp = ring("palisade", CAMP_RING, CAMP_GAPS);
    P.push(...camp.placed);
    WALLS_.push(...camp.walls);
  }
  put("watchtower", -73, 17, 0.25, 1, undefined, "watchtower");
  put("well", -52, 22, 0.3, 1, undefined, "camp-well");
  put("campfire", -62, 27, 0, 1, undefined, "campfire");
  group(-62, 27, 0, [
    ["log_bench", -2.3, 0.7, 1.25],
    ["log_bench_b", 1.3, 2.3, 0.15],
    ["log_bench_b", 1.9, -1.6, -0.9],
    ["lantern", -1.9, 1.9],
    ["bedroll_a", -3.6, -1.6, 0.6],
    ["satchel", -0.9, 3.6, 0.7],
  ]);
  group(-60, 22, 0, [
    ["stump", -2.4, 0.6],
    ["barrel_wood", 3.2, -1.4],
    ["barrel_teal", 4.1, -0.8],
    ["sack_pile", -4.4, -2.2, 0.6],
    ["log", 1.4, -3.4, 0.4],
    ["crate_wood_b", -5.6, 1.4, 0.3],
    ["lantern", 0.6, 1.6],
    ["bedroll_b", 4.6, 2.4, 1.2],
  ]); // the yard between the fire and the north gate
  put("tent_a", -71, 26, 0.5);
  put("tent_b", -66.5, 16.5, 0.35);
  put("tent_b", -55.5, 16, -0.3);
  group(-52, 34, -0.4, [
    ["tarp", 0, 0],
    ["bedroll_b", -0.3, -0.3, 0.4],
    ["crate_wood_b", 1.4, -1.0, 0.3],
    ["lantern_post", -3.2, 2.2, 0.4],
  ]);
  group(-56, 30, 0, [
    ["crate_green", 1.7, -0.8, -0.25],
    ["barrel_wood", 0.4, 1.6],
    ["barrel_rust", 1.4, 1.3],
    ["sack_pile", 2.8, 1.4, 0.4],
    ["ammo_box", -0.8, 1.6, 0.5],
    ["sack", 0.7, -1.7, 1],
  ]);
  group(-66, 35, 0, [
    ["lemon_stand", 0, 0, 0.3],
    ["barrel_teal", 2.2, 0.8],
    ["sack", -1.4, 0.9],
    ["banana_stash", -3, -0.6, 0.2],
  ]);
  group(-70, 21, 0, [
    ["banana_stash", 1.2, 2.4, 0.2],
    ["barrel_wood", -5.5, 1.4],
    ["sack_pile", -5, 6.5, 1.2],
    ["lantern_post", 4.6, -2.6, 2.2],
    ["barrel_rust", -6, -6.4],
  ]);
  group(-49, 15, 0, [
    ["barrel_wood", 0, 0],
    ["barrel_wood", 1, 0.8],
    ["sack_pile", -2.4, 0.6, 0.3],
    ["lantern_post", 0.8, 3.5, 3],
  ]);
  group(-64.4, 46.8, 0, [
    ["signpost_a", 3.2, 1.6, 0.3],
    ["barrel_wood", -3, 0.6],
    ["rockm", 4.5, 3],
    ["log", -4.8, 2.6, 0.5],
  ]);
  // G1 council fix round 1: the camp read as equipment spaced out on clean sand. It is lived in now: a sandbag post
  // covering the south gate with a decoy sentry behind it, the gang's washing strung by the stores, a lean-to bunk,
  // crates stacked where they were unloaded, a second decoy propped by the fire.
  group(-57.0, 38.0, 0.2, [
    ["sandbags", 0, 0],
    ["dummy_seated", 0.4, -1.3, -0.2],
    ["barrel_wood", 2.2, -1.1],
    ["ammo_box", -1.2, -1.0, 0.4],
  ]);
  put("sandbags", -63.9, 38.9, -0.12);
  put("washing_line", -57.2, 34.2, 0.25);
  put("lean_to", -67.6, 30.9, 0.35);
  group(-67.6, 30.9, 0.35, [
    ["lantern", 2.2, 2.4],
    ["sack", 0.5, 2.3, 0.4],
    ["barrel_teal", 2.6, -0.6],
  ]); // clear of the roof and its corner stakes
  put("crate_stack", -47.8, 32.6, 0.3);
  put("crate_stack", -74.2, 37.0, -0.25);
  put("dummy_seated", -62.7, 24.3, 0.1);
  group(-69.4, 20.4, 0, [
    ["sack_pile", 0, 0, 0.8],
    ["bedroll_a", 1.9, 0.9, 0.3],
    ["lantern", -1.4, 1.0],
  ]);
  // the shortcut track east of the breakable palisade
  group(-34, 26, 0.1, [
    ["barrel_wood", 0, 1.9],
    ["barrel_rust", 1, 2.6],
    ["crate_wood_b", -1.4, 2.4, 0.6],
    ["sack", 0.4, 3.4],
    ["stump", -2.6, -2.2],
    ["rockm", 3, -2.4],
  ]);
}
