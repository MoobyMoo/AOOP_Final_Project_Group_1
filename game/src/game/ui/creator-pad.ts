// The creator with a controller (UI v6 phase 3), registered with ui/menunav.ts while the creator is open:
//   d-pad / left stick  focus by direction over the categories and the options; on a slider, left and right move it
//   A                   picks the focused option
//   LB / RB             the previous or next category
//   right stick         turns him; Y: Front view
//   B (and Esc)         backs out: from an option to its category, from the categories to the confirm button, and
//                       from there out of the mirror (ui/backout.ts). A new look's first visit never leaves this
//                       way: Done is the one way on, so a stray Esc can't skip the creator
import type { PadNav } from "../core/input";
import { G } from "../core/state";
import { sfx } from "../core/audio";
import { localPlayer } from "../core/players";
import { focusFirst, navStep, pressFocused, registerPadScreen } from "./menunav";
import { registerBack } from "./backout";
import { TABS } from "./creator-html";
import { creatorOpen, frontView, pickTab, turnBy } from "./creator";

const STEP = 0.05; // of a slider's range per press
const root = () => document.querySelector<HTMLElement>(".creator");
/** a focused slider takes left and right: its value moves, as a mouse drag would */
function nudgeSlider(n: PadNav) {
  const r = document.activeElement;
  if (!(r instanceof HTMLInputElement) || r.type !== "range" || !(n.left || n.right)) return false;
  const lo = Number(r.min),
    hi = Number(r.max);
  r.value = String(Math.min(hi, Math.max(lo, Number(r.value) + (n.right ? 1 : -1) * STEP * (hi - lo))));
  r.dispatchEvent(new Event("input", { bubbles: true }));
  sfx("ui", 0.4);
  return true;
}
function back() {
  const el = root();
  if (!el) return;
  const f = document.activeElement as HTMLElement | null;
  const on = el.querySelector<HTMLElement>('.cats [aria-pressed="true"]');
  const go = el.querySelector<HTMLElement>("[data-go]");
  if (f && f === go && G.save.lookDone) return go.click(); // the mirror: Done is focused, so out
  if (f && el.querySelector(".cbody")?.contains(f) && on) on.focus({ preventScroll: true });
  else go?.focus({ preventScroll: true });
  sfx("ui", 0.4);
}
function creatorPad(n: PadNav) {
  const el = root();
  if (!el) return;
  const stick = localPlayer().intent.aimStick;
  if (stick && Math.abs(stick.x) > 0.1) turnBy(stick.x, 1 / 60);
  if (n.prevTab || n.nextTab) {
    const now = TABS.findIndex(([t]) => el.querySelector(`[data-tab="${t}"][aria-pressed="true"]`));
    const next = TABS[(now + (n.nextTab ? 1 : -1) + TABS.length) % TABS.length][0];
    pickTab(next);
    el.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus({ preventScroll: true });
    return;
  }
  if (n.alt) return frontView();
  if (!nudgeSlider(n)) navStep(el, n);
  if (n.confirm && !pressFocused(el)) focusFirst(el);
}
/** hand the creator the pad. Called once by main.ts at boot, in its fixed order */
export function initCreatorPad() {
  const open = () => G.scene === "creator" && creatorOpen();
  registerPadScreen(open, creatorPad, ".creator");
  registerBack("creator", open, back);
}
