// The loot / Tab screen's panels in UI v6 (mockup scenes Pack and Loot; HANDOFF "Cells", POLISH_FINDINGS 9): your
// Equipment and Backpack on the left (x60, 480 wide), the container on the right with its big title, the hotbar strip
// at the bottom. 90 px cells, five columns, no gaps, the rounded square inset 4; each cell prints its short name in a
// dark band (loot/shortnames.ts) and its rarity as a thin bar along the top (Duckov uses a shadow; ours keep the bar).
import { G } from "../core/state";
import { itemDef } from "../loot/items";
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
import { L, entries, esc, gear, home, isKingpin, key, popped, stackOf } from "./loot-state";
import type { WearSlot } from "../contracts";
import { localPlayer } from "../core/players";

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
const LOCK_SVG =
  `<svg viewBox="0 0 12 14" aria-hidden="true"><path d="M3 6V4.5a3 3 0 0 1 6 0V6" fill="none" ` +
  `stroke="currentColor" stroke-width="1.8"/><rect x="1.5" y="6" width="9" height="7" rx="1.8" fill="currentColor"/></svg>`;

/** each item type's quest badge this render (ui/questbadge.ts): the panels draw many cells of one type */
const badges = new Map<string, string>();
function questBadge(inst: string) {
  const t = itemType(inst);
  let b = badges.get(t);
  if (b === undefined) badges.set(t, (b = questBadgeHtml(inst, localPlayer().pack)));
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
  if (pin === planPin && me.pack.length === planPack && G.save.reserved.length === planStash) return;
  planPin = pin;
  planPack = me.pack.length;
  planStash = G.save.reserved.length;
  planShort = shortfall(G.save, ["plan"], me.pack);
}

const isSel = (k: string) => (L.sel && key(L.sel) === k) || (L.moving && key(L.moving) === k);
function durHtml(inst: string) {
  const c = isEquip(inst) ? condition(inst) : null;
  if (c === null) return "";
  const band = c <= 0 ? "broken" : c < 0.35 ? "low" : "";
  return `<span class="dur ${band}"><i style="width:${Math.max(4, c * 100).toFixed(0)}%"></i></span>`;
}
/** one item cell (or an empty one, a drop target) */
function cellHtml(inst: string | undefined, k: string, o: { pouch?: boolean; count?: number } = {}) {
  const cls = ["c6", o.pouch ? "pouch" : "", isSel(k) ? "sel" : "", L.moving && key(L.moving) === k ? "lift" : ""]
    .filter(Boolean)
    .join(" ");
  const lock = o.pouch ? `<span class="lock">${LOCK_SVG}</span>` : "";
  if (!inst) return `<div class="${cls} empty" data-drop="${k}" tabindex="-1">${lock}</div>`;
  const d = itemDef(inst),
    units = o.count ?? quantity(inst);
  const plan = planShort[itemType(inst)] ? `<span class="plan" aria-label="Needed for your plan">🔧</span>` : "";
  const count = units > 1 ? `<span class="ct num">${units}</span>` : "";
  return (
    `<button class="${cls}" style="--rar:var(--rar-${d.rarity})" data-rar="${d.rarity}" data-src="${k}" aria-label="${esc(d.name)}">` +
    `${iconHtml(inst, 58)}${lock}${plan}${questBadge(inst)}${count}${durHtml(inst)}` +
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
  const kept = (z === "gun" && isKingpin(inst)) || (inst && equipDef(inst)?.bound) ? " kept" : "";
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
/** the left panel: Equipment, then the Backpack (the locker at home shows only the equipment) */
export function leftHtml() {
  const me = localPlayer();
  const eq = `<div class="v6-strip">Equipment</div><div class="lv-eq">${EQ.map((e) => eqHtml(e.src, e.label)).join("")}</div>`;
  if (home()) return eq;
  let cells = "";
  for (let i = 0; i < me.packSlots; i++) cells += cellHtml(me.pack[i], "pack:" + i, { pouch: i < me.pouchSlots });
  const sort = `<button class="lv-pill" data-act="sort">${padButton(3)}Sort</button>`;
  return (
    `${eq}<div class="v6-strip lv-sect">Backpack <span class="num">(${me.pack.length}/${me.packSlots})</span>${sort}</div>` +
    `<div class="lv-grid" data-drop="packGrid">${cells}</div>${weightHtml()}`
  );
}
/** the right panel's title, header strip and grid cells (updated in place so .lv-them .lv-grid stays mounted) */
export function themParts() {
  const t = L.target;
  if (!t) return { title: "", strip: "", cells: "" };
  const list = entries(),
    shown = list.filter((e) => e.revealed).length,
    searching = list.length - shown;
  const n = Math.max(5, Math.ceil(list.length / 5) * 5);
  const scanAt = list.findIndex((q) => !q.revealed);
  let cells = "";
  for (let i = 0; i < n; i++) {
    const e = list[i],
      k = "them:" + i;
    if (!e) cells += `<div class="c6 empty" data-drop="${k}" tabindex="-1"></div>`;
    else if (!e.revealed) cells += unknownHtml(i === scanAt);
    else {
      const c = cellHtml(e.item, k, { count: stackOf(e) || undefined });
      cells += e.slot && popped.has(e.slot) ? c.replace('class="c6', 'class="c6 pop') : c;
    }
  }
  const take = home()
    ? ""
    : `<button class="lv-pill" data-act="takeall" ${shown ? "" : "disabled"}>` + `${padButton(3)}Take all</button>`;
  const sort = home() ? `<button class="lv-pill" data-act="sort">${padButton(3)}Sort</button>` : "";
  const extra = (t.actions ?? [])
    .map((a, i) => `<button class="lv-pill" data-act="x${i}">${esc(a.label)}</button>`)
    .join("");
  const state = home() ? "Locker" : searching ? "Searching…" : list.length ? "Loot" : "Empty";
  const count = home() ? `${list.length}` : `${shown}/${list.length}`;
  return {
    title: `${esc(t.name)} <small class="num">(${count})</small>`,
    strip: `${state}${take}${sort}${extra}`,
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
  const takes = L.moving?.z === "pack" && !!HEALS[itemType(me.pack[L.moving.i] ?? "")];
  const cells = QUICK_ACTIONS.map((id, k) => {
    const item = quickItem(k),
      n = item ? countItems(me.pack, item) : 0;
    const body = item
      ? `${iconHtml(item, 50)}<span class="ct num">${n}</span><span class="band">` + `${esc(shortName(item))}</span>`
      : "";
    const r = item ? itemDef(item).rarity : null;
    const rar = r ? ` style="--rar:var(--rar-${r})" data-rar="${r}"` : "";
    const tag = item ? esc(itemDef(item).name) : `Quick slot ${k + 3}`;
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
