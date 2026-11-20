// The tick (LORE.md story bible v1 decision 7; research/story/STORY_BIBLE.md section 8 prop 10). A soft pencil tick and
// a tiny check mark that flashes beside the banana counter for a quarter of a second, on dubious transactions:
//   every Double or Nothing roll, every payout from one of Sal's wagers, every run of the coupon press, and any single
//   sale over 100 bananas. It is never explained: no tooltip, no line of text anywhere in the game mentions it. Keep it
//   that way. Sound: "pencilTick", three ElevenLabs takes of one pencil stroke on a ledger, dry and a little too close
//   (core/audio.ts).
import { sfx } from "../core/audio";
import { ledgerWatchers, type EconEntry } from "../core/wallet";

const dubious = (e: EconEntry) =>
  e.k === "gambleStake" ||
  e.k === "wagerPay" ||
  (e.k === "run" && /^coupon\b/.test(e.note ?? "")) ||
  (e.k === "sale" && e.n > 100);
let last = 0;
function tick() {
  const now = performance.now();
  if (now - last < 120) return;
  last = now;
  sfx("pencilTick");
  const t0 = now,
    flash = () => {
      const chip = document.querySelector<HTMLElement>(".home-money");
      if (!chip) {
        if (performance.now() - t0 < 4000) requestAnimationFrame(flash);
        return;
      }
      const m = document.createElement("i");
      m.className = "tick3";
      m.textContent = "✓";
      m.setAttribute("aria-hidden", "true");
      chip.appendChild(m);
      setTimeout(() => m.remove(), 250);
    };
  flash();
}

/** The tick watches the ledger. Called once by main.ts at boot, in its fixed order (it used to run when this module
 *  loaded) */
export function initTick() {
  ledgerWatchers.push((e) => {
    if (dubious(e)) tick();
  });
}
