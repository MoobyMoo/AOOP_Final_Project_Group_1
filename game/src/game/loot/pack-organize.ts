import { itemDef } from "./items";
import { itemType } from "./instances";
import { PET_FOOD } from "./pet-food-data";
import { FOODS } from "../core/survival-data";
export function packPurpose(inst: string) {
  const type = itemType(inst), kind = itemDef(inst).kind;
  return Object.hasOwn(PET_FOOD, type) ? "7 Pet supplies" : FOODS[type] ? "2 Food and drink" :
    kind === "heal" ? "1 Medical" : kind === "ammo" ? "3 Ammunition" :
    kind === "gun" || kind === "attachment" || kind === "wear" ? "4 Equipment" :
    kind === "key" || kind === "note" ? "5 Investigation" : "6 Materials and valuables";
}
export const comparePackPurpose = (a: string, b: string) => packPurpose(a).localeCompare(packPurpose(b)) || itemType(a).localeCompare(itemType(b));
