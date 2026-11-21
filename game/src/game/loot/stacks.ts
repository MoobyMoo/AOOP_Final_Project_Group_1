import { instanceBody, instanceId, itemType, own, stackCount } from "./instances";
import { AMMO_STACKS, ITEM_STACK_LIMITS } from "./stack-data";

const MAX_CACHE = 8192;
const unitIdsCache = new Map<string, readonly string[]>();
const unitKeysCache = new Map<string, readonly string[]>();

export const quantity = (inst: string): number => {
  return stackCount(inst, AMMO_STACKS[itemType(inst)]?.pickup ?? 1);
};
/** strip trailing `-u<digits>` provenance suffix without RegExp allocation */
export function unitSource(unit: string): string {
  const idx = unit.lastIndexOf("-u");
  if (idx < 0 || idx + 2 >= unit.length) return unit;
  for (let i = idx + 2; i < unit.length; i++) {
    const code = unit.charCodeAt(i);
    if (code < 48 || code > 57) return unit;
  }
  return unit.slice(0, idx);
}
export function unitIds(inst: string): readonly string[] {
  const cached = unitIdsCache.get(inst);
  if (cached) return cached;
  const identity = instanceId(inst);
  if (!identity) throw new Error(`Unowned stack: ${inst}`);
  const count = quantity(inst);
  let units: string[];
  if (identity.startsWith("units__")) {
    units = identity.slice(7).split("__");
    if (units.length !== count || (count > 1 && new Set(units).size !== count))
      throw new Error(`Invalid stack provenance: ${inst}`);
  } else if (count === 1) {
    units = [`${identity}-u0`];
  } else {
    units = Array.from({ length: count }, (_, index) => `${identity}-u${index}`);
    if (units.length !== count) throw new Error(`Invalid stack provenance: ${inst}`);
  }
  if (unitIdsCache.size >= MAX_CACHE) unitIdsCache.clear();
  unitIdsCache.set(inst, units);
  return units;
}
export function unitKeysOf(inst: string): readonly string[] {
  const cached = unitKeysCache.get(inst);
  if (cached) return cached;
  const type = itemType(inst),
    units = unitIds(inst),
    keys = new Array<string>(units.length);
  for (let i = 0; i < units.length; i++) keys[i] = `${type}:${units[i]}`;
  if (unitKeysCache.size >= MAX_CACHE) unitKeysCache.clear();
  unitKeysCache.set(inst, keys);
  return keys;
}
export function unitKeys(items: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < items.length; i++) {
    const keys = unitKeysOf(items[i]);
    for (let j = 0; j < keys.length; j++) out.push(keys[j]);
  }
  return out;
}
export function fromUnits(inst: string, units: readonly string[]): string {
  if (!units.length) throw new Error("Empty stack");
  return `${instanceBody(inst).replace(/~[0-9]+$/, "")}~${units.length}@units__${units.join("__")}`;
}
export function splitStack(inst: string, count: number): [string, string | null] {
  inst = own(inst);
  const units = unitIds(inst);
  if (!Number.isSafeInteger(count) || count < 1 || count > units.length) throw new Error("Invalid split quantity");
  if (count === units.length) return [inst, null];
  return [fromUnits(inst, units.slice(0, count)), fromUnits(inst, units.slice(count))];
}
export function stackLimit(inst: string): number {
  if (instanceBody(inst).includes("#")) return 1;
  const type = itemType(inst);
  return AMMO_STACKS[type]?.limit ?? ITEM_STACK_LIMITS[type] ?? 1;
}
export function insertStack(items: string[], incoming: string, slots = Infinity): string | null {
  let remaining: string | null = own(incoming);
  const limit = stackLimit(incoming);
  if (limit > 1)
    for (let index = 0; index < items.length && remaining; index++) {
      const existing = items[index];
      if (itemType(existing) !== itemType(remaining) || stackLimit(existing) !== limit) continue;
      const room = limit - quantity(existing);
      if (room <= 0) continue;
      const [moved, rest] = splitStack(remaining, Math.min(room, quantity(remaining)));
      items[index] = fromUnits(existing, [...unitIds(existing), ...unitIds(moved)]);
      remaining = rest;
    }
  while (remaining && items.length < slots) {
    const [moved, rest] = splitStack(remaining, Math.min(limit, quantity(remaining)));
    items.push(moved);
    remaining = rest;
  }
  return remaining;
}
export function mergeStacks(items: readonly string[]): string[] {
  const merged: string[] = [];
  for (const inst of items) insertStack(merged, inst);
  return merged;
}
export const countItems = (items: readonly string[], type?: string): number =>
  items.reduce((sum, inst) => sum + (!type || itemType(inst) === type ? quantity(inst) : 0), 0);
export function extractUnits(items: string[], keys: ReadonlySet<string>): string[] {
  const taken: string[] = [];
  for (let index = 0; index < items.length; index++) {
    const inst = items[index],
      units = unitIds(inst),
      type = itemType(inst);
    const moved = units.filter((unit) => keys.has(`${type}:${unit}`));
    if (!moved.length) continue;
    taken.push(moved.length === units.length ? inst : fromUnits(inst, moved));
    const rest = units.filter((unit) => !keys.has(`${type}:${unit}`));
    if (rest.length) items[index] = fromUnits(inst, rest);
    else items.splice(index--, 1);
  }
  return taken;
}
export function takeUnits(items: string[], type: string, count: number): string[] {
  if (!Number.isSafeInteger(count) || count < 0 || countItems(items, type) < count)
    throw new Error(`Insufficient ${type}`);
  const taken: string[] = [];
  for (let index = 0; index < items.length && count > 0; index++) {
    if (itemType(items[index]) !== type) continue;
    const [moved, rest] = splitStack(items[index], Math.min(count, quantity(items[index])));
    taken.push(moved);
    count -= quantity(moved);
    if (rest) items[index] = rest;
    else items.splice(index--, 1);
  }
  return taken;
}
export function canInsert(items: readonly string[], inst: string, slots: number): boolean {
  return insertStack([...items], inst, slots) === null;
}
