import { HEALS } from "../combat/weapons";
import { FOODS } from "../core/survival-data";
import { itemType } from "../loot/instances";
import { PET_FOOD } from "../loot/pet-food-data";

export function itemEffectSummary(item: string, healModifier = 1) {
  const type = itemType(item), food = FOODS[type], heal = HEALS[type];
  if (Object.hasOwn(PET_FOOD, type)) {
    const meal = PET_FOOD[type as keyof typeof PET_FOOD];
    return `Pet food only · Pet hunger +${meal.hunger} · Pet XP +${meal.xp}`;
  }
  if (!food && !heal) return "";
  const effects = [
    ["Health", Math.round((heal?.heal ?? 0) * healModifier)],
    ["Energy", food?.energy ?? 0], ["Water", food?.water ?? 0],
  ] as const;
  const text = effects.filter(([, value]) => value > 0).map(([label, value]) => `${label} +${value}`);
  return text.length ? `${text.join(" · ")} · ${heal?.time ?? food.time}s` : "";
}
