// The loot / Tab screen's panels in UI v6 (mockup scenes Pack and Loot; HANDOFF "Cells", POLISH_FINDINGS 9): your
// Equipment and Backpack on the left (x60, 480 wide), the container on the right with its big title, the hotbar strip
// at the bottom. 90 px cells, five columns, no gaps, the rounded square inset 4; each cell prints its short name in a
// dark band (loot/shortnames.ts) and its rarity as a thin bar along the top (Duckov uses a shadow; ours keep the bar).
import { G } from "../core/state";
import { itemDef } from "../loot/items";
import { isLargeCargo } from "../loot/large-cargo";
import { equipDef, isEquip } from "../loot/equipment";
import { gunOf } from "../combat/guns";
import { quantity, countItems } from "../loot/stacks";
import { itemType } from "../loot/instances";
import { shortName } from "../loot/shortnames";
import { shortfall } from "../core/needs";
import { carriedWeight } from "../actors/carry";
import { carryLimit, condition } from "./equipui";
import { iconHtml } from "./itemicon";
import { questBadgeHtml } from "./questbadge";
import { cap, padButton } from "./glyphs";
import { quickItem } from "./hudbar";
import { HEALS } from "../combat/weapons";
import { QUICK_ACTIONS } from "../core/bindings-data";
import { L, entries, esc, gear, home, key, pack, popped, stackOf, themCells } from "./loot-state";
import { packCells, recentPackItems } from "../loot/pack-cells";
import { stackLimit } from "../loot/stacks";
import { stashCapacity, stashUsed } from "../home/facilities";
import type { WearSlot } from "../contracts";
import { localPlayer } from "../core/players";
import { storySupplies, storySuppliesHtml } from "./story-supplies";
import { PET_FOOD } from "../loot/pet-food-data";
import { targetMatches } from "./loot-target-filter";

/** Duckov's slot order (POLISH_FINDINGS 9): gun, gun, melee, head, body / face, ears, back. No charm slots yet */
const EQ: { src: string; label: string }[] = [
  { src: "gun:0", label: "Gun 1" },
  { src: "gun:1", label: "Gun 2" },
  { src: "fixed:case", label: "Melee" },
  { src: "slot:head", label: "Head" },
  { src: "slot:body", label: "Body" },
  { src: "slot:face", label: "Face" },
  { src: "slot:ears", label: "Ears" },
  { src: "slot:back", label: "Back" },
];
const CASE_SVG =
  `<svg class="ico" viewBox="0 0 48 48" aria-hidden="true">` +
  `<rect x="6" y="15" width="36" height="25" rx="5" fill="#9a5a2e"/><rect x="6" y="15" width="36" height="9" rx="4" ` +
  `fill="#b8703c"/><path d="M18 15v-4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v4" fill="none" stroke="#5e3418" ` +
  `stroke-width="3"/><rect x="21" y="21" width="6" height="6" rx="1.5" fill="#f2c14e"/></svg>`;
const POUCH_TIP = "Cheek pouch: what you put here comes home even if you get bonked out";
const LOCK_SVG =
  `<svg viewBox="0 0 12 14" aria-hidden="true"><path d="M3 6V4.5a3 3 0 0 1 6 0V6" fill="none" ` +
  `stroke="currentColor" stroke-width="1.8"/><rect x="1.5" y="6" width="9" height="7" rx="1.8" fill="currentColor"/></svg>`;

/** each item type's quest badge this render (ui/questbadge.ts): the panels draw many cells of one type */
const badges = new Map<string, string>();
let recentItems = new Set<string>();
function questBadge(inst: string) {
  const t = itemType(inst);
  let b = badges.get(t);
  // at home the home pack is already counted with the stash (core/quests.ts homeItems)
  if (b === undefined) badges.set(t, (b = questBadgeHtml(inst, home() ? [] : localPlayer().pack)));
  return b;
}
/** what your pinned plan still lacks (core/needs.ts), refreshed when the pin, the pack or the stash changes */
let planShort: Record<string, number> = {};
let planPin: string | undefined,
  planPack = -1,
  planStash = -1;
export function refreshPlan() {
  const me = localPlayer();
  badges.clear(); // a take, a move or a merge changes what you own: the job counts are redrawn with the panels
  const pin = G.save.base.pin;
  if (pin === planPin && pack().length === planPack && G.save.reserved.length === planStash) return;
  planPin = pin;
  planPack = pack().length;
  planStash = G.save.reserved.length;
  planShort = shortfall(G.save, ["plan"], home() ? [] : me.pack); // the home pack already counts as yours at home
}

const isSel = (k: string) => (L.sel && key(L.sel) === k) || (L.moving && key(L.moving) === k);
function durHtml(inst: string) {
  const c = isEquip(inst) ? condition(inst) : null;
  if (c === null) return "";
  const band = c <= 0 ? "broken" : c < 0.35 ? "low" : "";
  return `<span class="dur ${band}"><i style="width:${Math.max(4, c * 100).toFixed(0)}%"></i></span>`;
}
/** one item cell (or an empty one, a drop target) */
function cellHtml(
  inst: string | null | undefined,
  k: string,
  o: { pouch?: boolean; count?: number; locked?: boolean } = {},
) {
  const cls = [
    "c6",
    o.pouch ? "pouch" : "",
    o.locked ? "locked" : "",
    isSel(k) ? "sel" : "",
    L.moving && key(L.moving) === k ? "lift" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const lock = o.pouch || o.locked ? `<span class="lock">${LOCK_SVG}</span>` : "";
  // the cheek pouch (the first two cells): what sits here survives a bonk-out (lead, 2026-11-28: marked, with a tip)
  const tip = o.pouch ? ` data-tip="${POUCH_TIP}"` : "";
  if (!inst) return `<div class="${cls} empty" data-drop="${k}" tabindex="-1"${tip}>${lock}</div>`;
  const d = itemDef(inst),
    units = o.count ?? quantity(inst);
  const plan = planShort[itemType(inst)] ? `<span class="plan" aria-label="Needed for your plan">🔧</span>` : "";
  // any stackable item shows its count, one included (Duckov ItemDisplay, C/Duckov.UI/ItemDisplay.cs:341-350)
  const count = units > 1 || stackLimit(inst) > 1 ? `<span class="ct num">${units}</span>` : "";
  return (
    `<button class="${cls}" style="--rar:var(--rar-${d.rarity})" data-rar="${d.rarity}" data-src="${k}"${tip} ` +
    `aria-label="${esc(d.name)}">` +
    `${iconHtml(inst, 58)}${lock}${plan}${questBadge(inst)}${count}${durHtml(inst)}${k.startsWith("pack:") && recentItems.has(inst) ? '<span class="lv-recent" aria-label="Recently acquired">NEW</span>' : ""}` +
    `<span class="band">${esc(shortName(inst))}</span></button>`
  );
}
/** an equipment cell with its slot name under it */
function eqHtml(src: string, label: string) {
  const me = localPlayer();
  const [z, s] = src.split(":");
  let inst: string | null = null,
    art = "",
    extra = "";
  if (z === "fixed") art = CASE_SVG;
  else if (z === "gun") {
    const gs = G.save.guns[s === "1" ? 1 : 0],
      def = gunOf(gs?.inst);
    inst = gs?.inst ?? null;
    if (def && gs) {
      const fitted = def.slots.map((q) => `<i class="${gs.atts[q] ? "f" : ""}"></i>`).join("");
      extra = `<span class="dots" aria-hidden="true">${fitted}</span>`;
      if (!home() && me.slot === Number(s)) extra += `<span class="held" aria-hidden="true"></span>`;
    }
  } else inst = gear()[s as WearSlot] ?? null;
  const d = inst ? itemDef(inst) : null;
  const name = z === "fixed" ? "Briefcase" : inst ? shortName(inst) : "";
  const busy = z === "slot" && me.equipping?.slot === s ? " busy" : "";
  const kept = inst && equipDef(inst)?.bound ? " kept" : "";
  const cls = `c6 eq${inst || z === "fixed" ? "" : " none"}${isSel(src) ? " sel" : ""}${busy}${kept}`;
  const rar = d ? ` style="--rar:var(--rar-${d.rarity})" data-rar="${d.rarity}"` : "";
  const aria = z === "fixed" ? "Briefcase" : inst ? d!.name : label;
  const body =
    `${inst ? iconHtml(inst, 58) : art}${extra}${inst ? durHtml(inst) : ""}` +
    `${name ? `<span class="band">${esc(name)}</span>` : ""}`;
  return (
    `<div class="eqc"><button class="${cls}"${rar} data-src="${src}" aria-label="${esc(aria)}">${body}</button>` +
    `<span class="lab">${label}</span></div>`
  );
}
function weightHtml() {
  const me = localPlayer();
  const w = carriedWeight(me),
    lim = carryLimit(),
    r = w / lim;
  const band = r > 1 ? "over" : r > 0.75 ? "heavy" : r <= 0.25 ? "light" : "normal";
  return (
    `<div class="lv-weight ${band}"><span>Weight</span><span class="b"><i style="width:` +
    `${Math.min(100, r * 100).toFixed(1)}%"></i></span><span class="num">${w.toFixed(1)}/${lim} kg</span></div>`
  );
}
/** the left panel: Equipment, then the Backpack by cell (the raid pack, or the home pack in the vault) */
export function leftHtml() {
  const me = localPlayer();
  recentItems = recentPackItems(me);
  const eq = `<div class="v6-strip">Equipment</div><div class="lv-eq">${EQ.map((e) => eqHtml(e.src, e.label)).join("")}</div>`;
  const grid = packCells(me);
  const storyItems = new Set(storySupplies(G.save,pack()).map(row => row.task.item));
  const calibers = new Set<string>(G.save.guns.flatMap(slot=>{const gun=slot&&gunOf(slot.inst);return gun?[gun.caliber]:[];}));
  let cells = "";
  for (let i = 0; i < Math.max(me.packSlots, grid.length); i++) {
    if(L.packQuery.trim() && (!grid[i] || !`${itemDef(grid[i]!).name} ${itemDef(grid[i]!).kind}`.toLocaleLowerCase("en").includes(L.packQuery.trim().toLocaleLowerCase("en")))) continue;
    if (L.packFilter === "pets" && (!grid[i] || !Object.hasOwn(PET_FOOD, itemType(grid[i]!)))) continue;
    if (L.packFilter === "story" && (!grid[i] || !storyItems.has(itemType(grid[i]!)))) continue;
    if (L.packFilter === "supplies" && (!grid[i] || !Object.hasOwn(HEALS,itemType(grid[i]!)))) continue;
    if (L.packFilter === "ammo" && (!grid[i] || !calibers.has(itemType(grid[i]!)))) continue;
    cells += cellHtml(grid[i], "pack:" + i, { pouch: i < me.pouchSlots && (!grid[i] || !isLargeCargo(grid[i]!)), locked: me.locked.has(i) });
  }
  const filters = `<nav class="lv-pack-filters" aria-label="Backpack categories">${[["all","All items"],["story","◆ Main story"],["pets","🐾 Pet supplies"],["supplies","♡ Food and medicine"],["ammo","▤ Compatible ammo"]].map(([id,label])=>`<button class="lv-pill" data-act="filter:${id}" aria-pressed="${L.packFilter===id}">${label}</button>`).join("")}</nav>`;
  const sort = `<button class="lv-pill" data-act="sortefficiency" title="Highest sale value per kilogram first; kept cells stay put">Value/kg</button><button class="lv-pill" data-act="stack" title="Merge matching stacks and close gaps in existing item order; kept cells stay put">▦ Stack</button><button class="lv-pill" data-act="sortpurpose" title="Group by use and item type; kept cells stay put">By use</button><button class="lv-pill" data-act="sortweight" title="Heaviest stacks first; kept cells stay put">By weight</button><button class="lv-pill" data-act="sort">${L.target && !home() ? "" : padButton(3)}By value</button>`;
  return (
    `${eq}<div class="v6-strip lv-sect">Backpack <span class="num">(${pack().length}/${me.packSlots})</span>${sort}</div>` +
    `<form class="lv-pack-search" data-pack-search-form><label>Find carried item<input type="search" data-pack-query maxlength="60" value="${esc(L.packQuery)}"></label><button type="submit" class="lv-pill">Find</button><button type="button" class="lv-pill" data-act="packSearchClear">Clear</button></form>${filters}<button type="button" class="lv-pill" data-act="quickrestore" title="Replace shortcut assignments with available food and medicine">Restore automatic shortcuts</button><div class="lv-grid" data-drop="packGrid">${cells || '<p class="lv-filter-empty">No carried supplies match this category or search.</p>'}</div>${weightHtml()}${storySuppliesHtml(G.save, pack(), !home())}`
  );
}
/** the right panel's title, header strip and grid cells (updated in place so .lv-them .lv-grid stays mounted) */
export function themParts() {
  const t = L.target;
  if (!t) return { title: "", strip: "", cells: "" };
  const list = entries(),
    grid = themCells(),
    byItem = new Map(list.map((e) => [e.item, e])),
    shown = list.filter((e) => e.revealed).length,
    searching = list.length - shown;
  const scanItem = list.find((q) => !q.revealed)?.item;
  let cells = "";
  for (let i = 0; i < grid.length; i++) {
    const e = grid[i] ? byItem.get(grid[i]!) : undefined,
      k = "them:" + i;
    if (!e) cells += `<div class="c6 empty" data-drop="${k}" tabindex="-1"></div>`;
    else if (!e.revealed) cells += unknownHtml(e.item === scanItem);
    else {
      if(!targetMatches(e.item))continue;
      const c = cellHtml(e.item, k, { count: stackOf(e) || undefined });
      cells += e.slot && popped.has(e.slot) ? c.replace('class="c6', 'class="c6 pop') : c;
    }
  }
  const stash = t.kind === "stash";
  const take = stash
    ? `<button class="lv-pill" data-act="storeall">Store all</button>`
    : `<button class="lv-pill" data-act="takeall" ${shown ? "" : "disabled"}>` + `${padButton(3)}Take all</button>`;
  const sort = stash ? `<button class="lv-pill" data-act="sortthem">Sort by value</button><button class="lv-pill" data-act="sortThemPurpose">Sort by use</button>` : "";
  const extra = (t.actions ?? [])
    .map((a, i) => `<button class="lv-pill" data-act="x${i}">${esc(a.label)}</button>`)
    .join("");
  // the header says what is there: used/capacity for the stash, found/total while a search runs, the count after
  // (never a placeholder "(0/0)" on an empty box)
  const state = stash ? "Storage" : searching ? "Searching…" : list.length ? "Loot" : "Empty";
  const count = stash
    ? `${stashUsed(G.save)}/${stashCapacity(G.save)}`
    : searching
      ? `${shown}/${list.length}`
      : list.length
        ? `${list.length}`
        : "";
  const storyTypes = new Set(storySupplies(G.save, pack()).map(row => row.task.item));
  const rewards = new Map<string, { item: string; n: number }>();
  if (t.kind === "body") for (const entry of list.filter(entry => entry.revealed)) {
    const type = itemType(entry.item), def = itemDef(entry.item);
    const category = storyTypes.has(type) ? "◆ Main Story" : def.kind === "gun" ? "Weapons" : def.kind === "ammo" ? "Rounds" : (HEALS[type]?.heal ?? 0) > 0 ? "Medical" : "Other haul";
    const previous = rewards.get(category);
    rewards.set(category, { item: previous?.item ?? entry.item, n: (previous?.n ?? 0) + quantity(entry.item) });
  }
  const storageSummary=stash?`<div class="lv-storage-usage"><label>Stash capacity <progress max="${stashCapacity(G.save)}" value="${Math.min(stashCapacity(G.save),stashUsed(G.save))}"></progress></label><small>${Math.max(0,stashCapacity(G.save)-stashUsed(G.save))} free slots · ${G.save.delivery?.length??0} delivery stacks waiting${stashUsed(G.save)>stashCapacity(G.save)?" · Over capacity; make space before storing more":""}</small></div>`:"";
  const rewardSummary = rewards.size ? `<div class="loot-reward-summary" aria-label="Revealed combat rewards">` + [...rewards].map(([label, value]) => `<span>${iconHtml(value.item, 24)}${label}<b>${value.n}</b></span>`).join("") + `</div>` : "";
  return {
    title: `${esc(t.name)}${count ? ` <small class="num">(${count})</small>` : ""}`,
    strip: `${state}${storageSummary}${take}<button type="button" class="lv-pill" data-act="takevisible" ${list.some(e=>e.revealed&&targetMatches(e.item))?"":"disabled"}>Take matches</button>${sort}${extra}${rewardSummary}<button type="button" class="lv-pill" data-act="targetRare" aria-pressed="${L.targetRare}">✦ Rare or better</button><button type="button" class="lv-pill" data-act="targetStory" aria-pressed="${L.targetStory}">◆ Story supplies</button><form class="lv-pack-search" data-target-search-form><label>Find revealed item<input type="search" data-target-query maxlength="60" value="${esc(L.targetQuery)}"></label><button type="submit" class="lv-pill">Find</button><button type="button" class="lv-pill" data-act="targetSearchClear">Clear</button></form>`,
    cells,
  };
}
const RING =
  `<svg class="ring" viewBox="0 0 40 40"><circle class="tr" cx="20" cy="20" r="16" pathLength="100"/>` +
  `<circle class="fg" cx="20" cy="20" r="16" pathLength="100" stroke-dashoffset="100"/></svg>`;
function unknownHtml(scan: boolean) {
  return `<div class="c6 unk${scan ? " scan" : ""}">${scan ? RING : ""}</div>`;
}
/** the hotbar: quick slots 3-8 as the HUD binds them (ui/hudbar.ts). Each slot takes a heal dropped on it: a drag,
 *  the pad's Move, or a quick-slot key over the item (UI v6 phase 3) */
export function hotbarHtml() {
  const me = localPlayer();
  // a heal picked up with the pad's Move: every slot shows it takes it
  const takes = L.moving?.z === "pack" && !!HEALS[itemType(packCells(me)[L.moving.i] ?? "")];
  const cells = QUICK_ACTIONS.map((id, k) => {
    const item = quickItem(k),
      n = item ? countItems(me.pack, item) : 0;
    const body = item
      ? `${iconHtml(item, 50)}<span class="ct num">${n}</span><span class="band">` + `${esc(shortName(item))}</span>`
      : "";
    const r = item ? itemDef(item).rarity : null;
    const rar = r ? ` style="--rar:var(--rar-${r})" data-rar="${r}"` : "";
    const tag = item ? `${esc(itemDef(item).name)}, right-click to clear` : `Quick slot ${k + 3}`;
    return (
      `<div class="hb"><div class="c6 hot${item && !n ? " none" : ""}${takes ? " drop-ok" : ""}"${rar}` +
      ` data-drop="hot:${k}" tabindex="-1" aria-label="${tag}">${body}</div>${cap(id)}</div>`
    );
  }).join("");
  return `<div class="lv-hot v6-panel">${cells}</div>`;
}
export const hotbarKey = () => {
  const me = localPlayer();
  const slots = QUICK_ACTIONS.map((_, k) => {
    const item = quickItem(k);
    return item ? `${item}:${countItems(me.pack, item)}` : "";
  }).join(",");
  return `${slots}|${L.moving ? key(L.moving) : ""}`;
};
