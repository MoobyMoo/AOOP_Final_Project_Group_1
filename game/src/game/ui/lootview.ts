// The shared loot / inventory screen in UI v6 (mockup scenes Pack and Loot; Duckov's LootView, POLISH_FINDINGS 9):
// your Equipment and Backpack on the left (x60, 480 wide), the container on the right under its big title (x1380),
// the item card beside whatever is hovered or pinned, the hotbar strip at the bottom. Tab opens it without a target;
// the menu bar's Pack tab is this screen. The bunker locker uses it too.
// - A target opens with a per-item search reveal (loot/search.ts): the cell being searched shows a ring, the rest stay
//   dark until revealed, and searching only advances while the screen is open. Unknown items can't be taken.
// - Mouse: double-click does the obvious thing, drag moves (Ctrl splits), a click pins the card with its buttons.
// - Pad (lootPad, each sim step): the d-pad or left stick moves focus across cells; A the obvious thing, X picks the
//   item
//   up to move it (A puts it down, B cancels), Y takes all or sorts, LT the card's second action, RT drops, B or View
//   closes, LB and RB switch menu tabs. Keys: arrows move, Enter is A, R sorts, E or Esc close.
// World API: openLoot({ name, items, search }) where items is the live list of what is inside and search is
// loot/search.ts createSearch(items) (or bodySearch(enemy)), or null when everything is already known.
// Split by responsibility: loot-state.ts (shared state), loot-actions.ts (moves), loot-html.ts (panels),
// loot-card.ts (the item card), spatialnav.ts (focus by direction). Styles: loot6.css.
import { menuOpened, menuClosed, menuStep, registerMenu } from "./menubar";
import { G } from "../core/state";
import { itemDef } from "../loot/tables";
import { advanceSearch } from "../loot/search";
import { tierAtLeast } from "../loot/tiers";
import { itemType } from "../loot/instances";
import { quantity } from "../loot/stacks";
import { sfx } from "../core/audio";
import { sting } from "../core/music";
import { carriedWeight } from "../actors/carry";
import { glyphs } from "../core/bindings";
import type { PadNav } from "../core/input";
import { iconHtml } from "./itemicon";
import { refreshCaps } from "./glyphs";
import { toRef } from "./scale";
import { nearestInDirection, type Dir } from "./spatialnav";
import { L, entries, home, itemAt, key, parse, popped, same, type LootTarget, type Src } from "./loot-state";
import {
  canDrop,
  drop,
  parseDst,
  primary,
  secondary,
  sortMine,
  takeAllSearched,
  takeFrom,
  useHeal,
} from "./loot-actions";
import { hotbarHtml, hotbarKey, leftHtml, refreshPlan, themHtml } from "./loot-html";
import { cardHtml, cardKey } from "./loot-card";
import "./loot6.css";
import { localPlayer } from "../core/players";

export type { LootTarget } from "./loot-state";
export { lootHooks } from "./loot-state";
export { useHeal };

let closedAt = -1e9,
  sigLeft = "",
  sigThem = "",
  sigHot = "",
  tagKey = "",
  tipEl: HTMLDivElement | null = null;
/** the pad hint row's device, so it redraws only when the glyph family changes */
let capsAt = -1;

export const lootOpen = () => !!L.root;
export const lootTarget = () => L.target;
/** true while a target is open and for 200 ms after it closes, so the E that closed it doesn't reopen it */
export const lootSwallowsInteract = () => (!!L.root && !!L.target) || performance.now() - closedAt < 200;

// ---------------------------------------------------------------- render (only on change)
function sigs() {
  const me = localPlayer();
  const g = home() ? G.save.gear : me.gear,
    q = me.equipping;
  const mark = (L.sel ? key(L.sel) : "") + "/" + (L.moving ? key(L.moving) : "");
  const left = [
    home() ? G.save.money : me.pack.join(","),
    Object.values(g ?? {}).join(","),
    JSON.stringify(G.save.guns),
    q ? q.slot : "",
    me.slot,
    me.packSlots,
    home() ? 0 : carriedWeight(me).toFixed(1),
    mark,
  ].join("|");
  const them = L.target
    ? entries()
        .map((e) => e.item + (e.revealed ? "+" : "?"))
        .join(",") +
      "|" +
      mark
    : "";
  return { left, them };
}
function render() {
  refreshPlan();
  const root = L.root;
  if (!root) return;
  const s = sigs(),
    focus = (document.activeElement as HTMLElement | null)?.dataset?.src;
  if (s.left !== sigLeft) {
    sigLeft = s.left;
    root.querySelector<HTMLElement>(".lv-me")!.innerHTML = leftHtml();
    root.querySelector<HTMLElement>(".lv-money")!.textContent = `🍌 ${G.save.money.toLocaleString("en")}`;
  }
  const them = root.querySelector<HTMLElement>(".lv-them")!;
  if (L.target && s.them !== sigThem) {
    sigThem = s.them;
    them.innerHTML = themHtml();
    popped.clear();
  }
  them.style.display = L.target ? "" : "none";
  const hot = home() ? "" : hotbarKey();
  if (hot !== sigHot) {
    sigHot = hot;
    root.querySelector<HTMLElement>(".lv-hotwrap")!.innerHTML = home() ? "" : hotbarHtml();
  }
  renderCard();
  if (glyphs.version !== capsAt) {
    capsAt = glyphs.version;
    refreshCaps(root);
  }
  if (focus) root.querySelector<HTMLElement>(`[data-src="${focus}"]`)?.focus({ preventScroll: true });
}
L.render = render;
function renderCard() {
  const root = L.root;
  if (!root) return;
  const k = cardKey() + "|" + glyphs.version;
  if (k === tagKey) return;
  tagKey = k;
  const wrap = root.querySelector<HTMLElement>(".lv-tagwrap")!;
  wrap.innerHTML = cardHtml();
  placeCard(wrap);
}
/** the card sits beside the cell it describes: right of your panel, or left of the container's; clamped on screen */
function placeCard(wrap: HTMLElement) {
  const src = L.sel ?? L.hover,
    card = wrap.firstElementChild as HTMLElement | null;
  if (!src || !card || !L.root) return;
  const at = src.z === "att" ? `gun:${src.s[0]}` : key(src);
  const cell = L.root.querySelector<HTMLElement>(`.lv-me [data-src="${at}"], .lv-them [data-src="${at}"]`);
  const panel = cell?.closest<HTMLElement>(".lv-me, .lv-box");
  if (!cell || !panel) return;
  const c = cell.getBoundingClientRect(),
    p = panel.getBoundingClientRect(),
    mine = panel.classList.contains("lv-me");
  const w = card.offsetWidth,
    h = card.offsetHeight,
    refH = toRef(innerHeight),
    gap = 12;
  const x = mine ? toRef(p.right) + gap : toRef(p.left) - gap - w;
  const y = Math.max(96, Math.min(toRef(c.top), refH - h - 24));
  wrap.style.transform = `translate(${x.toFixed(0)}px,${y.toFixed(0)}px)`;
}

// ---------------------------------------------------------------- open / close
export function openLoot(t: LootTarget | null) {
  const fresh = !L.root;
  if (L.root && L.target && L.target !== t) L.target.onClose?.();
  L.target = t;
  L.sel = L.hover = L.moving = null;
  sigLeft = sigThem = sigHot = tagKey = "";
  capsAt = -1;
  if (G.scene === "raid") menuOpened("pack"); // the bar across the top; closes the map or a Jobs or Notes page
  if (!L.root) {
    const root = document.createElement("div");
    root.className = "lv v6 opening";
    root.setAttribute("role", "dialog");
    root.innerHTML =
      `<div class="scrim"></div><div class="ui-ref"><div class="lv-money num"></div>` +
      `<section class="v6-panel lv-panel lv-me" aria-label="You"></section>` +
      `<section class="lv-them" aria-label="Container"></section><div class="lv-tagwrap"></div>` +
      `<p class="lv-msg" aria-live="polite"></p><div class="lv-hotwrap"></div></div>`;
    (document.getElementById("ui") ?? document.body).appendChild(root);
    L.root = root;
    wire(root);
    addEventListener("keydown", onKey, true);
    setTimeout(() => L.root?.classList.remove("opening"), 300);
  }
  L.root.setAttribute("aria-label", t ? t.name : "Your pack");
  L.root.classList.toggle("home", home());
  render();
  if (fresh) sfx("ui");
  // the pad starts on the first item (and shows its card); the mouse and the arrow keys start with nothing pinned
  if (glyphs.device !== "pad") return;
  const first =
    L.root.querySelector<HTMLElement>(t ? ".lv-them [data-src]" : ".lv-me .lv-grid [data-src]") ??
    L.root.querySelector<HTMLElement>(".lv-me [data-src]");
  first?.focus({ preventScroll: true });
  if (first) pin(first);
}
export function closeLoot() {
  if (!L.root) return;
  const t = L.target;
  L.root.remove();
  L.root = null;
  L.target = null;
  L.sel = L.hover = L.moving = null;
  closedAt = performance.now();
  popped.clear();
  removeEventListener("keydown", onKey, true);
  tipEl?.classList.remove("on");
  ghostEnd();
  t?.onClose?.();
  sfx("ui");
  menuClosed("pack");
}
/** Tab: toggle the screen without a target (or close whatever is open) */
export function toggleInventory(open = !L.root) {
  if (open && !L.root) openLoot(null);
  else if (!open || L.root) closeLoot();
}

/** per frame while open (hud.update in the raid): search reveal, the ring, range, external changes */
export function updateLoot(dt: number) {
  const me = localPlayer();
  const root = L.root;
  if (!root) return;
  if (L.target?.near && !L.target.near()) return closeLoot();
  if (G.scene === "raid" && !me.alive) return closeLoot();
  const s = L.target?.search;
  if (s && s.elapsed < s.duration) {
    const fresh = advanceSearch(s, dt);
    for (const f of fresh) {
      popped.add(f);
      const big = tierAtLeast(itemDef(f.item).rarity, "rare"); // Executive (q4) and up: the find sting
      sfx(big ? "rare" : "crateTick", big ? 0.5 : 1);
      if (big) sting("stingRare");
    }
    if (!fresh.length) ringProgress(root, s);
  }
  render();
  const q = me.equipping;
  if (q) root.querySelector<HTMLElement>(".c6.busy")?.style.setProperty("--k", (q.t / q.time).toFixed(3));
  if (L.msgT > 0) {
    L.msgT -= dt;
    if (L.msgT <= 0) root.querySelector<HTMLElement>(".lv-msg")!.style.opacity = "0";
  }
}
function ringProgress(root: HTMLElement, s: NonNullable<LootTarget["search"]>) {
  const slots = s.slots,
    i = slots.findIndex((q) => !q.revealed && !q.taken);
  if (i < 0) return;
  const prev = i > 0 ? slots[i - 1].revealAt : 0;
  const k = Math.min(1, Math.max(0, (s.elapsed - prev) / Math.max(1e-3, slots[i].revealAt - prev)));
  root.querySelector(".c6.scan .fg")?.setAttribute("stroke-dashoffset", (100 * (1 - k)).toFixed(1));
}

// ---------------------------------------------------------------- focus: the pad, the arrow keys
/** pin the card to a focused cell (the pad and keys show the card of what they're on) */
function pin(el: HTMLElement) {
  const src = parse(el.dataset.src);
  if (!src || same(src, L.sel)) return;
  L.sel = src;
  render();
}
const focusables = () =>
  [...(L.root?.querySelectorAll<HTMLElement>(L.moving ? "[data-src],[data-drop]" : "[data-src]") ?? [])].filter(
    (el) => !el.closest(".lv-hotwrap"),
  );
function step(dir: Dir) {
  const root = L.root;
  if (!root) return;
  const cur =
    document.activeElement instanceof HTMLElement && root.contains(document.activeElement)
      ? document.activeElement
      : null;
  const next = cur ? nearestInDirection(cur, dir, focusables()) : focusables()[0];
  if (!next) return;
  next.focus({ preventScroll: true });
  if (next.dataset.src) pin(next);
  sfx("ui", 0.4);
}
const focused = (): Src | null => {
  const el = document.activeElement as HTMLElement | null;
  return el && L.root?.contains(el) ? parse(el.dataset.src ?? el.dataset.drop) : null;
};
/** the pad's Move: pick up what is focused, or put it down where focus is */
function moveToggle() {
  const at = focused();
  if (!L.moving) {
    if (!at || !itemAt(at)) return;
    L.moving = at;
    sfx("ui");
  } else {
    const el = document.activeElement as HTMLElement | null,
      k = el?.dataset.src ?? el?.dataset.drop ?? "";
    const from = L.moving;
    L.moving = null;
    if (k && canDrop(from, k)) drop(from, parseDst(k)!, false);
    else sfx("nope", 0.5);
  }
  render();
}
/** the pad on this screen, each sim step (hud.padLoot) */
export function lootPad(n: PadNav) {
  if (!L.root) return;
  if (n.up) step("up");
  else if (n.down) step("down");
  else if (n.left) step("left");
  else if (n.right) step("right");
  if (n.prevTab || n.nextTab) return void menuStep(n.nextTab ? 1 : -1);
  const at = focused();
  if (n.back) return back(at);
  if (n.confirm) {
    if (L.moving) moveToggle();
    else if (at?.z === "gun" && G.save.guns[at.s === "1" ? 1 : 0]) enterParts(at.s);
    else if (at) primary(at);
  }
  if (n.move) moveToggle();
  if (n.alt) {
    if (L.target && !home()) takeAllSearched();
    else sortMine();
  }
  if (n.second && at) cardButton(':not([data-act="primary"]):not([data-act="drop"])');
  if (n.drop && at) cardButton('[data-act="drop"]');
  // with the pad the card always describes the focused cell (a move or a take can leave nothing pinned)
  const el = document.activeElement as HTMLElement | null;
  if (el?.dataset.src && L.root?.contains(el) && !L.moving) pin(el);
}
/** B: put the moving item back, leave a gun's parts row, else close */
function back(at: Src | null) {
  if (L.moving) {
    L.moving = null;
    return render();
  }
  if (at?.z === "att") {
    const gun = L.root?.querySelector<HTMLElement>(`.lv-me [data-src="gun:${at.s[0]}"]`);
    gun?.focus({ preventScroll: true });
    if (gun) pin(gun);
    return;
  }
  closeLoot();
}
/** A on a gun with the pad: focus moves into its attachment row on the card */
function enterParts(k: string) {
  const part = L.root?.querySelector<HTMLElement>(`.lv-card [data-src^="att:${k}."]`);
  if (!part) return;
  part.focus({ preventScroll: true });
  pin(part);
}
/** press a button on the pinned card (LT its second action, RT Drop) */
function cardButton(which: string) {
  L.root?.querySelector<HTMLElement>(`.lv-card .acts button[data-act]${which}`)?.click();
}

// ---------------------------------------------------------------- input: pointer drag, double-click, keys, tooltips
let press: { src: Src; x: number; y: number; el: HTMLElement; ctrl: boolean } | null = null;
let ghost: HTMLDivElement | null = null;
function ghostEnd() {
  ghost?.remove();
  ghost = null;
  L.root?.querySelectorAll(".drop-ok,.dragging").forEach((n) => n.classList.remove("drop-ok", "dragging"));
}
function dropKeyAt(x: number, y: number): string | null {
  const el = document.elementFromPoint(x, y) as HTMLElement | null,
    hit = el?.closest("[data-src],[data-drop]") as HTMLElement | null;
  return hit ? (hit.dataset.src ?? hit.dataset.drop ?? null) : null;
}
function wire(r: HTMLDivElement) {
  r.addEventListener("pointerdown", (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-src]");
    if (e.button !== 0) return;
    if (!el) {
      if (!(e.target as HTMLElement).closest(".lv-card,button")) {
        L.sel = null;
        render();
      }
      return;
    }
    press = { src: parse(el.dataset.src)!, x: e.clientX, y: e.clientY, el, ctrl: e.ctrlKey };
  });
  addEventListener("pointermove", onMove);
  addEventListener("pointerup", onUp);
  r.addEventListener("dblclick", (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-src]");
    if (el) primary(parse(el.dataset.src)!);
  });
  r.addEventListener("click", onClick);
  r.addEventListener("mouseover", (e) => {
    const t = e.target as HTMLElement,
      cell = t.closest<HTMLElement>("[data-src]");
    const nh = cell && !cell.closest(".lv-card") ? parse(cell.dataset.src) : null;
    if (nh && !same(nh, L.hover)) {
      L.hover = nh;
      if (!L.sel) renderCard();
    }
    showTip(t.closest<HTMLElement>("[data-tip]"));
  });
  r.addEventListener("mouseleave", () => {
    L.hover = null;
    if (!L.sel) renderCard();
    showTip(null);
  });
}
function onClick(e: MouseEvent) {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
  if (!b) return;
  const a = b.dataset.act!,
    src = L.sel ?? L.hover;
  if (a === "sort") return sortMine();
  if (a === "takeall") return takeAllSearched();
  if (a[0] === "x") return void L.target?.actions?.[+a.slice(1)]?.run();
  if (!src) return;
  if (a === "primary") primary(src);
  else secondary(a, src);
}
function onMove(e: PointerEvent) {
  if (!press || !L.root) return;
  if (!ghost && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 5) {
    const inst = itemAt(press.src);
    if (!inst || press.src.z === "fixed") {
      press = null;
      return;
    }
    ghost = document.createElement("div");
    ghost.className = "lv-ghost";
    ghost.innerHTML = iconHtml(inst, 76) + (press.ctrl || e.ctrlKey ? `<span class="q">½</span>` : "");
    document.body.appendChild(ghost);
    press.el.classList.add("dragging");
    for (const n of L.root.querySelectorAll<HTMLElement>("[data-src],[data-drop]")) {
      if (canDrop(press.src, n.dataset.src ?? n.dataset.drop!)) n.classList.add("drop-ok");
    }
    showTip(null);
  }
  if (ghost) ghost.style.transform = `translate(${e.clientX}px,${e.clientY}px) rotate(-6deg)`;
}
function onUp(e: PointerEvent) {
  if (!press) return;
  const p = press;
  press = null;
  if (ghost) {
    const k = dropKeyAt(e.clientX, e.clientY);
    ghostEnd();
    if (k && canDrop(p.src, k)) drop(p.src, parseDst(k)!, p.ctrl || e.ctrlKey);
    else if (k !== (p.el.dataset.src ?? null)) sfx("nope", 0.5);
    return;
  }
  if (e.button !== 0) return;
  if (p.ctrl && p.src.z === "them" && quantity(itemAt(p.src) ?? "") > 1) return void takeFrom(p.src.i, { half: true });
  L.sel = p.src;
  render();
}
function showTip(el: HTMLElement | null) {
  if (!el) return void tipEl?.classList.remove("on");
  if (!tipEl) {
    tipEl = document.createElement("div");
    tipEl.className = "tip3 v6";
    tipEl.setAttribute("role", "tooltip");
    document.body.appendChild(tipEl);
  }
  tipEl.textContent = el.dataset.tip!;
  tipEl.classList.add("on");
  const r = el.getBoundingClientRect(),
    tw = tipEl.offsetWidth,
    th = tipEl.offsetHeight;
  const x = Math.max(8, Math.min(innerWidth - tw - 8, r.left + r.width / 2 - tw / 2));
  tipEl.style.left = x + "px";
  tipEl.style.top = (r.top - th - 8 < 8 ? r.bottom + 8 : r.top - th - 8) + "px";
}
const ARROW: Record<string, Dir> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
function onKey(e: KeyboardEvent) {
  if (!L.root) return;
  const k = e.key.toLowerCase();
  if (k === "escape" || (k === "e" && L.target) || (k === "tab" && home())) {
    e.preventDefault();
    e.stopPropagation();
    if (k === "escape" && L.moving) {
      L.moving = null;
      return render();
    }
    return closeLoot();
  }
  if (k === "r" && !e.repeat) {
    e.stopPropagation();
    return sortMine();
  }
  if (ARROW[e.key]) {
    e.preventDefault();
    e.stopPropagation();
    return step(ARROW[e.key]);
  }
  const at = focused();
  if (e.key === "Enter" && at) {
    e.preventDefault();
    return primary(at);
  }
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
});

/** The menu bar's Pack tab (ui/menubar.ts): in a raid the Tab screen and the loot screen are its first page. Called
 *  once by main.ts at boot, in its fixed order (it used to run when this module loaded) */
export function initLootView() {
  // the menu bar's Pack tab (ui/menubar.ts): in a raid the Tab screen and the loot screen are its first page
  registerMenu("pack", {
    open: () => {
      if (!L.root) openLoot(null);
    },
    close: closeLoot,
    isOpen: () => !!L.root,
  });
}
