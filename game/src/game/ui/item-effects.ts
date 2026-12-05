import { HEALS } from "../combat/weapons";
import { FOODS } from "../core/survival-data";
import { itemType } from "../loot/instances";

export function itemEffectSummary(item: string, healModifier = 1) {
  const type = itemType(item), food = FOODS[type], heal = HEALS[type];
  if (!food && !heal) return "";
  const effects = [
    ["Health", Math.round((heal?.heal ?? 0) * healModifier)],
    ["Energy", food?.energy ?? 0], ["Water", food?.water ?? 0],
  ] as const;
  const text = effects.filter(([, value]) => value > 0).map(([label, value]) => `${label} +${value}`);
  return text.length ? `${text.join(" · ")} · ${heal?.time ?? food.time}s` : "";
}
