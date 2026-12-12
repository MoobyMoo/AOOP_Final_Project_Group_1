// The shared loot / inventory screen in UI v6 (Duckov's LootView, POLISH_FINDINGS 9; INVENTORY_WEAPONS_PARITY B): your
// Equipment and Backpack on the left, the target on the right (a container, a body, or the vault's stash), the item
// card beside what is hovered or picked, the hotbar strip at the bottom. Tab opens it in a raid and in the vault.
// - Cells are positions (loot/cells.ts): an item stays where you put it, a used one leaves a hole, only Sort repacks.
// - Mouse: a click picks an item, a click on an empty cell, a matching stack or a slot puts it there; a drag does the
//   same (onto a stack it merges, onto another item they swap); Ctrl onto an empty cell asks how many; double-click or
//   hover + F does the obvious thing; right-click opens the item menu; L over a pack cell locks it.
// - Pad (lootPad): the d-pad moves focus; A the obvious thing, X picks up and puts down, LT the item menu, RT drops,
//   Y takes all or sorts, LB and RB switch tabs. Keys: arrows, Enter is A, R sorts. Esc and B close one layer at once.
// Split: loot-state.ts (state, cells), loot-actions.ts and loot-move.ts (moves), loot-input.ts and loot-menu.ts (the
// newer inputs and the menu and dialog), loot-html.ts and loot-card.ts (drawing). Styles: loot6.css.
import { menuOpened, menuClosed, menuStep, registerMenu } from "./menubar";
import { G } from "../core/state";
import { itemDef } from "../loot/items";
import { advanceSearch } from "../loot/search";
import { tierAtLeast } from "../loot/tiers";
import { quantity } from "../loot/stacks";
import { sfx } from "../core/audio";
import { sting } from "../core/music";
import { bindsTo, glyphs } from "../core/bindings";
import { QUICK_ACTIONS } from "../core/bindings-data";
import type { PadNav } from "../core/input";
import { iconHtml } from "./itemicon";
import { type Dir } from "./spatialnav";
import { L, home, itemAt, lootHooks, parse, popped, same, say, type LootTarget, type Src } from "./loot-state";
import {
  sortStash,
  storeAll,
  bindQuick,
  canDrop,
  drop,
  parseDst,
  primary,
  secondary,
  sortMine,
  restoreQuickSlots,
  takeAllSearched,
  takeFrom,
  useHeal,
} from "./loot-actions";
import "./loot6.css";
import { localPlayer } from "../core/players";
import { registerBack } from "./backout";
import { focused, lv, pin, render, renderCard, step } from "./lootview-render";
import { closeLayers, closeSplit, menuOpen, openMenu, openSplit, splitOpen, closeMenu } from "./loot-menu";
import { isGridSrc } from "./loot-move";
import { unbindQuick } from "./loot-actions";
import { clickPlace, layerKey, layerPad, lootDebug, openMenuAt, runMenu, showTip, toggleLock } from "./loot-input";
export { lootDebug };

export type { LootTarget } from "./loot-state";
export { lootHooks } from "./loot-state";
export { useHeal };

export const lootOpen = () => !!L.root;
export const lootTarget = () => L.target;
/** true while a target is open and for 200 ms after it closes, so the E that closed it doesn't reopen it */
export const lootSwallowsInteract = () => (!!L.root && !!L.target) || performance.now() - lv.closedAt < 200;
L.render = render;

// ---------------------------------------------------------------- open / close
export function openLoot(t: LootTarget | null) {
  if(L.target!==t){L.targetQuery="";L.targetStory=false;L.targetRare=false;}
  const fresh = !L.root;
  if (L.root && L.target && L.target !== t) L.target.onClose?.();
  L.target = t;
  L.sel = L.hover = L.moving = null;
  lv.sigLeft = lv.sigThem = lv.sigHot = lv.tagKey = "";
  lv.capsAt = -1;
  if (G.scene === "raid" || G.scene === "bunker") menuOpened("pack"); // the bar across the top; closes a Jobs page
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
  const themGrid = L.root.querySelector<HTMLElement>(".lv-them .lv-grid");
  if (themGrid) themGrid.scrollTop = 0;
  if (fresh) sfx("ui");
  // the focus starts on the first item on any device (the keyboard contract: Enter takes or uses it, the arrows move);
  // the pad also shows its card, the mouse and the arrow keys start with nothing pinned
  const first =
    L.root.querySelector<HTMLElement>(t ? ".lv-them [data-src]" : ".lv-me .lv-grid [data-src]") ??
    L.root.querySelector<HTMLElement>(".lv-me [data-src]");
  first?.focus({ preventScroll: true });
  if (first && glyphs.device === "pad") pin(first);
  lv.focusThem = !!t && !first?.closest(".lv-them"); // nothing found yet: the first find takes the focus (render)
}
export function closeLoot() {
  if (!L.root) return;
  const t = L.target;
  closeLayers();
  L.root.remove();
  L.root = null;
  L.target = null;
  L.sel = L.hover = L.moving = null;
  lv.closedAt = performance.now();
  popped.clear();
  removeEventListener("keydown", onKey, true);
  lv.tipEl?.classList.remove("on");
  ghostEnd();
  t?.onClose?.();
  sfx("ui");
  menuClosed("pack");
}
/** Tab: toggle the screen without a target (or close whatever is open); in the vault it is the storage screen */
export function toggleInventory(open = !L.root) {
  if (open && !L.root) openPackScreen();
  else if (!open || L.root) closeLoot();
}
const openPackScreen = () => (home() && lootHooks.homePack ? lootHooks.homePack() : openLoot(null));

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
  if (layerPad(n)) return;
  if (n.up) step("up");
  else if (n.down) step("down");
  else if (n.left) step("left");
  else if (n.right) step("right");
  if (n.prevTab || n.nextTab) return void menuStep(n.nextTab ? 1 : -1);
  const at = focused();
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
  if (n.second && at) openMenuAt(at);
  if (n.drop && at) cardButton('[data-act="drop"]');
  // with the pad the card always describes the focused cell (a move or a take can leave nothing pinned); on mouse/kbm a
  // pointerdown focuses the dragged cell and must not hijack L.sel or rewrite the container panel mid-drag
  if (glyphs.device !== "pad") return;
  const el = document.activeElement as HTMLElement | null;
  if (el?.dataset.src && L.root?.contains(el) && !L.moving) pin(el);
}
/** Esc and B (ui/backout.ts): close the menu or the dialog, put the moving item back, drop a mouse pick, leave a gun's
 *  parts row, else close */
function back(at: Src | null) {
  if (splitOpen()) return closeSplit();
  if (menuOpen()) return closeMenu();
  if (L.sel && glyphs.device !== "pad") {
    L.sel = null;
    return render();
  }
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

function ghostEnd() {
  lv.ghost?.remove();
  lv.ghost = null;
  L.root?.querySelectorAll(".drop-ok,.dragging").forEach((n) => n.classList.remove("drop-ok", "dragging"));
  L.root?.classList.remove("dragging-on");
}
function dropKeyAt(x: number, y: number): string | null {
  const el = document.elementFromPoint(x, y) as HTMLElement | null,
    hit = el?.closest("[data-src],[data-drop]") as HTMLElement | null;
  return hit ? (hit.dataset.src ?? hit.dataset.drop ?? null) : null;
}
function wire(r: HTMLDivElement) {
  r.addEventListener("submit",e=>{if(!(e.target as Element).matches("[data-target-search-form]"))return;e.preventDefault();L.targetQuery=r.querySelector<HTMLInputElement>("[data-target-query]")?.value.slice(0,60)??"";L.sel=L.hover=L.moving=null;L.render();});
  r.addEventListener("submit",e=>{if(!(e.target as Element).matches("[data-pack-search-form]"))return;e.preventDefault();L.packQuery=r.querySelector<HTMLInputElement>("[data-pack-query]")?.value.slice(0,60)??"";L.sel=L.hover=L.moving=null;L.render();});
  r.addEventListener("pointerdown", (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-src]");
    if (e.button === 2) e.stopPropagation(); // the right button is the menu here, never Aim
    if (e.button !== 0) return;
    if (menuOpen()) closeMenu();
    if (!el) {
      // click-to-place (Duckov ItemDisplay click, C/Duckov.UI/ItemDisplay.cs:523-553): the picked item goes to the
      // empty cell or quick slot clicked; anywhere else just drops the pick
      const hole = (e.target as HTMLElement).closest<HTMLElement>("[data-drop]")?.dataset.drop;
      if (L.sel && hole && !hole.endsWith("Grid") && canDrop(L.sel, hole)) {
        const from = L.sel;
        L.sel = null;
        drop(from, parseDst(hole)!, false);
        return;
      }
      if (!(e.target as HTMLElement).closest(".lv-card,button")) {
        L.sel = null;
        render();
      }
      return;
    }
    lv.press = { src: parse(el.dataset.src)!, x: e.clientX, y: e.clientY, el, ctrl: e.ctrlKey };
  });
  addEventListener("pointermove", onMove);
  addEventListener("pointerup", onUp);
  r.addEventListener("dblclick", (e) => {
    clearTimeout(lv.unpick);
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-src]");
    if (el) primary(parse(el.dataset.src)!);
  });
  r.addEventListener("click", onClick);
  r.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    e.stopPropagation();
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-src]");
    const src = el ? parse(el.dataset.src) : null;
    const hot = (e.target as HTMLElement).closest<HTMLElement>('[data-drop^="hot:"]')?.dataset.drop;
    if (hot) return void unbindQuick(+hot.slice(4)); // a right-click takes a quick slot's binding off
    if (src && openMenu(src, e.clientX, e.clientY, runMenu)) L.sel = src;
    render();
  });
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
  if(a === "packSearchClear"){L.packQuery="";L.render();return;}
  if(a === "targetSearchClear"){L.targetQuery="";L.render();return;}
  if(a === "targetRare"){L.targetRare=!L.targetRare;L.sel=L.hover=L.moving=null;L.render();return;}
  if(a === "targetStory"){L.targetStory=!L.targetStory;L.sel=L.hover=L.moving=null;L.render();return;}
  if (a === "sortpurpose") return sortMine(true);
  if (a === "stack") return sortMine("stack");
  if (a === "sortweight") return sortMine("weight");
  if (a === "sortefficiency") return sortMine("efficiency");
  if (a === "quickrestore") return restoreQuickSlots();
  if (a === "keep" && src?.z === "pack") return toggleLock(src.i);
  if (["all","pets","story","supplies","ammo"].some(id=>a===`filter:${id}`)) { L.packFilter = a.slice(7) as typeof L.packFilter; L.sel=L.hover=L.moving=null; L.render(); return; }
  if (a === "petcare" && home()) { lootHooks.petCare?.(); return; }
  if(a === "sortThemPurpose") return sortStash(true);
  if (a === "sortthem") return sortStash();
  if (a === "takevisible") return takeAllSearched(true);
  if (a === "takeall") return takeAllSearched();
  if (a === "storeall") return storeAll();
  if (a[0] === "x") return void L.target?.actions?.[+a.slice(1)]?.run();
  if (!src) return;
  if (a === "primary") primary(src);
  else secondary(a, src);
}
function onMove(e: PointerEvent) {
  if (!lv.press || !L.root) return;
  if (!lv.ghost && Math.hypot(e.clientX - lv.press.x, e.clientY - lv.press.y) > 5) {
    const inst = itemAt(lv.press.src);
    if (!inst || lv.press.src.z === "fixed") {
      lv.press = null;
      return;
    }
    lv.ghost = document.createElement("div");
    lv.ghost.className = "lv-ghost";
    lv.ghost.innerHTML = iconHtml(inst, 76) + (lv.press.ctrl || e.ctrlKey ? `<span class="q">½</span>` : "");
    document.body.appendChild(lv.ghost);
    lv.press.el.classList.add("dragging");
    L.root.classList.add("dragging-on");
    for (const n of L.root.querySelectorAll<HTMLElement>("[data-src],[data-drop]")) {
      if (canDrop(lv.press.src, n.dataset.src ?? n.dataset.drop!)) n.classList.add("drop-ok");
    }
    showTip(null);
  }
  if (lv.ghost) lv.ghost.style.transform = `translate(${e.clientX}px,${e.clientY}px) rotate(-6deg)`;
}
function onUp(e: PointerEvent) {
  if (!lv.press) return;
  const p = lv.press;
  lv.press = null;
  if (lv.ghost) {
    const k = dropKeyAt(e.clientX, e.clientY);
    ghostEnd();
    const dst = k ? parseDst(k) : null,
      ctrl = p.ctrl || e.ctrlKey;
    // Ctrl onto an empty cell asks how many (Duckov SplitDialogue)
    if (ctrl && dst && isGridSrc(p.src) && isGridSrc(dst) && !itemAt(dst) && canDrop(p.src, k!))
      return openSplit(p.src, dst);
    if (ctrl && dst && isGridSrc(dst) && itemAt(dst)) return void say("Split onto an empty cell", true);
    if (k && canDrop(p.src, k)) drop(p.src, dst!, ctrl);
    else if (k !== (p.el.dataset.src ?? null)) sfx("nope", 0.5);
    return;
  }
  if (e.button !== 0) return;
  if (p.ctrl && p.src.z === "them" && quantity(itemAt(p.src) ?? "") > 1) return void takeFrom(p.src.i, { half: true });
  if (clickPlace(p.src)) return;
  // a second click on the picked item puts it down where it was, once Duckov's 0.3 s double-click window has passed
  // (C/Duckov.UI/ItemDisplay.cs:523-552): a double-click's cell must still be there for its second click
  clearTimeout(lv.unpick);
  if (!same(L.sel, p.src)) {
    L.sel = p.src;
    return render();
  }
  lv.unpick = setTimeout(() => {
    if (!same(L.sel, p.src)) return;
    L.sel = null;
    render();
  }, 300);
}
const ARROW: Record<string, Dir> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
function onKey(e: KeyboardEvent) {
  if (!L.root) return;
  const k = e.key.toLowerCase();
  if (layerKey(e)) return;
  if((e.target as Element)?.closest?.("input,textarea,select")) return;
  // Esc is ui/backout.ts's (back, one layer at a time); E closes a container. Tab is the pack key everywhere: the
  // game's own Tab (main.ts in a raid, home/bunker.ts in the vault) toggles it
  if (k === "e" && L.target) {
    e.preventDefault();
    e.stopPropagation();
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
  // hover + F: the quick transfer, the same as a double-click (Duckov InventoryEntry, hover + F); L locks the cell
  const over = L.hover ?? L.sel;
  if (k === "f" && over && !e.repeat) {
    e.preventDefault();
    e.stopPropagation();
    return primary(over);
  }
  if (k === "l" && over?.z === "pack" && !e.repeat) {
    e.stopPropagation();
    return toggleLock(over.i);
  }
  const at = focused();
  // Enter is the pad's A (lootPad): put a carried item down, open a gun's parts, else the cell's own action
  if (e.key === "Enter" && at) {
    e.preventDefault();
    if (L.moving) return moveToggle();
    // a gun's parts row shows on its pinned card (the pad's); with none showing, Enter is the gun's own action
    if (
      at.z === "gun" &&
      G.save.guns[at.s === "1" ? 1 : 0] &&
      L.root?.querySelector(`.lv-card [data-src^="att:${at.s}."]`)
    )
      return enterParts(at.s);
    return primary(at);
  }
  // a quick-slot key (3-8) over a heal puts it on that slot (UI v6 phase 3; the HUD's own use waits while open)
  const slot = QUICK_ACTIONS.findIndex((id) => bindsTo(e.code, id));
  if (slot >= 0 && over && !e.repeat && !home()) {
    e.stopPropagation();
    return bindQuick(over, slot);
  }
}
/** The menu bar's Pack tab (ui/menubar.ts): in a raid the Tab screen and the loot screen are its first page. Called
 *  once by main.ts at boot, in its fixed order (it used to run when this module loaded) */
export function initLootView() {
  registerBack(
    "loot",
    () => !!L.root,
    () => back(focused()),
  );
  // the menu bar's Pack tab (ui/menubar.ts): in a raid the Tab screen and the loot screen are its first page
  registerMenu("pack", {
    open: () => {
      if (!L.root) openPackScreen();
    },
    close: closeLoot,
    isOpen: () => !!L.root,
  });
}
