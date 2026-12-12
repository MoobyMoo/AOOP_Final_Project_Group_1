import type { SaveV1 } from "../contracts";
import { wishlistProgress } from "../core/wishlist";
import { ITEMS, itemDef } from "../loot/items";
import { head } from "./plate";
const esc = (text: string) => text.replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
let missingOnly = false;
export function mountWishlistFilters(root: HTMLElement) {
  const toggle = root.querySelector<HTMLInputElement>("[data-wish-missing]");
  if (!toggle) return;
  toggle.checked = missingOnly;
  const apply = () => {
    missingOnly = toggle.checked; let shown = 0;
    root.querySelectorAll<HTMLElement>("[data-wish-complete]").forEach(row => { row.hidden = missingOnly && row.dataset.wishComplete === "true"; if (!row.hidden) shown++; });
    const empty = root.querySelector<HTMLElement>("[data-wish-empty]"); if(empty) empty.hidden = shown > 0;
  };
  toggle.onchange = apply; apply();
}
export function wishlistHtml(save: SaveV1) {
  const entries = wishlistProgress(save);
  return `${head("Supply wishlist", `${entries.length} / 12 items`)}` +
    `<p>Track what you want to bring home. Counts include your pack, equipped items, locker, stash and delivery. Your first three goals appear during raids.</p>` +
    `<button class="v6-btn" data-wish-story>◆ Add missing main story supplies</button><div class="backup-form"><label>Item<select data-wish-item>${Object.values(ITEMS).sort((a, b) => a.name.localeCompare(b.name)).map((i) => `<option value="${i.id}">${esc(i.name)}</option>`).join("")}</select></label>` +
    `<label>Target quantity<input type="number" min="1" max="999" value="1" data-wish-target></label>` +
    `<button class="v6-btn" data-wish-add>Add or update</button></div><p data-wish-status role="status"></p>` +
    '<label><input type="checkbox" data-wish-missing> Only show missing supplies</label>' +
    entries.map((e,i) => `<article class="achievement-card" data-wish-complete="${e.have >= e.target}"><div><h3>${i+1}. ${esc(itemDef(e.item).name)}</h3><p>${e.have} / ${e.target} ${e.have >= e.target ? "· Ready" : "· Still needed"}</p></div>` +
      `<label>Target<input type="number" min="1" max="999" value="${e.target}" data-wish-edit="${e.item}" aria-label="Target quantity for ${esc(itemDef(e.item).name)}"></label><button type="button" class="v6-btn" data-wish-save="${e.item}">Save target</button><button class="v6-btn" data-wish-priority="${e.item}" ${i === 0 ? "disabled" : ""}>↑ Track first</button>` +
      `<button class="v6-btn" data-wish-remove="${e.item}">Remove</button></article>`).join("") +
    `<p data-wish-empty hidden>No wishlist goals match this filter.</p><button class="v6-btn" data-close>Close</button>`;
}
