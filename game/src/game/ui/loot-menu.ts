// The loot screen's two small layers (INVENTORY_WEAPONS_PARITY B fixes 5 and 6): the item menu (a right-click, or the
// pad's LT; Duckov ItemOperationMenu, C/Duckov.UI/ItemOperationMenu.cs:194-335) listing only what that item can do
// now, and the quantity dialog (Ctrl-drag onto an empty cell, or the menu's Split; Duckov SplitDialogue,
// C/SplitDialogue.cs:103-166: 1 to the whole stack, starting near half). Both are bound to the item instance they
// opened on, so a reveal or a move underneath can't retarget them. Esc or B closes the top one (ui/lootview.ts back).
import { sfx } from "../core/audio";
import { HEALS } from "../combat/weapons";
import { itemDef } from "../loot/items";
import { equipDef } from "../loot/equipment";
import { isAttachment } from "../loot/attachments";
import { gunOf } from "../combat/guns";
import { itemType } from "../loot/instances";
import { quantity } from "../loot/stacks";
import { localPlayer } from "../core/players";
import { padButton } from "./glyphs";
import { toRef } from "./scale";
import { L, esc, home, itemAt, packCellsOf, say, themCells, type Src } from "./loot-state";
import { isGridSrc, moveTo } from "./loot-move";

type GridSrc = Extract<Src, { z: "pack" | "them" }>;
type Act = { id: string; label: string };
/** what the open layer is bound to */
const M = {
  menu: null as null | { el: HTMLElement; inst: string; z: Src["z"] },
  split: null as null | { el: HTMLElement; inst: string; z: GridSrc["z"]; dst: GridSrc },
};
export const menuOpen = () => !!M.menu;
export const splitOpen = () => !!M.split;

/** where an instance sits now (it may have moved or merged since the layer opened) */
function cellNow(z: Src["z"], inst: string): Src | null {
  if (z === "pack") {
    const i = packCellsOf().indexOf(inst);
    return i >= 0 ? { z, i } : null;
  }
  if (z === "them") {
    const i = themCells().indexOf(inst);
    return i >= 0 ? { z, i } : null;
  }
  return null;
}

// ---------------------------------------------------------------- the item menu
/** the menu's lines for the item in src: only what it can do here and now */
function actsFor(src: Src, inst: string): Act[] {
  const me = localPlayer(),
    d = itemDef(inst),
    e = equipDef(inst),
    out: Act[] = [];
  const add = (id: string, label: string) => out.push({ id, label });
  const t = L.target,
    n = quantity(inst),
    gun = !!gunOf(inst),
    att = isAttachment(inst);
  if (src.z === "pack") {
    if (HEALS[itemType(inst)] && !home()) add("use", "Use");
    if (e && !e.bound) add("wear", "Wear");
    if (att) add("wear", "Fit");
    if (gun) add("wear", "Equip");
    if (n > 1 && packCellsOf().some((c, i) => !c && i < me.packSlots)) add("split", "Split…");
    if (t) add("primary", home() ? "Store" : "Put in " + (t.kind === "body" ? "the body" : "the box"));
    add("lock", me.locked.has(src.i) ? "Unlock cell" : "Lock cell");
    if (!home()) add("drop", "Drop");
  } else if (src.z === "them") {
    add("primary", home() ? "To pack" : "Take");
    if ((e && !e.bound) || att || gun) add("wear", att ? "Fit" : gun ? "Equip" : "Wear");
    if (n > 1 && d.kind !== "ammo" && themCells().some((c) => !c)) add("split", "Split…");
  } else if (src.z === "slot" && !(e?.bound && !home())) add("primary", home() ? "To stash" : "Take off");
  else if (src.z === "gun" && !(gunOf(inst)?.bound && !home())) add("primary", home() ? "To stash" : "To pack");
  else if (src.z === "att") add("primary", "Take off");
  return out;
}
/** open the menu for the item in src at screen point (x, y); false when it has nothing to offer */
export function openMenu(src: Src, x: number, y: number, run: (act: string, src: Src) => void): boolean {
  closeMenu();
  const inst = itemAt(src);
  if (!inst || !L.root) return false;
  const acts = actsFor(src, inst);
  if (!acts.length) return false;
  const el = document.createElement("div");
  el.className = "lv-menu v6-panel";
  el.setAttribute("role", "menu");
  el.innerHTML =
    `<p class="lv-menu-t">${esc(itemDef(inst).name)}</p>` +
    acts.map((a) => `<button role="menuitem" data-menu="${a.id}">${esc(a.label)}</button>`).join("");
  L.root.querySelector(".ui-ref")!.appendChild(el);
  const w = el.offsetWidth,
    h = el.offsetHeight;
  el.style.transform = `translate(${Math.min(toRef(x), 1920 - w - 12)}px,${Math.min(toRef(y), 1080 - h - 12)}px)`;
  M.menu = { el, inst, z: src.z };
  el.addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>("button[data-menu]");
    if (!b || !M.menu) return;
    const at = isGridSrc(src) ? cellNow(src.z, M.menu.inst) : src;
    closeMenu();
    if (!at) return void say("It moved", true);
    run(b.dataset.menu!, at);
  });
  el.addEventListener("pointerdown", (ev) => ev.stopPropagation());
  el.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
  sfx("ui", 0.5);
  return true;
}
export function closeMenu() {
  M.menu?.el.remove();
  M.menu = null;
}
/** the pad and the arrow keys in the menu: up and down move, A or Enter press */
export function menuStep(dir: 1 | -1) {
  const bs = [...(M.menu?.el.querySelectorAll<HTMLElement>("button") ?? [])];
  if (!bs.length) return;
  const i = bs.indexOf(document.activeElement as HTMLElement);
  bs[(i + dir + bs.length) % bs.length].focus({ preventScroll: true });
}
export function menuPress() {
  (M.menu?.el.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null)?.click();
}

// ---------------------------------------------------------------- the quantity dialog
/** ask how many of src's stack go to dst (an empty cell); Enter or A moves them, Esc or B cancels */
export function openSplit(src: GridSrc, dst: GridSrc) {
  closeSplit();
  const inst = itemAt(src);
  if (!inst || !L.root) return;
  const n = quantity(inst);
  if (n < 2) return void moveTo(src, dst);
  const half = Math.max(1, Math.floor(n / 2));
  const el = document.createElement("div");
  el.className = "lv-split v6-panel";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "How many");
  el.innerHTML =
    `<p class="lv-menu-t">${esc(itemDef(inst).name)}: how many?</p>` +
    `<div class="row"><input type="range" min="1" max="${n}" value="${half}" aria-label="How many">` +
    `<b class="num">${half}</b><span class="num">/ ${n}</span></div>` +
    `<div class="acts"><button data-split="cancel">${padButton(1)}Cancel</button>` +
    `<button class="pri" data-split="ok">${padButton(0)}Split</button></div>`;
  L.root.querySelector(".ui-ref")!.appendChild(el);
  M.split = { el, inst, z: src.z, dst };
  const range = el.querySelector<HTMLInputElement>("input")!,
    shown = el.querySelector("b")!;
  range.addEventListener("input", () => (shown.textContent = range.value));
  el.addEventListener("pointerdown", (ev) => ev.stopPropagation());
  el.addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>("button[data-split]");
    if (b) void (b.dataset.split === "ok" ? confirmSplit() : closeSplit());
  });
  range.focus({ preventScroll: true });
}
export function closeSplit() {
  M.split?.el.remove();
  M.split = null;
}
/** the dialog's amount up or down by one (the pad's d-pad) */
export function nudgeSplit(d: number) {
  const r = M.split?.el.querySelector<HTMLInputElement>("input");
  if (!r) return;
  r.value = String(Math.max(+r.min, Math.min(+r.max, +r.value + d)));
  r.dispatchEvent(new Event("input"));
}
export function confirmSplit() {
  const s = M.split;
  if (!s) return;
  const k = +s.el.querySelector<HTMLInputElement>("input")!.value;
  closeSplit();
  const from = cellNow(s.z, s.inst) as GridSrc | null;
  if (!from) return void say("It moved", true);
  if (itemAt(s.dst)) return void say("That cell filled up", true);
  moveTo(from, s.dst, k);
}
/** close every layer (the screen closed) */
export function closeLayers() {
  closeMenu();
  closeSplit();
}
/** Split from the menu: the first empty cell of the same grid */
export function splitToFree(src: GridSrc) {
  const cells = src.z === "pack" ? packCellsOf() : themCells(),
    n = src.z === "pack" ? localPlayer().packSlots : cells.length;
  const i = cells.findIndex((c, k) => !c && k < n);
  if (i < 0) return void say(src.z === "pack" ? "Pack full" : "No room", true);
  openSplit(src, { z: src.z, i });
}
