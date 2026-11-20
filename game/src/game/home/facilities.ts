// The vault's build rules (G1.5 row 17; SYSTEMS_PORT H01/H02, POLISH_FINDINGS 11; research/look/vault/PROGRESSION.md).
// Pure rules, no three.js: the data is in home/catalog.ts, home/basebuild.ts draws it, home/bunker.ts runs the
// stations, core/save.ts persists the layout.
//
// Duckov mechanism, ported (BuildingArea / BuilderView / BuildingManager, POLISH_FINDINGS 11):
//  - free placement on an integer grid, 1 cell = 1 m, anchors x -16..16 and z -12..12 (33 x 25 = 825 cells).
//  - four rotations in 90 degree steps; odd turns swap the footprint's width and depth.
//  - the cursor rounds to a cell, then the integer half-footprint is subtracted: that is the anchor (min corner) cell.
//    World centre = (x - 0.5 + w / 2, z - 0.5 + d / 2).
//  - a placement checks area bounds and occupied cells (authored fixtures count as occupied); the build checks the
//    count cap, prerequisite buildings, quests and payment: money and item costs together (SYSTEMS_PORT H01). A
//    building token pays first, otherwise the cost.
//  - returning (packing up) a building removes it and gives back one token of that type, not the raw cost. Moving is
//    free. Saves keep id, grid cell, rotation and tokens.
// Ours on top (POLISH_FINDINGS 11 rules; PROGRESSION.md): a walkway check (every station's front row, and every
// alcove's, must stay reachable from the pod on foot); the alcoves the cast move into, reserved from the start; paid
// levels with no timers; one pinned plan whose missing materials get the wrench badge (MODS_FINDINGS 2).
// Everything here reads and writes one save: unlocks, levels and the pin are per save, never global.
import type { BaseLayout, SaveV1 } from "../contracts";
import { own } from "../loot/instances";
import { countItems, takeUnits, insertStack } from "../loot/stacks";
import { arrived, unlocked } from "../core/quests";
import { titleReason } from "../core/networth";
import { debit, note, title } from "../core/wallet";
import {
  ALCOVES,
  AREA,
  CATALOG,
  REPAIR_FACTOR,
  RECIPES,
  SPAWN,
  STARTERS,
  STASH_BASE,
  STASH_PER_SHELF,
  STASH_PER_WALL,
  TRUST_SHELF,
  type AlcoveId,
  type FacilityDef,
  type FacilityId,
  type LevelDef,
  type Mats,
  type Recipe,
  type StationId,
} from "./catalog";

export { ALCOVES, AREA, CATALOG, RECIPES, SPAWN, STARTERS, STASH_PER_SHELF } from "./catalog";
export type { AlcoveId, FacilityDef, FacilityId, Mats, StationId } from "./catalog";

export const defOf = (id: string) => CATALOG.find((d) => d.id === id);
/** the alcoves whose people have moved in (this save) */
export const openAlcoves = (save: SaveV1) => ALCOVES.filter((a) => arrived(save, a.npc));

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
const frontOf = (r: number) =>
  [
    [0, 1],
    [1, 0],
    [0, -1],
    [-1, 0],
  ][r & 3] as [number, number];
export function cellsOf(def: { w: number; d: number }, x: number, z: number, r: number) {
  const f = rotFoot(def.w, def.d, r),
    out: [number, number][] = [];
  for (let i = 0; i < f.w; i++) for (let j = 0; j < f.d; j++) out.push([x + i, z + j]);
  return out;
}
/** the row of cells just in front of the footprint (where you stand to use it) */
export function frontRow(def: { w: number; d: number }, x: number, z: number, r: number) {
  const f = rotFoot(def.w, def.d, r),
    [fx, fz] = frontOf(r),
    out: [number, number][] = [];
  if (fz) {
    const row = fz > 0 ? z + f.d : z - 1;
    for (let i = 0; i < f.w; i++) out.push([x + i, row]);
  } else {
    const col = fx > 0 ? x + f.w : x - 1;
    for (let j = 0; j < f.d; j++) out.push([col, z + j]);
  }
  return out;
}
const inArea = (x: number, z: number) => x >= AREA.minX && x <= AREA.maxX && z >= AREA.minZ && z <= AREA.maxZ;
const key = (x: number, z: number) => `${x},${z}`;

export type Item = BaseLayout["items"][number];
type Foot = { w: number; d: number };
type Thing = { name: string; def: Foot; x: number; z: number; r: number; station?: StationId; alcove?: AlcoveId };
/** everything with a footprint: the starters, every alcove (moved in or only reserved) and the built facilities */
function things(base: BaseLayout, skip?: number): Thing[] {
  const starters = STARTERS.map((s) => ({ name: s.name, def: s, x: s.x, z: s.z, r: s.r, station: s.station }));
  const alcoves = ALCOVES.map((a) => ({
    name: a.name,
    def: a,
    x: a.x,
    z: a.z,
    r: a.r,
    station: a.station,
    alcove: a.id,
  }));
  const built = base.items
    .filter((i) => i.uid !== skip)
    .flatMap((i) => {
      const d = defOf(i.def);
      return d ? [{ name: d.name, def: d, x: i.x, z: i.z, r: i.r, station: d.station }] : [];
    });
  return [...starters, ...alcoves, ...built];
}
const RESERVED = "reserved:";
/** cell -> the name of what stands there, for placement (an alcove counts whether or not anyone has moved in yet) */
function occupancy(base: BaseLayout, skip?: number) {
  const occ = new Map<string, string>();
  for (const t of things(base, skip)) {
    const name = t.alcove ? RESERVED + t.name : t.name;
    for (const [cx, cz] of cellsOf(t.def, t.x, t.z, t.r)) occ.set(key(cx, cz), name);
  }
  return occ;
}
/** the cells you can't walk through: starters, built facilities and the alcoves of people who've moved in */
export function walkBlocked(save: SaveV1) {
  const open = new Set(openAlcoves(save).map((a) => a.id)),
    out = new Set<string>();
  for (const t of things(save.base)) {
    if (t.alcove && !open.has(t.alcove)) continue;
    for (const [cx, cz] of cellsOf(t.def, t.x, t.z, t.r)) out.add(key(cx, cz));
  }
  return out;
}
/** the cells of the alcoves nobody has moved into yet (build mode shades them) */
export function reservedCells(save: SaveV1) {
  const empty = ALCOVES.filter((a) => !arrived(save, a.npc));
  return empty.flatMap((a) => cellsOf(a, a.x, a.z, a.r).map(([x, z]) => ({ x, z, name: a.name })));
}
/** flood fill over free cells from the spawn */
function reachable(occ: Map<string, string>) {
  const seen = new Set<string>(),
    q: [number, number][] = [[Math.round(SPAWN.x), Math.round(SPAWN.z)]];
  if (occ.has(key(q[0][0], q[0][1]))) return seen;
  seen.add(key(q[0][0], q[0][1]));
  while (q.length) {
    const [x, z] = q.pop()!;
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = x + dx,
        nz = z + dz,
        k = key(nx, nz);
      if (!inArea(nx, nz) || occ.has(k) || seen.has(k)) continue;
      seen.add(k);
      q.push([nx, nz]);
    }
  }
  return seen;
}

type CellCheck = { x: number; z: number; ok: boolean };
export type PlaceCheck = { ok: boolean; reason: string; cells: CellCheck[]; front: CellCheck[] };
/** why a cell can't take a footprint, or "" */
function cellReason(cx: number, cz: number, hit: string | undefined) {
  if (!inArea(cx, cz)) return "Outside the vault floor";
  if (!hit) return "";
  return hit.startsWith(RESERVED) ? `Reserved for ${hit.slice(RESERVED.length)}` : `Overlaps the ${hit}`;
}
/** our walkway rule: with this placed, the spawn must still reach its own front row and every station's (alcoves of
 *  people who haven't moved in yet included) */
function walkwayReason(
  base: BaseLayout,
  def: FacilityDef,
  at: [number, number, number],
  occ: Map<string, string>,
  cells: CellCheck[],
  front: CellCheck[],
  skip?: number,
) {
  const [x, z, r] = at,
    after = new Map(occ);
  for (const c of cells) after.set(key(c.x, c.z), def.name);
  const seen = reachable(after);
  if (!def.decor) {
    for (const [cx, cz] of frontRow(def, x, z, r)) {
      front.push({ x: cx, z: cz, ok: inArea(cx, cz) && seen.has(key(cx, cz)) });
    }
    if (!front.some((c) => c.ok)) return "Its front is blocked: leave room to walk up to it";
  }
  for (const t of things(base, skip)) {
    if (!t.station) continue;
    const reached = frontRow(t.def, t.x, t.z, t.r).some(([cx, cz]) => seen.has(key(cx, cz)));
    if (!reached) return `Blocks the way to ${t.alcove ? t.name : `the ${t.name}`}`;
  }
  return "";
}
/** Can `def` stand with its min-corner cell at (x, z) and rotation r? (skip = the uid being moved). Reasons are
 *  player-facing. */
export function checkPlace(
  base: BaseLayout,
  def: FacilityDef,
  x: number,
  z: number,
  r: number,
  skip?: number,
): PlaceCheck {
  const occ = occupancy(base, skip),
    cells: CellCheck[] = [],
    front: CellCheck[] = [];
  let reason = "";
  for (const [cx, cz] of cellsOf(def, x, z, r)) {
    const why = cellReason(cx, cz, occ.get(key(cx, cz)));
    cells.push({ x: cx, z: cz, ok: !why });
    reason ||= why;
  }
  const onSpawn = cells.some((c) => c.x === Math.round(SPAWN.x) && c.z === Math.round(SPAWN.z));
  if (!reason && onSpawn) reason = "Keep the pod's landing spot clear";
  if (!reason) reason = walkwayReason(base, def, [x, z, r], occ, cells, front, skip);
  return { ok: !reason, reason, cells, front };
}

/** the first free spot for a facility, scanning out from the middle of the floor (the pacing bot places this way) */
export function findSpot(base: BaseLayout, def: FacilityDef): { x: number; z: number } | null {
  for (let ring = 0; ring <= Math.max(AREA.maxX, AREA.maxZ); ring++) {
    for (let x = -ring; x <= ring; x++) {
      for (let z = -ring; z <= ring; z++) {
        if (Math.max(Math.abs(x), Math.abs(z)) !== ring) continue;
        if (checkPlace(base, def, x, z, 0).ok) return { x, z };
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------- materials
export const matsHave = (save: SaveV1, id: string) => countItems(save.reserved, id);
/** each material line of a bill against the stash: have / need */
export function matsRows(save: SaveV1, mats: Mats) {
  return Object.entries(mats).map(([id, need]) => ({ id, need, have: Math.min(need, matsHave(save, id)) }));
}
export const matsOk = (save: SaveV1, mats: Mats) => matsRows(save, mats).every((r) => r.have >= r.need);
/** take a bill's materials out of the stash (call only after matsOk); returns the consumed instances */
export function takeMats(save: SaveV1, mats: Mats): string[] {
  if (!matsOk(save, mats)) throw new Error("Insufficient materials");
  const out: string[] = [];
  for (const [id, n] of Object.entries(mats)) {
    out.push(...takeUnits(save.reserved, id, n));
  }
  return out;
}

// ---------------------------------------------------------------- the build transaction
export const builtCount = (base: BaseLayout, id: string) => base.items.filter((i) => i.def === id).length;
export const has = (save: SaveV1, id: FacilityId) => save.base.items.some((i) => i.def === id);
export const tokens = (save: SaveV1, id: string) => save.base.tokens[id] ?? 0;
/** a facility type's level (1 to 1 + levels.length). It stays with the type, so packing up keeps it */
export const levelOf = (save: SaveV1, id: string) => Math.max(1, save.base.levels?.[id] ?? 1);
export type CanBuild = { ok: boolean; reason: string; free: boolean; cost: number };
/** the gate that still stops a blueprint (buildings, a job, someone moving in, a title), or "" */
function gateReason(save: SaveV1, def: FacilityDef) {
  const missing = def.requires.filter((r) => !has(save, r));
  if (missing.length) return `Needs the ${missing.map((m) => defOf(m)!.name).join(" and ")}`;
  if (def.netWorth && title(save) < def.netWorth) return titleReason(def.netWorth);
  if (def.unlock && !unlocked(save, def.unlock.key)) return def.unlock.reason;
  if (def.npc && !arrived(save, def.npc.id)) return def.npc.reason;
  return "";
}
/** Can you pick this from the catalog? (Duckov BuilderView: count cap, prerequisites, quests, a token or the cost) */
export function canBuild(save: SaveV1, id: string): CanBuild {
  const def = defOf(id);
  if (!def) return { ok: false, reason: "Unknown facility", free: false, cost: 0 };
  const free = tokens(save, id) > 0,
    cost = free ? 0 : def.cost;
  const no = (reason: string) => ({ ok: false, reason, free, cost });
  const full = def.maxCount > 1 ? `All ${def.maxCount} built` : "Already built";
  if (builtCount(save.base, id) >= def.maxCount) return no(full);
  if (free) return { ok: true, reason: "", free, cost }; // a packed-up one is already yours: no gates, no bill
  const gate = gateReason(save, def);
  if (gate) return no(gate);
  if (save.money < cost) return no(`Needs 🍌 ${cost}`);
  if (!matsOk(save, def.mats)) return no("Needs materials");
  return { ok: true, reason: "", free, cost };
}
export type BuildResult =
  { ok: true; item: Item; paid: number; usedToken: boolean; used: string[] } | { ok: false; reason: string };
/** pay a fresh build's bill: bananas, then the materials (each movement ledgered); false if the bananas fail */
function payBuild(save: SaveV1, def: FacilityDef): string[] | null {
  if (def.cost && !debit(save, "build", def.cost, { note: def.id })) return null;
  const used = takeMats(save, def.mats);
  if (used.length) note(save, "build", { in: used, note: `${def.id} materials` });
  return used;
}
/** validate, pay (a token first, otherwise bananas and materials together), then place. Pays exactly once per placed
 *  facility; nothing changes unless all of it can */
export function build(save: SaveV1, id: string, x: number, z: number, r: number): BuildResult {
  const def = defOf(id),
    can = canBuild(save, id);
  if (!def || !can.ok) return { ok: false, reason: can.reason };
  const at = checkPlace(save.base, def, x, z, r & 3);
  if (!at.ok) return { ok: false, reason: at.reason };
  let used: string[] = [];
  if (can.free) save.base.tokens[id] = tokens(save, id) - 1;
  else {
    const paid = payBuild(save, def);
    if (!paid) return { ok: false, reason: `Needs 🍌 ${def.cost}` };
    used = paid;
  }
  if (!save.base.tokens[id]) delete save.base.tokens[id];
  const item: Item = { uid: save.base.next++, def: id, x, z, r: (r & 3) as Item["r"] };
  save.base.items.push(item);
  if (save.base.pin === id) delete save.base.pin; // the plan is done
  return { ok: true, item, paid: can.free ? 0 : def.cost, usedToken: can.free, used };
}

// ---------------------------------------------------------------- levels (paid at once: no timers)
/** the next level's bill, or null at the top */
export const nextLevel = (save: SaveV1, id: string): LevelDef | null =>
  defOf(id)?.levels?.[levelOf(save, id) - 1] ?? null;
export function canLevel(save: SaveV1, id: string): { ok: boolean; reason: string; next: LevelDef | null } {
  const next = nextLevel(save, id);
  if (!next) return { ok: false, reason: "Top level", next };
  if (!has(save, id as FacilityId)) return { ok: false, reason: "Build it first", next };
  if (save.money < next.cost) return { ok: false, reason: `Needs 🍌 ${next.cost}`, next };
  if (!matsOk(save, next.mats)) return { ok: false, reason: "Needs materials", next };
  return { ok: true, reason: "", next };
}
/** pay a level: bananas and materials together, at once, or nothing */
export function levelUp(save: SaveV1, id: string): boolean {
  const can = canLevel(save, id);
  if (!can.ok || !can.next) return false;
  const to = levelOf(save, id) + 1;
  if (can.next.cost && !debit(save, "upgrade", can.next.cost, { note: `${id} level ${to}` })) return false;
  const used = takeMats(save, can.next.mats);
  if (used.length) note(save, "upgrade", { in: used, note: `${id} level ${to} materials` });
  (save.base.levels ??= {})[id] = to;
  if (save.base.pin === `lv:${id}`) delete save.base.pin;
  return true;
}

// ---------------------------------------------------------------- moving and packing up
/** relocate (free, like Duckov's move) */
export function move(save: SaveV1, uid: number, x: number, z: number, r: number): { ok: boolean; reason: string } {
  const item = save.base.items.find((i) => i.uid === uid),
    def = item && defOf(item.def);
  if (!item || !def) return { ok: false, reason: "Nothing to move" };
  const at = checkPlace(save.base, def, x, z, r & 3, uid);
  if (!at.ok) return at;
  item.x = x;
  item.z = z;
  item.r = (r & 3) as Item["r"];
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
export type Plan = { key: string; name: string; mats: Mats };
/** the plan you pinned: a facility to build ("bench") or a level to pay ("lv:bench"), or none. Never pinned for you */
export function pinnedPlan(save: SaveV1): Plan | null {
  const k = save.base.pin;
  if (!k) return null;
  const lv = k.startsWith("lv:"),
    def = defOf(lv ? k.slice(3) : k);
  if (!def) return null;
  if (!lv) return builtCount(save.base, def.id) < def.maxCount ? { key: k, name: def.name, mats: def.mats } : null;
  const n = nextLevel(save, def.id);
  return n ? { key: k, name: `${def.name} level ${levelOf(save, def.id) + 1}`, mats: n.mats } : null;
}
/** pin a plan, or unpin it if it's already pinned (one at a time) */
export function togglePin(save: SaveV1, key: string) {
  if (save.base.pin === key) delete save.base.pin;
  else save.base.pin = key;
}
// ---------------------------------------------------------------- functions that depend on what's built
/** stash slots (Duckov PlayerStorage capacity + AddPlayerStorage providers): loose loot plus stored gear */
export function stashCapacity(save: SaveV1) {
  const shelves = has(save, "shelf") ? STASH_PER_SHELF * levelOf(save, "shelf") : 0;
  const walls = STASH_PER_WALL * builtCount(save.base, "stash");
  return STASH_BASE + shelves + walls + (unlocked(save, "stash:trust") ? TRUST_SHELF : 0);
}
export const stashUsed = (save: SaveV1) => save.reserved.length + save.locker.length;
export const powered = (save: SaveV1) => has(save, "generator");
/** the workbench's repair price factor by level */
export const repairFactor = (save: SaveV1) =>
  has(save, "bench") ? (REPAIR_FACTOR[levelOf(save, "bench") - 1] ?? 1) : 1;

/** the recipes a station shows at its level (a levelled-up recipe replaces the one it improves) */
export function recipesAt(save: SaveV1, at: FacilityId) {
  const lv = levelOf(save, at),
    list = RECIPES.filter((r) => r.at === at && (r.lv ?? 1) <= lv);
  return list.filter((r) => !list.some((q) => q.replaces === r.id));
}
export function canCraft(save: SaveV1, r: Recipe): { ok: boolean; reason: string } {
  const no = (reason: string) => ({ ok: false, reason });
  if (!has(save, r.at)) return no(`Build the ${defOf(r.at)!.name}`);
  if ((r.lv ?? 1) > levelOf(save, r.at)) return no(`${defOf(r.at)!.name} level ${r.lv}`);
  if (r.power && !powered(save)) return no("No power: build the Vault Generator");
  if (r.unlock && !unlocked(save, r.unlock.key)) return no(r.unlock.reason);
  if (!matsOk(save, r.inputs)) return no("Not enough in your stash");
  const preview = [...save.reserved];
  for (const [item, count] of Object.entries(r.inputs)) takeUnits(preview, item, count);
  if (r.out !== "ammo") {
    for (let index = 0; index < r.n; index++) insertStack(preview, own(r.out));
  }
  if (preview.length + save.locker.length > stashCapacity(save)) {
    return no("Stash full: sell something or build more storage");
  }
  return { ok: true, reason: "" };
}
/** consume inputs and add outputs in one step; nothing changes unless all of it can */
export function craft(save: SaveV1, id: string): boolean {
  const r = RECIPES.find((q) => q.id === id);
  if (!r || !canCraft(save, r).ok) return false;
  takeMats(save, r.inputs);
  if (r.out === "ammo") save.ammo.ammo45 += r.n;
  else for (let index = 0; index < r.n; index++) insertStack(save.reserved, own(r.out));
  return true;
}

// ---------------------------------------------------------------- save
export const emptyBase = (): BaseLayout => ({ v: 2, next: 1, items: [], tokens: {}, levels: {} });
/** the stations an old save without a layout already had in the fixed room: the bench and the trophy shelf (the Fence
 *  and Sal were there too: they become arrivals, core/save.ts) */
export function legacyBase(): BaseLayout {
  const b = emptyBase();
  b.items.push({ uid: b.next++, def: "bench", x: 6, z: -12, r: 0 });
  b.items.push({ uid: b.next++, def: "trophy", x: 16, z: -4, r: 3 });
  return b;
}
const record = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
/** the people an old layout had built a station for (the Fence's window, Sal's desk, the radio desk): they become
 *  arrivals already seen (PROGRESSION.md section 6) */
export function legacyArrivals(value: unknown): AlcoveId[] {
  const raw = record(value),
    ids = new Set<string>();
  for (const it of Array.isArray(raw.items) ? raw.items : []) {
    const d = record(it).def;
    if (typeof d === "string") ids.add(d);
  }
  for (const [id, n] of Object.entries(record(raw.tokens))) if (typeof n === "number" && n > 0) ids.add(id);
  return ALCOVES.map((a) => a.id).filter((id) => ids.has(id));
}
const int = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= lo && v <= hi ? v : null;
/** paid levels, kept within each facility's range */
function sanitizeLevels(value: unknown, out: BaseLayout) {
  for (const [id, n] of Object.entries(record(value))) {
    const d = defOf(id),
      c = d ? int(n, 2, 1 + (d.levels?.length ?? 0)) : null;
    if (c) out.levels![id] = c;
  }
}
const validPin = (v: unknown) => typeof v === "string" && !!defOf(v.startsWith("lv:") ? v.slice(3) : v);
/** validate a saved layout. Anything unknown is dropped (an old Fence's window, Sal's desk or radio desk is an arrival
 *  now: legacyArrivals); anything that no longer fits (overlap, an alcove, out of bounds, over its cap) goes back into
 *  storage as a token, so a bad layout can never lose a paid-for facility. */
export function sanitizeBase(value: unknown): BaseLayout {
  const raw = record(value),
    out = emptyBase();
  for (const [id, n] of Object.entries(record(raw.tokens))) {
    const c = int(n, 1, 99);
    if (defOf(id) && c) out.tokens[id] = c;
  }
  sanitizeLevels(raw.levels, out);
  if (validPin(raw.pin)) out.pin = raw.pin as string;
  const uids = new Set<number>();
  let next = int(raw.next, 1, 1e9) ?? 1;
  for (const it of Array.isArray(raw.items) ? raw.items : []) {
    const o = record(it),
      def = typeof o.def === "string" ? defOf(o.def) : undefined;
    if (!def) continue;
    const x = int(o.x, AREA.minX, AREA.maxX),
      z = int(o.z, AREA.minZ, AREA.maxZ),
      r = int(o.r, 0, 3);
    let uid = int(o.uid, 1, 1e9);
    if (uid === null || uids.has(uid)) uid = null;
    const placed = x !== null && z !== null && r !== null;
    const room = placed && builtCount(out, def.id) < def.maxCount;
    const fits = room && checkPlace(out, def, x, z, r).cells.every((c) => c.ok);
    if (!fits) {
      out.tokens[def.id] = (out.tokens[def.id] ?? 0) + 1;
      continue;
    }
    if (uid === null) uid = Math.max(next, ...uids, 0) + 1;
    uids.add(uid);
    next = Math.max(next, uid + 1);
    out.items.push({ uid, def: def.id, x: x!, z: z!, r: r as Item["r"] });
  }
  out.next = next;
  return out;
}
