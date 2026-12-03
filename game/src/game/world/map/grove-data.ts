// Banana Grove's gameplay data: the hatch, the vine door, portals, ziplines, points of interest, landmarks, the boss's
// props, the fixed patrols, supply drops, the start and the story sockets. Data only (split from grove.ts, code-health
// D).
import type { Portal, Spawn } from "./types";
import { BOSS_ENCOUNTER } from "./boss-encounter";
import { SUPPLY_DROPS_ALL } from "./wildlife";
import { inDemo, DEMO } from "./grove-demo";

/** the bunker hatch: home, the start, the first exit. POI.hatch, START and the brass plate are placed from it */
export const HATCH = { x: -8, z: 102 };
/** the vine door: shut until the Vine Key has been extracted once (then the vault opens from raid 2) */
export const DOOR = { x: 80, z: -22, yaw: 0, w: 3.4 };
/** sub-level entrances (fade + move): a = where you stand outside, b = where you arrive. The well is a one-way drop */
export const PORTALS: Portal[] = [
  { id: "cove-cave", a: { x: -93.6, z: 91 }, b: { x: 145, z: 63 }, label: "Enter the grotto" },
  { id: "camp-well", a: { x: -52.6, z: 24.2 }, b: { x: 170, z: 22 }, label: "Jump down the well", oneWay: true },
  { id: "hollow-roots", a: { x: -13.4, z: -65.2 }, b: { x: 150, z: -28 }, label: "Climb into the roots" },
];
/** one-way zipline from the plantation lookout down to the beach: a fast way home from the middle of the map */
export const ZIPLINES = [{ id: "lookout", from: { x: 21, z: 8, h: 6 }, to: { x: 20, z: 99, h: 1.2 } }];
export const POI = {
  hatch: { x: HATCH.x, z: HATCH.z },
  coveBoat: { x: -90, z: 104.5 },
  boss: { x: 1, z: 48.5 },
  raft: { x: 17, z: -113.4 },
  tunnelExit: { x: 193.5, z: 44.5 },
  campfire: { x: -62, z: 27 },
  watchtower: { x: -73, z: 17 },
  ruinCenter: { x: 68, z: 4 },
  raftSign: { x: 0.6, z: -11.4 },
  sleeperBed: { x: 2, z: -57.4 },
  giantTree: { x: -6, z: -66 },
  vat: { x: -9, z: 31 },
  plane: { x: -66, z: -44 },
  falls: { x: 66, z: -72 },
};
/** landmarks: unique set pieces (and where the easter eggs live, LORE.md) */
export const LANDMARKS = [
  { id: "ferry", x: 64, z: 101, note: "the wrecked prison ferry that brought the Businessman (Act 1: Exile)" },
  { id: "bottle", x: -34, z: 108.5, note: "message in a bottle: a readable note from the last exile" },
  { id: "watchtower", x: -73, z: 17, note: "bandit lookout; the key crate sits on its platform" },
  { id: "lemon", x: -66, z: 35, note: "EGG ep02: a bandit with lemon juice on his face who thinks you can't see him" },
  { id: "vat", x: -9, z: 31, note: "EGG ep01: a burst molasses vat; the sticky puddle slows everyone" },
  { id: "tractor", x: 6, z: 31, note: "a rusted plantation tractor (cover)" },
  {
    id: "bomber",
    x: -66,
    z: -44,
    note: "EGG ep03: a crashed bomber, bullet holes only on the wings (survivorship bias)",
  },
  { id: "fusebox", x: 84.2, z: -21, note: "EGG ep04: the vault's fuse box, wired backwards: PULL TO OPEN closes it" },
  {
    id: "statue",
    x: 61.5,
    z: -18.6,
    note: "secret shrine: a golden statue of a monkey in a bowler, plaque 'IN BANANAS WE TRUST'",
  },
  { id: "audit", x: -6, z: -63, note: "a NOTICE OF AUDIT nailed to the giant tree (foreshadows the ending gag)" },
  { id: "falls", x: 66, z: -72, note: "a waterfall you can walk through to a hidden nook" },
];
/** portals the demo shuts (the grotto's two ways in) */
// the cove cave is open: the grotto is in the demo
export const portalOpen = (id: string) => !DEMO || (id !== "camp-well" && id !== "hollow-roots");
/** the foreman's per-raid yard props (ai/bossfight.ts; BOSS_FINDINGS "arena"): the two waist-high sandbag runs
 *  (shots pass; from phase 2 his charge and slam burst them), three molasses drums he smashes in phase 3 (each leaves
 *  a sticky puddle of radius r; a charge into one bursts it early), where his two Basic-tier Hired Guns walk in from
 *  the plantation and where they walk off when the contract ends */
export const BOSS_PROPS = {
  sandbags: [
    { x: -4.2, z: 56.4, yaw: 0.08 },
    { x: 7.4, z: 44.6, yaw: -0.18 },
  ],
  drums: [
    { x: -4.6, z: 46.6, r: 2.6 },
    { x: 6.2, z: 52.2, r: 2.6 },
    { x: -0.8, z: 55.6, r: 2.4 },
  ],
  hiredIn: [
    { x: -2.4, z: 38.4 },
    { x: 3.2, z: 37.6 },
  ],
  hiredOut: { x: 0, z: 30 },
  /** where he supervises from at the start of phase 2: the far end of his yard, by the signpost */
  office: { x: 2.4, z: 57.6 },
};
/** the map's static danger area for the boss (before he is spotted; ai/enemies.ts bossMarkers() takes over in a
 *  raid) */
export const BOSS_ARENA = {
  id: "plantation-foreman",
  label: "Foreman Knucklebark",
  kind: "danger-area" as const,
  x: BOSS_ENCOUNTER.x,
  z: BOSS_ENCOUNTER.z,
  radius: BOSS_ENCOUNTER.radius,
};
const base: Spawn[] = [
  ...BOSS_ENCOUNTER.spawns,
  { kind: "bandit", x: -60, z: 31, group: "camp" },
  { kind: "bandit", x: -66, z: 21, group: "camp" },
  { kind: "bandit", x: -63.4, z: 37.2, group: "camp", tag: "lemon", carry: "radio_key" },
  { kind: "bandit", x: -54, z: 27, group: "camp" },
  { kind: "brute", x: 4, z: 24 },
  { kind: "sleeper", x: 2, z: -57.4 },
];
/** two patrol sets; one is picked per raid. Only enemies within 32 u simulate; at most 6 awake at once. Reward routes
 *  are contested: the colony's cells, the bomber, both ways into the raft landing (pacing report issue 2): a brute
 *  holds the river checkpoint and the landing gang stands in sight of the raft ring, so the 3 s stand-still is
 *  earned. */
export const SPAWNS: Spawn[][] = [
  [
    ...base,
    { kind: "bandit", x: 0.6, z: 84.6 },
    { kind: "wild", x: -4.8, z: 71.6 },
    { kind: "wild", x: 15.6, z: 66.4 },
    { kind: "bandit", x: -37.4, z: 62.4 },
    { kind: "wild", x: 47, z: 58.6 },
    { kind: "wild", x: 45, z: 5.4 },
    { kind: "bandit", x: 62, z: 6, group: "ruin" },
    { kind: "bandit", x: 65.5, z: -5.4, group: "ruin" },
    { kind: "bandit", x: 77.5, z: -14, group: "ruin" },
    { kind: "bandit", x: -62, z: -40, group: "plane" },
    { kind: "bandit", x: -58, z: -51, group: "plane" },
    { kind: "wild", x: 60, z: -56 },
    { kind: "brute", x: 8, z: -90.5, group: "landing" },
    { kind: "bandit", x: -7.7, z: -111.5, group: "landing" },
    { kind: "bandit", x: 24.6, z: -101.2, group: "landing" },
    { kind: "bandit", x: 32.6, z: -102.2, group: "landing" },
    { kind: "wild", x: 30, z: -99, group: "landing" },
    { kind: "bandit", x: 166, z: 24, group: "grotto" },
    { kind: "bandit", x: 172, z: 29, group: "grotto" },
  ],
  [
    ...base,
    { kind: "wild", x: 8, z: 70 },
    { kind: "wild", x: -80, z: 95 },
    { kind: "wild", x: 37.5, z: 56.6 },
    /* was 42, 58: in the pool under the Keeper's deck, no path to the start */ { kind: "wild", x: 64, z: 46 },
    { kind: "bandit", x: 16.5, z: 63.5 } /* was 4, 50: the foreman's yard now */,
    { kind: "wild", x: 72, z: 8, group: "ruin" },
    { kind: "bandit", x: 69.5, z: -5.4, group: "ruin" },
    { kind: "bandit", x: 76, z: -15, group: "ruin" },
    { kind: "bandit", x: -24, z: -11 },
    { kind: "wild", x: -60, z: -16.5 },
    { kind: "bandit", x: -70, z: -48, group: "plane" },
    { kind: "wild", x: -56, z: -40 },
    { kind: "wild", x: 36, z: -58 },
    { kind: "brute", x: 8, z: -90, group: "landing" },
    { kind: "bandit", x: 24.2, z: -100.8, group: "landing" },
    { kind: "bandit", x: 33, z: -102.6, group: "landing" },
    { kind: "bandit", x: -7.7, z: -111.5, group: "landing" },
    { kind: "wild", x: -40, z: -101 },
    { kind: "wild", x: 33, z: -100, group: "landing" },
    { kind: "bandit", x: 165, z: 32, group: "grotto" },
    { kind: "wild", x: 153, z: -21 },
  ],
];
export const SUPPLY_DROPS = SUPPLY_DROPS_ALL.filter((d) => inDemo(d.x, d.z));
/** where the player starts a raid (just outside the hatch ring) */
export const START = { x: HATCH.x + 2.5, z: HATCH.z - 4.6 };
// ---------------------------------------------------------------- STORY (G1.5 row 40; the quests worker's data entry)
/** Story sockets: the Grove Keeper trader's camp (land side of the mangrove jetty), the Keepers' root cellar (the
 *  secret their job reveals, under the great mangrove at the swamp's east edge), and where the lore notes and job items
 *  turn up. container = a CONTAINER_SOCKETS id: the item is added to that container's search (and, while a job still
 *  wants it, the container is forced present that raid); otherwise it lies loose at x, z. story/raid.ts reads these. */
export const STORY_SOCKETS = {
  keeperCamp: { x: 42.9, z: 58.7, yaw: 3.1 },
  rootCellar: { x: 66.4, z: 57.4, yaw: 0.4 }, // under the great mangrove (level pass)
  /** secret caches a note reveals (loot/storyitems.ts NoteDef.reveals): marked on the map once read, there every
   *  raid */
  caches: [
    { id: "saltbeard", x: -100.6, z: 110.4, yaw: 0.3 }, // out on the headland (level pass): a dead end's payoff
    { id: "gang", x: -50.5, z: 33.5, yaw: 1.2 },
  ],
  items: [
    { item: "launch_engine", container: "barn-parts" },
    { item: "launch_fuel", container: "ferry-engine" },
    { item: "launch_navigation", container: "tower-sack" },
    { item: "comms_antenna", container: "tower-sack" },
    { item: "note_radio_service", container: "tower-sack" },
    { item: "comms_regulator", container: "barn-parts" },
    { item: "comms_receiver", container: "ferry-locker" },
    { item: "road_map", container: "hut-jacket" },
    { item: "note_guard_log", container: "bunk-lunch" },
    { item: "note_foreman_ledger", container: "office-safe" },
    { item: "note_merc_invoice", container: "office-jacket" },
    { item: "note_pirate_iou", container: "cove-picnic" },
    { item: "note_alien_report", container: "tower-sack" },
    { item: "note_ferry_manifest", container: "ferry-jacket" },
    { item: "note_courier_slip", container: "ferry-locker" },
    { item: "note_timeshare_brochure", container: "beach-junk" },
    { item: "note_lookout_second", container: "lookout-lunch" },
    { item: "note_gang_dues", container: "boss-safe" },
    { item: "note_robot_memo", container: "barn-parts" },
    { item: "note_grove_board", x: 42.6, z: 63.4 },
  ] as { item: string; container?: string; x?: number; z?: number }[],
};
