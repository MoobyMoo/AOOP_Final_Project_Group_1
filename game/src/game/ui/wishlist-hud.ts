import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { wishlistProgress } from "../core/wishlist";
import { itemDef } from "../loot/items";
import { hud } from "./hudport";
import { iconHtml } from "./itemicon";
import { esc } from "../story/dialogue";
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
  const missing=goals.filter(g=>g.have<g.target), visible=missing.length?missing:goals;
  if (!goals.length) { element?.remove(); element = null; previous.clear(); return; }
  if (!element?.isConnected) {
    element = document.createElement("aside"); element.className = "wishlist-hud";
    element.innerHTML='<details><summary></summary><div></div></details>';
    parent.appendChild(element); previous.clear();
  }
  const summary=`Supply wishlist · ${goals.filter(g=>g.have>=g.target).length}/${goals.length} ready`;
  if(element.querySelector("summary")!.textContent!==summary)element.querySelector("summary")!.textContent=summary;
  const html=visible.slice(0,3).map(goal=>`<div class="wishlist-hud-row">${iconHtml(goal.item,26)}<span>${esc(itemDef(goal.item).name)}<small>${goal.have}/${goal.target} ${goal.have>=goal.target?"✓":""}</small><progress max="${goal.target}" value="${Math.min(goal.target,goal.have)}" aria-label="${esc(itemDef(goal.item).name)}"></progress></span></div>`).join("")+(visible.length>3?`<small>+${visible.length-3} more goals</small>`:"");
  const body=element.querySelector("details>div")!;if(body.innerHTML!==html)body.innerHTML=html;
  for (const goal of goals) {
    const before = previous.get(goal.item);
    if (before !== undefined && before < goal.target && goal.have >= goal.target) hud.toast(`Wishlist ready: ${itemDef(goal.item).name}`, "done");
    previous.set(goal.item, goal.have);
  }
}
