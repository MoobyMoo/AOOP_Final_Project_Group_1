// The foreman's hunt, end to end in the built game (Moo, 2026-11-20: "bosses should chase u down completely not
// stop!"). The hero starts the fight in his yard, then sprints with the real keys along the walkable route to a far
// spot (or through the cove cave into the grotto, or out into the sea) and waits. Pass: he never goes home, never
// stalls (no headway for STALL s while hunting and far off), and reaches the hero within CATCH u. The hero is kept
// topped up so the run measures the chase, not a fight; every other enemy is removed.
//   node tools/bosshunt.mjs [--base http://127.0.0.1:5354] [--out /tmp/bv-hunt] [--runs west,east,grotto,sea]
//                           [--ts 2] [--video] [--frames] [--linger s]   (--video: tools/screencast.mjs, the system ffmpeg)
// Runs: west, east, grotto and sea by default; also p2, yard and rim (below).
// p2 starts him at 55% HP: the hero leaves as the phase-2 roar starts, so the radio call goes out in the yard and his
// supervising walk away from it (BOSS.hunt.superviseGap behind his Hired Guns) is what's judged. While the hero
// is moving he must never stand still, supervising or not (Fable's hunt review 2026-11-20: "he stopped").
// --linger s: after he catches up the hero stands there s more game seconds (a fight with a standing hero), and
// "yard" is a run that never leaves his yard. Each run reports his charge stuns per minute of fighting in and out of
// the yard (an unprompted stun is a charge into something between him and a hero who never baited it).
// Writes <out>/hunt.json (and <out>/<run>/ frames or video). Never port 5318 or 5340. Exit 1 when a run fails.
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync } from "node:fs";
import { installFixtureLedger } from "./botfixture.mjs";
import { startCast } from "./screencast.mjs";

const A = process.argv.slice(2);
const arg = (k, d) => {
  const i = A.indexOf("--" + k);
  return i < 0 ? d : A[i + 1];
};
const flag = (k) => A.includes("--" + k);
const base = arg("base", process.env.BASE ?? "http://127.0.0.1:5354");
if (["5318", "5340"].includes(new URL(base).port)) throw new Error("ports 5318 and 5340 are not ours");
const out = arg("out", "/tmp/bv-hunt");
const ts = Number(arg("ts", flag("video") ? 1 : 2));
/** the checks: no headway this many game seconds while hunting and further than FAR u is a stall; he must get
 *  within CATCH u of the waiting hero within `wait` game seconds of the hero's arrival */
const STALL = 5;
const FAR = 7;
const CATCH = 8;
/** u in a second: under it he is standing (he walks 5 u/s), over it the hero is on the move */
const WINDOW_MOVE = 0.6;
/** each run: the spots the hero runs through (world x, z), the extra thing it does, how long it waits at the end */
const RUNS = {
  west: {
    via: [
      [-24, 74],
      [-84, 98],
    ],
    wait: 45,
  },
  east: {
    via: [
      [30, 40],
      [70, 62],
    ],
    wait: 45,
  },
  grotto: {
    via: [
      [-60, 88],
      [-92.6, 91.4],
    ],
    portal: true,
    after: [[150, 52]],
    wait: 60,
  },
  sea: {
    via: [
      [-12, 104],
      [-5, 110],
    ],
    swim: [
      [0, 120],
      [22, 121],
    ],
    after: [[20, 106]],
    wait: 45,
  },
  p2: {
    hp: 0.55,
    via: [
      [-24, 74],
      [-84, 98],
    ],
    wait: 45,
  },
  yard: { via: [], wait: 0, stay: true },
  // the yard's rim (25.7 u from his home: still "in his yard" for BOSS.yard = 30), where the 12-gate matrix found him
  // walking in place into a block his body catches on for 650 s (seed 11, raid 3). He is put on that spot once the
  // hero is there
  rim: { via: [[-24.6, 50.5]], bossAt: [-1.9, 56.6], wait: 45, inYard: true },
};
const LINGER = Number(arg("linger", 0));
/** the keys held down right now */
const held = new Set();
const pick = arg("runs", "west,east,grotto,sea").split(",");
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const results = [];
for (const name of pick) results.push(await runOne(name, RUNS[name]));
await browser.close();
writeFileSync(`${out}/hunt.json`, JSON.stringify(results, null, 1));
for (const r of results) {
  const tag = r.pass ? "PASS" : "FAIL";
  console.log(`${tag} ${r.name}: ${r.summary}`);
}
process.exitCode = results.every((r) => r.pass) ? 0 : 1;

async function runOne(name, run) {
  const dir = `${out}/${name}`;
  mkdirSync(dir, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${base}/game.html?fresh=1&raid=1&dev&seed=4242&notutorial&ts=${ts}&dpr=1&fixdpr=1`);
  await page.waitForFunction(
    () => window.__g?.G.scene === "raid" && window.__g.G.enemies.some((e) => e.tag === "plantation-foreman"),
    null,
    { timeout: 120000 },
  );
  // the raid ledger accepts the removed enemies' kit (tools/bosskit.mjs does the same)
  await installFixtureLedger(page);
  await page.evaluate((hp) => {
    const g = window.__g;
    const G = g.G;
    for (const e of G.enemies) if (e.group !== "plantation-boss") e.rig.root.removeFromParent();
    G.enemies = G.enemies.filter((e) => e.group === "plantation-boss");
    window.FixtureLedger.begin(G);
    g.tp(1, 36);
    if (hp) {
      const boss = G.enemies.find((e) => e.tag === "plantation-foreman");
      boss.hp = boss.max * hp;
    }
    setInterval(() => {
      G.hp = G.maxHp;
    }, 100);
    window.__huntTrace = [];
    setInterval(() => {
      const b = g.boss();
      const brain = g.bossBrain()?.[1]?.brain;
      if (!b) return;
      window.__huntTrace.push({
        t: +G.raidT.toFixed(2),
        state: b.state,
        hunting: !!brain?.hunting,
        supervise: brain?.supervise > 0,
        x: +b.x.toFixed(2),
        z: +b.z.toFixed(2),
        hx: +G.pp.x.toFixed(2),
        hz: +G.pp.z.toFixed(2),
        under: G.pp.x > 120,
        stuns: b.stats.stuns.charge,
        fightT: +b.fightT.toFixed(2),
        phase: b.phase,
        hired: b.hired.filter((h) => !h.down).length,
        hiredGap: +Math.min(
          999,
          ...b.hired.filter((h) => !h.down).map((h) => Math.hypot(h.x - G.pp.x, h.z - G.pp.z)),
        ).toFixed(1),
      });
    }, 100);
  }, run.hp ?? 0);
  const cast = flag("video") ? await startCast(context, page) : null;
  // he sees you, roars, comes: wait until the fight is on (his intro roar over)
  if (!run.hp) {
    await page.waitForFunction(
      () => window.__huntTrace.some((p) => p.hunting && p.state !== "roar" && p.state !== "notice"),
      null,
      { timeout: 120000, polling: 200 },
    );
  } else {
    // the hero leaves as his phase-2 roar starts: the radio call goes out in the yard, his Hired Guns walk in behind,
    // and his whole supervising spell is spent following you away from it
    await page.waitForFunction(() => window.__huntTrace.some((p) => p.phase === 2), null, {
      timeout: 120000,
      polling: 200,
    });
  }
  const frames = flag("frames") ? { n: 0, dir } : null;
  for (const spot of run.via) await runTo(page, spot, frames);
  if (run.bossAt) {
    await keys(page, new Set());
    await page.evaluate(([x, z]) => {
      const [e] = window.__g.bossBrain();
      e.p.set(x, e.p.y, z);
      e.path = [];
      e.repath = 0;
    }, run.bossAt);
  }
  if (run.portal) await usePortal(page);
  for (const spot of run.swim ?? []) await runTo(page, spot, frames, true);
  for (const spot of run.after ?? []) await runTo(page, spot, frames);
  await keys(page, new Set());
  const arrived = await page.evaluate(() => window.__g.G.raidT);
  await page.waitForFunction(
    ([catchAt, wait, from]) => {
      const { G } = window.__g;
      const b = window.__g.boss();
      return Math.hypot(b.x - G.pp.x, b.z - G.pp.z) < catchAt || G.raidT - from > wait;
    },
    [CATCH, run.wait, arrived],
    { timeout: (run.wait * 1000) / ts + 120000, polling: 250 },
  );
  if (LINGER > 0 || run.stay) {
    const from = await page.evaluate(() => window.__g.G.raidT);
    await page.waitForFunction(([from, s]) => window.__g.G.raidT - from > s, [from, LINGER || 60], {
      timeout: ((LINGER || 60) * 1000) / ts + 120000,
      polling: 500,
    });
  }
  if (frames) await shot(page, frames);
  const trace = await page.evaluate(() => window.__huntTrace);
  if (cast) {
    await page.waitForTimeout(2500); // a moment of him arriving
    const v = await cast.stop(`${dir}/${name}.webm`);
    console.log(`${name}: ${v.frames} frames over ${v.seconds.toFixed(1)} s -> ${dir}/${name}.webm`);
  }
  await context.close();
  return judge(name, trace, arrived, errors, run);
}

/** sprint along the walkable route to a spot with the real keys (Shift held), re-planning every second */
async function runTo(page, spot, frames, swim = false) {
  const [tx, tz] = spot;
  let route = [];
  let planned = -1;
  for (let tick = 0; tick < 2400; tick++) {
    const s = await page.evaluate(() => ({ x: window.__g.G.pp.x, z: window.__g.G.pp.z, t: window.__g.G.raidT }));
    if (Math.hypot(tx - s.x, tz - s.z) < 1.6) return;
    if (!swim && (s.t - planned > 1 || !route.length)) {
      route = await page.evaluate(([fx, fz, x, z]) => window.__g.path(fx, fz, x, z), [s.x, s.z, tx, tz]);
      planned = s.t;
    }
    while (route.length && Math.hypot(route[0].x - s.x, route[0].z - s.z) < 1) route.shift();
    const next = route[0] ?? { x: tx, z: tz };
    await steer(page, next.x - s.x, next.z - s.z, !swim);
    if (frames && tick % 12 === 0) await shot(page, frames);
    await page.waitForTimeout(80);
  }
  throw new Error(`the hero never reached ${spot}`);
}
/** a world direction to the camera-relative keys (core/botdrive.ts does the same turn for the bot) */
async function steer(page, dx, dz, sprint) {
  const yaw = await page.evaluate(() => window.__g.G.stage.cam.yaw);
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const l = Math.hypot(dx, dz) || 1;
  const mx = (dx * c - dz * s) / l;
  const mz = (dx * s + dz * c) / l;
  const want = new Set();
  if (mx > 0.38) want.add("d");
  if (mx < -0.38) want.add("a");
  if (mz > 0.38) want.add("s");
  if (mz < -0.38) want.add("w");
  if (sprint) want.add("Shift");
  await keys(page, want);
}
async function keys(page, want) {
  for (const k of [...held]) {
    if (want.has(k)) continue;
    await page.keyboard.up(k);
    held.delete(k);
  }
  for (const k of want) {
    if (held.has(k)) continue;
    await page.keyboard.down(k);
    held.add(k);
  }
}
/** at the cove cave's mouth: E takes it, as a player would */
async function usePortal(page) {
  await keys(page, new Set());
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press("e");
    await page.waitForTimeout(600);
    if (await page.evaluate(() => window.__g.G.pp.x > 120)) return;
  }
  throw new Error("the cave mouth didn't take the hero into the grotto");
}
async function shot(page, frames) {
  await page.screenshot({ path: `${frames.dir}/f${String(frames.n++).padStart(3, "0")}.jpg`, quality: 80 });
}

/** the verdict: never home, never stalled while hunting and far off, caught up at the end */
function judge(name, all, arrived, errors, run) {
  const trace = all.slice(
    Math.max(
      0,
      all.findIndex((p) => p.hunting),
    ),
  ); // from the moment he has seen you
  const went = trace.filter((p) => p.state === "return" || p.state === "patrol").length;
  const hunting = trace.every((p) => p.hunting);
  let stall = 0;
  let worst = 0;
  for (let i = 1; i < trace.length; i++) {
    const p = trace[i];
    const q = trace[i - 1];
    const far = Math.hypot(p.x - p.hx, p.z - p.hz) > FAR;
    // over the last second (a 100 ms step's jitter from the crowd push reads as motion): he moved under WINDOW_MOVE
    // u = standing; the hero moved more = leaving, and supervising is no excuse then
    const w = trace[Math.max(0, i - 10)];
    const moving = Math.hypot(p.x - w.x, p.z - w.z) > WINDOW_MOVE;
    const leaving = Math.hypot(p.hx - w.hx, p.hz - w.hz) > WINDOW_MOVE;
    stall = p.state === "chase" && (!p.supervise || leaving) && far && !moving ? stall + (p.t - q.t) : 0;
    worst = Math.max(worst, stall);
  }
  const last = trace[trace.length - 1];
  const gaps = trace.filter((p) => p.t >= arrived).map((p) => Math.hypot(p.x - p.hx, p.z - p.hz));
  const gap = Math.min(...gaps);
  const caught = gap < CATCH + 0.5; // (the in-page wait stops at CATCH; the 100 ms samples lag it)
  const leftYard = trace.some((p) => Math.hypot(p.x - 1, p.z - 48.5) > 30);
  const step = (p, i) => (i ? Math.hypot(p.x - trace[i - 1].x, p.z - trace[i - 1].z) : 0);
  const travelled = trace.reduce((sum, p, i) => sum + (step(p, i) < 5 ? step(p, i) : 0), 0); // (not the cave hop)
  const yard = stunRate(trace, true);
  const away = stunRate(trace, false);
  // (the hero out)
  const p2away = trace.filter((p) => p.supervise && Math.hypot(p.hx - 1, p.hz - 48.5) > 30).length / 10;
  const pass = run.stay
    ? !errors.length
    : !went && hunting && worst < STALL && caught && (leftYard || run.inYard) && !errors.length;
  const tail = last.t - arrived;
  const summary =
    `boss walked ${travelled.toFixed(0)} u, left the yard ${leftYard}, home ${went} samples, ` +
    `longest stall ${worst.toFixed(1)} s, ${caught ? "caught up" : "did not catch up"} ` +
    `(${gap.toFixed(1)} u, ${tail.toFixed(1)} s after the hero stopped); charge stuns ${yard.stuns} in ` +
    `${yard.min.toFixed(2)} min in the yard, ${away.stuns} in ${away.min.toFixed(2)} min away` +
    (run.hp ? `; supervising with the hero out of the yard ${p2away.toFixed(1)} s` : "") +
    (errors.length ? `; page errors: ${errors.slice(0, 3).join(" | ")}` : "");
  return { name, pass, summary, travelled, worst, gap, caught, yard, away, errors, trace: all };
}
/** his charge stuns and fighting minutes, in his yard (the hero's side counts: the fight is where he is) or away */
function stunRate(trace, inYard) {
  let stuns = 0;
  let sec = 0;
  for (let i = 1; i < trace.length; i++) {
    const p = trace[i];
    const q = trace[i - 1];
    if (Math.hypot(p.x - 1, p.z - 48.5) <= 30 !== inYard) continue;
    stuns += Math.max(0, p.stuns - q.stuns);
    sec += Math.max(0, p.fightT - q.fightT);
  }
  return { stuns, min: sec / 60, perMin: sec > 0 ? (stuns * 60) / sec : 0 };
}
