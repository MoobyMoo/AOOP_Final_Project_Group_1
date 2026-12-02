// One rule for every way back (Moo, 2026-11-28: "i dont know how to go to menu in game... how to get out? sometimes
// esc dont work"). Esc, the pad's B and the pad's Start take one step back on the topmost thing on screen; with
// nothing open, Esc and Start open the pause menu (B is the dodge in play, so it opens nothing). Before this each
// screen caught Esc itself and the pause menu kept a hand-made list of who owned it, so a screen missing from either
// list (the mirror, a focused text box, a result overlay) left Esc doing nothing or two things at once.
// Each screen registers its one back step in its init function; BACK_ORDER, below, is the stacking order (topmost
// first) and its only home. This module imports no screen, so any screen can register without an import cycle.
import type { PadNav } from "../core/input";
import { G } from "../core/state";
import { glyphs } from "../core/bindings";
import { backCap, cap, refreshCaps } from "./glyphs";

const BACK_ORDER = [
  "pause", // the pause menu (ui/settings.ts): a rebind listening is cancelled first
  "overlay", // a roll or lockbox result over the vault (home/econ-roll.ts)
  "camp", // a camp panel, or wake from a shelter bed before opening the pause menu
  "intro", // the arrival cutscene: skipped (story/intro.ts)
  "loot", // the loot and Tab screen: a carried item is put back first (ui/lootview.ts)
  "map", // the big map (ui/mapview.ts)
  "page", // the raid's Jobs and Notes pages (ui/menubar.ts)
  "talk", // a conversation with more to say: jump to its end; the next Esc closes its card (story/typewriter.ts)
  "keeper", // the Keeper's dialogue in a raid (story/raid.ts)
  "panel", // a vault panel: a station plate, a dialogue, the job log, the payout slip (home/bunker.ts)
  "build", // build mode: a piece in hand goes back first (home/build-pad.ts)
  "creator", // the mirror: back to the categories, then Done; leaving needs a look already saved (ui/creator-pad.ts)
] as const;
export type BackName = (typeof BACK_ORDER)[number];

const steps = new Map<BackName, { open: () => boolean; back: () => void }>();
let pause = { can: () => false, open: () => {} };

/** a screen's back step: open() says whether it is on screen, back() takes one step out of it */
export function registerBack(name: BackName, open: () => boolean, back: () => void) {
  steps.set(name, { open, back });
}
/** the pause menu: whether it may open now (a scene with one, nothing on top) and how (ui/settings.ts) */
export function registerPauseOpener(can: () => boolean, open: () => void) {
  pause = { can, open };
}
/** the topmost screen open now, or null */
function topScreen(): BackName | null {
  for (const n of BACK_ORDER) if (steps.get(n)?.open()) return n;
  return null;
}
/** one step back on the topmost screen; the screen that took it, or null when nothing was open (story/typewriter.ts
 *  also takes it when a finished conversation has nothing left to press) */
export function backOut(): BackName | null {
  const n = topScreen();
  if (n) steps.get(n)!.back();
  return n;
}
/** Esc and Start with nothing open: the pause menu, if this scene has one */
function openPause() {
  if (!pause.can()) return false;
  pause.open();
  return true;
}

/** the way to the menu, always on screen in the raid HUD and the vault (Duckov's "Controls [O]" chip, top right:
 *  research/duckov-footage frames/in-raid-hud NloRvSN2O0I 03:40). Its cap follows the device (Esc, or Start); a click
 *  opens the pause menu too, for a player who never finds the key */
export const menuChipHtml = () =>
  `<button type="button" class="menu-chip" data-pause aria-label="Menu">Menu${cap("menu")}</button>`;

/** while a screen is open, the corner says what Esc does now: "Close" with Esc (or B on a pad), in the Menu chip's
 *  place (the never-lost audit: the vault's dialogue, job log and slip, and the raid's pack, crates and map, showed no
 *  way out of their own, and the Menu chip behind them promised the menu). A click backs out too. The pause menu, the
 *  arrival and the creator have their own (Resume, a click, Done) */
let chip: HTMLButtonElement | null = null,
  chipCaps = -1;
function syncBackChip() {
  const top = topScreen();
  const on = !!top && top !== "pause" && top !== "intro" && top !== "creator";
  if (!chip) {
    if (!on) return;
    chip = document.createElement("button");
    chip.type = "button";
    chip.className = "back-chip v6";
    chip.innerHTML = `<span>Close</span>${backCap()}`;
    chip.onclick = () => backOut();
    document.body.appendChild(chip);
  }
  if (chip.classList.contains("on") !== on) chip.classList.toggle("on", on);
  chip.classList.toggle("raid", G.scene === "raid");
  if (glyphs.version !== chipCaps) {
    chipCaps = glyphs.version;
    refreshCaps(chip);
  }
}

/** the keyboard's Esc. Registered before core/input.ts's listener (main.ts's init block), so a press spent here
 *  never reaches the game as a key (stopImmediatePropagation): one press does one thing. A focused text box doesn't
 *  hide it, unlike the game's other keys */
export function initBackOut() {
  addEventListener("click", (e) => {
    if ((e.target as Element | null)?.closest?.("[data-pause]") && !topScreen()) openPause();
  });
  addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Escape" || e.repeat) return;
      if (!backOut() && !openPause()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
}
/** the pad's B and Start, each sim step (main.ts), before any screen reads the pad. True when the press was spent;
 *  B and Start are then cleared from the nav so no screen reads them again this step */
export function padBack(n: PadNav): boolean {
  syncBackChip();
  if (!n.back && !n.menu) return false;
  if (!backOut() && !(n.menu && openPause())) return false;
  n.back = n.menu = false;
  return true;
}
