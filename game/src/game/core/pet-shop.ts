import type { SaveV1 } from "../contracts";
import { PET_FOOD } from "./pets";
import { FOODS } from "./survival-data";
import { debit } from "./wallet";
import { stashCapacity, stashUsed } from "../home/facilities";
import { own } from "../loot/instances";
import { canInsert, insertStack } from "../loot/stacks";

const slotsForFood = (save: SaveV1) => save.reserved.length + Math.max(0, stashCapacity(save) - stashUsed(save));
export function petFoodOffer(save: SaveV1, type: string) {
  const food = Object.hasOwn(PET_FOOD, type) ? FOODS[type] : undefined;
  if (!food) return { ok: false, price: 0, reason: "Choose a food from the pet shop." };
  if (save.activeRaid) return { ok: false, price: food.price, reason: "Return to the vault before shopping." };
  if (save.money < food.price) return { ok: false, price: food.price, reason: `Need ${food.price - save.money} more bananas.` };
  if (!canInsert(save.reserved, type, slotsForFood(save))) return { ok: false, price: food.price, reason: "Stash full. Free storage space before buying." };
  return { ok: true, price: food.price, reason: "Stored in your stash after purchase." };
}

/** The new item, wallet charge and receipt belong to the same save transaction. */
export function buyPetFood(save: SaveV1, type: string) {
  const offer = petFoodOffer(save, type);
  if (!offer.ok) return null;
  const next = structuredClone(save), item = own(type);
  if (insertStack(next.reserved, item, slotsForFood(next))) return null;
  if (!debit(next, "pet", offer.price, { in: [item], note: `food:${type}` })) return null;
  return next;
}
