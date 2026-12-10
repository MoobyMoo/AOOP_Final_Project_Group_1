import type { SaveV1 } from "../contracts";
import { FOODS, SURVIVAL } from "../core/survival-data";
import { usefulConsumable } from "../core/consumables";
import { iconHtml } from "../ui/itemicon";
import { consumableFacts } from "../ui/survival-hud";
import { itemDef } from "../loot/items";
import { own } from "../loot/instances";
import { countItems, insertStack, canInsert } from "../loot/stacks";
import { stashCapacity, stashUsed } from "./facilities";
import { debit } from "../core/wallet";

export function suppliesHtml(save: SaveV1, busy: boolean): string {
  const rows = Object.entries(FOODS)
    .map(([type, food]) => {
      const count = countItems(save.reserved, type);
      const useful=usefulConsumable(type,save.survival,100,100);
      const disabled = !count || busy || !useful ? " disabled" : "";
      const reason = !count ? "No stash stock" : busy ? "Finish or cancel the current use first" : !useful ? "Already replenished; keep this serving for an expedition" : "Ready to use";
      const facts = consumableFacts(type, save.survival, 100, 100);
      const offer = basicFoodOffer(save,type);
      return (
        `<div class="row">${iconHtml(type,36)}<b>${itemDef(type).name} ×${count}</b><ul class="facts">${facts}</ul>` +
        `<button data-a="food:use:${type}"${disabled}>Use (${food.time}s)</button><small>${reason}</small>` +
        (["banana","coconut"].includes(type) ? `<button data-a="food:buy:${type}" ${busy||!offer.ok ? "disabled" : ""}>Buy 1 · ${offer.price} bananas</button><small>${offer.reason}</small>` : "") + '</div>'
      );
    })
    .join("");
  return (
    `<header><h2>Supplies for the next raid</h2></header>` +
    `<p>Energy ${save.survival.energy.toFixed(1)}/100, water ${save.survival.water.toFixed(1)}/100.</p>` +
    `<p>The vault replenishes energy and water to ${SURVIVAL.homeFloor}. Save unnecessary servings for expeditions.</p><div class="rows">${rows}</div>` +
    `<p class="supply-use">${busy ? "Using supplies. Space or Cancel interrupts without consuming." : ""}</p>` +
    (busy ? `<button data-a="food:cancel">Cancel</button>` : "") +
    (save.salMovedIn ? `<p>Sal sells basic supplies at his stall.</p>` : `<p>Find food and drink in raid crates.</p>`)
  );
}
export function buyFood(save: SaveV1, type: string): boolean {
  if (!basicFoodOffer(save,type).ok) return false;
  const food = FOODS[type];
  const inventory = [...save.reserved];
  const slots = stashCapacity(save) - stashUsed(save) + inventory.length;
  if (insertStack(inventory, own(type), slots)) return false;
  if (!debit(save, "shop", food.price)) return false;
  save.reserved = inventory;
  return true;
}
export function basicFoodOffer(save: SaveV1,type:string) {
  const food = Object.hasOwn(FOODS,type) ? FOODS[type] : undefined;
  if(!food||!["banana","coconut"].includes(type))return {ok:false,price:0,reason:"Not sold as a basic supply."};
  if(save.activeRaid||!save.salMovedIn)return {ok:false,price:food.price,reason:"Sal must be available at the vault to sell this supply."};
  if(save.money<food.price)return {ok:false,price:food.price,reason:`Need ${food.price-save.money} more bananas.`};
  if(!canInsert(save.reserved,type,save.reserved.length+Math.max(0,stashCapacity(save)-stashUsed(save))))return {ok:false,price:food.price,reason:"Free stash space before buying."};
  return {ok:true,price:food.price,reason:"Purchase stores one serving in your stash."};
}
