import type { Gear, WearSlot } from "../contracts";
import { petPower } from "../core/pets";
import {
  packCapacity,
  BOUND_KIT,
  EQUIP_MOVE,
  EQUIP_TIME,
  SLOTS,
  equipDef,
  fmtInst,
  gearStats,
  parseInst,
  repairCost,
  saleValue,
  wear,
} from "./equipment";
import { G, flat } from "../core/state";
import { save } from "../core/save";
import { credit, debit } from "../core/wallet";
import { armorMult } from "../combat/weapons";
import { attachmentDef } from "./attachments";
import type { Player } from "../core/state";

export { EQUIP_MOVE };
const currentGear = (hero: Player) => (G.scene === "bunker" ? G.save.gear : hero.gear);
const capacity = (gear: Gear) => packCapacity(gear, G.save.upgrades.pack);
const event = (hero: Player, entry: Player["equipmentEvents"][number]) => {
  hero.equipmentEvents.push(entry);
  if (hero.equipmentEvents.length > 64) hero.equipmentEvents.shift();
};
function returnBound(inst: string) {
  if (!G.save.locker.includes(inst)) G.save.locker.push(inst);
}
export function refreshEquipment(hero: Player) {
  const gear = currentGear(hero);
  hero.packSlots = capacity(gear);
  hero.rig?.setGear?.(gear); // raw instances everywhere: the rig strips "#dur" and dulls broken pieces
}
export function drainEquipmentEvents(hero: Player) {
  return hero.equipmentEvents.splice(0);
}
export function interruptEquip(hero: Player) {
  if (!hero.equipping) return;
  event(hero, { type: "interrupted", slot: hero.equipping.slot, inst: hero.equipping.inst });
  hero.equipping = null;
}
function canSwap(hero: Player, inst: string, source: "pack" | "worn"): boolean {
  const def = equipDef(inst);
  if (!def) return false;
  const old = hero.gear[def.slot];
  const next = { ...hero.gear, [def.slot]: source === "pack" ? inst : null };
  const count = hero.pack.length + (source === "pack" ? -1 : 0) + (old && !equipDef(old)?.bound ? 1 : 0);
  return count <= capacity(next);
}
export function equipFromPack(hero: Player, index: number): boolean {
  const inst = hero.pack[index],
    def = equipDef(inst);
  if (
    !Number.isInteger(index) ||
    !def ||
    def.bound ||
    G.scene !== "raid" ||
    !hero.alive ||
    hero.equipping ||
    hero.rollT >= 0 ||
    hero.useItem ||
    hero.zipping ||
    !canSwap(hero, inst, "pack")
  )
    return false;
  hero.equipping = { inst, slot: def.slot, source: "pack", t: 0, time: EQUIP_TIME };
  return true;
}
export function unequip(hero: Player, slot: WearSlot): boolean {
  if (!SLOTS.includes(slot)) return false;
  const gear = currentGear(hero),
    inst = gear[slot];
  if (!inst) return false;
  if (G.scene === "bunker") {
    if (equipDef(inst)?.bound) returnBound(inst);
    else G.save.locker.push(inst);
    G.save.gear = { ...gear, [slot]: null };
    hero.gear = { ...G.save.gear };
    refreshEquipment(hero);
    save(G.save);
    return true;
  }
  if (
    G.scene !== "raid" ||
    !hero.alive ||
    hero.equipping ||
    hero.rollT >= 0 ||
    hero.useItem ||
    hero.zipping ||
    !canSwap(hero, inst, "worn")
  )
    return false;
  hero.equipping = { inst, slot, source: "worn", t: 0, time: EQUIP_TIME };
  return true;
}
export function updateEquipment(hero: Player, dt: number) {
  const action = hero.equipping;
  if (!action) return;
  if (G.scene !== "raid" || !hero.alive || hero.rollT >= 0 || hero.zipping) {
    interruptEquip(hero);
    return;
  }
  action.t += dt;
  if (action.t < action.time) return;
  const index = hero.pack.indexOf(action.inst);
  if (
    (action.source === "pack" ? index < 0 : hero.gear[action.slot] !== action.inst) ||
    !canSwap(hero, action.inst, action.source)
  ) {
    interruptEquip(hero);
    return;
  }
  const old = hero.gear[action.slot];
  if (action.source === "pack") hero.pack.splice(index, 1);
  if (old) {
    if (equipDef(old)?.bound) returnBound(old);
    else {
      hero.pack.push(old);
      // the piece taken off takes the cell of the one put on (Duckov swaps them in place)
      const cell = hero.cells.indexOf(action.inst);
      if (cell >= 0 && action.source === "pack") hero.cells[cell] = old;
    }
  }
  hero.gear = { ...hero.gear, [action.slot]: action.source === "pack" ? action.inst : null };
  hero.equipping = null;
  refreshEquipment(hero);
  event(hero, { type: "equipped", slot: action.slot, inst: action.inst });
}
export function collectEquipment(hero: Player, inst: string): "packed" | "equipping" | "full" {
  const def = equipDef(inst);
  if (!def || def.bound || hero.pack.length >= hero.packSlots) return "full";
  hero.pack.push(inst);
  if (!hero.gear[def.slot] && equipFromPack(hero, hero.pack.length - 1)) return "equipping";
  return "packed";
}
/** armorScale < 1: a blunt blow (the foreman's fists, a thrown crate) counts only part of the armour */
export function protectPlayerHit(hero: Player, rawDamage: number, crit: boolean, armorScale = 1): number {
  interruptEquip(hero);
  const stats = gearStats(hero.gear),
    armor = (crit ? stats.headArmor : stats.bodyArmor) * armorScale;
  const damage = Math.max(1, Math.round(rawDamage * armorMult(armor)));
  if (armor > 0)
    for (const slot of crit ? (["head", "face"] as const) : (["body"] as const)) {
      const inst = hero.gear[slot],
        def = equipDef(inst);
      if (!inst || !def || (crit ? (def.headArmor ?? 0) : (def.bodyArmor ?? 0)) <= 0) continue;
      const next = wear(inst, rawDamage);
      hero.gear[slot] = next;
      if (parseInst(inst)!.dur > 0 && parseInst(next)!.dur === 0)
        event(hero, {
          type: "broken",
          slot,
          inst: next,
          message:
            slot === "head" ? "Helmet cracked!" : slot === "face" ? "Face armor cracked!" : "Body armor cracked!",
        });
    }
  event(hero, { type: "hit", crit, damage });
  return damage;
}
export function equipFromLocker(hero: Player, index: number): boolean {
  if (G.scene !== "bunker" || !Number.isInteger(index)) return false;
  const inst = G.save.locker[index],
    def = equipDef(inst);
  if (!def) return false;
  G.save.locker.splice(index, 1);
  const old = G.save.gear[def.slot];
  if (old) {
    if (equipDef(old)?.bound) returnBound(old);
    else G.save.locker.push(old);
  }
  G.save.gear = { ...G.save.gear, [def.slot]: inst };
  hero.gear = { ...G.save.gear };
  refreshEquipment(hero);
  save(G.save);
  return true;
}
export function stash(hero: Player, index: number): boolean {
  if (G.scene !== "bunker" || !Number.isInteger(index) || !equipDef(hero.pack[index])) return false;
  const inst = hero.pack.splice(index, 1)[0];
  if (equipDef(inst)?.bound) returnBound(inst);
  else G.save.locker.push(inst);
  save(G.save);
  return true;
}
export function sellEquip(index: number): number {
  if (G.scene !== "bunker" || !Number.isInteger(index)) return 0;
  const inst = G.save.locker[index],
    def = equipDef(inst),
    att = attachmentDef(inst);
  if ((!def || def.bound) && !att) return 0;
  const value = att ? att.value : saleValue(inst);
  G.save.locker.splice(index, 1);
  credit(G.save, "gearSale", value, { in: [inst] });
  save(G.save);
  return value;
}
export function repair(hero: Player, slot: WearSlot): boolean {
  if (G.scene !== "bunker" || !SLOTS.includes(slot)) return false;
  const inst = G.save.gear[slot],
    cost = inst ? repairCost(inst) : 0;
  if (!inst || cost <= 0 || !debit(G.save, "repair", cost, { note: slot })) return false;
  G.save.gear[slot] = fmtInst(inst);
  hero.gear = { ...G.save.gear };
  refreshEquipment(hero);
  save(G.save);
  return true;
}
/** repair everything worn and stored; factor = the workbench's price by level (home/facilities.ts repairFactor) */
export function repairAll(hero: Player, factor = 1): number {
  if (G.scene !== "bunker") return 0;
  const worn = [...Object.values(G.save.gear), ...G.save.locker];
  const full = worn.reduce<number>((total, inst) => total + (inst ? repairCost(inst) : 0), 0);
  const cost = Math.ceil(full * factor);
  if (!cost || !debit(G.save, "repair", cost, { note: "all" })) return 0;
  for (const slot of SLOTS)
    if (G.save.gear[slot] && repairCost(G.save.gear[slot]!) > 0) G.save.gear[slot] = fmtInst(G.save.gear[slot]!);
  G.save.locker = G.save.locker.map((inst) => (repairCost(inst) > 0 ? fmtInst(inst) : inst));
  hero.gear = { ...G.save.gear };
  refreshEquipment(hero);
  save(G.save);
  return cost;
}
const NO_HEARD: { id: number; x: number; z: number }[] = [];
export function heardEnemies(hero: Player): { id: number; x: number; z: number }[] {
  if (G.scene !== "raid") return NO_HEARD;
  const range = gearStats(hero.gear).hearing + (hero.local ? petPower(G.save, "owl") * 6 : 0);
  if (range <= 0) return NO_HEARD;
  const out: { id: number; x: number; z: number }[] = [];
  for (const enemy of G.enemies)
    if (!enemy.down && enemy.vel.lengthSq() > 0.25 && flat(enemy.p, hero.pp) <= range)
      out.push({ id: enemy.id, x: enemy.p.x, z: enemy.p.z });
  return out;
}
export function loseWornEquipment(hero: Player): string[] {
  interruptEquip(hero);
  const lost: string[] = [];
  for (const slot of SLOTS) {
    const inst = hero.gear[slot];
    if (!inst || equipDef(inst)?.bound) continue;
    lost.push(inst);
    hero.gear[slot] = null;
  }
  refreshEquipment(hero);
  return lost;
}
export function restoreBoundKit(hero: Player) {
  for (const slot of SLOTS) {
    const starter = BOUND_KIT[slot];
    if (hero.gear[slot] || !starter) continue;
    const index = G.save.locker.findIndex((inst) => equipDef(inst)?.id === starter);
    if (index >= 0) hero.gear[slot] = G.save.locker.splice(index, 1)[0];
  }
}
export function betterEquipment(candidate: string, worn: string | null): boolean {
  const def = equipDef(candidate);
  if (!def || def.bound) return false;
  if (!worn) return true;
  const other = equipDef(worn),
    condition = parseInst(candidate)!.dur > 0,
    oldCondition = parseInst(worn)!.dur > 0;
  const armor = condition ? (def.headArmor ?? 0) + (def.bodyArmor ?? 0) : 0;
  const oldArmor = oldCondition ? (other?.headArmor ?? 0) + (other?.bodyArmor ?? 0) : 0;
  return armor > oldArmor || (armor === oldArmor && (def.packSlots ?? 0) > (other?.packSlots ?? 0));
}
