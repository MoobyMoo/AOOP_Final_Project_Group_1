import type { SaveV1 } from "../contracts";
import { FOODS, SURVIVAL } from "../core/survival-data";
import { usefulConsumable } from "../core/consumables";
import { iconHtml } from "../ui/itemicon";
import { consumableFacts } from "../ui/survival-hud";
import { itemDef } from "../loot/items";
import { own } from "../loot/instances";
import { countItems, insertStack } from "../loot/stacks";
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
      return (
        `<div class="row">${iconHtml(type,36)}<b>${itemDef(type).name} ×${count}</b><ul class="facts">${facts}</ul>` +
        `<button data-a="food:use:${type}"${disabled}>Use (${food.time}s)</button><small>${reason}</small></div>`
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
  if (!save.salMovedIn || !["banana", "coconut"].includes(type)) return false;
  const food = FOODS[type];
  const inventory = [...save.reserved];
  const slots = stashCapacity(save) - stashUsed(save) + inventory.length;
  if (insertStack(inventory, own(type), slots)) return false;
  if (!debit(save, "shop", food.price)) return false;
  save.reserved = inventory;
  return true;
}
