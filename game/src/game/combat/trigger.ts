// THE TRIGGER: when a held or pressed fire button lets a round go, and the fire timer after it. Pure (no three.js, no
// HUD), so the node test (trigger.test.ts) drives the same code as the hero (actors/player.ts) at the 60 Hz sim step.
import type { FireMode } from "./guns";

/** the gun fields the trigger reads (the row in hand, combat/gunstats.ts ARM, with GUN's live interval) */
export type TriggerGun = { fire: FireMode; interval: number; burst?: number; burstGap?: number };
/** the trigger's state, kept on G: fireCd counts down to the next round, burstLeft is the rest of a burst */
export type TriggerState = { fireCd: number; burstLeft: number };
/** what one step of the trigger did: a round went off, the trigger was worked on an empty gun (`dryPull` on a fresh
 *  pull, `dryHeld` while held), or nothing */
export type TriggerResult = "shot" | "dryPull" | "dryHeld" | "none";

/** One sim step. `ready` is everything outside the trigger that lets the gun fire (not reloading, drawing, healing,
 *  swinging or swimming); the fire timer is checked here. `held` is the button down, `pressed` a fresh press this step,
 *  `loaded` a round in the mag. Every gun repeats while the trigger is held, at its interval; a burst gun fires `burst`
 *  rounds per pull at its interval, then rests burstGap. */
export function triggerStep(
  gun: TriggerGun, st: TriggerState, held: boolean, pressed: boolean, loaded: boolean, ready: boolean, dt: number,
): TriggerResult {
  const trigger = held || pressed; // a tap shorter than one sim step still fires
  if (!ready || st.fireCd > 1e-6) return "none";
  if (!trigger && st.burstLeft <= 0) return "none";
  if (!loaded) {
    st.burstLeft = 0;
    if (!trigger) return "none";
    return pressed ? "dryPull" : "dryHeld";
  }
  if (gun.fire === "burst" && st.burstLeft <= 0) st.burstLeft = gun.burst ?? 3;
  // the fire timer keeps its remainder (at most one sim step of it, so an idle gun banks nothing): on a 1/60 s step a
  // reset-to-interval timer rounded every gap up a step (an 18 /s SMG fired 15 /s, a 10 /s rifle 8.6 /s; Track D)
  const carry = Math.max(st.fireCd, -dt);
  if (gun.fire === "burst") {
    st.burstLeft--;
    st.fireCd = carry + (st.burstLeft > 0 ? gun.interval : gun.interval + (gun.burstGap ?? 0.2));
  } else st.fireCd = carry + gun.interval;
  return "shot";
}
