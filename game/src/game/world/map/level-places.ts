// The level pass's named places, landmarks and routes (research/look/level/DEMO_LEVEL_DESIGN.md). Data only;
// tools/levelcheck.mjs reads them through dev/levelhooks.ts.
import type { Pt } from "./types";

/** tier 1: the principal destinations (the spacing gate); tier 2: the sites between them */
export type Poi = {
  id: string;
  name: string;
  tier: 1 | 2;
  x: number;
  z: number;
  does: string;
  /** the spawn's beach: gate 8's supply rule yields to "nothing worth having within 22 u of the start" (grid lint) */
  spawn?: true;
  /** supply types its sockets carry (gate 8: 3+ for a principal place) */ supplies: string[];
  /** enemy groups that contest it, or [] for a deliberate absence */ enemies: string[];
  identity: string;
};
export const POIS: Poi[] = [
  {
    id: "hatch",
    name: "Exile Beach",
    tier: 1,
    x: -8,
    z: 101,
    does: "entry and exit",
    spawn: true,
    supplies: ["food", "trash", "sack"],
    enemies: [],
    identity: "the hatch, its periscope and the SOS mast",
  },
  {
    id: "gull",
    name: "Gull Point Light",
    tier: 1,
    x: 29,
    z: 109,
    does: "the keeper's point: a view and a stash",
    supplies: ["parts", "sack", "food", "ammo"],
    enemies: ["coast"],
    identity: "the lighthouse on the rocky point",
  },
  {
    id: "ferry",
    name: "The Prison Ferry",
    tier: 1,
    x: 64,
    z: 101,
    does: "a wreck with a hold",
    supplies: ["food", "ammo", "medical", "jacket", "parts"],
    enemies: ["coast"],
    identity: "the 13 u hull and the billboard",
  },
  {
    id: "cove",
    name: "Smuggler's Cove",
    tier: 1,
    x: -82,
    z: 98,
    does: "smugglers' camp, cave and boat",
    supplies: ["food", "parts", "sack"],
    enemies: ["coast"],
    identity: "the anchored ship, the boat and its lantern",
  },
  {
    id: "lookout",
    name: "Lookout Bend",
    tier: 1,
    x: -40,
    z: 62,
    does: "a bandit lookout over three roads",
    supplies: ["food", "ammo", "lunchbox"],
    enemies: ["lookout"],
    identity: "the lookout tower on its rise",
  },
  {
    id: "signal",
    name: "Signal Rock",
    tier: 1,
    x: -88,
    z: 63.5,
    does: "the smugglers' beacon: a view and a stash",
    supplies: ["toolbox", "lunchbox", "sack"],
    enemies: [],
    identity: "the beacon tower on its rock",
  },
  {
    id: "camp",
    name: "Peel Gang Camp",
    tier: 1,
    x: -62,
    z: 27,
    does: "the gang's camp and the key crate",
    supplies: ["food", "ammo", "parts", "medical", "safe"],
    enemies: ["camp"],
    identity: "the watchtower and the smoke",
  },
  {
    id: "plantation",
    name: "Old Plantation",
    tier: 1,
    x: 2,
    z: 22,
    does: "farm, office and barn: the stores",
    supplies: ["food", "ammo", "parts", "medical", "safe", "weapon"],
    enemies: ["plantation"],
    identity: "the zip tower and the water tower",
  },
  {
    id: "mangrove",
    name: "Mangrove Boardwalk",
    tier: 1,
    x: 45,
    z: 58,
    does: "Keeper's Landing and the great mangrove",
    supplies: ["sack", "ammo", "food", "toolbox"],
    enemies: ["mangrove"],
    identity: "the great mangrove",
  },
  {
    id: "checkpoint",
    name: "Palm checkpoint",
    tier: 2,
    x: 4,
    z: 78,
    does: "the gate and the first guard",
    supplies: ["ammo", "parts", "medical", "weapon"],
    enemies: ["checkpoint"],
    identity: "the guard hut and gate",
  },
  {
    id: "yard",
    name: "Foreman's Yard",
    tier: 2,
    x: 1,
    z: 49,
    does: "the boss's ground",
    supplies: ["ammo", "toolbox"],
    enemies: ["boss"],
    identity: "the crate stacks and the cart ruts",
  },
  {
    id: "saucer",
    name: "Saucer Clearing",
    tier: 2,
    x: -30,
    z: 26,
    does: "the crash site",
    supplies: ["toolbox", "sack"],
    enemies: ["brush"],
    identity: "the saucer's smoke",
  },
  {
    id: "halfway",
    name: "Halfway Post",
    tier: 2,
    x: 38,
    z: 9,
    does: "the sentry post at the colony road",
    supplies: ["ammo"],
    enemies: [],
    identity: "the post's lantern and benches",
  },
  {
    id: "east-beach",
    name: "Wreckers' Shore",
    tier: 2,
    x: 80,
    z: 101,
    does: "the far side of the ferry",
    supplies: ["lunchbox", "ammo"],
    enemies: ["coast"],
    identity: "the wreckers' plank stack",
  },
];
/** landmarks: one silhouette per principal place, two approach points on different roads (gate 12). height is the
 *  silhouette's top above the ground; standIn names the code-built piece used until Fable's asset lands */
export type Landmark = {
  id: string;
  poi: string;
  x: number;
  z: number;
  height: number;
  approaches: Pt[];
  piece: string;
  note: string;
};
export const LANDMARKS_LEVEL: Landmark[] = [
  {
    id: "hatch-mast",
    poi: "hatch",
    x: -8.8,
    z: 106,
    height: 8,
    approaches: [
      [-21, 98.4],
      [3, 100.6],
    ],
    piece: "sos_mast",
    note: "the last exile's SOS mast",
  },
  {
    id: "gull-light",
    poi: "gull",
    x: 30.6,
    z: 114.2,
    height: 12,
    approaches: [
      [19, 100.2],
      [44, 98.8],
    ],
    piece: "lighthouse",
    note: "Gull Point Light",
  },
  {
    id: "ferry-hull",
    poi: "ferry",
    x: 64,
    z: 101,
    height: 3.7,
    approaches: [
      [46, 98.8],
      [80, 101.6],
    ],
    piece: "ferry",
    note: "13 u long: it reads from above by its length",
  },
  {
    id: "rum-ship",
    poi: "cove",
    x: -83,
    z: 119.2,
    height: 9,
    approaches: [
      [-88, 106.5],
      [-72, 113.5],
    ],
    piece: "ship",
    note: "the Rum Runners' ship at anchor (ai/ship-anchor.ts)",
  },
  {
    id: "lookout-tower",
    poi: "lookout",
    x: -42,
    z: 66.6,
    height: 9,
    approaches: [
      [-23, 68],
      [-52, 52],
    ],
    piece: "watchtower",
    note: "the camp's tower piece at 1.35 scale on a 2 u rise",
  },
  {
    id: "signal-beacon",
    poi: "signal",
    x: -89,
    z: 62.4,
    height: 12,
    approaches: [
      [-73, 64.8],
      [-82.6, 48],
    ],
    piece: "beacon_tower",
    note: "the smugglers' beacon on a 3 u rock",
  },
  {
    id: "camp-smoke",
    poi: "camp",
    x: -62,
    z: 27,
    height: 8,
    approaches: [
      [-60, 45],
      [-44, 27.6],
    ],
    piece: "smoke",
    note: "the gang's cookfire smoke",
  },
  {
    id: "water-tower",
    poi: "plantation",
    x: -15.8,
    z: 31.4,
    height: 11,
    approaches: [
      [-1, 44],
      [-27, 26],
    ],
    piece: "water_tower",
    note: "the vat's water tower",
  },
  {
    id: "zip-tower",
    poi: "plantation",
    x: 21,
    z: 8,
    height: 8.8,
    approaches: [
      [37.8, 13.4],
      [8, 17],
    ],
    piece: "zip_tower",
    note: "the zipline tower",
  },
  {
    id: "great-mangrove",
    poi: "mangrove",
    x: 71.6,
    z: 61.6,
    height: 13,
    approaches: [
      [56, 50],
      [66, 42],
    ],
    piece: "mangrove",
    note: "the great mangrove over the Keepers' root cellar",
  },
  {
    id: "saucer-smoke",
    poi: "saucer",
    x: -29,
    z: 24,
    height: 7,
    approaches: [
      [-31, 40],
      [-44, 27.6],
    ],
    piece: "smoke",
    note: "the saucer's smoke column",
  },
];
