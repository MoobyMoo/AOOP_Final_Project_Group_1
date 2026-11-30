// The trigger with a real mouse on the built game (playtester 2026-11-20: "pistols should be semi auto not full auto
// fire"; the rule is combat/trigger.ts, its step-exact test npm run test:trigger). One peaceful raid:
//   hold     the Kingpin (semi) held 1 s fires one round
//   clicks   8 clicks 0.25 s apart: every click fires
//   mash     clicks every ~50 ms for 1.5 s: the rate stays at the Kingpin's interval, no gap shorter than it
//   auto     an auto SMG held 1 s fires at its full rate
//   burst    the burst rifle held 1.5 s fires one burst
//   reload   an empty Kingpin with rounds in the pack: one click starts the reload
//   DIST=/tmp/bv-build BASE=http://bv.invalid node --import ./tools/routed.mjs tools/triggertest.mjs
// Exit 1 on a failed check or a page error.
import { chromium } from "playwright-core";
const BASE = process.env.BASE ?? "http://127.0.0.1:5356";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
const STEP = 1 / 60;
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const p = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(String(e)));
await p.goto(`${BASE}/game.html?fresh=1&raid=1&dev&peace=1`);
await p.waitForFunction(() => window.__g?.G?.scene === "raid", null, { timeout: 90000 });
await p.waitForTimeout(1500);
await p.mouse.move(900, 250);
// every round's sim time, from the shot counter, sampled each sim step through the input read
await p.evaluate(() => {
  const G = window.__g.G,
    inp = G.input,
    read = inp.read.bind(inp);
  window.__shots = [];
  let seen = G.log.shots;
  inp.read = (dt) => {
    for (; seen < G.log.shots; seen++) window.__shots.push(G.raidT);
    return read(dt);
  };
});
let failed = 0;
const check = (ok, what) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}`);
  if (!ok) failed++;
};
/** arm a gun with a full mag and plenty of rounds; let the draw and any reload finish */
async function arm(id) {
  await p.evaluate((id) => {
    const ui = window.__ui,
      d = window.__arsenal.defs()[id];
    if (id === "kingpin45") window.__arsenal.switchTo(0);
    else {
      ui.gun2(id);
      window.__arsenal.switchTo(1);
    }
    ui.rounds(d.caliber, 400);
  }, id);
  // a full mag through a real reload (setting the mag directly trips the ammunition ledger)
  await p.waitForFunction(() => window.__g.G.drawT > 0.3, null, { timeout: 20000 });
  if (await p.evaluate(() => window.__g.G.mag < window.__g.G.magSize)) await p.keyboard.press("r");
  const ready = () => window.__g.G.drawT > 0.3 && window.__g.G.reloadT < 0 && window.__g.G.mag === window.__g.G.magSize;
  await p.waitForFunction(ready, null, { timeout: 20000 }).catch(async (e) => {
    const G = await p.evaluate(() => {
      const G = window.__g.G;
      return { drawT: G.drawT, reloadT: G.reloadT, mag: G.mag, size: G.magSize };
    });
    throw new Error(`arm ${id}: not ready ${JSON.stringify(G)}`, { cause: e });
  });
  return p.evaluate((id) => window.__arsenal.defs()[id], id);
}
/** run an action, return the shot times and the sim time it spanned */
async function shots(action) {
  await p.waitForTimeout(400); // the previous round's interval is long over
  const t0 = await p.evaluate(() => {
    window.__shots = [];
    return window.__g.G.raidT;
  });
  await action();
  await p.waitForTimeout(150);
  const [list, t1] = await p.evaluate(() => [window.__shots.slice(), window.__g.G.raidT]);
  return { list, span: t1 - t0 };
}
const click = async (down = 30) => {
  await p.mouse.down();
  await p.waitForTimeout(down);
  await p.mouse.up();
};
const minGap = (list) => list.slice(1).reduce((m, t, k) => Math.min(m, t - list[k]), Infinity);

const kp = await arm("kingpin45");
{
  const { list } = await shots(async () => {
    await p.mouse.down();
    await p.waitForTimeout(1000);
    await p.mouse.up();
  });
  check(list.length === 1, `hold: the Kingpin held 1 s fired ${list.length} round(s), want 1`);
}
{
  await arm("kingpin45");
  const { list } = await shots(async () => {
    for (let k = 0; k < 8; k++) {
      await click();
      await p.waitForTimeout(220);
    }
  });
  check(list.length === 8, `clicks: 8 clicks 0.25 s apart fired ${list.length}, want 8`);
}
{
  await arm("kingpin45");
  const { list } = await shots(async () => {
    const t0 = Date.now();
    while (Date.now() - t0 < 1500) {
      await click(20);
      await p.waitForTimeout(30);
    }
  });
  // the fire timer carries its remainder (combat/trigger.ts), so one gap may be a step short; the mean holds the rate
  const span = list[list.length - 1] - list[0],
    gap = minGap(list),
    rate = (list.length - 1) / span;
  check(list.length >= 5, `mash: ${list.length} rounds over ${span.toFixed(2)} s`);
  check(gap >= kp.interval - STEP - 1e-6, `mash: shortest gap ${gap.toFixed(3)} s, the interval is ${kp.interval} s`);
  check(
    rate <= 1.02 / kp.interval && rate >= 0.8 / kp.interval,
    `mash: ${rate.toFixed(2)} rounds/s, capped at and near the ${(1 / kp.interval).toFixed(2)} /s interval`,
  );
}
{
  const smg = await arm("insider_trader");
  const { list } = await shots(async () => {
    await p.mouse.down();
    await p.waitForTimeout(1000);
    await p.mouse.up();
  });
  const span = list[list.length - 1] - list[0],
    rate = (list.length - 1) / span;
  check(
    smg.fire === "auto" && Math.abs(rate * smg.interval - 1) < 0.1,
    `auto: the ${smg.name} held fired ${list.length} at ${rate.toFixed(1)} /s, rated ${(1 / smg.interval).toFixed(1)}`,
  );
}
{
  const br = await arm("board_meeting");
  const { list } = await shots(async () => {
    await p.mouse.down();
    await p.waitForTimeout(1500);
    await p.mouse.up();
  });
  check(
    br.fire === "burst" && list.length === br.burst,
    `burst: held 1.5 s fired ${list.length}, want one burst of ${br.burst}`,
  );
}
{
  await arm("kingpin45");
  for (let k = 0; k < 20 && (await p.evaluate(() => window.__g.G.mag > 0)); k++) {
    await click();
    await p.waitForTimeout(250);
  }
  await p.waitForTimeout(300);
  const empty = await p.evaluate(() => window.__g.G.mag === 0 && window.__g.G.reloadT < 0);
  check(empty, "reload: the Kingpin's mag fired dry with clicks, no reload yet");
  await click();
  await p.waitForTimeout(200);
  check(await p.evaluate(() => window.__g.G.reloadT >= 0), "reload: a click on the empty Kingpin starts the reload");
}
check(errs.length === 0, `no page errors${errs.length ? ": " + errs.join(" | ") : ""}`);
await b.close();
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
