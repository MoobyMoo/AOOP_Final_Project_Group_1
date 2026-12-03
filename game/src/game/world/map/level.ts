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
   *  FOREST_FINDINGS.md "Targets for Bananaville"); levelcheck runs the same script on our grid. The walkable floor
   *  moved from 55% to 48% on 2026-11-28 (level pass 3, Moo: "too open rn and ppl would get lost"): Ground Zero's
   *  share counts the grass between the trunks it scatters over open ground, and ours now masses its trees into walls
   *  and leaves open ground bare; the beach's palm groves are ours too (Ground Zero has no coast) */
  walkableShare: [0.48, 0.65] as const,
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
/** tree lines: trunks with undergrowth between, placed by grove.ts (shots stop at the trunks; the undergrowth is
 *  dressing) */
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

/** where each destination drops you (core/deployment.ts): explicit points, not road indices. The plantation road's
 *  three sit on the Lookout Road, the Boardwalk Road and the Saucer Path, out of the foreman's sight and off the guard
 *  posts (road-hatch-road stood at the checkpoint's sentry: the lead called a spawn at a guard post a bug).
 *  face: "plantation" turns toward the Old Plantation's yard; a number is a yaw */
export const ENTRIES: { id: string; group: string; x: number; z: number; face: number | "plantation" }[] = [
  { id: "anchorage-landing", group: "anchorage", x: -81.5, z: 94.2, face: -Math.PI * 0.75 },
  { id: "anchorage-trail", group: "anchorage", x: -74.5, z: 97.7, face: -Math.PI * 0.5 },
  { id: "beach-hatch", group: "beach", x: -5.5, z: 97.4, face: Math.PI },
  // nudged 0.7 u off a beach rock: at -24, 100.4 you landed 0.11 u from its collider (tools/placecheck.mjs)
  { id: "beach-west", group: "beach", x: -23.5, z: 99.9, face: Math.PI * 0.85 },
  { id: "beach-east", group: "beach", x: 14, z: 101.2, face: -Math.PI * 0.85 },
  { id: "cove-picnic", group: "cove", x: -76.4, z: 98.6, face: -Math.PI * 0.6 },
  { id: "cove-arm", group: "cove", x: -81.5, z: 94.2, face: -Math.PI * 0.75 },
  { id: "cove-trail", group: "cove", x: -74.5, z: 97.7, face: -Math.PI * 0.5 },
  { id: "road-west-trail", group: "plantation-road", x: -23, z: 68, face: "plantation" },
  { id: "road-boardwalk", group: "plantation-road", x: 19, z: 64.6, face: "plantation" },
  { id: "road-saucer", group: "plantation-road", x: -32.4, z: 51.6, face: "plantation" },
];
