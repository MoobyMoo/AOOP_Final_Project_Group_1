import { G, type Player } from "../core/state";
import { canSwitch, switchTo } from "../combat/arsenal";
import { cancelReload } from "../combat/reload";
import { autoBind, quickStack } from "./quickslots";

const selections = new WeakMap<Player, number>();
/** null holds the player's current gun; otherwise a stable quick-slot index (0–5). */
export const selectedQuick = (hero: Player): number | null => selections.get(hero) ?? null;
export const resetHeldItems = (hero: Player) => { selections.delete(hero); };

export function selectHandSlot(hero: Player, slot: number) {
  if (!Number.isInteger(slot) || slot < 0 || slot > 7 || !canSwitch(hero)) return false;
  if (slot < 2) {
    const gun = slot as 0 | 1;
    if (!G.save.guns[gun]) return false;
    const changed = gun !== hero.slot ? switchTo(hero, gun) : selectedQuick(hero) !== null;
    if (!changed) return false;
    selections.delete(hero); hero.drawT = 0;
  } else {
    if (!quickStack(slot - 2) || selectedQuick(hero) === slot - 2) return false;
    selections.set(hero, slot - 2);
  }
  cancelReload(hero); hero.burstLeft = 0; hero.pullAt = -Infinity;
  return true;
}

export function cycleHeldItem(hero: Player, direction: 1 | -1) {
  if (!canSwitch(hero)) return false;
  autoBind();
  const quick = selectedQuick(hero), current = quick === null ? hero.slot : quick + 2;
  for (let step = 1; step <= 8; step++) {
    const slot = (current + step * direction + 8) % 8;
    if (slot < 2 ? !!G.save.guns[slot as 0 | 1] : !!quickStack(slot - 2)) return selectHandSlot(hero, slot);
  }
  return false;
}
