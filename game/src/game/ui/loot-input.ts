// The loot screen's newer inputs (INVENTORY_WEAPONS_PARITY B fixes 4-6 and 12, split from ui/lootview.ts): the pad
// and keys while the item menu or the quantity dialog is up, opening the menu beside a cell, running its lines, the
// cell lock, and click-to-place onto a stack or a slot.
import { sfx } from "../core/audio";
import { glyphs } from "../core/bindings";
import type { PadNav } from "../core/input";
import { localPlayer } from "../core/players";
import { G } from "../core/state";
import { itemType } from "../loot/instances";
import { quantity } from "../loot/stacks";
import { packCells } from "../loot/pack-cells";
import { L, entries, itemAt, key, same, themCells, type Src } from "./loot-state";
import { canDrop, drop, parseDst, primary, secondary } from "./loot-actions";
import { isGridSrc, mergeable } from "./loot-move";
import { lv, render } from "./lootview-render";
import {
  confirmSplit,
  menuOpen,
  menuPress,
  menuStep as menuLine,
  nudgeSplit,
  openMenu,
  splitOpen,
  splitToFree,
} from "./loot-menu";

/** the item menu or the quantity dialog has the pad while it is up */
export function layerPad(n: PadNav) {
  if (splitOpen()) {
    if (n.left || n.down) nudgeSplit(-1);
    if (n.right || n.up) nudgeSplit(1);
    if (n.confirm) confirmSplit();
    return true;
  }
  if (!menuOpen()) return false;
  if (n.up || n.left) menuLine(-1);
  if (n.down || n.right) menuLine(1);
  if (n.confirm) menuPress();
  return true;
}
/** the item menu beside a cell (the pad's LT): bound to the item, not the cell */
export function openMenuAt(at: Src) {
  const el = L.root?.querySelector<HTMLElement>(`[data-src="${key(at)}"]`);
  const r = el?.getBoundingClientRect();
  if (r) openMenu(at, r.right + 6, r.top, runMenu);
}
/** a line of the item menu */
export function runMenu(act: string, src: Src) {
  if (act === "split" && isGridSrc(src)) return splitToFree(src);
  if (act === "lock" && src.z === "pack") return toggleLock(src.i);
  if (act === "primary") return primary(src);
  secondary(act, src);
}
/** L over a pack cell (or the menu's Lock): Sort and Store all leave it alone (Duckov hover + L) */
export function toggleLock(i: number) {
  const me = localPlayer();
  if (me.locked.has(i)) me.locked.delete(i);
  else me.locked.add(i);
  sfx("ui", 0.6);
  render();
}
/** a click on an occupied cell while an item is picked: onto a matching stack it merges, onto a gear or gun slot it
 *  goes on; anything else picks the clicked item instead (returns false) */
export function clickPlace(at: Src): boolean {
  const held = L.sel;
  if (!held || same(held, at) || glyphs.device === "pad") return false;
  const a = itemAt(held),
    b = itemAt(at);
  const onto = (isGridSrc(held) && isGridSrc(at) && a && b && mergeable(a, b)) || at.z === "slot" || at.z === "gun";
  if (!onto || !canDrop(held, key(at))) return false;
  L.sel = null;
  drop(held, parseDst(key(at))!, false);
  return true;
}
/** Enter, the arrows and Esc belong to an open menu or dialog (Esc reaches it through back()) */
export function layerKey(e: KeyboardEvent): boolean {
  if (!splitOpen() && !menuOpen()) return false;
  if (e.key === "Escape") return false;
  if (e.key === "Enter") {
    e.preventDefault();
    if (splitOpen()) confirmSplit();
    else menuPress();
  } else if (menuOpen() && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
    e.preventDefault();
    menuLine(e.key === "ArrowDown" ? 1 : -1);
  } else if (e.key === "Tab") return false;
  e.stopPropagation(); // the slider takes the arrows; nothing else leaks to the screen or the game
  return true;
}

/** the tooltip over a fact label (data-tip) */
export function showTip(el: HTMLElement | null) {
  if (!el) return void lv.tipEl?.classList.remove("on");
  if (!lv.tipEl) {
    lv.tipEl = document.createElement("div");
    lv.tipEl.className = "tip3 v6";
    lv.tipEl.setAttribute("role", "tooltip");
    document.body.appendChild(lv.tipEl);
  }
  lv.tipEl.textContent = el.dataset.tip!;
  lv.tipEl.classList.add("on");
  const r = el.getBoundingClientRect(),
    tw = lv.tipEl.offsetWidth,
    th = lv.tipEl.offsetHeight;
  const x = Math.max(8, Math.min(innerWidth - tw - 8, r.left + r.width / 2 - tw / 2));
  lv.tipEl.style.left = x + "px";
  lv.tipEl.style.top = (r.top - th - 8 < 8 ? r.bottom + 8 : r.top - th - 8) + "px";
}

/** for tests: what the screen shows, by panel; `them` lists item types (instances carry "@id") */
export const lootDebug = () => ({
  open: !!L.root,
  target: L.target?.name ?? null,
  them: entries().map((e) => (e.revealed ? itemType(e.item) : "?")),
  counts: entries().map((e) => (e.revealed ? quantity(e.item) : 0)),
  revealAt: L.target?.search?.slots.map((q) => q.revealAt) ?? [],
  sel: L.sel ? key(L.sel) : null,
  moving: L.moving ? key(L.moving) : null,
  focus: (document.activeElement as HTMLElement | null)?.dataset?.src ?? null,
  guns: G.save.guns.map((g) => g && { inst: g.inst, atts: { ...g.atts } }),
  /** each pack cell's item type and count ("plank~4"), or null for an empty cell */
  packCells: packCells(localPlayer()).map((inst) => (inst ? `${itemType(inst)}~${quantity(inst)}` : null)),
  /** each target cell, the same way ("?" while still unknown) */
  themCells: themCells().map((inst) => {
    const e = inst ? entries().find((q) => q.item === inst) : undefined;
    return !e ? null : e.revealed ? `${itemType(inst!)}~${quantity(inst!)}` : "?";
  }),
  locked: [...localPlayer().locked],
});
