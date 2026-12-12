import { sanitizeWishlist, type WishlistEntry } from "../core/wishlist";
import type { ItemDef, SaveV1 } from "../contracts";
import { itemDiscoveries } from "../core/item-codex";
import { ITEMS, itemDef } from "../loot/items";
import { iconHtml } from "../ui/itemicon";
import { head } from "./plate";
import { countItems } from "../loot/stacks";
import { CONTAINERS } from "../loot/containers";
import { itemEffectSummary } from "../ui/item-effects";
import { PET_FOOD } from "../loot/pet-food-data";
export const codexContainerSources = (item: string) => Object.values(CONTAINERS).filter(c => (c.pool[item] ?? 0) > 0).map(c => c.label);
function currentItems(save: SaveV1) {
  return [...save.locker,...save.reserved,...(save.delivery ?? []),...(save.activeRaid?.pack ?? save.pack ?? []),
    ...Object.values(save.activeRaid?.gear ?? save.gear).filter((i): i is string => !!i),
    ...(save.activeRaid?.guns ?? save.guns).flatMap(g => g ? [g.inst,...Object.values(g.atts).filter((i): i is string => !!i)] : []),
    ...(save.boundWeapons?.briefcase ? [save.boundWeapons.briefcase] : [])];
}

const esc = (text: string) => text.replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const categories: Record<ItemDef["kind"], string> = {
  gun: "Weapons", wear: "Equipment", attachment: "Equipment", ammo: "Ammo", heal: "Supplies",
  part: "Materials", sell: "Valuables", key: "Keys", note: "Notes", lockbox: "Lockboxes",
};
const uses: Record<ItemDef["kind"], string> = {
  gun: "Equip in a weapon slot. Load the matching ammunition before firing.",
  wear: "Wear in its matching equipment slot. Check condition before a raid.",
  attachment: "Fit to a compatible weapon attachment slot.",
  ammo: "Used to reload weapons of the matching caliber.",
  heal: "Use from your pack or a quick slot to restore health or survival needs.",
  part: "Keep for crafting, construction or jobs. Check the required materials before selling.",
  sell: "Trade for bananas, or keep for jobs and recipes that request this item.",
  key: "Opens its matching lock or route. Some exits consume their required key.",
  note: "Read for story information and clues.",
  lockbox: "Take to the Fence to inspect the opening requirements and possible contents.",
};
const categoryOf = (item: ItemDef) => Object.hasOwn(PET_FOOD,item.id) ? "Pet supplies" : categories[item.kind];
const useOf = (item: ItemDef) => Object.hasOwn(PET_FOOD,item.id) ? "Feed to a companion in the pet nursery. The player cannot consume this food." : uses[item.kind];
const PAGE_SIZE = 12;

export function itemCodexHtml(save: SaveV1) {
  const known = itemDiscoveries(save, true).length;
  return `${head("Item codex", `${known} / ${Object.keys(ITEMS).length} discovered`)}` +
    `<p class="dim">Items you have owned stay discovered after you sell, use or lose them.</p>` +
    `<div class="codex-controls"><label>Search<input type="search" data-codex-search maxlength="80" placeholder="Search discovered items"></label>` +
    `<label>Category<select data-codex-category><option value="">All categories</option>` +
    [...new Set([...Object.values(categories),"Pet supplies"])].map((name) => `<option>${name}</option>`).join("") +
    `</select></label><label>Show<select data-codex-show><option value="known">Discovered</option>` +
    `<option value="owned">Currently owned</option><option value="unknown">Undiscovered</option></select></label><label>Sort<select data-codex-sort><option value="name">Name</option><option value="value">Base value: highest first</option><option value="weight">Weight: lightest first</option></select></label></div>` +
    `<p data-codex-wish-status role="status"></p><div data-codex-results aria-live="polite"></div><button type="button" class="v6-btn" data-close>Close</button>`;
}

export function mountItemCodex(root: HTMLElement, save: SaveV1, onWishlist?: (entries:WishlistEntry[])=>boolean) {
  const known = new Set(itemDiscoveries(save, true));
  const owned = currentItems(save);
  const search = root.querySelector<HTMLInputElement>("[data-codex-search]")!;
  const category = root.querySelector<HTMLSelectElement>("[data-codex-category]")!;
  const show = root.querySelector<HTMLSelectElement>("[data-codex-show]")!;
  const sort=root.querySelector<HTMLSelectElement>("[data-codex-sort]")!;
  const unitOf=(item:ItemDef)=>itemDef(item.kind==="ammo"?`${item.id}~1`:item.id);
  const results = root.querySelector<HTMLElement>("[data-codex-results]")!;
  let page = 0;
  function render() {
    const query = search.value.trim().toLocaleLowerCase("en");
    const unknown = show.value === "unknown";
    sort.disabled=unknown;
    const matches = Object.values(ITEMS).filter((item) =>
      known.has(item.id) !== unknown && (show.value !== "owned" || countItems(owned,item.id) > 0) && (!category.value || categoryOf(item) === category.value) &&
      (!query || (!unknown && `${item.name} ${categoryOf(item)} ${useOf(item)} ${itemEffectSummary(item.id)}`.toLocaleLowerCase("en").includes(query))))
      .sort((a, b) => unknown?0:(sort.value==="value"?unitOf(b).value-unitOf(a).value:sort.value==="weight"?(unitOf(a).weight??0)-(unitOf(b).weight??0):0)||a.name.localeCompare(b.name,"en"));
    const pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
    page = Math.min(page, pages - 1);
    const rows = matches.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((item) => {
      if (unknown) return `<article class="codex-item unknown"><h3>Unknown item</h3><p>Find more supplies during raids to discover this entry.</p></article>`;
      const unit = itemDef(item.kind === "ammo" ? `${item.id}~1` : item.id);
      const sources = codexContainerSources(item.id);
      return `<article class="codex-item">${iconHtml(item.id, 44)}<h3>${esc(item.name)}</h3>` +
        `<p class="dim">${categoryOf(item)} · ${esc(item.rarity)} · Owned ${countItems(owned,item.id)}</p><p>${useOf(item)}</p>` +
        (itemEffectSummary(item.id) ? `<p class="up">${esc(itemEffectSummary(item.id))}</p>` : "") +
        `<dl><dt>Base value</dt><dd>${unit.value} bananas</dd><dt>Weight</dt><dd>${unit.weight ?? 0} kg</dd>` +
        `<dt>Stack limit</dt><dd>${item.maxStack}</dd></dl><details><summary>⌕ Where to search</summary><p>${sources.length ? esc(sources.join(" · ")) + ". Possible container drops; not guaranteed." : "Not listed in ordinary container pools. Check story rewards, shops or special encounters."}</p></details><small>Values shown per item or round, at full condition.</small>${onWishlist?`<button type="button" class="v6-btn" data-codex-wish="${item.id}" ${sanitizeWishlist(save.wishlist).some(e=>e.item===item.id)?"disabled":""}>${sanitizeWishlist(save.wishlist).some(e=>e.item===item.id)?"On wishlist":"＋ Collect one more"}</button>`:""}</article>`;
    }).join("");
    results.innerHTML = `<p>${matches.length} matching entries</p><div class="codex-grid">` +
      (rows || `<p class="dim">No items match. Try another search or category.</p>`) +
      `</div><nav class="codex-pages" aria-label="Item codex pages">` +
      `<button type="button" class="v6-btn" data-codex-page="-1" ${page === 0 ? "disabled" : ""}>Previous</button>` +
      `<span>Page ${page + 1} of ${pages}</span>` +
      `<button type="button" class="v6-btn" data-codex-page="1" ${page + 1 === pages ? "disabled" : ""}>Next</button></nav>`;
  }
  search.oninput = category.onchange = show.onchange = sort.onchange = () => { page = 0; render(); };
  results.onclick = (event) => {
    const wish=(event.target as Element).closest<HTMLButtonElement>("[data-codex-wish]");
    if(wish&&!wish.disabled&&onWishlist){
      const item=wish.dataset.codexWish!,entries=sanitizeWishlist(save.wishlist),status=root.querySelector("[data-codex-wish-status]")!;
      if(!known.has(item)||!Object.hasOwn(ITEMS,item))return;
      if(entries.some(e=>e.item===item))return;
      if(entries.length>=12){status.textContent="Your wishlist is full. Remove a goal before adding another.";return;}
      const target=countItems(owned,item)+1;
      if(target>999){status.textContent="Wishlist targets support up to 999 units.";return;}
      const next=[...entries,{item,target}];
      if(onWishlist(next)){save.wishlist=next;status.textContent="Added one more to collect; existing priorities retained.";render();}
      else status.textContent="Could not save the wishlist. Try again.";
      return;
    }
    const button = (event.target as Element).closest<HTMLButtonElement>("[data-codex-page]");
    if (!button || button.disabled) return;
    page = Math.max(0, page + Number(button.dataset.codexPage));
    render();
  };
  render();
}
