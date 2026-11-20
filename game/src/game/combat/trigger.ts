// THE TRIGGER: when a held or pressed fire button lets a round go, and the fire timer after it. Pure (no three.js, no
// HUD), so the node test (trigger.test.ts) drives the same code as the hero (actors/player.ts) at the 60 Hz sim step.
import type { FireMode } from "./guns";

/** the gun fields the trigger reads (the row in hand, combat/gunstats.ts ARM, with GUN's live interval) */
export type TriggerGun = { fire: FireMode; interval: number; burst?: number; burstGap?: number };
/** the trigger's state, kept on G: fireCd counts down to the next round, burstLeft is the rest of a burst, pullAt is
 *  the sim time (G.raidT) of the last fresh pull not yet spent (-Infinity: none) */
export type TriggerState = { fireCd: number; burstLeft: number; pullAt: number };
/** how early a pull may land before the gun is ready and still fire when it is (s). A fast clicker's next click often
 *  lands a few steps before a semi gun's interval runs out (the Kingpin cycles in 0.2 s, the quickest semi in 0.15 s);
 *  without the buffer those clicks would be lost. 0.12 s is under every semi and bolt interval, and a pull made before
 *  a round is spent by that round, so one click never fires twice (ours, playtester request 2026-11-20 "pistols should
 *  be semi auto"; a lead pick inside the brief's 0.1-0.15 s, not a Duckov measurement) */
export const PULL_BUFFER = 0.12;
/** what one step of the trigger did: a round went off, the trigger was worked on an empty gun (`dryPull` on a fresh
 *  pull, `dryHeld` while an auto gun's trigger stays down), or nothing */
export type TriggerResult = "shot" | "dryPull" | "dryHeld" | "none";

/** One sim step. `ready` is everything outside the trigger that lets the gun fire (not reloading, drawing, healing,
 *  swinging or swimming); the fire timer is checked here. `held` is the button down, `pressed` a fresh press this step,
 *  `loaded` a round in the mag, `now` the sim clock, `buffer` how long a pull waits for the gun (PULL_BUFFER).
 *  The rule (playtester, 2026-11-20: "pistols should be semi auto not full auto fire"; Duckov's TriggerMode): an auto
 *  gun fires while the trigger is held, at its interval. A semi or bolt gun fires one round per pull, and a burst gun
 *  one burst of `burst` rounds at its interval then rests burstGap; holding never repeats them. A pull made up to
 *  `buffer` before the gun is ready fires when it becomes ready. */
export function triggerStep(
  gun: TriggerGun,
  st: TriggerState,
  held: boolean,
  pressed: boolean,
  loaded: boolean,
  ready: boolean,
  dt: number,
  now: number,
  buffer = PULL_BUFFER,
): TriggerResult {
  // recorded against the clock, so a step that never reaches the trigger leaves no stale pull
  if (pressed) st.pullAt = now;
  const auto = gun.fire === "auto";
  const age = now - st.pullAt; // negative: a pull from an earlier raid's clock, never spent
  const trigger = auto ? held || pressed : age >= 0 && age <= buffer; // a tap shorter than one sim step fires too
  if (!ready || st.fireCd > 1e-6) return "none";
  if (!trigger && st.burstLeft <= 0) return "none";
  if (!loaded) {
    st.burstLeft = 0;
    if (!trigger) return "none";
    st.pullAt = -Infinity;
    return auto && !pressed ? "dryHeld" : "dryPull";
  }
  if (gun.fire === "burst" && st.burstLeft <= 0) st.burstLeft = gun.burst ?? 3;
  // the pull is spent on its round; a pull made while a burst runs is spent with it, so it never queues another burst
  if (trigger) st.pullAt = -Infinity;
  // the fire timer keeps its remainder (at most one sim step of it, so an idle gun banks nothing): on a 1/60 s step a
  // reset-to-interval timer rounded every gap up a step (an 18 /s SMG fired 15 /s, a 10 /s rifle 8.6 /s; Track D)
  const carry = Math.max(st.fireCd, -dt);
  if (gun.fire === "burst") {
    st.burstLeft--;
    st.fireCd = carry + (st.burstLeft > 0 ? gun.interval : gun.interval + (gun.burstGap ?? 0.2));
  } else st.fireCd = carry + gun.interval;
  return "shot";
}

/** everything outside the trigger clock that lets a hero fire */
export type FireGate = {
  meleeT: number;
  reloadT: number;
  usingItem: boolean;
  equipping: boolean;
  armed: boolean;
  drawing: boolean;
  swimming: boolean;
};
export const canFire = (s: FireGate): boolean =>
  s.meleeT < 0 && s.reloadT < 0 && !s.usingItem && !s.equipping && s.armed && !s.drawing && !s.swimming;

/** shared reload gate used by both player input and the bot (AUDIT §6 item 14) */
export type ReloadGate = {
  reloading: boolean;
  usingItem?: boolean;
  swimming?: boolean;
  rolling?: boolean;
  reserve: number;
};
export const canReload = (s: ReloadGate): boolean =>
  !s.reloading && !s.usingItem && !s.swimming && !s.rolling && s.reserve > 0;
