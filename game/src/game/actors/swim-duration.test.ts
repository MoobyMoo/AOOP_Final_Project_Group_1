import { createSwimEvents, updateSwim, type Swimmer } from "./swim";
import { createSwimState } from "./swim-state";
import { WATER_DURATION_SCALE } from "./swim-data";
import { SEA_Z } from "../world/map/outline";
const assert = (ok: unknown, message: string) => { if (!ok) throw new Error(message); };
for (const sprint of [false, true]) {
  const swimmer: Swimmer = { pp: { x: 2, y: 0, z: SEA_Z + 6.5 }, stamina: 100, staminaDelay: 0, hp: 100, alive: true, bot: false };
  const state = createSwimState(), events = createSwimEvents(), step = 1 / 120;
  let elapsed = 0, breathlessAt = 0;
  while (swimmer.alive && elapsed < 60) {
    updateSwim(swimmer, state, step, sprint, false, events); elapsed += step;
    if (state.drowning && !breathlessAt) breathlessAt = elapsed;
  }
  const oldBreath = 100 / (sprint ? 7 : 3.5), oldTotal = oldBreath + 100 / 9;
  assert(Math.abs(breathlessAt / oldBreath - WATER_DURATION_SCALE) < .005, "Deep-water breath time must be approximately three quarters of the old duration");
  assert(!swimmer.alive && Math.abs(elapsed / oldTotal - WATER_DURATION_SCALE) < .005, "Total deep-water survival must also be approximately three quarters");
}
console.log("PASS water timing: normal and sprint breath duration and total survival reduced to about 75 percent");
