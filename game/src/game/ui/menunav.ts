// The controller on every menu screen that is not the pause screen (ui/settings.ts has its own): the Tab and loot
// screen (ui/lootview.ts lootPad), the raid's Jobs and Notes pages, the map, any panel on #ui (the vault's
// dialogue, job log and payout slip, the Keeper's dialogue, the vault's stations and the Banana Express), and the
// screens with a pad map of their own (build mode, the creator: registerPadScreen). Called once per sim step from
// main.ts.
//   d-pad / left stick  focus moves by direction (ui/spatialnav.ts)
//   A                   presses the focused button, opens a disclosure, or advances the dialogue
//   Y                   skips the dialogue to its last page
//   B                   closes the screen (screens register how: registerPadClose)
//   LB / RB             the menu tabs (ui/menubar.ts menuStep)
import type { PadNav } from "../core/input";
import { sfx } from "../core/audio";
import { lootOpen, lootPad } from "./lootview";
import { closePage, menuBarOpen, menuPageOpen, menuStep } from "./menubar";
import { mapOpen, toggleMap } from "./mapview";
import { nearestInDirection, type Dir } from "./spatialnav";

/** how B closes a screen, by the selector of its root (story/vault.ts: the vault's panels; story/raid.ts: the
 *  Keeper) */
const closers: { sel: string; close: () => void }[] = [];
export function registerPadClose(sel: string, close: () => void) {
  closers.push({ sel, close });
}

/** a screen with its own pad map (home/build-pad.ts, ui/creator-pad.ts): it has the pad while open() says so. keys:
 *  the root the arrow keys move focus in (build mode leaves it out: there the arrows pan the camera) */
const own: { open: () => boolean; pad: (n: PadNav) => void; keys?: string }[] = [];
export function registerPadScreen(open: () => boolean, pad: (n: PadNav) => void, keys?: string) {
  own.push({ open, pad, keys });
}

/** how much of a panel one d-pad press past its last button scrolls: most of a page, keeping a line for context */
const PAGE = 0.7;
const FOCUSABLE = "button:not([disabled]), summary, [tabindex='0'], input, select";
/** the screen the pad drives right now, and how to close it */
function screen(): { root: HTMLElement; close: () => void } | null {
  if (menuPageOpen()) return { root: document.querySelector<HTMLElement>(".mb3-page")!, close: closePage };
  for (const c of closers) {
    const root = document.querySelector<HTMLElement>(c.sel);
    if (root) return { root, close: c.close };
  }
  return null;
}
const visible = (el: HTMLElement) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && !el.closest("details:not([open]) > :not(summary), [hidden]");
};
/** the controls under root the d-pad can land on */
export const focusables = (root: ParentNode) => [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(visible);
/** move the focus one step by direction among root's buttons; past the last one, scroll what is left */
function focusStep(root: HTMLElement, dir: Dir) {
  const list = focusables(root);
  const cur =
    document.activeElement instanceof HTMLElement && root.contains(document.activeElement)
      ? document.activeElement
      : null;
  const next = cur ? nearestInDirection(cur, dir, list) : list[0];
  if (!next) {
    // past the last button: a panel with words below it (Sal's book, ui/scrollcue.ts) scrolls the rest into view
    if (cur && (dir === "up" || dir === "down")) pageScroll(cur, root, dir === "down" ? 1 : -1);
    return;
  }
  next.focus({ preventScroll: true });
  next.scrollIntoView({ block: "nearest" });
  sfx("ui", 0.4);
}
/** scroll the scrolling box that holds el by most of a page, if it has more that way */
function pageScroll(el: HTMLElement, root: HTMLElement, sign: 1 | -1) {
  for (let e: HTMLElement | null = el; e && root.contains(e); e = e.parentElement) {
    if (e.scrollHeight <= e.clientHeight + 1 || !/auto|scroll/.test(getComputedStyle(e).overflowY)) continue;
    const room = sign > 0 ? e.scrollHeight - e.clientHeight - e.scrollTop : e.scrollTop;
    if (room < 1) return;
    e.scrollBy({ top: sign * e.clientHeight * PAGE });
    sfx("ui", 0.4);
    return;
  }
}
/** the d-pad's move this step, if any, on root */
export function navStep(root: HTMLElement, n: PadNav) {
  if (n.up) focusStep(root, "up");
  else if (n.down) focusStep(root, "down");
  else if (n.left) focusStep(root, "left");
  else if (n.right) focusStep(root, "right");
}
/** true when a menu screen took the pad this step */
export function padMenus(n: PadNav): boolean {
  for (const o of own) {
    if (!o.open()) continue;
    o.pad(n);
    return true;
  }
  if (lootOpen()) {
    lootPad(n);
    return true;
  }
  if (mapOpen()) {
    if (n.prevTab || n.nextTab) menuStep(n.nextTab ? 1 : -1);
    else if (n.back) toggleMap();
    return true;
  }
  const s = screen();
  if (!s) return false;
  if ((n.prevTab || n.nextTab) && menuBarOpen()) {
    menuStep(n.nextTab ? 1 : -1);
    return true;
  }
  if (n.back) {
    s.close();
    sfx("ui");
    return true;
  }
  navStep(s.root, n);
  if (n.alt) s.root.querySelector<HTMLElement>(".npc3-skip")?.click();
  if (n.confirm) confirm(s.root);
  return true;
}
/** A on a control under root: press the focused one. False when none of root's controls has the focus */
export function pressFocused(root: HTMLElement): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el || !root.contains(el) || !el.matches(FOCUSABLE)) return false;
  el.click();
  return true;
}
/** A: the focused control, else the dialogue line (finish the page, then the next), else focus the first control */
function confirm(root: HTMLElement) {
  if (pressFocused(root)) return;
  const lines = root.querySelector<HTMLElement>(".talk-sub .npc3-lines[data-pages]");
  if (lines && lines.dataset.state !== "end") {
    lines.click();
    return;
  }
  focusFirst(root);
}
/** nothing focused yet: the screen's one thing to do (Take the job, Continue), else its first control */
export function focusFirst(root: HTMLElement) {
  const list = focusables(root);
  (list.find((el) => el.matches(".pri")) ?? list[0])?.focus({ preventScroll: true });
}
const ARROWS: Record<string, Dir> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
/** the keyboard on the same screens (UI v6 phase 3): the arrow keys move the focus as the d-pad does, Enter and Space
 *  press the focused button (the browser's own), Esc closes (each screen's own). The loot screen and the pause screen
 *  keep their own keys; a focused slider or text box keeps its arrows. Called once by main.ts at boot */
export function initMenuKeys() {
  addEventListener("keydown", (e) => {
    const dir = ARROWS[e.key];
    if (!dir || lootOpen() || mapOpen()) return;
    const a = document.activeElement;
    if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) return;
    const mine = own.find((o) => o.open());
    const root = mine ? (mine.keys ? document.querySelector<HTMLElement>(mine.keys) : null) : screen()?.root;
    if (!root) return;
    e.preventDefault();
    e.stopPropagation();
    focusStep(root, dir);
  });
}
