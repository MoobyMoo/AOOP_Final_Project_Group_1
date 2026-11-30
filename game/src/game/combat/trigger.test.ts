// The trigger rule (npm run test:trigger), at the game's 60 Hz step through the same triggerStep the hero uses.
// Playtester, 2026-11-20: "pistols should be semi auto not full auto fire". Semi and bolt guns fire once per pull,
// burst guns one burst per pull, auto guns keep firing while held; a click just before the gun is ready still fires.
import { GUNS, type GunDef } from "./guns";
import { PULL_BUFFER, triggerStep, type TriggerState } from "./trigger";

let failed = 0,
  passed = 0;
function ok(cond: unknown, what: string) {
  if (cond) passed++;
  else {
    failed++;
    console.log("FAIL", what);
  }
}
const STEP = 1 / 60;

/** the fire button over time: held at sim time t? A fresh press is the first step it goes down */
type Finger = (t: number) => boolean;
/** run `seconds` of sim with a bottomless mag; returns the times rounds went off */
function run(gun: GunDef, finger: Finger, seconds: number, loaded = true) {
  const st: TriggerState = { fireCd: 0, burstLeft: 0, pullAt: -Infinity };
  const shots: number[] = [],
    dry: string[] = [];
  let was = false;
  for (let n = 0; n * STEP < seconds; n++) {
    const now = (n + 1) * STEP; // G.raidT advances before updatePlayer runs
    const held = finger(now),
      pressed = held && !was;
    was = held;
    st.fireCd -= STEP;
    const r = triggerStep(gun, st, held, pressed, loaded, true, STEP, now);
    if (r === "shot") shots.push(now);
    else if (r !== "none") dry.push(r);
  }
  return { shots, dry };
}
const hold: Finger = () => true;
/** click every `period` s, each click down for `down` s (a fast finger: 8-12 clicks a second, 40 ms down) */
const clicks =
  (period: number, down = 0.04): Finger =>
  (t) =>
    t % period < down;
const byClass = (fire: GunDef["fire"], cls?: GunDef["cls"]) =>
  Object.values(GUNS).filter((g) => g.fire === fire && (!cls || g.cls === cls));

ok(PULL_BUFFER >= 0.1 && PULL_BUFFER <= 0.15, `the press buffer is 0.1-0.15 s (${PULL_BUFFER})`);

// ---- semi and bolt: one round per pull, however long it is held
const semi = [...byClass("semi"), ...byClass("bolt")];
ok(
  semi.some((g) => g.cls === "pistol"),
  "there is a semi pistol to test",
);
ok(
  Object.values(GUNS)
    .filter((g) => g.cls === "pistol")
    .every((g) => g.fire === "semi"),
  "every pistol is semi",
);
for (const g of semi) {
  const { shots } = run(g, hold, 1);
  ok(shots.length === 1, `${g.id} (${g.fire}) held 1 s fires once (fired ${shots.length})`);
}

// ---- a fast clicker: every click fires, capped by the gun's interval
const kingpin = GUNS.kingpin45;
{
  const slow = run(kingpin, clicks(Math.max(kingpin.interval * 1.5, 0.1)), 2).shots;
  const expect = Math.ceil(2 / Math.max(kingpin.interval * 1.5, 0.1));
  ok(
    Math.abs(slow.length - expect) <= 1,
    `Kingpin clicked slower than its interval fires every click (${slow.length} ~ ${expect})`,
  );
  const mash = run(kingpin, clicks(STEP * 2, STEP), 2).shots;
  const cap = 2 / kingpin.interval;
  ok(mash.length <= cap + 1, `Kingpin mashed at 30 /s stays at its interval cap (${mash.length} <= ${cap + 1})`);
  ok(mash.length >= cap - 1, `Kingpin mashed at 30 /s still reaches its cap (${mash.length} >= ${cap - 1})`);
  for (let k = 1; k < mash.length; k++) {
    if (mash[k] - mash[k - 1] < kingpin.interval - STEP - 1e-9) {
      const gap = (mash[k] - mash[k - 1]).toFixed(3);
      ok(false, `Kingpin gap ${k} is ${gap} s, under its ${kingpin.interval} s interval`);
      break;
    }
  }
}
// a click that lands inside the buffer before the gun is ready fires when it becomes ready; one earlier than that is
// dropped (no stale presses)
for (const g of semi) {
  const early = g.interval - PULL_BUFFER + 2 * STEP; // released long before the gun is ready
  const second = (t: number) => t <= STEP + 1e-9 || (t > early && t <= early + STEP + 1e-9);
  const { shots } = run(g, second, g.interval + 0.5);
  const before = (g.interval - early).toFixed(3);
  ok(shots.length === 2, `${g.id}: a click ${before} s before ready still fires (${shots.length})`);
  if (shots.length === 2) {
    ok(Math.abs(shots[1] - shots[0] - g.interval) <= STEP + 1e-9, `${g.id}: the buffered click fires as soon as ready`);
  }
  const stale = g.interval - PULL_BUFFER - 4 * STEP;
  if (stale > 2 * STEP) {
    const tooEarly = (t: number) => t <= STEP + 1e-9 || (t > stale && t <= stale + STEP + 1e-9);
    ok(run(g, tooEarly, g.interval + 0.5).shots.length === 1, `${g.id}: a click outside the buffer is dropped`);
  }
}

// ---- auto: unchanged, full rate while held (the carried remainder keeps it on the gun's interval)
for (const g of byClass("auto")) {
  const { shots } = run(g, hold, 2);
  const rate = (shots.length - 1) / (shots[shots.length - 1] - shots[0]);
  ok(
    Math.abs(rate - 1 / g.interval) < 0.05 / g.interval,
    `${g.id} (auto) held fires at ${(1 / g.interval).toFixed(2)} /s (${rate.toFixed(2)})`,
  );
}

// ---- burst: one burst per pull; holding does not chain bursts
for (const g of byClass("burst")) {
  const n = g.burst ?? 3;
  ok(run(g, hold, 2).shots.length === n, `${g.id} (burst) held 2 s fires one burst of ${n}`);
  const twice = (t: number) => t <= 0.05 || (t > 1 && t <= 1.05);
  ok(run(g, twice, 2).shots.length === 2 * n, `${g.id} (burst) pulled twice fires two bursts`);
}

// ---- empty: one dry click per pull (a fresh pull is what starts the reload); auto keeps its held dry clicks
{
  const { shots, dry } = run(kingpin, hold, 1, false);
  ok(shots.length === 0 && dry.length === 1 && dry[0] === "dryPull", `empty Kingpin held: one fresh dry pull (${dry})`);
  const twice = run(kingpin, clicks(0.4), 1, false).dry;
  ok(
    twice.length === 3 && twice.every((d) => d === "dryPull"),
    `empty Kingpin clicked 3 times: 3 dry pulls (${twice})`,
  );
  const smg = byClass("auto")[0];
  const auto = run(smg, hold, 0.5, false).dry;
  ok(
    auto[0] === "dryPull" && auto.length > 1 && auto.slice(1).every((d) => d === "dryHeld"),
    `empty ${smg.id} held: a fresh pull, then held dry clicks`,
  );
}

// ---- the bot (no buffer, actors/player.ts): it taps on its own clock at the gun's interval (core/bot.ts nextShot).
// A tap the gun can take fires at once; a tap a step early is dropped, as before the semi rule, so bot runs replay
{
  const st: TriggerState = { fireCd: 0, burstLeft: 0, pullAt: -Infinity };
  const tap = (n: number) => triggerStep(kingpin, st, true, true, true, true, STEP, (n + 1) * STEP, 0);
  st.fireCd -= STEP;
  ok(tap(0) === "shot", "a bot tap on a ready gun fires");
  let n = 1;
  let early: string;
  for (; ; n++) {
    st.fireCd -= STEP;
    if (st.fireCd - STEP <= 1e-6) {
      // the next step the gun is ready: this one is a step early
      early = tap(n);
      break;
    }
    triggerStep(kingpin, st, false, false, true, true, STEP, (n + 1) * STEP, 0);
  }
  st.fireCd -= STEP;
  const after = triggerStep(kingpin, st, false, false, true, true, STEP, (n + 2) * STEP, 0);
  ok(early === "none" && after === "none", `a bot tap a step early is dropped (${early}, then ${after})`);
}

// ---- no stale press: a press recorded in an earlier raid (larger clock) never fires in the next one
{
  const st: TriggerState = { fireCd: 0, burstLeft: 0, pullAt: 500 };
  ok(triggerStep(kingpin, st, false, false, true, true, STEP, STEP) === "none", "a press from a later clock is stale");
}

console.log(`${failed ? "FAIL" : "PASS"} trigger: ${passed} passed, ${failed} failed`);
if (failed) throw new Error(`${failed} trigger checks failed`);
