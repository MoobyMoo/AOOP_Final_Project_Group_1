// The controller on every menu screen that is not the pause screen (ui/settings.ts has its own): the Tab and loot
// screen (ui/lootview.ts lootPad), the raid's Jobs and Notes pages, the map, any panel on #ui (the vault's
// dialogue, job log and payout slip, the Keeper's dialogue, the vault's stations and the Banana Express), and the
// screens with a pad map of their own (build mode, the creator: registerPadScreen). Called once per sim step from
// main.ts.
//   d-pad / left stick  focus moves by direction (ui/spatialnav.ts)
//   A                   presses the focused button, opens a disclosure, or advances the dialogue
//   Y                   skips the dialogue to its last page
//   B                   closes the screen (ui/backout.ts: every screen's back step, Esc's too)
//   LB / RB             the menu tabs (ui/menubar.ts menuStep)
import type { PadNav } from "../core/input";
import { sfx } from "../core/audio";
import { lootOpen, lootPad } from "./lootview";
import { closePage, menuBarOpen, menuPageOpen, menuStep } from "./menubar";
import { mapOpen } from "./mapview";
import { nearestInDirection, type Dir } from "./spatialnav";
import { registerBack } from "./backout";

/** a screen the d-pad drives, by the selector of its root (story/vault.ts: the vault's panels; story/raid.ts: the
 *  Keeper). How it closes is its back step (ui/backout.ts) */
const roots: string[] = [];
export function registerPadRoot(sel: string) {
  roots.push(sel);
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
/** the root of the screen the pad drives right now */
function screen(): { root: HTMLElement } | null {
  if (menuPageOpen()) return { root: document.querySelector<HTMLElement>(".mb3-page")! };
  for (const sel of roots) {
    const root = document.querySelector<HTMLElement>(sel);
    if (root) return { root };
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
    document.activeElement instanceof HTMLElement &&
    document.activeElement !== root &&
    root.contains(document.activeElement)
      ? document.activeElement
      : null;
  const next = cur ? nearestInDirection(cur, dir, list) : list[0];
  const vertical = dir === "up" || dir === "down";
  // past the last button of a scrolling panel: its words below (Sal's book, ui/scrollcue.ts) scroll into view before
  // the focus leaves it (a primary pinned under the panel, story/dialogue.ts, would otherwise take the press)
  if (cur && vertical && (!next || !scrollerOf(cur, root)?.contains(next))) {
    if (pageScroll(cur, root, dir === "down" ? 1 : -1)) return;
  }
  if (!next) return;
  next.focus({ preventScroll: true });
  next.scrollIntoView({ block: "nearest" });
  sfx("ui", 0.4);
}
/** the scrolling box under root that holds el, or null */
function scrollerOf(el: HTMLElement, root: HTMLElement): HTMLElement | null {
  for (let e: HTMLElement | null = el; e && root.contains(e); e = e.parentElement) {
    if (e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)) return e;
  }
  return null;
}
/** scroll the scrolling box that holds el by most of a page, if it has more that way; true if it scrolled */
function pageScroll(el: HTMLElement, root: HTMLElement, sign: 1 | -1) {
  const e = scrollerOf(el, root);
  if (!e) return false;
  const room = sign > 0 ? e.scrollHeight - e.clientHeight - e.scrollTop : e.scrollTop;
  if (room < 1) return false;
  e.scrollBy({ top: sign * e.clientHeight * PAGE });
  sfx("ui", 0.4);
  return true;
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
  placeTip(); // a closed screen takes its focused control with it, with no focusout: the tip follows each step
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
    return true;
  }
  const s = screen();
  if (!s) return false;
  if ((n.prevTab || n.nextTab) && menuBarOpen()) {
    menuStep(n.nextTab ? 1 : -1);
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
/** A: the dialogue line while there is more to say (finish the page, then the next: the default is focused from the
 *  start now, research/ux/KEYBOARD_CONTRACT.md), else the focused control, else focus the first control */
function confirm(root: HTMLElement) {
  const lines = root.querySelector<HTMLElement>(".talk-sub .npc3-lines[data-pages]");
  // while the lines are the stage (the last one waits for a press before the offer or the counter: typewriter.ts)
  const reading = lines?.closest<HTMLElement>(".talk6")?.dataset.talk === "lines" && lines.dataset.state === "end";
  if (lines && (lines.dataset.state !== "end" || reading)) {
    lines.click();
    return;
  }
  if (pressFocused(root)) return;
  focusFirst(root);
}
/** nothing focused yet: the screen's one thing to do (Take the job, Continue), else its first control */
/** a control that spends money (its label shows a banana price) or starts a raid (Launch): never the one a screen
 *  opens on, so Enter can't spend by accident (the affordance standard 5.5, fable/ui-affordance) */
const spends = (el: HTMLElement) => /🍌/.test(el.textContent ?? "") || /^(launch:|deploy:)/.test(el.dataset.a ?? "");
/** a screen opens on its primary, else (the primary spends) its first control that doesn't spend, else the panel
 *  itself, where Enter does nothing and the first arrow starts from the top (the keyboard contract, rule 3) */
export function focusFirst(root: HTMLElement) {
  const list = focusables(root).filter((el) => !el.matches(".npc3-skip"));
  const pri = list.find((el) => el.matches(".pri") && !spends(el));
  // the conversation's card last: a reply or the job's button is the better default (story/typewriter.ts reads it)
  const pick = pri ?? list.find((el) => !spends(el) && !el.matches(".npc3-lines")) ?? list.find((el) => !spends(el));
  if (pick) return pick.focus({ preventScroll: true });
  if (!root.hasAttribute("tabindex")) root.tabIndex = -1;
  root.focus({ preventScroll: true });
}
export function restoreMenuFocus(previous: HTMLElement | null, fallback: HTMLElement | null) {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body && active.isConnected) return;
  const target = previous?.isConnected && previous !== document.body && !previous.matches(":disabled") ? previous : fallback;
  if (target?.isConnected && !target.matches(":disabled")) target.focus({ preventScroll: true });
}
const ARROWS: Record<string, Dir> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
/** the keyboard on the same screens (UI v6 phase 3): the arrow keys move the focus as the d-pad does, Enter and Space
 *  press the focused button (the browser's own), Esc backs out (ui/backout.ts). The loot screen and the pause screen
 *  keep their own keys; a focused slider or text box keeps its arrows. Called once by main.ts at boot */
/** "Enter" beside the focused control while a screen is open (the keyboard contract, rule 6): one cap that follows
 *  the focus, so no button's own layout changes. Off with nothing focused, on the pad, and over the world */
let tip: HTMLElement | null = null;
const SCREENS = ".panel, .lv, .pause6, .bld3, .mb3-page";
function placeTip() {
  const a = document.activeElement as HTMLElement | null;
  const on = !!a && a !== document.body && !!a.closest(SCREENS) && a.matches(FOCUSABLE) && a.tagName !== "INPUT";
  if (!on) {
    tip?.classList.remove("on");
    return;
  }
  tip ??= Object.assign(document.createElement("span"), { className: "enter-tip", textContent: "Enter" });
  if (!tip.isConnected) document.body.appendChild(tip);
  // beside the control, never over its words; above its right end where the screen's edge is too close
  const r = a.getBoundingClientRect();
  tip.classList.add("on");
  const w = tip.offsetWidth,
    h = tip.offsetHeight;
  const beside = r.right + 8 + w <= innerWidth - 4;
  const x = beside ? r.right + 8 : r.right - w;
  const y = beside ? r.top + (r.height - h) / 2 : r.top - h - 6;
  tip.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
}
export function initMenuKeys() {
  addEventListener("focusin", placeTip);
  addEventListener("focusout", () => setTimeout(placeTip, 0));
  addEventListener("scroll", placeTip, true);
  // Enter with nothing in the screen focused presses its default (the highlighted primary, else its first control);
  // a focused button takes Enter itself (the browser's own press). A dialogue with more to say took it already
  // (story/typewriter.ts)
  addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.repeat || lootOpen() || mapOpen()) return;
    const root = screen()?.root;
    if (!root || (document.activeElement instanceof HTMLElement && root.contains(document.activeElement))) return;
    e.preventDefault();
    focusFirst(root);
    pressFocused(root);
  });
  registerBack("page", menuPageOpen, () => {
    closePage();
    sfx("ui");
  });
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
