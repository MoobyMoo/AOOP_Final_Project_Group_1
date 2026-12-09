import type { SaveV1 } from "../contracts";
import { wishlistProgress } from "../core/wishlist";
import { ITEMS, itemDef } from "../loot/items";
import { head } from "./plate";
const esc = (text: string) => text.replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export function wishlistHtml(save: SaveV1) {
  const entries = wishlistProgress(save);
  return `${head("Supply wishlist", `${entries.length} / 12 items`)}` +
    `<p>Track what you want to bring home. Counts include your pack, equipped items, locker, stash and delivery. Your first three goals appear during raids.</p>` +
    `<button class="v6-btn" data-wish-story>◆ Add missing main story supplies</button><div class="backup-form"><label>Item<select data-wish-item>${Object.values(ITEMS).sort((a, b) => a.name.localeCompare(b.name)).map((i) => `<option value="${i.id}">${esc(i.name)}</option>`).join("")}</select></label>` +
    `<label>Target quantity<input type="number" min="1" max="999" value="1" data-wish-target></label>` +
    `<button class="v6-btn" data-wish-add>Add or update</button></div><p data-wish-status role="status"></p>` +
    entries.map((e,i) => `<article class="achievement-card"><div><h3>${i+1}. ${esc(itemDef(e.item).name)}</h3><p>${e.have} / ${e.target} ${e.have >= e.target ? "· Ready" : "· Still needed"}</p></div>` +
      `<button class="v6-btn" data-wish-priority="${e.item}" ${i === 0 ? "disabled" : ""}>↑ Track first</button>` +
      `<button class="v6-btn" data-wish-remove="${e.item}">Remove</button></article>`).join("") +
    `<button class="v6-btn" data-close>Close</button>`;
}
