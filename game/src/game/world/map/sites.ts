// The level-design pass's places (research/look/level/DEMO_LEVEL_DESIGN.md §2-§3): the new sites, their landmarks and
// the dead ends' payoffs, as placement data. Each site is a centre and a list of pieces round it, like grove.ts's
// groups. Pure: grove.ts appends the result, so the authored list's rng stream keeps its rolls.
import type { Placed } from "../../contracts";
import type { Pt, Wall } from "./types";
import { toWorld } from "./types";
import { pinVariant } from "./colliders";
import { CREEK } from "./level";

/** [kind, dx, dz, yaw?, scale?, opts?] round a site's centre */
type Item = [string, number, number, number?, number?, Record<string, unknown>?];
type Site = { id: string; x: number; z: number; yaw?: number; items: Item[]; note: string };
const SITES: Site[] = [
  {
    id: "gull-point",
    x: 28,
    z: 109,
    note: "Gull Point Light: the keeper's lean-to, his drying line and the light",
    items: [
      ["lighthouse", 2.6, 5.2, 0],
      ["lean_to", -4.6, 0.6, 0.4],
      ["washing_line", -6.8, -2.6, 1.2],
      ["log_bench", -1.8, -2.8, 0.2],
      ["barrel_wood", -1.4, 3.6],
      ["barrel_teal", -0.6, 4.4],
      ["crate_wood_b", 4.8, 1.4, 0.4],
      ["lantern_post", 1.2, -6.4, 0.5],
      ["signpost_a", -1.6, -7.2, 0.3],
      ["rockl", 6.6, 4.4, 0, 1.3],
      ["rockl", -2.4, 7.4, 1, 1.2],
      ["rockm", 5.8, 7.6, 2],
      ["driftwood", -7.4, 3.2, 0.6, 1.3],
      ["beachgrass", 3.4, -2.6],
      ["shells", -3.6, 5.4],
    ],
  },
  {
    id: "signal-rock",
    x: -88,
    z: 63.4,
    note: "Signal Rock: the smugglers' beacon, their shelter and the flares",
    items: [
      // on the rock's flat top, clear of the paths that come in from the east and the south
      ["beacon_tower", -1, -1],
      ["tarp", -3.4, 2.6, 0.6],
      ["bedroll_b", -3.4, 2.4, 0.8],
      ["campfire", -1.2, 3.4],
      ["log_bench_b", 0.6, 5, 0.4],
      ["lantern_post", 1.6, -3.8, 2],
      ["rockl", -6.8, -4, 0, 1.4],
      ["rockl", -7.4, 1, 0, 1.2],
      ["fern", -2.6, 6],
    ],
  },
  {
    id: "saucer-clearing",
    x: -29,
    z: 26,
    note: "Saucer Clearing: the gang's tape round the crash and what they dragged off",
    items: [
      // the tape's posts sit on the ground, not in it
      ["prop_tape_strip", -6.4, 5.2, 0.3, 1, { lift: 0.34 }],
      ["prop_tape_strip", 3.4, -6.6, 1.9, 1, { lift: 0.34 }],
      ["stump", -7.2, -1.6],
      ["stump", 6, 2.2],
      ["log", 5.4, 6.6, 0.8],
      ["rubble_pile_rock", -5.2, -5.4, 0.5],
      ["barrel_rust", 4.2, 4.8],
      ["signpost_a", -7.6, 2.2, 1.1],
    ],
  },
  {
    id: "lookout-tower",
    x: -42,
    z: 66.6,
    note: "Lookout Bend's tower on its rise",
    items: [
      ["watchtower", 0, 0, 0.3, 1.35],
      ["sandbags", -3.4, -3, 0.4],
      ["rockl", -3.6, 2.6, 0, 1.2],
      ["fern", 3, 3],
    ],
  },
  { id: "water-tower", x: -15.8, z: 31.4, note: "the vat's water tower", items: [["water_tower", 0, 0, 0.2]] },
  {
    // beside the hatch on level sand, off the Coast Road and the spit track (1.2 u clear of the nearer edge: road
    // clearing drops a piece with a collider it can't push off a road, map/build.ts clearRoads), with Fable's SOS
    // stones (4.4 x 1.9, out to the mast's +z) 0.5 u clear of every solid neighbour over 0.16 u of slope. The old
    // spot laid the stones into a beach rock (wave-1 wiring, 2026-11-20). The rocks and shells sit behind the mast;
    // they stay in the list in this order because the dressing's seeded stream runs through every site piece
    // (dropping one reshuffled a bush 50 u away, levelcheck N1)
    id: "sos-mast",
    x: -8.8,
    z: 106,
    note: "the last exile's SOS mast by the hatch",
    items: [
      ["sos_mast", 0, 0, 0.5],
      ["rocks", -3, -0.4, 0, 1.2],
      ["shells", -1.6, -1],
    ],
  },
  {
    id: "great-mangrove",
    x: 71.6,
    z: 61.6,
    note: "the great mangrove over the Keepers' root cellar",
    items: [
      // the swamp's own mangrove at 2.6 scale: 13 u, its stilt roots ringing the cellar (colliders scale with it)
      ["mangrove", 0, 0, 0.8, 2.6],
      ["reeds", -3.6, 3.4],
      ["reeds", 3.8, -2.6],
      ["lily", -4.4, -1, 0, 1, { water: -0.16 }],
    ],
  },
  {
    id: "east-shore-marker",
    x: 81.8,
    z: 57.6,
    note: "a smugglers' blaze where the East Shore Track leaves the swamp",
    items: [
      ["signpost_a", 0, 0, 2.4],
      ["log", 1.2, 1.6, 0.6],
      ["rockm", -1.2, 1.4],
      ["barrel_wood", 1.4, -1.2],
    ],
  },
  {
    id: "wreckers-shore",
    x: 80,
    z: 101.4,
    note: "Wreckers' Shore: hull planks stacked to dry, a smugglers' drop",
    items: [
      ["crate_stack", 4.4, -2.6, 0.3],
      ["sack_pile", -3.4, -2.8, 0.4],
      ["barrel_rust", 5.6, 1.2],
      ["driftwood", -1.6, 4.6, 0.4, 1.4],
      ["lantern_post", -4.8, 1.6, 1.2],
      ["rockl", 8.6, 3.6, 0, 1.3],
      ["shells", 2.4, 5.2],
    ],
  },
  {
    id: "spit",
    x: -15,
    z: 113.6,
    note: "the spit: the tide left a sea chest",
    items: [
      ["driftwood", 1.8, 1.4, 0.6, 1.3],
      ["shells", -1.4, 2.2],
      ["beachgrass", -2.6, -1.6],
      ["rocks", 2.4, -1.6, 0, 1.3],
    ],
  },
  {
    id: "skiff-point",
    x: -46.6,
    z: 111.4,
    note: "Skiff Point: the skiff's broken planks on the rocks",
    items: [
      ["dock_broken", 1.6, 2.8, 2.6, 0.9, { y: 0.1 }],
      ["log", -2.4, 1.6, 1.2],
      ["barrel_wood", 2.8, -0.8],
      ["rockl", -3.6, 4, 0, 1.2],
      ["driftwood", 0.6, -2.6, 2.2, 1.2],
    ],
  },
  {
    id: "saltbeard-headland",
    x: -100.2,
    z: 109.6,
    note: "the headland: a bench facing the anchored ship",
    items: [
      ["log_bench_b", 1.6, 1.4, 2.6],
      ["lantern_post", -1.6, -1.4, 0.4],
      ["rockl", -3.2, 2.6, 0, 1.3],
      ["beachgrass", 2.8, -1.6],
    ],
  },
  {
    id: "spring",
    x: -70.6,
    z: 50.6,
    note: "the spring pool at the creek's source",
    items: [
      ["reeds", -2.6, -1.8],
      ["reeds", 2.8, -2.2],
      ["rockl", -3.4, -3.6, 0, 1.2],
      ["log", 3.6, 2.6, 0.6],
      ["fern", -4.6, 1.6],
    ],
  },
  {
    id: "hunters-blind",
    x: 40.4,
    z: 30.8,
    note: "a hunter's blind off the Keeper's Trail",
    items: [
      ["tarp", 0, 0, 2.1],
      ["log_bench_b", -1.6, 1.2, 0.3],
      ["stump", 1.8, -1.6],
      ["fern", 2.4, 1.6],
    ],
  },
  {
    id: "ford",
    x: CREEK.crossings[0].x,
    z: CREEK.crossings[0].z,
    note: "the ford's stepping stones",
    items: [
      ["rocks", -1.1, -0.8, 0.3, 1.3],
      ["rocks", 0.2, -0.2, 1.1, 1.2],
      ["rocks", 1.2, 0.6, 2.2, 1.3],
      ["rocks", -0.4, 1.2, 0.8, 1.1],
    ],
  },
  {
    id: "creek-bridge",
    x: CREEK.crossings[1].x,
    z: CREEK.crossings[1].z,
    note: "the plank bridge on the Coast Road",
    items: [
      ["bridge", 0, 0, 0],
      ["reeds", -2.8, -3.2],
      ["reeds", 2.6, 3.4],
    ],
  },
];
/** the bow hatch: hull planks the wreckers nailed between the ferry's bow and the rocks (shortcut S3; it resets every
 *  raid, the lead's call), and the ferry's own stern boards */
export const BOW_HATCH: Wall = {
  id: "bow-hatch",
  pts: [
    [70.3, 102.5],
    [72, 108.6],
  ],
  kind: "hull",
  breakable: { hp: 4, persist: false, reveals: "The bow hatch: the shore past the ferry" },
};

/** every site's pieces in world space */
export function sitePieces(): Placed[] {
  const out: Placed[] = [];
  for (const s of SITES) {
    for (const [k, dx, dz, yaw = 0, sc = 1, o] of s.items) {
      const [x, z]: Pt = toWorld({ x: s.x, z: s.z, yaw: s.yaw ?? 0 }, dx, dz);
      out.push(pinVariant({ k, x, z, yaw: (s.yaw ?? 0) + yaw, s: sc, o }));
    }
  }
  return out;
}
/** placed kinds the sites bring that were not in the kit before (code-built stand-ins until Fable's assets land) */
export const STAND_INS = ["lighthouse", "beacon_tower", "water_tower", "sos_mast"] as const;
