/** Equipment stats and instance helpers are pure and safe in saves/simulations.
 * Runtime/UI API: loot/equipment-actions.ts exports equipFromPack(index), unequip(slot),
 * equipFromLocker(index), stash(index), sellEquip(index), repair(slot), repairAll(), heardEnemies(),
 * drainEquipmentEvents(). Raid swaps take EQUIP_TIME seconds; a hit or roll cancels without consuming loot.
 * Home actions require the bunker and persist immediately. Locker indices identify instances, not item ids.
 */
import type { EnemyStyle, EquipDef, Gear } from "../contracts";
import { EQUIP, PACK_CAPACITY, SLOTS } from "./equipment-data";

export { BOUND_KIT, EQUIP, EQUIP_TIME, EQUIP_MOVE, ENEMY_CRIT, SLOTS } from "./equipment-data";
export type EquipInstance = { id: string; dur: number; uid?: string };
export function parseInst(inst: string): EquipInstance | null {
  if (typeof inst !== "string") return null;
  const match = /^([a-z][a-z0-9_]*)(?:#(-?\d+(?:\.\d+)?))?(?:@([a-zA-Z0-9_-]+))?$/.exec(inst);
  if (!match || !Object.hasOwn(EQUIP, match[1])) return null;
  const dur = match[2] === undefined ? 100 : Number(match[2]);
  if (!Number.isFinite(dur)) return null;
  return {
    id: match[1],
    dur: Math.round(Math.max(0, Math.min(100, dur))),
    ...(match[3] ? { uid: match[3] } : {}),
  };
}
export function fmtInst(id: string, dur = 100): string {
  const parsed = parseInst(id);
  if (!parsed || !Number.isFinite(dur)) throw new Error("Invalid equipment instance");
  const condition = Math.round(Math.max(0, Math.min(100, dur)));
  return (condition === 100 ? parsed.id : `${parsed.id}#${condition}`) + (parsed.uid ? `@${parsed.uid}` : "");
}
export const isEquip = (inst: string): boolean => parseInst(inst) !== null;
export const equipDef = (inst: string | null | undefined): EquipDef | undefined => {
  const parsed = inst ? parseInst(inst) : null;
  return parsed ? EQUIP[parsed.id] : undefined;
};
type GearStats = {
  headArmor: number;
  bodyArmor: number;
  packSlots: number;
  maxWeight: number;
  crit: number;
  critDmg: number;
  aim: number;
  notice: number;
  search: number;
  heal: number;
  hearing: number;
  speed: number;
};
type GearCache = {
  head: string | null;
  face: string | null;
  body: string | null;
  back: string | null;
  ears: string | null;
  stats: GearStats;
};
const gearStatsCache = new WeakMap<Gear, GearCache>();
export function gearStats(gear: Gear): GearStats {
  const cached = gearStatsCache.get(gear);
  if (
    cached &&
    cached.head === gear.head &&
    cached.face === gear.face &&
    cached.body === gear.body &&
    cached.back === gear.back &&
    cached.ears === gear.ears
  )
    return cached.stats;
  const stats: GearStats = {
    headArmor: 0,
    bodyArmor: 0,
    packSlots: 0,
    maxWeight: 0,
    crit: 0,
    critDmg: 1.5,
    aim: 0,
    notice: 1,
    search: 1,
    heal: 1,
    hearing: 0,
    speed: 1,
  };
  for (const slot of SLOTS) {
    const parsed = gear[slot] ? parseInst(gear[slot]!) : null;
    if (!parsed) continue;
    const def = EQUIP[parsed.id];
    if (def.slot !== slot) continue;
    if (parsed.dur > 0) {
      stats.headArmor += def.headArmor ?? 0;
      stats.bodyArmor += def.bodyArmor ?? 0;
    }
    stats.packSlots += def.packSlots ?? 0;
    stats.maxWeight += def.maxWeight ?? 0;
    for (const key of ["crit", "critDmg", "aim"] as const) stats[key] += def.perk?.[key] ?? 0;
    for (const key of ["notice", "search", "heal", "speed"] as const) stats[key] *= def.perk?.[key] ?? 1;
    stats.hearing = Math.max(stats.hearing, def.perk?.hearing ?? 0);
  }
  gearStatsCache.set(gear, {
    head: gear.head,
    face: gear.face,
    body: gear.body,
    back: gear.back,
    ears: gear.ears,
    stats,
  });
  return stats;
}
export function packCapacity(gear: Gear, packLevel: number): number {
  return PACK_CAPACITY.baseSlots + PACK_CAPACITY.slotsPerUpgrade * packLevel + gearStats(gear).packSlots;
}
export function wear(inst: string, hit: number): string {
  const parsed = parseInst(inst);
  if (!parsed || !EQUIP[parsed.id].dur || !Number.isFinite(hit) || hit <= 0) return inst;
  return fmtInst(inst, parsed.dur - Math.max(1, Math.ceil(hit * 0.5)));
}
export function repairCost(inst: string): number {
  const parsed = parseInst(inst);
  if (!parsed || !EQUIP[parsed.id].dur || parsed.dur === 100) return 0;
  return Math.ceil(((100 - parsed.dur) / 100) * Math.max(10, EQUIP[parsed.id].value * 0.4));
}
export function saleValue(inst: string): number {
  const parsed = parseInst(inst);
  return parsed && !EQUIP[parsed.id].bound ? Math.floor((EQUIP[parsed.id].value * parsed.dur) / 100) : 0;
}
export const visualGear = (gear: Gear): Gear =>
  Object.fromEntries(SLOTS.map((slot) => [slot, gear[slot] ? (parseInst(gear[slot]!)?.id ?? null) : null])) as Gear;
function loadoutRoll(seed: number, salt: number) {
  let value = (seed ^ Math.imul(salt, 0x9e3779b9)) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x21f0aaad);
  value = Math.imul(value ^ (value >>> 15), 0x735a2d97);
  return ((value ^ (value >>> 15)) >>> 0) / 4294967296;
}
export function enemyGear(seed: number, kind: EnemyStyle["kind"]): Gear {
  const gear: Gear = { head: null, face: null, body: null, back: null, ears: null };
  if (kind === "brute") gear.head = "coconut_helmet";
  if (kind === "bandit") {
    const helmet = loadoutRoll(seed, 1);
    gear.head = helmet < 0.12 ? "pot_helmet" : helmet < 0.2 ? "hardhat" : null;
    if (loadoutRoll(seed, 2) < 0.2) gear.face = "banditmask";
    if (loadoutRoll(seed, 3) < 0.16) gear.body = "peel_jacket";
    if (loadoutRoll(seed, 4) < 0.3) gear.back = "sack";
  }
  return gear;
}
