/* eslint-disable max-lines -- standalone hunt fixture: its runs, the keyboard driver and the judge in one file */
// The foreman's hunt, end to end in the built game (Moo, 2026-11-28: "the boss shouldnt just chase u forever"). The
// hero starts the fight in his yard, then sprints with the real keys along the walkable route to a far spot (or
// through the cove cave into the grotto, or out into the sea) and waits out of his sight. Pass: he comes after the
// hero, loses them, searches where he last had them ("search"), gives up, walks home and is back on his post, never
// standing still on the way, and with the HP he had when he lost them (he does not heal). The hero is kept topped
// up so the run measures the hunt, not a fight; every other enemy is removed.
//   node tools/bosshunt.mjs [--base http://127.0.0.1:5354] [--out /tmp/bv-hunt] [--runs west,east,grotto,sea]
//                           [--ts 2] [--video] [--frames] [--linger s] (--video: screencast.mjs + system ffmpeg)
// Runs: west, east, grotto, sea, break and duck by default; also walk, yard and rim (below).
// walk: the hero WALKS west, so he keeps up, and then stands out there in plain sight. Pass: he comes out of his yard
// after the hero, and within AWAY_MAX s of leaving it he has given up and turned for home (his patience out there
// runs down in contact too), and he gets there with the HP he left with. How many attacks he lands out there is
// reported, not judged: it used to need four, which his patience now cuts short by design.
// break (Moo, 2026-11-29: "foreman still chase u for ever... which we dont want"): the hero runs to about 27 u
// outside his yard and ducks out of his sight there (the nearest spot he has no line to, again each time he comes
// round). Pass: within GIVE_UP s of the hero first slipping his sight he has given up and turned for home, and he
// gets there with the HP he left with.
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
/** the checks: no headway this many game seconds while he chases or walks home, further than FAR u from the hero, is
 *  a stall; he must be back on his post within `wait` game seconds of the hero's arrival; HOME u counts as home */
const STALL = 5;
const FAR = 7;
const HOME = 3;
const HOME_AT = [1, 48.5];
/** break and duck: from the hero first slipping his sight out there to him turning for home, at most this many game
 *  seconds. His patience 26 u past the yard is about 18 s (BOSS.hunt.lose 7 s plus the search time for that far),
 *  spent at full rate out of sight and at half rate in contact, so 36 s at the very most, plus the move he is in */
const GIVE_UP = 45;
/** walk: from his first step outside the yard to turning for home, at most this many game seconds. In contact his
 *  patience drains at half rate (BOSS.hunt.seenRate): about 36 s at 26 u past the rim, plus the walk out there and
 *  the move he is in */
const AWAY_MAX = 60;
/** hide(): how far the hero looks for a spot out of his sight (u), and how long it keeps at it (game s) */
const HIDE = { reach: 12, limit: 90 };
/** u in a second: under it he is standing (he walks 5 u/s), over it the hero is on the move */
const WINDOW_MOVE = 0.6;
/** each run: the spots the hero runs through (world x, z), the extra thing it does, how long it waits at the end */
const RUNS = {
  "return-gap": { via: [], wait: 30, returning: { hero: [-48.81, 90.04], boss: [-41.06, 92.11] } },
  "return-pocket": { via: [], wait: 30, returning: { hero: [-45.52, 71.5], boss: [-44.01, 70.93] } },
  "return-pocket-west": { via: [], wait: 30, returning: { hero: [-46.47, 70.35], boss: [-44.41, 70.98] } },
  west: {
    via: [
      [-24, 74],
      [-84, 98],
    ],
    wait: 120,
  },
  east: {
    via: [
      [30, 40],
      [70, 62],
    ],
    wait: 120,
  },
  grotto: {
    via: [[-60, 88]],
    portal: true,
    after: [[150, 52]],
    wait: 140,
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
    wait: 120,
  },
  break: {
    via: [
      [-24, 74],
      [-52, 66],
    ],
    hide: true,
    wait: 120,
  },
  // the same with the hero WALKING there, so he arrives on the hero's heels and the hiding starts under his nose
  duck: {
    via: [
      [-24, 74],
      [-52, 66],
    ],
    walk: true,
    hide: true,
    wait: 120,
  },
  walk: {
    via: [
      [-24, 74],
      [-50, 86],
    ],
    walk: true,
    fight: true,
    wait: 150,
  },
  yard: { via: [], wait: 0, stay: true },
  // the yard's rim (25.7 u from his home: still "in his yard" for BOSS.yard = 30), where the 12-gate matrix found him
  // walking in place into a block his body catches on for 650 s (seed 11, raid 3). He is put on that spot once the
  // hero is there
  rim: { via: [[-24.6, 50.5]], bossAt: [-1.9, 56.6], wait: 0, stay: true },
};
const LINGER = Number(arg("linger", 0));
/** the keys held down right now */
const held = new Set();
const pick = arg("runs", "west,east,grotto,sea,break,duck").split(",");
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
  await page.evaluate((returning) => {
    const g = window.__g;
    const G = g.G;
    for (const e of G.enemies) if (e.group !== "plantation-boss") e.rig.root.removeFromParent();
    G.enemies = G.enemies.filter((e) => e.group === "plantation-boss");
    window.FixtureLedger.begin(G);
    g.tp(...(returning?.hero ?? [1, 36]));
    if (returning) {
      const [e, { brain }] = g.bossBrain();
      e.p.set(returning.boss[0], e.p.y, returning.boss[1]);
      Object.assign(brain, { state: "return", spotted: true });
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
        seen: brain?.unseenT === 0,
        hp: Math.round(b.hp),
        attacks: Object.values(b.stats.attacks).reduce((sum, n) => sum + n, 0),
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
  }, run.returning);
  const cast = flag("video") ? await startCast(context, page) : null;
  if (!run.returning)
    await page.waitForFunction(
      () => window.__huntTrace.some((p) => p.hunting && p.state !== "roar" && p.state !== "notice"),
      null,
      { timeout: 120000, polling: 200 },
    );
  const frames = flag("frames") ? { n: 0, dir } : null;
  for (const spot of run.via) await runTo(page, spot, frames, false, !run.walk);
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
  if (run.hide) await hide(page, frames);
  if (run.wait > 0) {
    await page.waitForFunction(
      ([wait, from]) => {
        const { G } = window.__g;
        const p = window.__huntTrace.at(-1);
        return (p?.state === "patrol" && window.__huntTrace.some((q) => q.state === "return")) || G.raidT - from > wait;
      },
      [run.wait, arrived],
      { timeout: (run.wait * 1000) / ts + 120000, polling: 250 },
    );
  }
  if (LINGER > 0 || run.stay) {
    const stay = LINGER || 60;
    const from = await page.evaluate(() => window.__g.G.raidT);
    await page.waitForFunction(([from, s]) => window.__g.G.raidT - from > s, [from, stay], {
      timeout: (stay * 1000) / ts + 120000,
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

/** along the walkable route to a spot with the real keys (Shift held to sprint), re-planning every second */
async function runTo(page, spot, frames, swim = false, sprint = true) {
  const [tx, tz] = swim
    ? spot
    : await page.evaluate(([x, z]) => {
        const g = window.__g;
        for (let r = 0; r <= 6; r += 0.5) {
          for (let i = 0; i < 16; i++) {
            const px = x + Math.sin((i * Math.PI) / 8) * r;
            const pz = z + Math.cos((i * Math.PI) / 8) * r;
            if (g.walkable(px, pz)) return [px, pz];
          }
        }
        return [x, z];
      }, spot);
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
    await steer(page, next.x - s.x, next.z - s.z, sprint && !swim);
    if (frames && tick % 12 === 0) await shot(page, frames);
    await page.waitForTimeout(80);
  }
  throw new Error(`the hero never reached ${spot}`);
}
/** out of his sight: while he has a line to the hero, run to the nearest spot within HIDE.reach u that he has none
 *  to; done once he has given up (or HIDE.limit game seconds pass) */
async function hide(page, frames) {
  const from = await page.evaluate(() => window.__g.G.raidT);
  for (;;) {
    const spot = await page.evaluate(
      ([reach, limit, from]) => {
        const g = window.__g;
        const b = g.boss();
        const me = g.G.pp;
        if (b.state === "return" || b.state === "patrol" || g.G.raidT - from > limit) return "done";
        if (!g.los(b.x, b.z, me.x, me.z)) return null;
        let best = null;
        for (let r = 2; r <= reach; r += 1) {
          for (let i = 0; i < 24; i++) {
            const x = me.x + Math.sin((i * Math.PI) / 12) * r;
            const z = me.z + Math.cos((i * Math.PI) / 12) * r;
            if (!g.walkable(x, z) || g.los(b.x, b.z, x, z)) continue;
            const far = Math.hypot(x - b.x, z - b.z);
            if (!best || far > best.far) best = { x, z, far };
          }
          if (best) return [best.x, best.z];
        }
        return null;
      },
      [HIDE.reach, HIDE.limit, from],
    );
    if (spot === "done") break;
    if (spot) await runTo(page, spot, frames).catch(() => {});
    else {
      await keys(page, new Set());
      if (frames) await shot(page, frames);
      await page.waitForTimeout(250);
    }
  }
  await keys(page, new Set());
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
  for (let i = 0; i < 10; i++) {
    await runTo(page, [-93.6, 91], null);
    await keys(page, new Set());
    await page.keyboard.press("e");
    await page.waitForTimeout(600);
    if (await page.evaluate(() => window.__g.G.pp.x > 120)) return;
  }
  throw new Error("the cave mouth didn't take the hero into the grotto");
}
async function shot(page, frames) {
  await page.screenshot({ path: `${frames.dir}/f${String(frames.n++).padStart(3, "0")}.jpg`, quality: 80 });
}

/** the verdict: he came after the hero, lost them, searched, gave up and is home with the HP he left with, never
 *  standing still while he chased or walked home. A `fight` run (walk) is judged on him coming out and going home in
 *  bounded time */
function judge(name, all, arrived, errors, run) {
  const trace = all.slice(
    Math.max(
      0,
      all.findIndex((p) => p.hunting),
    ),
  ); // from the moment he has seen you
  const fromHome = (p) => Math.hypot(p.x - HOME_AT[0], p.z - HOME_AT[1]);
  let stall = 0;
  let worst = 0;
  for (let i = 1; i < trace.length; i++) {
    const p = trace[i];
    const q = trace[i - 1];
    const far = Math.hypot(p.x - p.hx, p.z - p.hz) > FAR;
    // over the last second (a 100 ms step's jitter from the crowd push reads as motion): he moved under WINDOW_MOVE
    // u = standing
    const w = trace[Math.max(0, i - 10)];
    const moving = Math.hypot(p.x - w.x, p.z - w.z) > WINDOW_MOVE;
    const walking = p.state === "chase" || (p.state === "return" && fromHome(p) > HOME);
    stall = walking && (far || p.state === "return") && !moving ? stall + (p.t - q.t) : 0;
    worst = Math.max(worst, stall);
  }
  const last = trace[trace.length - 1];
  const lostAt = trace.findIndex((p) => p.state === "search");
  // (he may give up straight from the chase when his patience out there runs out, with no search)
  const gaveUp = trace.findIndex((p) => p.state === "return");
  const searched = lostAt >= 0 && gaveUp > lostAt ? trace[gaveUp].t - trace[lostAt].t : 0;
  const home = gaveUp >= 0 && (last.state === "patrol" || last.state === "return") && fromHome(last) < HOME;
  const healed = gaveUp >= 0 ? last.hp - trace[gaveUp].hp : 0;
  const leftYard = trace.some((p) => fromHome(p) > 30);
  const step = (p, i) => (i ? Math.hypot(p.x - trace[i - 1].x, p.z - trace[i - 1].z) : 0);
  const travelled = trace.reduce((sum, p, i) => sum + (step(p, i) < 5 ? step(p, i) : 0), 0); // (not the cave hop)
  const yard = stunRate(trace, true);
  const away = stunRate(trace, false);
  const awayAttacks = attacksAway(trace);
  const hid = trace.find((p) => p.t >= arrived && !p.seen);
  const quit = hid ? trace.find((p) => p.t >= hid.t && p.state === "return") : null;
  const gaveUpIn = hid && quit ? quit.t - hid.t : Infinity;
  const lostAtU = hid ? Math.max(0, fromHome({ x: hid.hx, z: hid.hz }) - 30) : 0;
  // walk: from his first sample outside the yard to turning for home
  const out = trace.find((p) => fromHome(p) > 30);
  const turned = out ? trace.find((p) => p.t >= out.t && p.state === "return") : null;
  const awayFor = out && turned ? turned.t - out.t : Infinity;
  const clean = !errors.length && worst < STALL;
  const done = clean && home && healed <= 0;
  const pass = run.stay
    ? !errors.length
    : run.fight
      ? done && leftYard && awayFor <= AWAY_MAX
      : run.hide
        ? done && gaveUpIn <= GIVE_UP
        : done;
  const summary =
    `boss walked ${travelled.toFixed(0)} u, left the yard ${leftYard}, ` +
    (run.stay
      ? "stayed in his yard, "
      : run.fight
        ? `${awayAttacks} attacks away from his yard, turned for home ${awayFor.toFixed(1)} s after leaving it, ` +
          `${home ? "back on his post" : `NOT home (${last.state})`}, healed ${healed}, `
        : `searched ${searched.toFixed(1)} s, ${home ? "back on his post" : `NOT home (${last.state})`}, healed ${healed}, `) +
    (run.hide
      ? `lost the hero ${lostAtU.toFixed(0)} u outside his yard and gave up ${gaveUpIn.toFixed(1)} s later, `
      : "") +
    `longest stall ${worst.toFixed(1)} s; charge stuns ${yard.stuns} in ` +
    `${yard.min.toFixed(2)} min in the yard, ${away.stuns} in ${away.min.toFixed(2)} min away` +
    (errors.length ? `; page errors: ${errors.slice(0, 3).join(" | ")}` : "");
  const facts = { travelled, worst, searched, home, healed, awayAttacks, awayFor, gaveUpIn, lostAtU, yard, away };
  return { name, pass, summary, ...facts, errors, trace: all };
}
/** how many of his attacks landed while he stood outside his yard */
function attacksAway(trace) {
  let n = 0;
  for (let i = 1; i < trace.length; i++) {
    if (Math.hypot(trace[i].x - HOME_AT[0], trace[i].z - HOME_AT[1]) > 30)
      n += Math.max(0, trace[i].attacks - trace[i - 1].attacks);
  }
  return n;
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
