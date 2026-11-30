// The vault's fixed layout and recipes (code-health D, split from home/catalog.ts): the starters by the pod, the
// alcoves people move into, and what the kiosk and the press make. Data only.
import type { NpcId } from "../core/quests";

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
  | "coupon";
// factory lines (home/factory.ts; Progression v0.2)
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
 *  The Fence by Barney (both old exiles), Sal and Dial side by side east of the round door (cousins). Each is two cells
 *  deep: the counter in front, floor behind it for whoever serves there (story/vault.ts stands them 0.62 u in from the
 *  wall line; tools/placecheck.mjs keeps them clear of it) */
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
    d: 2,
    r: 0,
    station: "radio",
    label: "Dial, the Radio Operator",
  },
];
/** where Uncle Barney stands, free of any station (story/vault.ts): by the pod's landing spot while he teaches you (he
 *  met you at the bottom of the hatch), beside his armchair after. Build mode keeps both cells free (home/
 *  facilities-place.ts), so nobody builds a palm onto him (Moo, 2026-11-28: characters "stand on places that make
 *  sense") */
export const CAST_SPOTS = {
  teaching: { x: 2.1, z: -7.1, yaw: -0.7 },
  home: { x: -14.1, z: -10.6, yaw: 0.55 },
} as const;
/** the cell in front of the Banana Express's door: the hero walks in across it when he launches (home/pod-send.ts), so
 *  build mode keeps it free */
export const POD_DOOR_CELL = { x: 0, z: -9 } as const;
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
