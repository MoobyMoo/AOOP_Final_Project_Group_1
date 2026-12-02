import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { wishlistProgress } from "../core/wishlist";
import { itemDef } from "../loot/items";
import { hud } from "./hudport";
import "./wishlist-hud.css";
let nextUpdate = 0;
let element: HTMLElement | null = null;
const previous = new Map<string, number>();
export function updateWishlistHud() {
  if (performance.now() < nextUpdate && element?.isConnected) return;
  nextUpdate = performance.now() + 250;
  const parent = document.querySelector<HTMLElement>(".ui-ref.h3");
  if (!parent) return;
  const goals = wishlistProgress(G.save, localPlayer().pack);
  if (!goals.length) { element?.remove(); element = null; previous.clear(); return; }
  if (!element?.isConnected) {
    element = document.createElement("aside"); element.className = "wishlist-hud";
    parent.appendChild(element); previous.clear();
  }
  const text = "Supply wishlist\n" + goals.slice(0, 3).map((goal) => `${itemDef(goal.item).name}: ${goal.have}/${goal.target}`).join("\n") +
    (goals.length > 3 ? `\n+${goals.length - 3} more goals` : "");
  if (element.textContent !== text) element.textContent = text;
  for (const goal of goals) {
    const before = previous.get(goal.item);
    if (before !== undefined && before < goal.target && goal.have >= goal.target) hud.toast(`Wishlist ready: ${itemDef(goal.item).name}`, "done");
    previous.set(goal.item, goal.have);
  }
}
