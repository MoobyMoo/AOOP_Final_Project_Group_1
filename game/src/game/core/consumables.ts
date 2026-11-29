import { HEALS } from "../combat/weapons";
import { itemType } from "../loot/instances";
import { splitStack } from "../loot/stacks";
import { restorePreview, restoreSurvival, type SurvivalState } from "./survival";
import { SURVIVAL } from "./survival-data";

export function consumablePreview(type: string, state: SurvivalState, hp: number, maxHp: number, modifier = 1) {
  const heal = Math.round((HEALS[type]?.heal ?? 0) * modifier);
  const healed = Math.max(0, Math.min(maxHp - hp, heal));
  return { ...restorePreview(state, type), healed, wastedHeal: heal - healed };
}
export function usefulConsumable(type: string, state: SurvivalState, hp: number, maxHp: number): boolean {
  if (!HEALS[type]) return false;
  const preview = consumablePreview(type, state, hp, maxHp);
  return preview.energy + preview.water + preview.healed > 0;
}
export function nextConsumable(pack: string[], state: SurvivalState, hp: number, maxHp: number) {
  return pack.find((item) => usefulConsumable(itemType(item), state, hp, maxHp));
}
export function completeUse(
  inventory: string[],
  inst: string,
  state: SurvivalState,
  hp: number,
  maxHp: number,
  modifier: number,
) {
  const index = inventory.indexOf(inst);
  const type = itemType(inst);
  if (index < 0 || !HEALS[type]) return null;
  const preview = consumablePreview(type, state, hp, maxHp, modifier);
  const [used, rest] = splitStack(inst, 1);
  if (rest) inventory[index] = rest;
  else inventory.splice(index, 1);
  restoreSurvival(state, type);
  return { ...preview, used, hp: Math.min(maxHp, hp + preview.healed) };
}
/** what a finished use says over your head: whole numbers, only the meters that moved. The meters drain continuously,
 *  so the raw amounts are fractional (Moo, 2026-11-28: "+12.659999999999997 energy") */
export function useResultText(r: { healed: number; energy: number; water: number }): string {
  const parts: [number, string][] = [
    [r.healed, "HP"],
    [r.energy, "energy"],
    [r.water, "water"],
  ];
  return parts
    .map(([n, label]) => [Math.round(n), label] as const)
    .filter(([n]) => n > 0)
    .map(([n, label]) => `+${n} ${label}`)
    .join(" ");
}
export function preparationFood(state: SurvivalState, inRaid = false): string | null {
  const threshold = inRaid ? SURVIVAL.botUseBelow : SURVIVAL.botPrepareBelow;
  if (state.energy >= threshold && state.water >= threshold) return null;
  return state.water < threshold ? "coconut" : "banana";
}
export function foodForDeficit(items: readonly string[], state: SurvivalState, inRaid = false): string | undefined {
  const threshold = inRaid ? SURVIVAL.botUseBelow : SURVIVAL.botPrepareBelow;
  return items.find((inst) => {
    const restored = restorePreview(state, itemType(inst));
    return (state.energy < threshold && restored.energy >= 15) || (state.water < threshold && restored.water >= 15);
  });
}
