// The vault's buildable facilities (G1.5 row 17; SYSTEMS_PORT H01/H02, POLISH_FINDINGS 11). Pure data and rules, no
// three.js: home/basebuild.ts draws them, home/bunker.ts runs their stations, core/save.ts persists the layout.
//
// Duckov mechanism, ported (BuildingArea / BuilderView / BuildingManager, POLISH_FINDINGS 11):
//  - free placement on an integer grid, 1 cell = 1 m. The recovered area has half-ranges 17 x 13, so anchors run
//    x -16..16 and z -12..12: 33 x 25 = 825 cells. Ours is the same size.
//  - four rotations in 90 degree steps; odd turns swap the footprint's width and depth.
//  - the cursor rounds to a cell, then the integer half-footprint is subtracted: that is the anchor (min corner) cell.
//    World centre = (x - 0.5 + w / 2, z - 0.5 + d / 2).
//  - a placement checks area bounds and occupied cells (authored fixtures count as occupied); the build checks the
//    count cap, prerequisite buildings, quests and payment: money and item costs together (SYSTEMS_PORT H01). A
//    building token pays first, otherwise the cost.
//  - returning (packing up) a building removes it and gives back one token of that type, not the raw cost. Moving is
//    free. Saves keep id, grid cell, rotation and tokens.
// Ours on top (POLISH_FINDINGS 11 rules; research/look/vault/PROGRESSION.md): a walkway check (every station's front
// row, and every alcove's, must stay reachable from the pod on foot); the alcoves the cast move into, reserved from the
// start; paid levels with no timers; one pinned plan whose missing materials get the wrench badge.
import type { BaseLayout, SaveV1 } from "../contracts";
import { itemType, own } from "../loot/instances";
import { arrived, unlocked, type NpcId } from "../core/quests";
import { TITLE, titleReason } from "../core/networth";
import { debit, note, title } from "../core/wallet";

export const AREA = { minX: -16, maxX: 16, minZ: -12, maxZ: 12 } as const;
export const AREA_W = AREA.maxX - AREA.minX + 1, AREA_D = AREA.maxZ - AREA.minZ + 1; // 33 x 25

export type FacilityId = "bench" | "shelf" | "trophy" | "med" | "stash" | "generator" | "press" | "market" | "mirror" | "desk" | "plant"
  | "ripen" | "bottler" | "scrappress" | "coupon"; // factory lines (home/factory.ts; Progression v0.2)
/** the stations people bring with them when they move in (research/look/vault/PROGRESSION.md section 2): fixed alcoves */
export type AlcoveId = "fence" | "sal" | "radio";
export type StarterId = "pod" | "board" | "locker" | "blueprints" | "armchair";
/** what E does at a facility (home/bunker.ts open()) */
export type StationId = "sell" | "bench" | "sal" | "trophies" | "med" | "stash" | "shelf" | "generator" | "press" | "deploy" | "locker" | "blueprints" | "radio" | "talk" | "line" | "barney" | "look" | "market" | "mirror";
/** a material bill: item type -> count, taken from the stash */
export type Mats = Record<string, number>;
/** one paid level above the first: bananas, materials and what it does */
export type LevelDef = { cost: number; mats: Mats; does: string };
export type FacilityDef = {
  id: FacilityId; name: string; does: string;   // name and one line on what it is for (catalog card)
  w: number; d: number;                         // footprint in cells at rotation 0 (w along x, d along z; front faces +z)
  cost: number; mats: Mats;                     // bananas and raid materials (SYSTEMS_PORT H01: money and item costs)
  maxCount: number; requires: FacilityId[];
  station?: StationId; label?: string;          // E prompt
  decor?: boolean;                              // no station: needs no free front row
  /** a job's unlock key (core/quests.ts) the blueprint needs, and the card's reason while it's missing */
  unlock?: { key: string; reason: string };
  /** someone who has to have moved in first (Dial wires the generator) */
  npc?: { id: NpcId; reason: string };
  /** a rich-list title the blueprint needs (core/networth.ts; Progression v0.2: net-worth tiers unlock facilities) */
  netWorth?: number;
  /** levels 2 and 3 (paid at the station or in build mode; no timers, PROGRESSION.md "Pain avoided") */
  levels?: LevelDef[];
  duckov: string;                               // the Duckov facility function it maps to (SYSTEMS_PORT H02 row)
};
/** Our catalog (research/look/vault/PROGRESSION.md section 3). Bananas plus 1-4 distinct raid materials each, in
 *  amounts a hatch raid or two brings home; npm run sim checks the bananas ("Base") and the materials ("Materials").
 *  The factory lines' tier costs live in home/factory.ts. */
export const CATALOG: FacilityDef[] = [
  { id: "bench", name: "Back-Office Workbench", does: "Buy upgrades and repair your gear", w: 3, d: 2, cost: 15, mats: { plank: 2 }, maxCount: 1, requires: [], station: "bench", label: "Workbench: upgrades and repairs", duckov: "H02 #01/#02 workshop (0 cash + 2 of one material in Duckov)",
    levels: [{ cost: 60, mats: { spring: 2, old_gear: 1 }, does: "Repairs cost a quarter less" }, { cost: 120, mats: { old_gear: 2, scrap_tin: 2 }, does: "Repairs cost half" }] },
  { id: "shelf", name: "Supply Shelves", does: "8 more stash slots. Upgrade it for 8 more, twice", w: 2, d: 1, cost: 20, mats: { plank: 2, vine_rope: 1 }, maxCount: 1, requires: [], station: "shelf", label: "Supply shelves", duckov: "H04 player storage capacity (+slots)",
    levels: [{ cost: 40, mats: { plank: 2, scrap_tin: 2 }, does: "8 more stash slots" }, { cost: 80, mats: { old_gear: 1, spring: 2 }, does: "8 more stash slots" }] },
  { id: "stash", name: "Safe-Deposit Wall", does: "12 more stash slots for loot and gear. You can build two", w: 3, d: 1, cost: 80, mats: { scrap_tin: 2, old_gear: 1 }, maxCount: 2, requires: ["shelf"], station: "stash", label: "Safe-deposit wall", duckov: "H04 player storage capacity (+slots)" },
  { id: "med", name: "First-Aid Kiosk", does: "Make bandages from vine rope and smoothies from bananas", w: 3, d: 1, cost: 60, mats: { vine_rope: 2, honey_pot: 1 }, maxCount: 1, requires: ["bench"], station: "med", label: "First-aid kiosk: make heals", duckov: "H02 #11 medical station (medical crafting)",
    levels: [{ cost: 90, mats: { vine_rope: 2, empty_bottle: 1 }, does: "A vine rope makes 3 bandages" }] },
  { id: "generator", name: "Vault Generator", does: "Powers the ammo press and switches on the big vault lights", w: 2, d: 2, cost: 60, mats: { scrap_tin: 2, spring: 1, old_gear: 1 }, maxCount: 1, requires: ["bench"], station: "generator", label: "Vault generator", duckov: "H01 building prerequisites (upgrade gate)",
    npc: { id: "radio", reason: "Dial wires the vault once he's moved in" } },
  { id: "press", name: "Coin-Op Ammo Press", does: "Press springs and old gears into .45 rounds. Needs the generator", w: 2, d: 2, cost: 100, mats: { spring: 2, old_gear: 1 }, maxCount: 1, requires: ["generator"], station: "press", label: "Ammo press", duckov: "H03 crafting (ammo recipe)",
    unlock: { key: "fac:press", reason: "Blueprint from Dial's job \"Gang Frequencies\"" },
    levels: [{ cost: 120, mats: { spring: 2, scrap_tin: 2 }, does: "A spring makes 12 rounds" }] },
  { id: "trophy", name: "Trophy Wall", does: "Shows your epic finds and your raid record", w: 3, d: 1, cost: 40, mats: { plank: 2, scrap_tin: 1 }, maxCount: 1, requires: [], station: "trophies", label: "Trophy wall", duckov: "H02 #16/#21 trophy and display shelf (no stat bonus)",
    unlock: { key: "fac:trophy", reason: "Bonk the foreman first: Sal's job \"The Foreman's Payroll\"" } },
  { id: "market", name: "Market Board", does: "The Fence chalks up today's prices: what's up, what's down", w: 2, d: 1, cost: 30, mats: { plank: 2, scrap_tin: 1 }, maxCount: 1, requires: [], station: "market", label: "Market board: today's prices", duckov: "E01 shop price display (black-market movers)",
    unlock: { key: "fac:market", reason: "Blueprint from the Fence's job \"A Smaller, Quieter Number\"" } },
  { id: "mirror", name: "Dressing Mirror", does: "Change your look. A suit is a uniform", w: 1, d: 1, cost: 25, mats: { plank: 1, scrap_tin: 1 }, maxCount: 1, requires: [], station: "mirror", label: "Dressing mirror: change your look", duckov: "H02 #26 decoration with one action (our character creator)" },
  // the factory floor (Progression v0.2; home/factory.ts runs them once per completed raid). Net-worth titles gate them
  { id: "ripen", name: "Banana Ripening Room", does: "Ripens 2 banana bunches into a Premium Bunch after every raid. Collect from the tray", w: 3, d: 2, cost: 150, mats: { plank: 3, vine_rope: 2 }, maxCount: 1, requires: [], station: "line", label: "Ripening room: tray and upgrades", netWorth: TITLE.associate, duckov: "H02 production facility + H03 recipe (per-raid run)",
    unlock: { key: "fac:ripen", reason: "The Grove Keeper's job \"Slow Fruit\" teaches the ripening" } },
  { id: "bottler", name: "Smoothie Bottling Line", does: "Bottles bananas and a coconut into 2 smoothies after every raid", w: 4, d: 2, cost: 150, mats: { scrap_tin: 2, spring: 2, old_gear: 1 }, maxCount: 1, requires: [], station: "line", label: "Bottling line: tray and upgrades", netWorth: TITLE.associate, duckov: "H02 production facility + H03 recipe (per-raid run)",
    unlock: { key: "fac:bottler", reason: "Blueprint from Sal's job \"Office Supplies\"" } },
  { id: "scrappress", name: "Scrap Press", does: "Presses an old gear, a spring and scrap tin into machined parts and rifle rounds. Needs the ammo press and power", w: 3, d: 2, cost: 260, mats: { old_gear: 2, spring: 2, scrap_tin: 2 }, maxCount: 1, requires: ["generator", "press"], station: "line", label: "Scrap press: tray and upgrades", netWorth: TITLE.manager, duckov: "H02 workshop production + H03 dismantle/craft (per-raid run)",
    unlock: { key: "fac:scrappress", reason: "Blueprint from Dial's job \"Signal Fire\"" } },
  { id: "coupon", name: "Counterfeit Coupon Press", does: "A cartoon money printer: paper and ink into bananas, at a slim margin. Needs power", w: 3, d: 2, cost: 400, mats: { printing_plate: 1, paper: 3, ink: 1 }, maxCount: 1, requires: ["generator"], station: "line", label: "Coupon press: tray and upgrades", netWorth: TITLE.seniorManager, duckov: "H02 production facility (cash output, per-raid run)" },
  { id: "desk", name: "Manager's Desk", does: "Decor. Somewhere to put your feet up", w: 4, d: 2, cost: 25, mats: { plank: 3 }, maxCount: 1, requires: [], decor: true, duckov: "H02 #26 decoration (no action)" },
  { id: "plant", name: "Potted Palm", does: "Decor. Plant a coconut, get a palm. A bit of green down here", w: 1, d: 1, cost: 10, mats: { coconut: 1 }, maxCount: 3, requires: [], decor: true, duckov: "H02 #26 decoration (no action)" },
];
export const defOf = (id: string) => CATALOG.find((d) => d.id === id);

/** fixtures the vault starts with (Duckov's authored base objects): fixed, never saved, never moved. The start state is
 *  the arrival corner only (PROGRESSION.md section 1) */
export type Starter = { id: StarterId; name: string; x: number; z: number; w: number; d: number; r: number; station: StationId; label: string };
export const STARTERS: Starter[] = [
  { id: "pod", name: "Banana Express", x: -1, z: -12, w: 3, d: 3, r: 0, station: "deploy", label: "Banana Express: pick a destination" },
  { id: "board", name: "Departures board", x: 2, z: -11, w: 2, d: 1, r: 0, station: "deploy", label: "Departures board: pick a destination" },
  { id: "blueprints", name: "Blueprint desk", x: -4, z: -11, w: 2, d: 1, r: 0, station: "blueprints", label: "Blueprint desk: build" },
  { id: "locker", name: "Lockers", x: -8, z: -12, w: 2, d: 1, r: 0, station: "locker", label: "Lockers: your gear" },
  // Uncle Barney's corner (G1.5 row 51): he was living down here before you arrived
  { id: "armchair", name: "Barney's armchair", x: -16, z: -12, w: 2, d: 2, r: 0, station: "barney", label: "Uncle Barney" },
];
/** the alcoves the cast move into (PROGRESSION.md section 5): fixed spots on the back wall, reserved from the start (you
 *  can walk across an empty one, never build on it), their station there once they've arrived. The Fence by Barney (both
 *  old exiles), Sal and Dial side by side east of the round door (cousins) */
export type Alcove = { id: AlcoveId; npc: NpcId; name: string; x: number; z: number; w: number; d: number; r: number; station: StationId; label: string };
export const ALCOVES: Alcove[] = [
  { id: "fence", npc: "fence", name: "Fence's window", x: -13, z: -12, w: 4, d: 2, r: 0, station: "sell", label: "The Fence: sell your haul" },
  { id: "sal", npc: "sal", name: "Sal's desk", x: 10, z: -12, w: 3, d: 2, r: 0, station: "sal", label: "Sal's desk" },
  { id: "radio", npc: "radio", name: "Dial's radio desk", x: 14, z: -12, w: 2, d: 1, r: 0, station: "radio", label: "Dial, the Radio Operator" },
];
export const alcoveOf = (id: string) => ALCOVES.find((a) => a.id === id);
/** the alcoves whose people have moved in */
export const openAlcoves = (save: SaveV1) => ALCOVES.filter((a) => arrived(save, a.npc));
/** where they walk in from: the round vault door at the foot of the hatch stairs (vaultkit.ts NORTH "D", x 5.5..9.5) */
export const DOOR = { x: 7.5, z: -11.6 };
/** where you stand when you arrive (in front of the pod) */
export const SPAWN = { x: 0, z: -8.2 };

// ---------------------------------------------------------------- grid geometry
export const rotFoot = (w: number, d: number, r: number) => (r & 1 ? { w: d, d: w } : { w, d });
/** Duckov BuilderView: round the cursor to a cell, subtract the integer half-footprint */
export function anchorAt(def: { w: number; d: number }, r: number, wx: number, wz: number) {
  const f = rotFoot(def.w, def.d, r);
  return { x: Math.round(wx) - Math.floor(f.w / 2), z: Math.round(wz) - Math.floor(f.d / 2) };
}
/** Duckov BuildingArea: world centre of a footprint whose min-corner cell is (x, z) */
export function centreOf(def: { w: number; d: number }, x: number, z: number, r: number) {
  const f = rotFoot(def.w, def.d, r);
  return { x: x - 0.5 + f.w / 2, z: z - 0.5 + f.d / 2 };
}
/** rotation r turns the model's +z front by r x 90 degrees (three.js rotation.y = r * PI / 2) */
export const frontOf = (r: number) => [[0, 1], [1, 0], [0, -1], [-1, 0]][r & 3] as [number, number];
export function cellsOf(def: { w: number; d: number }, x: number, z: number, r: number) {
  const f = rotFoot(def.w, def.d, r), out: [number, number][] = [];
  for (let i = 0; i < f.w; i++) for (let j = 0; j < f.d; j++) out.push([x + i, z + j]);
  return out;
}
/** the row of cells just in front of the footprint (where you stand to use it) */
export function frontRow(def: { w: number; d: number }, x: number, z: number, r: number) {
  const f = rotFoot(def.w, def.d, r), [fx, fz] = frontOf(r), out: [number, number][] = [];
  if (fz) { const row = fz > 0 ? z + f.d : z - 1; for (let i = 0; i < f.w; i++) out.push([x + i, row]); }
  else { const col = fx > 0 ? x + f.w : x - 1; for (let j = 0; j < f.d; j++) out.push([col, z + j]); }
  return out;
}
export const inArea = (x: number, z: number) => x >= AREA.minX && x <= AREA.maxX && z >= AREA.minZ && z <= AREA.maxZ;
const key = (x: number, z: number) => `${x},${z}`;

export type Item = BaseLayout["items"][number];
type Thing = { uid: number; name: string; def: { w: number; d: number }; x: number; z: number; r: number; station?: StationId; reserved?: boolean };
/** everything with a footprint: the starters, every alcove (moved in or only reserved) and the built facilities */
const things = (base: BaseLayout, skip?: number): Thing[] => [
  ...STARTERS.map((s) => ({ uid: -1, name: s.name, def: s, x: s.x, z: s.z, r: s.r, station: s.station })),
  ...ALCOVES.map((a) => ({ uid: -1, name: a.name, def: a, x: a.x, z: a.z, r: a.r, station: a.station, reserved: true })),
  ...base.items.filter((i) => i.uid !== skip).flatMap((i) => { const d = defOf(i.def); return d ? [{ uid: i.uid, name: d.name, def: d, x: i.x, z: i.z, r: i.r, station: d.station }] : []; }),
];
/** cell -> the name of what stands there, for placement (an alcove counts whether or not anyone has moved in yet) */
export function occupancy(base: BaseLayout, skip?: number) {
  const occ = new Map<string, string>();
  for (const t of things(base, skip)) for (const [cx, cz] of cellsOf(t.def, t.x, t.z, t.r)) occ.set(key(cx, cz), t.reserved ? `reserved:${t.name}` : t.name);
  return occ;
}
/** the cells you can't walk through: starters, built facilities and the alcoves of people who've moved in */
export function walkBlocked(save: SaveV1) {
  const open = new Set(openAlcoves(save).map((a) => a.name)), out = new Set<string>();
  for (const t of things(save.base)) if (!t.reserved || open.has(t.name)) for (const [cx, cz] of cellsOf(t.def, t.x, t.z, t.r)) out.add(key(cx, cz));
  return out;
}
/** the cells of the alcoves nobody has moved into yet (build mode shades them) */
export const reservedCells = (save: SaveV1) => ALCOVES.filter((a) => !arrived(save, a.npc)).flatMap((a) => cellsOf(a, a.x, a.z, a.r).map(([x, z]) => ({ x, z, name: a.name })));
/** flood fill over free cells from the spawn */
function reachable(occ: Map<string, string>) {
  const seen = new Set<string>(), q: [number, number][] = [[Math.round(SPAWN.x), Math.round(SPAWN.z)]];
  if (occ.has(key(q[0][0], q[0][1]))) return seen;
  seen.add(key(q[0][0], q[0][1]));
  while (q.length) {
    const [x, z] = q.pop()!;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz, k = key(nx, nz);
      if (!inArea(nx, nz) || occ.has(k) || seen.has(k)) continue;
      seen.add(k); q.push([nx, nz]);
    }
  }
  return seen;
}

export type CellCheck = { x: number; z: number; ok: boolean };
export type PlaceCheck = { ok: boolean; reason: string; cells: CellCheck[]; front: CellCheck[] };
/** Can `def` stand with its min-corner cell at (x, z) and rotation r? (skip = the uid being moved). Reasons are
 *  player-facing. */
export function checkPlace(base: BaseLayout, def: FacilityDef, x: number, z: number, r: number, skip?: number): PlaceCheck {
  const occ = occupancy(base, skip), cells: CellCheck[] = [], front: CellCheck[] = [];
  let reason = "";
  for (const [cx, cz] of cellsOf(def, x, z, r)) {
    const out = !inArea(cx, cz), hit = occ.get(key(cx, cz));
    cells.push({ x: cx, z: cz, ok: !out && !hit });
    if (!reason && out) reason = "Outside the vault floor";
    if (!reason && hit) reason = hit.startsWith("reserved:") ? `Reserved for the ${hit.slice(9)}` : `Overlaps the ${hit}`;
  }
  if (!reason && cells.some((c) => c.x === Math.round(SPAWN.x) && c.z === Math.round(SPAWN.z))) reason = "Keep the pod's landing spot clear";
  if (!reason) {
    // our walkway rule: with this placed, the spawn must still reach every station's front row (this one's too, and the
    // alcoves of people who haven't moved in yet)
    const after = new Map(occ); for (const c of cells) after.set(key(c.x, c.z), def.name);
    const seen = reachable(after);
    if (!def.decor) for (const [cx, cz] of frontRow(def, x, z, r)) front.push({ x: cx, z: cz, ok: inArea(cx, cz) && seen.has(key(cx, cz)) });
    if (!def.decor && !front.some((c) => c.ok)) reason = "Its front is blocked: leave room to walk up to it";
    if (!reason) for (const t of things(base, skip)) {
      if (!t.station) continue;
      if (!frontRow(t.def, t.x, t.z, t.r).some(([cx, cz]) => seen.has(key(cx, cz)))) { reason = `Blocks the way to the ${t.name}`; break; }
    }
  }
  return { ok: !reason, reason, cells, front };
}

// ---------------------------------------------------------------- materials
/** how many of an item type you have in the stash (what a build can take). Sol's stacking will make this stack-aware:
 *  this is the one place to change */
export const matsHave = (save: SaveV1, id: string) => save.reserved.filter((inst) => itemType(inst) === id).length;
/** each material line of a bill against the stash: have / need */
export const matsRows = (save: SaveV1, mats: Mats) => Object.entries(mats).map(([id, need]) => ({ id, need, have: Math.min(need, matsHave(save, id)) }));
export const matsOk = (save: SaveV1, mats: Mats) => matsRows(save, mats).every((r) => r.have >= r.need);
/** take a bill's materials out of the stash (call only after matsOk); returns the consumed instances */
export function takeMats(save: SaveV1, mats: Mats): string[] {
  const out: string[] = [];
  for (const [id, n] of Object.entries(mats)) for (let k = 0; k < n; k++) out.push(save.reserved.splice(save.reserved.findIndex((inst) => itemType(inst) === id), 1)[0]);
  return out;
}

// ---------------------------------------------------------------- the build transaction
export const builtCount = (base: BaseLayout, id: string) => base.items.filter((i) => i.def === id).length;
export const has = (save: SaveV1, id: FacilityId) => save.base.items.some((i) => i.def === id);
export const tokens = (save: SaveV1, id: string) => save.base.tokens[id] ?? 0;
/** a facility type's level (1 to 1 + levels.length). It stays with the type, so packing up keeps it */
export const levelOf = (save: SaveV1, id: string) => Math.max(1, save.base.levels?.[id] ?? 1);
/** Can you pick this from the catalog? (Duckov BuilderView: count cap, prerequisites, quests, a token or the cost) */
export function canBuild(save: SaveV1, id: string): { ok: boolean; reason: string; free: boolean; cost: number } {
  const def = defOf(id);
  if (!def) return { ok: false, reason: "Unknown facility", free: false, cost: 0 };
  const free = tokens(save, id) > 0, cost = free ? 0 : def.cost;
  if (builtCount(save.base, id) >= def.maxCount) return { ok: false, reason: def.maxCount > 1 ? `All ${def.maxCount} built` : "Already built", free, cost };
  if (free) return { ok: true, reason: "", free, cost }; // a packed-up one (a token) is already yours: no gates, no bill
  const missing = def.requires.filter((r) => !has(save, r));
  if (missing.length) return { ok: false, reason: `Needs the ${missing.map((m) => defOf(m)!.name).join(" and ")}`, free, cost };
  if (def.unlock && !unlocked(save, def.unlock.key)) return { ok: false, reason: def.unlock.reason, free, cost };
  if (def.npc && !arrived(save, def.npc.id)) return { ok: false, reason: def.npc.reason, free, cost };
  if (def.netWorth && title(save) < def.netWorth) return { ok: false, reason: titleReason(def.netWorth), free, cost };
  if (save.money < cost) return { ok: false, reason: `Needs 🍌 ${cost}`, free, cost };
  if (!matsOk(save, def.mats)) return { ok: false, reason: "Needs materials", free, cost };
  return { ok: true, reason: "", free, cost };
}
export type BuildResult = { ok: true; item: Item; paid: number; usedToken: boolean; used: string[] } | { ok: false; reason: string };
/** validate, pay (a token first, otherwise bananas and materials together), then place. Pays exactly once per placed
 *  facility; nothing changes unless all of it can */
export function build(save: SaveV1, id: string, x: number, z: number, r: number): BuildResult {
  const def = defOf(id), can = canBuild(save, id);
  if (!def || !can.ok) return { ok: false, reason: can.reason };
  const at = checkPlace(save.base, def, x, z, r & 3);
  if (!at.ok) return { ok: false, reason: at.reason };
  let used: string[] = [];
  if (can.free) save.base.tokens[id] = tokens(save, id) - 1;
  else {
    if (def.cost && !debit(save, "build", def.cost, { note: id })) return { ok: false, reason: `Needs 🍌 ${def.cost}` };
    used = takeMats(save, def.mats);
    if (used.length) note(save, "build", { in: used, note: `${id} materials` });
  }
  if (!save.base.tokens[id]) delete save.base.tokens[id];
  const item: Item = { uid: save.base.next++, def: id, x, z, r: (r & 3) as Item["r"] };
  save.base.items.push(item);
  if (save.base.pin === id) delete save.base.pin; // the plan is done
  return { ok: true, item, paid: can.free ? 0 : def.cost, usedToken: can.free, used };
}
/** the next level's bill, or null at the top */
export const nextLevel = (save: SaveV1, id: string): LevelDef | null => defOf(id)?.levels?.[levelOf(save, id) - 1] ?? null;
export function canLevel(save: SaveV1, id: string): { ok: boolean; reason: string; next: LevelDef | null } {
  const next = nextLevel(save, id);
  if (!next) return { ok: false, reason: "Top level", next };
  if (!has(save, id as FacilityId)) return { ok: false, reason: "Build it first", next };
  if (save.money < next.cost) return { ok: false, reason: `Needs 🍌 ${next.cost}`, next };
  if (!matsOk(save, next.mats)) return { ok: false, reason: "Needs materials", next };
  return { ok: true, reason: "", next };
}
/** pay a level (bananas and materials together, at once: no timer) */
export function levelUp(save: SaveV1, id: string): boolean {
  const can = canLevel(save, id); if (!can.ok || !can.next) return false;
  if (can.next.cost && !debit(save, "upgrade", can.next.cost, { note: `${id} level ${levelOf(save, id) + 1}` })) return false;
  const used = takeMats(save, can.next.mats); if (used.length) note(save, "upgrade", { in: used, note: `${id} level ${levelOf(save, id) + 1} materials` });
  (save.base.levels ??= {})[id] = levelOf(save, id) + 1;
  if (save.base.pin === `lv:${id}`) delete save.base.pin;
  return true;
}
/** relocate (free, like Duckov's move) */
export function move(save: SaveV1, uid: number, x: number, z: number, r: number): { ok: boolean; reason: string } {
  const item = save.base.items.find((i) => i.uid === uid), def = item && defOf(item.def);
  if (!item || !def) return { ok: false, reason: "Nothing to move" };
  const at = checkPlace(save.base, def, x, z, r & 3, uid);
  if (!at.ok) return at;
  item.x = x; item.z = z; item.r = (r & 3) as Item["r"];
  return { ok: true, reason: "" };
}
/** pack up (Duckov's "return"): the facility goes back into storage as one token; placing it again is free. Money and
 *  materials spent are not paid back. Its level stays with the type. */
export function packUp(save: SaveV1, uid: number): { ok: boolean; def?: FacilityId } {
  const i = save.base.items.findIndex((it) => it.uid === uid);
  if (i < 0) return { ok: false };
  const [item] = save.base.items.splice(i, 1);
  save.base.tokens[item.def] = tokens(save, item.def) + 1;
  return { ok: true, def: item.def as FacilityId };
}

// ---------------------------------------------------------------- the pinned plan (MODS_FINDINGS 2: the wrench badge)
/** the plan you pinned: a facility to build ("bench") or a level to pay ("lv:bench"), or none. Never pinned for you */
export function pinnedPlan(save: SaveV1): { key: string; name: string; mats: Mats } | null {
  const k = save.base.pin; if (!k) return null;
  const lv = k.startsWith("lv:"), def = defOf(lv ? k.slice(3) : k); if (!def) return null;
  if (lv) { const n = nextLevel(save, def.id); return n ? { key: k, name: `${def.name} level ${levelOf(save, def.id) + 1}`, mats: n.mats } : null; }
  return builtCount(save.base, def.id) < def.maxCount ? { key: k, name: def.name, mats: def.mats } : null;
}
/** item type -> how many more the pinned plan needs (only the ones still short) */
export function planNeeds(save: SaveV1): Record<string, number> {
  const p = pinnedPlan(save), out: Record<string, number> = {}; if (!p) return out;
  for (const r of matsRows(save, p.mats)) if (r.have < r.need) out[r.id] = r.need - r.have;
  return out;
}
/** pin a plan, or unpin it if it's already pinned (one at a time) */
export function togglePin(save: SaveV1, key: string) { if (save.base.pin === key) delete save.base.pin; else save.base.pin = key; }
/** the stash items the pinned plan still counts on, kept back from "Sell everything" (up to what it needs) */
export function planKeeps(save: SaveV1, items: readonly string[]): Set<string> {
  const p = pinnedPlan(save), keep = new Set<string>(); if (!p) return keep;
  for (const [id, n] of Object.entries(p.mats)) items.filter((inst) => itemType(inst) === id).slice(0, n).forEach((inst) => keep.add(inst));
  return keep;
}

// ---------------------------------------------------------------- functions that depend on what's built
export const STASH_BASE = 24, STASH_PER_WALL = 12, STASH_PER_SHELF = 8;
/** stash slots (Duckov PlayerStorage capacity + AddPlayerStorage providers): loose loot plus stored gear */
/** Barney clears a shelf for you after "Follow the Crate" (stash:trust) */
export const TRUST_SHELF = 6;
export const stashCapacity = (save: SaveV1) => STASH_BASE + (has(save, "shelf") ? STASH_PER_SHELF * levelOf(save, "shelf") : 0) + STASH_PER_WALL * builtCount(save.base, "stash") + (unlocked(save, "stash:trust") ? TRUST_SHELF : 0);
export const stashUsed = (save: SaveV1) => save.reserved.length + save.locker.length;
export const powered = (save: SaveV1) => has(save, "generator");
/** the workbench's repair price factor by level (1, 0.75, 0.5) */
export const repairFactor = (save: SaveV1) => has(save, "bench") ? [1, 0.75, 0.5][levelOf(save, "bench") - 1] ?? 1 : 1;

/** home crafting (SYSTEMS_PORT H03: immediate craft, inputs from the stash). out "ammo:n" adds rounds. lv = the
 *  station level at which this recipe takes over (a better version of a lower one) */
export type Recipe = { id: string; at: FacilityId; name: string; inputs: Record<string, number>; out: string; n: number; power?: boolean; unlock?: { key: string; reason: string }; lv?: number; replaces?: string };
export const RECIPES: Recipe[] = [
  { id: "bandage", at: "med", name: "2 Banana-Leaf Bandages", inputs: { vine_rope: 1 }, out: "bandage", n: 2 },
  { id: "bandage3", at: "med", name: "3 Banana-Leaf Bandages", inputs: { vine_rope: 1 }, out: "bandage", n: 3, lv: 2, replaces: "bandage" },
  { id: "smoothie", at: "med", name: "Banana Smoothie", inputs: { banana: 2 }, out: "smoothie", n: 1 },
  { id: "firstaid", at: "med", name: "Jungle First-Aid Kit", inputs: { vine_rope: 1, honey_pot: 1 }, out: "firstaid", n: 1, unlock: { key: "recipe:firstaid", reason: "Recipe from Dial's job \"Static on the Line\"" } },
  { id: "rounds8", at: "press", name: "8 rounds of .45", inputs: { spring: 1 }, out: "ammo", n: 8, power: true },
  { id: "rounds12", at: "press", name: "12 rounds of .45", inputs: { spring: 1 }, out: "ammo", n: 12, power: true, lv: 2, replaces: "rounds8" },
  { id: "rounds16", at: "press", name: "16 rounds of .45", inputs: { old_gear: 1 }, out: "ammo", n: 16, power: true },
];
/** the recipes a station shows at its level (a levelled-up recipe replaces the one it improves) */
export function recipesAt(save: SaveV1, at: FacilityId) {
  const lv = levelOf(save, at), list = RECIPES.filter((r) => r.at === at && (r.lv ?? 1) <= lv);
  return list.filter((r) => !list.some((q) => q.replaces === r.id));
}
export function canCraft(save: SaveV1, r: Recipe): { ok: boolean; reason: string } {
  if (!has(save, r.at)) return { ok: false, reason: `Build the ${defOf(r.at)!.name}` };
  if ((r.lv ?? 1) > levelOf(save, r.at)) return { ok: false, reason: `${defOf(r.at)!.name} level ${r.lv}` };
  if (r.power && !powered(save)) return { ok: false, reason: "No power: build the Vault Generator" };
  if (r.unlock && !unlocked(save, r.unlock.key)) return { ok: false, reason: r.unlock.reason };
  for (const [id, n] of Object.entries(r.inputs)) if (save.reserved.filter((inst) => itemType(inst) === id).length < n) return { ok: false, reason: "Not enough in your stash" };
  const grow = r.out === "ammo" ? 0 : r.n - Object.values(r.inputs).reduce((a, b) => a + b, 0);
  if (grow > 0 && stashUsed(save) + grow > stashCapacity(save)) return { ok: false, reason: "Stash full: sell something or build more storage" };
  return { ok: true, reason: "" };
}
/** consume inputs and add outputs in one step; nothing changes unless all of it can */
export function craft(save: SaveV1, id: string): boolean {
  const r = RECIPES.find((q) => q.id === id);
  if (!r || !canCraft(save, r).ok) return false;
  for (const [item, n] of Object.entries(r.inputs)) for (let k = 0; k < n; k++) save.reserved.splice(save.reserved.findIndex(inst => itemType(inst) === item), 1);
  if (r.out === "ammo") save.ammo.ammo45 += r.n; else for (let k = 0; k < r.n; k++) save.reserved.push(own(r.out));
  return true;
}

// ---------------------------------------------------------------- save
export const emptyBase = (): BaseLayout => ({ v: 2, next: 1, items: [], tokens: {}, levels: {} });
/** the stations an old save without a layout already had in the fixed room: the bench and the trophy shelf (the Fence
 *  and Sal were there too: they become arrivals, core/save.ts) */
export function legacyBase(): BaseLayout {
  const b = emptyBase();
  for (const [def, x, z, r] of [["bench", 6, -12, 0], ["trophy", 16, -4, 3]] as const) b.items.push({ uid: b.next++, def, x, z, r });
  return b;
}
/** the people an old layout had built a station for (the Fence's window, Sal's desk, the radio desk): they become
 *  arrivals already seen (research/look/vault/PROGRESSION.md section 6) */
export function legacyArrivals(value: unknown): AlcoveId[] {
  const raw = value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const ids = new Set<string>();
  for (const it of Array.isArray(raw.items) ? raw.items : []) { const d = it !== null && typeof it === "object" ? (it as Record<string, unknown>).def : null; if (typeof d === "string") ids.add(d); }
  const tok = raw.tokens !== null && typeof raw.tokens === "object" && !Array.isArray(raw.tokens) ? raw.tokens as Record<string, unknown> : {};
  for (const [id, n] of Object.entries(tok)) if (typeof n === "number" && n > 0) ids.add(id);
  return ALCOVES.map((a) => a.id).filter((id) => ids.has(id));
}
const int = (v: unknown, lo: number, hi: number): number | null => typeof v === "number" && Number.isSafeInteger(v) && v >= lo && v <= hi ? v : null;
/** validate a saved layout. Anything unknown is dropped (an old Fence's window, Sal's desk or radio desk is an arrival
 *  now: legacyArrivals); anything that no longer fits (overlap, an alcove, out of bounds, over its cap) goes back into
 *  storage as a token, so a bad layout can never lose a paid-for facility. */
export function sanitizeBase(value: unknown): BaseLayout {
  const raw = value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const out = emptyBase();
  const tok = raw.tokens !== null && typeof raw.tokens === "object" && !Array.isArray(raw.tokens) ? raw.tokens as Record<string, unknown> : {};
  for (const [id, n] of Object.entries(tok)) { const c = int(n, 1, 99); if (defOf(id) && c) out.tokens[id] = c; }
  const lv = raw.levels !== null && typeof raw.levels === "object" && !Array.isArray(raw.levels) ? raw.levels as Record<string, unknown> : {};
  for (const [id, n] of Object.entries(lv)) { const d = defOf(id), c = d ? int(n, 2, 1 + (d.levels?.length ?? 0)) : null; if (c) out.levels![id] = c; }
  if (typeof raw.pin === "string" && (defOf(raw.pin) || (raw.pin.startsWith("lv:") && defOf(raw.pin.slice(3))))) out.pin = raw.pin;
  const uids = new Set<number>(); let next = int(raw.next, 1, 1e9) ?? 1;
  for (const it of Array.isArray(raw.items) ? raw.items : []) {
    const o = it !== null && typeof it === "object" ? it as Record<string, unknown> : {};
    const def = typeof o.def === "string" ? defOf(o.def) : undefined;
    if (!def) continue;
    const x = int(o.x, AREA.minX, AREA.maxX), z = int(o.z, AREA.minZ, AREA.maxZ), r = int(o.r, 0, 3);
    let uid = int(o.uid, 1, 1e9);
    if (uid === null || uids.has(uid)) uid = null;
    const fits = x !== null && z !== null && r !== null && builtCount(out, def.id) < def.maxCount && checkPlace(out, def, x, z, r).cells.every((c) => c.ok);
    if (!fits) { out.tokens[def.id] = (out.tokens[def.id] ?? 0) + 1; continue; }
    if (uid === null) uid = Math.max(next, ...uids, 0) + 1;
    uids.add(uid); next = Math.max(next, uid + 1);
    out.items.push({ uid, def: def.id, x: x!, z: z!, r: r as Item["r"] });
  }
  out.next = next;
  return out;
}
