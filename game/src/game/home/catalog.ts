// The vault's data (research/look/vault/PROGRESSION.md): the build lot, the fixtures it starts with, the alcoves the
// cast move into, every facility you can build with its bananas, raid materials, gates and paid levels, and the home
// recipes. Data only: home/facilities.ts holds the rules that read it.
//
// Sources behind the numbers (cited per entry in `duckov`):
//  - SYSTEMS_PORT H01: a facility carries money and item costs, building and quest gates, max count 1.
//  - SYSTEMS_PORT H02 #01: Duckov's basic workshop is 0 cash plus 2 of one material; our workbench is 15 and 2 planks.
//  - DUCKOV_YOUTUBE_PAIN.md theme 1: 1-4 distinct materials per bill, in amounts a hatch raid or two brings home
//    (per-raid means from 10,000 seeded hatch raids: plank 1.6, vine rope 1.8, spring 1.5, old gear 1.0, scrap tin
//    1.9, office paper 0.6, ink 0.1, empty bottle 0.5, honey pot 0.7; npm run sim prints them).
import type { NpcId } from "../core/quests";
import { TITLE } from "../core/networth";

/** the build lot: Duckov's recovered BuildingArea half-ranges 17 x 13 (POLISH_FINDINGS 11), 33 x 25 cells of 1 m */
export const AREA = { minX: -16, maxX: 16, minZ: -12, maxZ: 12 } as const;

export type FacilityId =
  | "bench"
  | "shelf"
  | "trophy"
  | "med"
  | "stash"
  | "generator"
  | "press"
  | "market"
  | "mirror"
  | "desk"
  | "plant"
  | "ripen"
  | "bottler"
  | "scrappress"
  | "coupon"; // factory lines (home/factory.ts; Progression v0.2)
/** the stations people bring with them when they move in: fixed alcoves */
export type AlcoveId = "fence" | "sal" | "radio";
type StarterId = "pod" | "board" | "locker" | "blueprints" | "armchair";
/** what E does at a facility (home/bunker.ts open()) */
export type StationId =
  | "sell"
  | "bench"
  | "sal"
  | "trophies"
  | "med"
  | "stash"
  | "shelf"
  | "generator"
  | "press"
  | "deploy"
  | "locker"
  | "blueprints"
  | "radio"
  | "talk"
  | "line"
  | "barney"
  | "look"
  | "market"
  | "mirror";
/** a material bill: item type -> count, taken from the stash */
export type Mats = Record<string, number>;
/** one paid level above the first: bananas, materials and what it does. No timers (PROGRESSION.md "Pain avoided") */
export type LevelDef = { cost: number; mats: Mats; does: string };
export type FacilityDef = {
  id: FacilityId;
  /** name and one line on what it is for (catalog card) */
  name: string;
  does: string;
  /** footprint in cells at rotation 0 (w along x, d along z; front faces +z) */
  w: number;
  d: number;
  /** bananas and raid materials */
  cost: number;
  mats: Mats;
  maxCount: number;
  /** buildings that must stand first */
  requires: FacilityId[];
  /** the E prompt's station and label */
  station?: StationId;
  label?: string;
  /** no station: needs no free front row */
  decor?: boolean;
  /** a job's unlock key (core/quests.ts) the blueprint needs, and the card's reason while it's missing */
  unlock?: { key: string; reason: string };
  /** someone who has to have moved in first */
  npc?: { id: NpcId; reason: string };
  /** a rich-list title the blueprint needs (core/networth.ts) */
  netWorth?: number;
  /** levels 2 and 3 */
  levels?: LevelDef[];
  /** the Duckov facility function it maps to (SYSTEMS_PORT H02 row) */
  duckov: string;
};

const DUCKOV_DECOR = "H02 #26 decoration (no action)";
const DUCKOV_LINE = "H02 production facility + H03 recipe (per-raid run)";

/** the catalog (PROGRESSION.md section 3). The factory lines' tier bills live with their recipes in home/factory.ts */
export const CATALOG: FacilityDef[] = [
  {
    id: "bench",
    name: "Back-Office Workbench",
    does: "Buy upgrades and repair your gear",
    w: 3,
    d: 2,
    cost: 15,
    mats: { plank: 2 },
    maxCount: 1,
    requires: [],
    station: "bench",
    label: "Workbench: upgrades and repairs",
    levels: [
      { cost: 60, mats: { spring: 2, old_gear: 1 }, does: "Repairs cost a quarter less" },
      { cost: 120, mats: { old_gear: 2, scrap_tin: 2 }, does: "Repairs cost half" },
    ],
    duckov: "H02 #01/#02 workshop (0 cash + 2 of one material in Duckov)",
  },
  {
    id: "shelf",
    name: "Supply Shelves",
    does: "30 more stash slots. Upgrade it for 30 more, twice",
    w: 2,
    d: 1,
    cost: 20,
    mats: { plank: 2, vine_rope: 1 },
    maxCount: 1,
    requires: [],
    station: "shelf",
    label: "Supply shelves",
    levels: [
      { cost: 40, mats: { plank: 2, scrap_tin: 2 }, does: "30 more stash slots" },
      { cost: 80, mats: { old_gear: 1, spring: 2 }, does: "30 more stash slots" },
    ],
    duckov: "H04 player storage capacity (+slots); DUCKOV_YOUTUBE_PAIN theme 7 (stash full)",
  },
  {
    id: "stash",
    name: "Safe-Deposit Wall",
    does: "50 more stash slots for loot and gear. You can build two",
    w: 3,
    d: 1,
    cost: 80,
    mats: { scrap_tin: 2, old_gear: 1 },
    maxCount: 2,
    requires: ["shelf"],
    station: "stash",
    label: "Safe-deposit wall",
    duckov: "H04 player storage capacity (+slots)",
  },
  {
    id: "med",
    name: "First-Aid Kiosk",
    does: "Make bandages from vine rope and smoothies from bananas",
    w: 3,
    d: 1,
    cost: 60,
    mats: { vine_rope: 2, honey_pot: 1 },
    maxCount: 1,
    requires: ["bench"],
    station: "med",
    label: "First-aid kiosk: make heals",
    levels: [{ cost: 90, mats: { vine_rope: 2, empty_bottle: 1 }, does: "A vine rope makes 3 bandages" }],
    duckov: "H02 #11 medical station (medical crafting)",
  },
  {
    id: "generator",
    name: "Vault Generator",
    does: "Powers the ammo press and switches on the big vault lights",
    w: 2,
    d: 2,
    cost: 60,
    mats: { scrap_tin: 2, spring: 1, old_gear: 1 },
    maxCount: 1,
    requires: ["bench"],
    station: "generator",
    label: "Vault generator",
    npc: { id: "radio", reason: "Dial wires the vault once he's moved in" },
    duckov: "H01 building prerequisites (upgrade gate)",
  },
  {
    id: "press",
    name: "Coin-Op Ammo Press",
    does: "Press springs and old gears into .45 rounds. Needs the generator",
    w: 2,
    d: 2,
    cost: 100,
    mats: { spring: 2, old_gear: 1 },
    maxCount: 1,
    requires: ["generator"],
    station: "press",
    label: "Ammo press",
    unlock: { key: "fac:press", reason: 'Blueprint from Dial\'s job "Gang Frequencies"' },
    levels: [{ cost: 120, mats: { spring: 2, scrap_tin: 2 }, does: "A spring makes 12 rounds" }],
    duckov: "H03 crafting (ammo recipe)",
  },
  {
    id: "trophy",
    name: "Trophy Wall",
    does: "Shows your epic finds and your raid record",
    w: 3,
    d: 1,
    cost: 40,
    mats: { plank: 2, scrap_tin: 1 },
    maxCount: 1,
    requires: [],
    station: "trophies",
    label: "Trophy wall",
    unlock: { key: "fac:trophy", reason: "Bonk the foreman first: Sal's job \"The Foreman's Payroll\"" },
    duckov: "H02 #16/#21 trophy and display shelf (no stat bonus)",
  },
  {
    id: "market",
    name: "Market Board",
    does: "The Fence chalks up today's prices: what's up, what's down",
    w: 2,
    d: 1,
    cost: 30,
    mats: { plank: 2, scrap_tin: 1 },
    maxCount: 1,
    requires: [],
    station: "market",
    label: "Market board: today's prices",
    unlock: { key: "fac:market", reason: 'Blueprint from the Fence\'s job "A Smaller, Quieter Number"' },
    duckov: "E01 shop price display (black-market movers)",
  },
  {
    id: "mirror",
    name: "Dressing Mirror",
    does: "Change your look. A suit is a uniform",
    w: 1,
    d: 1,
    cost: 25,
    mats: { plank: 1, scrap_tin: 1 },
    maxCount: 1,
    requires: [],
    station: "mirror",
    label: "Dressing mirror: change your look",
    duckov: "H02 #26 decoration with one action (our character creator)",
  },
  {
    id: "ripen",
    name: "Banana Ripening Room",
    does: "Ripens 2 banana bunches into a Premium Bunch after every raid. Collect from the tray",
    w: 3,
    d: 2,
    cost: 150,
    mats: { plank: 3, vine_rope: 2 },
    maxCount: 1,
    requires: [],
    station: "line",
    label: "Ripening room: tray and upgrades",
    netWorth: TITLE.associate,
    unlock: { key: "fac:ripen", reason: 'The Grove Keeper\'s job "Slow Fruit" teaches the ripening' },
    duckov: DUCKOV_LINE,
  },
  {
    id: "bottler",
    name: "Smoothie Bottling Line",
    does: "Bottles bananas and a coconut into 2 smoothies after every raid",
    w: 4,
    d: 2,
    cost: 150,
    mats: { scrap_tin: 2, spring: 2, old_gear: 1 },
    maxCount: 1,
    requires: [],
    station: "line",
    label: "Bottling line: tray and upgrades",
    netWorth: TITLE.associate,
    unlock: { key: "fac:bottler", reason: 'Blueprint from Sal\'s job "Office Supplies"' },
    duckov: DUCKOV_LINE,
  },
  {
    id: "scrappress",
    name: "Scrap Press",
    // output first, then its inputs, then its gate: three adjacent lines on the card (the audit's rewrite 18)
    does:
      "Make machined parts and rifle rounds. Feed it old gears, springs and scrap tin. " +
      "Needs the ammo press and power.",
    w: 3,
    d: 2,
    cost: 260,
    mats: { old_gear: 2, spring: 2, scrap_tin: 2 },
    maxCount: 1,
    requires: ["generator", "press"],
    station: "line",
    label: "Scrap press: tray and upgrades",
    netWorth: TITLE.manager,
    unlock: { key: "fac:scrappress", reason: 'Blueprint from Dial\'s job "Signal Fire"' },
    duckov: "H02 workshop production + H03 dismantle/craft (per-raid run)",
  },
  {
    id: "coupon",
    name: "Counterfeit Coupon Press",
    does: "A cartoon money printer: paper and ink into bananas, at a slim margin. Needs power",
    w: 3,
    d: 2,
    cost: 400,
    mats: { printing_plate: 1, paper: 3, ink: 1 },
    maxCount: 1,
    requires: ["generator"],
    station: "line",
    label: "Coupon press: tray and upgrades",
    netWorth: TITLE.seniorManager,
    duckov: "H02 production facility (cash output, per-raid run); the plate is a quest reward",
  },
  {
    id: "desk",
    name: "Manager's Desk",
    does: "Decor. Somewhere to put your feet up",
    w: 4,
    d: 2,
    cost: 25,
    mats: { plank: 3 },
    maxCount: 1,
    requires: [],
    decor: true,
    duckov: DUCKOV_DECOR,
  },
  {
    id: "plant",
    name: "Potted Palm",
    does: "Decor. Plant a coconut, get a palm. A bit of green down here",
    w: 1,
    d: 1,
    cost: 10,
    mats: { coconut: 1 },
    maxCount: 3,
    requires: [],
    decor: true,
    duckov: DUCKOV_DECOR,
  },
];

/** fixtures the vault starts with (Duckov's authored base objects): fixed, never saved, never moved. The start state is
 *  the arrival corner only (PROGRESSION.md section 1) */
export type Starter = {
  id: StarterId;
  name: string;
  x: number;
  z: number;
  w: number;
  d: number;
  r: number;
  station: StationId;
  label: string;
};
export const STARTERS: Starter[] = [
  {
    id: "pod",
    name: "Banana Express",
    x: -1,
    z: -12,
    w: 3,
    d: 3,
    r: 0,
    station: "deploy",
    label: "Banana Express: pick a destination",
  },
  {
    id: "board",
    name: "Departures board",
    x: 2,
    z: -11,
    w: 2,
    d: 1,
    r: 0,
    station: "deploy",
    label: "Departures board: pick a destination",
  },
  {
    id: "blueprints",
    name: "Blueprint desk",
    x: -4,
    z: -11,
    w: 2,
    d: 1,
    r: 0,
    station: "blueprints",
    label: "Blueprint desk: build",
  },
  { id: "locker", name: "Lockers", x: -8, z: -12, w: 2, d: 1, r: 0, station: "locker", label: "Lockers: your gear" },
  // Uncle Barney's corner (G1.5 row 51): he was living down here before you arrived
  {
    id: "armchair",
    name: "Barney's armchair",
    x: -16,
    z: -12,
    w: 2,
    d: 2,
    r: 0,
    station: "barney",
    label: "Uncle Barney",
  },
];

/** the alcoves the cast move into (PROGRESSION.md section 5): fixed spots on the back wall, reserved from the start.
 *  The Fence by Barney (both old exiles), Sal and Dial side by side east of the round door (cousins) */
export type Alcove = {
  id: AlcoveId;
  npc: NpcId;
  name: string;
  x: number;
  z: number;
  w: number;
  d: number;
  r: number;
  station: StationId;
  label: string;
};
export const ALCOVES: Alcove[] = [
  {
    id: "fence",
    npc: "fence",
    name: "the Fence's window",
    x: -13,
    z: -12,
    w: 4,
    d: 2,
    r: 0,
    station: "sell",
    label: "The Fence: sell your haul",
  },
  { id: "sal", npc: "sal", name: "Sal's desk", x: 10, z: -12, w: 3, d: 2, r: 0, station: "sal", label: "Sal's desk" },
  {
    id: "radio",
    npc: "radio",
    name: "Dial's radio desk",
    x: 14,
    z: -12,
    w: 2,
    d: 1,
    r: 0,
    station: "radio",
    label: "Dial, the Radio Operator",
  },
];
/** where they walk in from: the round vault door at the foot of the hatch stairs (vaultkit.ts NORTH "D", x 5.5..9.5),
 *  and the open row they walk along in front of the arrival corner */
export const DOOR = { x: 7.5, z: -11.6 };
export const ARRIVAL_ROW_Z = -9.2;
/** where you stand when you arrive (in front of the pod) */
export const SPAWN = { x: 0, z: -8.2 };

/** Duckov source default and +30–100 storage providers: GEAR_PORT.md [D5–D6]. */
export const STASH_BASE = 32;
export const STASH_PER_WALL = 50;
export const STASH_PER_SHELF = 30;
/** Barney clears a shelf for you after "Follow the Crate" (stash:trust) */
export const TRUST_SHELF = 6;
/** the workbench's repair price factor by level */
export const REPAIR_FACTOR = [1, 0.75, 0.5] as const;

/** home crafting (SYSTEMS_PORT H03: immediate craft, inputs from the stash). out "ammo" adds n rounds. lv = the station
 *  level at which this recipe takes over; replaces = the recipe it improves */
export type Recipe = {
  id: string;
  at: FacilityId;
  name: string;
  inputs: Record<string, number>;
  out: string;
  n: number;
  power?: boolean;
  unlock?: { key: string; reason: string };
  lv?: number;
  replaces?: string;
};
export const RECIPES: Recipe[] = [
  { id: "bandage", at: "med", name: "2 Banana-Leaf Bandages", inputs: { vine_rope: 1 }, out: "bandage", n: 2 },
  {
    id: "bandage3",
    at: "med",
    name: "3 Banana-Leaf Bandages",
    inputs: { vine_rope: 1 },
    out: "bandage",
    n: 3,
    lv: 2,
    replaces: "bandage",
  },
  { id: "smoothie", at: "med", name: "Banana Smoothie", inputs: { banana: 2 }, out: "smoothie", n: 1 },
  {
    id: "firstaid",
    at: "med",
    name: "Jungle First-Aid Kit",
    inputs: { vine_rope: 1, honey_pot: 1 },
    out: "firstaid",
    n: 1,
    unlock: { key: "recipe:firstaid", reason: 'Recipe from Dial\'s job "Static on the Line"' },
  },
  { id: "rounds8", at: "press", name: "8 rounds of .45", inputs: { spring: 1 }, out: "ammo", n: 8, power: true },
  {
    id: "rounds12",
    at: "press",
    name: "12 rounds of .45",
    inputs: { spring: 1 },
    out: "ammo",
    n: 12,
    power: true,
    lv: 2,
    replaces: "rounds8",
  },
  { id: "rounds16", at: "press", name: "16 rounds of .45", inputs: { old_gear: 1 }, out: "ammo", n: 16, power: true },
];
