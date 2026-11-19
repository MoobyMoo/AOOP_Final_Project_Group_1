// The controller on every menu screen that is not the pause screen (ui/settings.ts has its own): the Tab and loot
// screen (ui/lootview.ts lootPad), the raid's Jobs and Notes pages, the map, and any panel on #ui (the vault's dialogue,
// job log and payout slip, the Keeper's dialogue, the vault's stations). Called once per sim step from main.ts.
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

/** how B closes a screen, by the selector of its root (story/vault.ts: the vault's panels; story/raid.ts: the Keeper) */
const closers: { sel: string; close: () => void }[] = [];
export function registerPadClose(sel: string, close: () => void) { closers.push({ sel, close }); }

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
function step(root: HTMLElement, dir: Dir) {
  const list = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(visible);
  const cur = document.activeElement instanceof HTMLElement && root.contains(document.activeElement)
    ? document.activeElement : null;
  const next = cur ? nearestInDirection(cur, dir, list) : list[0];
  if (!next) return;
  next.focus({ preventScroll: true });
  next.scrollIntoView({ block: "nearest" });
  sfx("ui", 0.4);
}
/** true when a menu screen took the pad this step */
export function padMenus(n: PadNav): boolean {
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
  if (n.up) step(s.root, "up");
  else if (n.down) step(s.root, "down");
  else if (n.left) step(s.root, "left");
  else if (n.right) step(s.root, "right");
  if (n.alt) s.root.querySelector<HTMLElement>(".npc3-skip")?.click();
  if (n.confirm) confirm(s.root);
  return true;
}
/** A: the focused control, else the dialogue line (finish the page, then the next), else focus the first control */
function confirm(root: HTMLElement) {
  const el = document.activeElement as HTMLElement | null;
  if (el && root.contains(el) && el.matches(FOCUSABLE)) {
    el.click();
    return;
  }
  const lines = root.querySelector<HTMLElement>(".talk-sub .npc3-lines[data-pages]");
  if (lines && lines.dataset.state !== "end") {
    lines.click();
    return;
  }
  // nothing focused yet: the screen's one thing to do (Take the job, Continue), else its first control
  const list = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(visible);
  (list.find((el) => el.matches(".pri")) ?? list[0])?.focus({ preventScroll: true });
}
