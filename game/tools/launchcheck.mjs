// The Banana Express sends the hero without passing through its own pod (Moo, 2026-11-28: "he should be
// disintegrated like the new tech... not just phase thru the pipes like its nothing"). Launches from in front of the
// door and from both sides, samples every frame (src/game/dev/placement.ts podSample) and fails if the hero's body
// ever goes into the pod's meshes while he is drawn, if he ever leaves the pad's height, or if a mote leaves the
// glass or rises past the tube's mouth. Then he must arrive in the raid whole (the materialize finished).
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/launchcheck.mjs
// Uses its own browser and save only (never 5318). Exit 1 on any failure.
import { launch, BASE } from "./raidpage.mjs";
import { FULL_VAULT, openOnSave, vaultReady } from "./vaultfixture.mjs";
import { createChecks, finishSuite, runTask, pass } from "./test-helpers.mjs";

if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
/** the pod (home/pod-send.ts): glass radius 1.0, the tube's mouth at 3.3, the pad's top at 0.4 */
const GLASS_R = 1.0,
  MOUTH_Y = 3.3,
  PAD_Y = 0.4;
const STARTS = [
  ["in front of the door", 0, -8.2],
  ["beside it, by the departures board", 2.6, -9.6],
  ["beside it, by the blueprint desk", -2.4, -10.5],
];
const b = await launch(),
  checks = createChecks(),
  errs = [];
for (const [name, x, z] of STARTS) {
  const { p, errs: e } = await openOnSave(b, BASE, FULL_VAULT, { w: 1280, h: 720 });
  await vaultReady(p);
  await p.waitForTimeout(1200);
  await p.evaluate(([x, z]) => window.__g.home.pos.set(x, 0, z), [x, z]);
  await p.waitForTimeout(600);
  await p.evaluate(async () => {
    const m = await window.__g.placement();
    window.__ls = [];
    const tick = () => {
      if (window.__G.scene !== "bunker") return;
      const s = m.podSample();
      if (s) window.__ls.push(s);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    window.__g.home.act("launch:beach");
  });
  await p.waitForFunction(() => window.__G.scene === "raid", null, { timeout: 60000 }); // a busy machine builds slowly
  const samples = (await p.evaluate(() => window.__ls)).filter((s) => s.launching);
  const r = await runTask(() => {
    // the send is 2-3 s: even a machine under gate load draws 20 frames of it
    if (samples.length < 20) return `only ${samples.length} frames of the send were sampled`;
    const drawn = samples.filter((s) => s.shown),
      clip = drawn.reduce((w, s) => (s.clip > w.clip ? s : w), { clip: -Infinity }),
      lift = Math.max(...samples.map((s) => s.lift)),
      mr = Math.max(...samples.map((s) => s.motesR)),
      my = Math.max(...samples.map((s) => s.motesY)),
      bad = [];
    if (clip.clip > 0) bad.push(`the hero went ${clip.clip} u into ${clip.into}`);
    if (lift > PAD_Y + 0.01) bad.push(`the hero rose to ${lift} u, off the pad`);
    if (mr > GLASS_R - 0.1) bad.push(`a mote reached ${mr} u from the axis (glass ${GLASS_R})`);
    if (my > MOUTH_Y + 0.05) bad.push(`a mote rose to ${my} u, past the tube's mouth`);
    if (samples.at(-1).shown) bad.push("the hero was still drawn when the curtain fell");
    return bad.length
      ? bad.join("; ")
      : pass(`${samples.length} frames, clear by ${-clip.clip} u, motes ${mr} out and ${my} up`);
  });
  checks.log(r.ok, `send from ${name}`, r.note);
  // the arrival plays as the curtain lifts: wait for it to finish (a loaded machine is slow), then read it. The module
  // is loaded first, so the poll is synchronous (a promise would count as done at once)
  await p.evaluate(async () => (window.__pm = await window.__g.placement()));
  await p.waitForFunction(() => window.__pm.heroWhole().dis === 0, null, { timeout: 20000 }).catch(() => {});
  const whole = await p.evaluate(() => window.__g.placement().then((m) => m.heroWhole()));
  checks.log(whole.shown && whole.dis === 0, `arrives whole after a send from ${name}`, JSON.stringify(whole));
  errs.push(...e);
  await p.close();
}
await finishSuite("launchcheck", checks, errs, b);
