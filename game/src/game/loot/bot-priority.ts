import { HEALS } from '../combat/weapons';
import { itemType } from './instances';
import { itemDef } from './tables';

import { quantity } from "./stacks";
export function healingValue(inst: string): number {
  const heal = HEALS[itemType(inst)];
  return (heal?.heal ?? 0) * quantity(inst);
}

/** what a pinned station plan still needs counts for this much over an item's value when the pacing bot picks what to
 *  carry: a player chasing a plan picks up the wrench-marked planks over a slightly pricier find
 *  (research/look/vault/PROGRESSION.md; the heal reserve above uses 1000 the same way) */
export const PLAN_BONUS = 500;
/** the plan bonus for an item: while the pack holds fewer of its type than the plan still needs (an item already in
 *  the pack keeps it while the count is within the need) */
export function planBonus(inst: string, pack: readonly string[], needs: Readonly<Record<string, number>>): number {
  const type = itemType(inst), need = needs[type];
  if (!need) return 0;
  const held = pack.filter((item) => itemType(item) === type).length;
  return held < need || (pack.includes(inst) && held <= need) ? PLAN_BONUS : 0;
}
export function lootPriority(inst: string, pack: readonly string[], healingReserve: number): number {
  const healing = pack.reduce((total, item) => total + healingValue(item), 0);
  const protectedHeal = healingValue(inst) > 0 && healing - (pack.includes(inst) ? healingValue(inst) : 0) < healingReserve;
  return itemDef(inst).value + (protectedHeal ? 1000 : 0);
}
