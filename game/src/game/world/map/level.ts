// The demo's level-design ledger (research/look/level/DEMO_LEVEL_DESIGN.md). Data only: grove.ts places what is
// described here, tools/levelcheck.mjs proves the 14 gates of LEVEL_DESIGN_FINDINGS §5 against it in the real build.
// x = east, z = south. Walk 4.6 u/s (combat/weapons.ts).
import type { Pt } from "./types";

/** gate thresholds (LEVEL_DESIGN_FINDINGS §2-§5; the lead's review 2026-11-16 for minPrincipalS) */
export const LEVEL_GATES = {
  walk: 4.6,
  /** Duckov's 10 m neighbour threshold at RunSpeed 6, at our walk speed (§4): 10 / 6 * 4.6 */
  isolatedU: 7.67,
  isolatedShare: [0.2, 0.3] as const,
  /** principal places: median nearest-neighbour 8-16 s (§5 gate 4); none closer than 6 s (lead) */
  spacingS: [8, 16] as const,
  minPrincipalS: 6,
  /** sockets within isolatedU of a road, per 100 u of road (§5 gate 6) */
  breadcrumbsPer100: [4, 8] as const,
  /** a road metre is "in combat" within this of a live enemy (§3's candidate envelope) */
  envelopeU: 15,
  quietS: 5,
  seeds: 20,
  /** the spawn and exit padding a quiet stretch may not use (deployment SAFE_RADIUS) */
  padU: 12,
  /** no road run longer than this within straightDeg of one heading */
  straightU: 15,
  straightDeg: 6,
  /** a dead-end leaf further than this round trip needs a reviewed payoff (§5 gate 14) */
  leafReviewU: 60,
  /** Ground Zero's movement space, measured by tools/navmetrics.py on its nav cache (research/duckov-re/
   *  FOREST_FINDINGS.md "Targets for Bananaville"); levelcheck runs the same script on our grid */
  walkableShare: [0.55, 0.65] as const,
  bigMassShare: [0.75, 0.9] as const,
  roadWidthM: [12, 20] as const,
  /** trails: Ground Zero's interquartile range wall to wall (coarse cells_thickness 2.5-6.5 m agent-centre + 0.6) */
  trailWidthM: [3.1, 7.1] as const,
  pathRatioMedian: [1.4, 1.7] as const,
  pathRatioP90: 3.5,
  /** a landmark must come into the gameplay camera's view this far out on both of its approaches (the frame is about
   *  30 u wide and 12 u deep ahead of the hero: render/stage.ts pitch 55, FOV 24, 40 u back) */
  landmarkSeenU: 8,
};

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
    x: -12.6,
    z: 104.4,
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

/** every leaf of the road graph and what it pays (gate 14): a payoff socket or placed id, or a transition/exit */
export const DEAD_ENDS: { node: string; kind: "payoff" | "transition" | "exit"; pays: string }[] = [
  { node: "spit", kind: "payoff", pays: "spit-chest" },
  { node: "skiff", kind: "payoff", pays: "skiff-tools" },
  { node: "headland", kind: "payoff", pays: "cache:saltbeard" },
  { node: "gull", kind: "payoff", pays: "light-locker" },
  { node: "spring", kind: "payoff", pays: "spring-lunch" },
  { node: "signal", kind: "payoff", pays: "signal-tools" },
  { node: "east-beach", kind: "payoff", pays: "east-drop" },
  { node: "cellar", kind: "payoff", pays: "story:root-cellar" },
  { node: "jetty-end", kind: "payoff", pays: "jetty-sack" },
  { node: "yard-west", kind: "payoff", pays: "yard-tin" },
  { node: "breach", kind: "transition", pays: "the palisade's weak stretch: shortcut S1 into the camp" },
  { node: "fence-gap", kind: "transition", pays: "the plantation's broken east fence (a way in)" },
  { node: "cove-boat", kind: "exit", pays: "coveBoat" },
  { node: "board-end", kind: "transition", pays: "route lock: colony-boardwalk" },
  { node: "rockslide", kind: "transition", pays: "route lock: north-road" },
  { node: "colony-lock", kind: "transition", pays: "route lock: colony-road" },
];

/** high-value rewards and what they cost (gate 10): guarded, locked, hidden, exposed, noise or a detour */
export const HIGH_VALUE: { id: string; cost: string }[] = [
  { id: "boss-safe", cost: "guarded: 3-4 gang inside the palisade, in the camp's far corner" },
  { id: "office-safe", cost: "guarded: the plantation hands and brute, 8 u from the foreman's ground" },
  { id: "hut-rack", cost: "guarded and exposed: the checkpoint sentry, behind the hut in the gate's sight" },
  { id: "barn-shelf", cost: "guarded: the brute's patrol, and search time in the barn" },
  { id: "mouth-weapon", cost: "detour: underground, past the grotto's smugglers" },
  { id: "hall-safe", cost: "guarded and a detour: the smugglers' hall underground" },
  { id: "key", cost: "guarded and exposed: up the camp tower, in view of the whole yard" },
  { id: "light-locker", cost: "exposed: the open point, in the coast patrol's sight line" },
  { id: "ferry-galley", cost: "noise: the stern boards take four hits" },
  { id: "ferry-locker", cost: "noise: the stern boards take four hits" },
  { id: "story:root-cellar", cost: "locked: the Keepers' job, then the Rootwalk or a swamp wade" },
  { id: "cache:saltbeard", cost: "hidden: the cove's IOU reveals it; a dead end on the headland" },
  { id: "alien-pod", cost: "detour: 15 u off the Saucer Path, past the gang's tape" },
];

/** the deliberate off-route discoveries (gate 7: 3-8% of the sockets, one in each sector) */
export const DISCOVERIES = ["spit-chest", "skiff-tools", "spring-lunch", "blind-kit"];
/** sockets that measure isolated at isolatedU, and why each stands alone (gates 5 and 7) */
export const ISOLATED_WHY: Record<string, string> = {
  "spit-chest": "the spit's payoff: a sea chest the tide dropped",
  "skiff-tools": "the point's payoff: the stranded skiff's toolbox",
  "spring-lunch": "the spring: a smuggler's lunch by the pool, off the paths",
  "post-tin": "the Halfway Post's sentry tin, at the trail junction",
  "blind-kit": "a hunter's blind halfway down the quiet Keeper's Trail",
  "ford-sack": "dropped at the ford by a smuggler in a hurry: a breadcrumb into the west",
  "camp-gatepost": "the south gate's post: the camp's first container, at its door",
  "camp-junk": "the camp midden, by the east wall",
  "yard-tin": "the foreman's yard: guarded by the boss",
  "yard-tools": "the foreman's bench: guarded by the boss",
  "zip-tower": "the zipline tower's foot",
  "field-sack": "a harvest sack out in the banana rows",
  "jetty-sack": "the jetty's end: landed supplies",
  "swamp-food": "a basket on the boardwalk",
  "hub-tools": "the boardwalk hub's bench",
  "east-tin": "Wreckers' Shore: the wreckers' tin",
  "east-drop": "Wreckers' Shore: the smugglers' drop",
  "keeper-larder": "Gull Point: the keeper's larder",
  "light-locker": "Gull Point: the locker at the lighthouse door",
  "palm-harvest": "a palm harvest under the trees on the Boardwalk Road",
  "beach-picnic": "the beach picnic by the flotsam",
  "beach-junk": "the flotsam pile",
  "crash-tools": "the gang's salvage kit at the saucer",
  "tape-sack": "what the gang carried off from the saucer",
};

/** the routes a player takes (gate 13's beat charts), as node sequences; "*" crosses a compound (the camp's yard) */
export const ROUTES: Record<string, string[]> = {
  "beach-loop": ["hatch", "zip-landing", "gull-fork", "ferry-stern", "gull-fork", "zip-landing", "hatch"],
  "direct-boss": [
    "hatch",
    "dune-j",
    "checkpoint",
    "fork",
    "s-gate",
    "farmyard",
    "e-gate",
    "halfway",
    "keeper-j",
    "hub",
    "ramp",
    "fork",
    "checkpoint",
    "dune-j",
    "hatch",
  ],
  "west-bypass": [
    "hatch",
    "dune-j",
    "checkpoint",
    "fork",
    "saucer-fork",
    "saucer",
    "w-gate",
    "farmyard",
    "e-gate",
    "halfway",
    "keeper-j",
    "hub",
    "ramp",
    "fork",
    "checkpoint",
    "dune-j",
    "hatch",
  ],
  "camp-raid": [
    "fork",
    "saucer-fork",
    "lookout",
    "signal-fork",
    "camp-gate",
    "*back-gate",
    "signal",
    "ford",
    "gap",
    "cove",
    "cove-mouth",
    "creek-bridge",
    "skiff-fork",
    "picnic",
    "spit-fork",
    "hatch",
  ],
  "cove-spawn": [
    "cove",
    "gap",
    "ford",
    "signal-fork",
    "lookout",
    "saucer-fork",
    "fork",
    "checkpoint",
    "dune-j",
    "hatch",
  ],
  "east-shortcut": [
    "fork",
    "ramp",
    "hub",
    "rootwalk",
    "cellar",
    "east-shore",
    "east-beach",
    "bow-hatch",
    "ferry-stern",
    "gull-fork",
    "zip-landing",
    "hatch",
  ],
};

// ---------------------------------------------------------------- the organic separators (§6)
/** Banana Creek: a wadeable stream from the spring pool through the gorge in the dune ridge to the sea. w = water width
 * */
export const CREEK = {
  pts: [
    [-71, 50.5],
    [-72, 58],
    [-71.2, 66],
    [-67.6, 73],
    [-63, 79.6],
    [-60.4, 84.2],
    [-58.6, 91],
    [-57.4, 99.4],
    [-56.4, 106],
    [-55.6, 113.2],
  ] as Pt[],
  w: 2.6,
  /** the banks' slope run (u) each side of the water */
  bank: 1.4,
  /** water over the bed at the centre: under the swim depth (0.66) and over the wading depth (0.14) */
  depth: 0.42,
  /** the water sits this far under the banks' natural ground */
  sink: 0.16,
  /** dry crossings: the ford's stones and the plank bridge (the bed rises to the surface over this radius) */
  crossings: [
    { id: "ford", x: -71.6, z: 64.6, r: 2.2, kind: "ford" },
    { id: "creek-bridge", x: -57.5, z: 99.4, r: 2.4, kind: "bridge" },
  ],
};
/** rock outcrops: rocks in clumps along a line, deeper on its closed (left) side. The dune lines are the forest's
 *  seaward edge (the forest seals them); seal: plug the line's gaps (seal.ts); rise: a terrain band behind it */
export const OUTCROPS: { id: string; pts: Pt[]; rise: number; seal: boolean }[] = [
  {
    id: "dune-w",
    pts: [
      [-109, 82.4],
      [-103, 82],
      [-96, 81],
      [-88, 80.6],
      [-80, 81.6],
      [-72, 82.6],
      [-68.6, 83],
    ],
    rise: 0,
    seal: false,
  },
  {
    id: "dune-c",
    pts: [
      [-55.6, 84],
      [-50, 81.6],
      [-44, 80.8],
      [-36, 82.4],
      [-28, 81.2],
      [-20, 80.4],
      [-12, 81],
      [-9.8, 81],
    ],
    rise: 0,
    seal: false,
  },
  {
    id: "dune-e",
    pts: [
      [9.4, 80.4],
      [12, 80.8],
      [16, 80.2],
      [21, 79.4],
      [26, 78.8],
      [30, 78.6],
    ],
    rise: 0,
    seal: false,
  },
  {
    id: "ferry-spur",
    pts: [
      [72, 108.6],
      [72.8, 112],
      [73.6, 115],
    ],
    rise: 0,
    seal: true,
  },
  // the central ridge (the demo border): its plugs come from grove.ts DEMO_BORDER, its band from BORDER_BANDS
  {
    id: "central-w",
    pts: [
      [-44.2, -1.6],
      [-30, -2.6],
      [-16, -0.6],
      [-5, -2],
    ],
    rise: 2.4,
    seal: false,
  },
  {
    id: "central-e",
    pts: [
      [5, -1.8],
      [18, -0.6],
      [32, -2.6],
      [44, -5.6],
    ],
    rise: 2.4,
    seal: false,
  },
];
/** narrow forest bands (part of the forest raster: they join the masses, get the same dressing and seal by
 *  construction): the foreman's yard opens only on the Yard Road and the hunter's trail; the Lookout Road's camp leg
 *  and the Saucer Path stay apart; the cove's jungle wall; Lookout Bend and the creek gorge */
export const FOREST_BANDS: { id: string; pts: Pt[]; w: number }[] = [
  {
    id: "yard-south-w",
    pts: [
      [-24, 64.6],
      [-20, 62.6],
      [-15.5, 61.2],
      [-12, 61.6],
      [-8.6, 60.8],
      [-5, 60.2],
    ],
    w: 3.6,
  },
  {
    id: "yard-south-e",
    pts: [
      [5.4, 60.2],
      [8.4, 61],
      [12.4, 61.4],
      [16.4, 60.6],
      [18.4, 57],
      [18.8, 52],
      [18.4, 47],
      [17.8, 42.4],
    ],
    w: 3.6,
  },
  {
    id: "saucer-west",
    pts: [
      [-39.6, 52],
      [-39.2, 46],
      [-38.6, 41],
      [-38.4, 36],
    ],
    w: 3.6,
  },
  {
    id: "cove-jungle",
    pts: [
      [-95, 79.6],
      [-90, 78.4],
      [-86, 78],
      [-82, 77.4],
    ],
    w: 4,
  },
  {
    id: "lookout-gorge",
    pts: [
      [-52, 67],
      [-55, 69.4],
      [-58, 72],
      [-60.4, 75.4],
    ],
    w: 4,
  },
  // the shore's edge: the dune lines and the beach-to-swamp line join the forest, so their rocks and trees are part of
  // one mass (never loose clutter) and the funnel holds by construction. The shore polygon (world/forest.ts) follows
  // them
  {
    id: "dune-w",
    pts: [
      [-109, 82.4],
      [-103, 82],
      [-96, 81],
      [-88, 80.6],
      [-80, 81.6],
      [-72, 82.6],
      [-68.6, 83],
    ],
    w: 3,
  },
  {
    id: "dune-c",
    pts: [
      [-55.6, 84],
      [-50, 81.6],
      [-44, 80.8],
      [-36, 82.4],
      [-28, 81.2],
      [-20, 80.4],
      [-12, 81],
      [-9.8, 81],
    ],
    w: 3,
  },
  {
    id: "dune-e",
    pts: [
      [9.4, 80.4],
      [12, 80.8],
      [16, 80.2],
      [21, 79.4],
      [26, 78.8],
      [30, 78.6],
    ],
    w: 3,
  },
  {
    id: "beach-mangrove",
    pts: [
      [30, 78.6],
      [34, 80.8],
      [38, 82.6],
      [42, 84.2],
      [46, 86],
      [49.5, 88],
      [52.5, 90.6],
      [55.4, 93.4],
      [58.2, 96.6],
      [59.6, 97.8],
    ],
    w: 3,
  },
];
/** tree lines: trunks and solid undergrowth placed by grove.ts (shots stop, you walk round) */
export const TREE_LINES: { id: string; pts: Pt[]; seal: boolean }[] = [];
/** rock mounds the terrain lifts (walkable slopes) */
/** flat: the share of the radius that stays a level top (props stand there), the rise is the ring outside it */
export const MOUNDS: { id: string; x: number; z: number; r: number; h: number; flat: number }[] = [
  { id: "signal-rock", x: -88, z: 63.4, r: 12, h: 1.8, flat: 0.55 },
  { id: "lookout-rise", x: -42, z: 66.6, r: 6.4, h: 1.6, flat: 0.6 },
];
/** the camp's palisade, an organic ring along the north wall (the demo border: it stays straight) then round */
export const CAMP_RING: Pt[] = [
  [-78, 12],
  [-46, 12],
  [-45, 17.6],
  [-46, 22],
  [-46, 29.5],
  [-44.6, 33.6],
  [-48.4, 38.4],
  [-54.2, 41.6],
  [-63, 42.8],
  [-68, 43.4],
  [-72.4, 42],
  [-78.4, 37.4],
  [-78, 30.4],
  [-79.4, 23],
  // the north-west corner comes in square, clear of the west seal's rocks
  [-78.4, 16.4],
  [-78, 12],
];
/** openings in the ring: a point on a segment and the width. The north gate is the demo's barricade, the east gap is
 *  the breakable palisade (shortcut S1), the back gate is new (the camp's second approach, gate 3) */
export const CAMP_GAPS: { at: Pt; w: number; gate?: boolean; breakId?: string; reveals?: string }[] = [
  { at: [-64, 12], w: 3.2, gate: true },
  { at: [-46, 25.75], w: 7.5, breakId: "palisade", reveals: "Shortcut: camp ↔ plantation" },
  { at: [-60, 42.39], w: 3.2, gate: true },
  { at: [-75.4, 39.7], w: 3.2, gate: true },
];

// ---------------------------------------------------------------- the forest (the owner, 2026-11-16: "like how Ground
// Zero has trees blocking your path... so it's not too open"). Everything in the demo slice that is not a corridor, an
// open zone or a clearing is forest: a hole in the walkable outline with a jungle edge, so the grid blocks it, the
// terrain raises its berm, the edge dressing grows brush in front and trees behind (low on the camera side), and the
// backdrop's instanced canopy fills it (world/forest.ts). Widths are full corridor widths (u); see
// research/duckov-re/FOREST_FINDINGS.md for the Ground Zero numbers they are set from.
export const FOREST = {
  /** the raster the forest is worked out on: its cell (u) and extent */
  cell: 0.5,
  x0: -112,
  x1: 106,
  z0: -12,
  z1: 124,
  /** walkable corridor width per road class, and Banana Creek's */
  corridor: { main: 23, path: 10, spur: 6.6, board: 9, trail: 3, creek: 7 } as Record<string, number>,
  /** how far an open zone's ground reaches past its outline (u): the cleared apron round a compound */
  zoneApron: { camp: 1.5, plantation: 4.5, westbend: 4.5, yard: 4 } as Record<string, number>,
  /** clearings round authored things so each stands in the open (radius, u) */
  around: { socket: 2, entry: 6, story: 3, drop: 4, landmark: 2.6 },
  /** clearings: the POI glades (x, z, radius) */
  clearings: [
    [-88, 63.5, 9],
    [-30, 26, 9.5],
    [38, 9, 6.5],
    [-69.6, 51.2, 4.5],
    [-2.4, 73, 7.5],
    [4, 78, 8],
    [-42, 66.6, 6.5],
    [-15.8, 31.4, 4],
    // the colony's fallen south arch: a glade in the forest, so its rubble stands on level ground
    [68.6, 16.4, 4.5],
    // and the collapsed boardwalk span's driftwood
    [68, 27, 5],
    [40.4, 31, 3.4],
    [-75.6, 62.6, 2.6],
    // the mangrove forest's open water (the boardwalks run between them): Keeper's Landing, the great mangrove, the
    // croc pool and the jetty's end
    [44, 58, 9],
    [70, 59, 8],
    [60, 65, 7.5],
    [46, 70, 5],
  ] as [number, number, number][],
  /** the edge's wobble (u) and its noise frequency, so a forest edge never runs parallel to its road */
  wobble: 1.3,
  wobbleFreq: 0.11,
  /** forest specks smaller than this (u²) are cleared, open pockets smaller than this are filled */
  minMass: 60,
  minPocket: 20,
};

/** where each destination drops you (core/deployment.ts): explicit points, not road indices. The plantation road's
 *  three sit on the Lookout Road, the Boardwalk Road and the Saucer Path, out of the foreman's sight and off the guard
 *  posts (road-hatch-road stood at the checkpoint's sentry: the lead called a spawn at a guard post a bug).
 *  face: "plantation" turns toward the Old Plantation's yard; a number is a yaw */
export const ENTRIES: { id: string; group: string; x: number; z: number; face: number | "plantation" }[] = [
  { id: "beach-hatch", group: "beach", x: -5.5, z: 97.4, face: Math.PI },
  { id: "beach-west", group: "beach", x: -24, z: 100.4, face: Math.PI * 0.85 },
  { id: "beach-east", group: "beach", x: 14, z: 101.2, face: -Math.PI * 0.85 },
  { id: "cove-picnic", group: "cove", x: -76.4, z: 98.6, face: -Math.PI * 0.6 },
  { id: "cove-arm", group: "cove", x: -81.5, z: 94.2, face: -Math.PI * 0.75 },
  { id: "cove-trail", group: "cove", x: -74.5, z: 97.7, face: -Math.PI * 0.5 },
  { id: "road-west-trail", group: "plantation-road", x: -23, z: 68, face: "plantation" },
  { id: "road-boardwalk", group: "plantation-road", x: 19, z: 64.6, face: "plantation" },
  { id: "road-saucer", group: "plantation-road", x: -32.4, z: 51.6, face: "plantation" },
];
