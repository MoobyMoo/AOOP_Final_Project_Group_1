// Foreman Knucklebark fight fixtures (G1.5 boss pass; research/duckov-re/BOSS_FINDINGS.md "Tuning targets").
// Live production build, the real AI/combat/player code, the boss yard with everything else removed (like
// tools/bossrun.mjs). Two scripted players drive the real input path (core/botdrive.ts setBot):
//   skilled  — reacts to telegraphs after a 0.25 s human reaction lag: walks or dashes out of the area, sidesteps
//              a locked charge lane with a prop behind it (bait), punishes stuns (briefcase when close, else the gun),
//              clears the escorts first, heals in safe windows, dashes through molasses
//   facetank — stands its ground (walks in only past 9 u or without line of sight), sprays centre mass, never
//              dodges, heals under 35%
// Both get the same prepared kit: 125 HP (one heart upgrade), the guard helmet and plate (mid-tier armour),
// 3 smoothies and a mid-tier gun (Cash Flow, 330 rounds). The players themselves: tools/bossctl.browser.js.
// The lazy players (strafer, kiter: tools/bossctl.browser.js) are the answers the moveset has to beat.
// `callouts` stands an idle hero in front of him until they are bonked and fails if one of his callouts ever shares
// the screen with a UI banner, or starts after the bonk (Moo's playtest, 2026-11-28: "AUDIT!" over the Bonked banner).
// Every row carries `still`: the longest the player stood on one spot (s). A skilled row over STILL_MAX fails the
// run: a thrown crate or a molasses puddle must never pin a player (FOREMAN_V2.md, the lead's trap check).
//   node tools/bossfight.mjs smoke|skilled|facetank|strafer|kiter|matrix|callouts [runs] [gun]
//   BASE must be a free systems port 5352-5359
//   (never 5318 or 5340). Writes BOSS_OUT (default /tmp/bv-bossfight). TEXTLOG=1 records every bark, toast and banner
//   the fight puts on screen (row.text: [raid s, kind, text]). CAST=1 records each fight at real speed through
//   tools/screencast.mjs (the system ffmpeg) to BOSS_OUT/<kind>-<seed>.webm.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { CONTROLLER_PATH, setup } from "./bosskit.mjs";
import { startCast } from "./screencast.mjs";

const base = process.env.BASE ?? "http://127.0.0.1:5355";
const port = Number(new URL(base).port);
// (npm run check serves the build from disk at bv.localhost through tools/routed.mjs: no port at all)
const routed = !!process.env.DIST && base === "http://bv.localhost";
assert.ok(routed || (port >= 5352 && port <= 5359), "boss fixtures use a systems port 5352-5359");
const out = process.env.BOSS_OUT ?? "/tmp/bv-bossfight";
const [mode = "smoke", runsArg = "10", gunArg = "cash_flow"] = process.argv.slice(2);
/** a skilled player standing on one spot longer than this (s) is pinned: the run fails */
const STILL_MAX = 8;
/** PITCH=45 sets the camera (he only starts a wind-up on screen, so the camera is part of the fight) */
const PITCH = process.env.PITCH ? `&pitch=${process.env.PITCH}` : "";
await mkdir(out, { recursive: true });

async function runOne(browser, { kind, seed, gun, video }) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    ...(video ? { recordVideo: { dir: `${out}/video-${kind}-${seed}`, size: { width: 1280, height: 720 } } } : {}),
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  const cast = process.env.CAST === "1";
  const ts = video || cast ? 1 : 4;
  await page.goto(
    `${base}/game.html?fresh=1&raid=1&bot=1&dev&ts=${ts}&post=${video || cast ? 1 : 0}&dpr=1&fixdpr=1&seed=${seed}&notutorial${PITCH}`,
  );
  await setup(page, { gun, kind });
  if (process.env.LAG) await page.evaluate((lag) => (window.__bossLag = lag), Number(process.env.LAG));
  await page.addScriptTag({ path: CONTROLLER_PATH });
  const caster = cast ? await startCast(context, page) : null;
  await page.evaluate((kind) => {
    const g = window.__g;
    if (kind !== "idle" && kind !== "callouts") {
      const ctl = window.__makeBossCtl(kind);
      window.__ctl = ctl;
      g.setBot({
        events: [],
        tick: (v, dt) => {
          const i = ctl.tick(v, dt);
          if (window.__swap) {
            i.swap = 2;
            window.__swap = false;
          }
          return i;
        },
      });
    } else g.setBot({ events: [], tick: () => ({ move: [0, 0] }) });
  }, kind);
  const limit = kind === "idle" ? 30 : kind === "callouts" ? 90 : 240;
  if (process.env.TEXTLOG === "1") await page.evaluate(logText);
  await page.evaluate(watchCallouts);
  if (process.env.TIMELINE === "1") await page.evaluate(logTimeline);
  await page.evaluate(() => {
    window.__trace = [];
    setInterval(() => {
      const { G } = window.__g,
        b = window.__g.boss();
      if (b) {
        window.__trace.push([
          +G.raidT.toFixed(1),
          b.state,
          b.phase,
          Math.round(b.hp),
          +Math.hypot(b.x - G.pp.x, b.z - G.pp.z).toFixed(1),
          Math.round(G.hp),
          +b.x.toFixed(1),
          +b.z.toFixed(1),
          +G.pp.x.toFixed(1),
          +G.pp.z.toFixed(1),
          window.__g.los(b.x, b.z, G.pp.x, G.pp.z) ? "los" : "blind",
        ]);
        if (window.__trace.length > 40) window.__trace.shift();
        // standing on one spot: under half a unit from where this spell began
        const s = (window.__still ??= { x: G.pp.x, z: G.pp.z, since: G.raidT, worst: 0 });
        if (Math.hypot(G.pp.x - s.x, G.pp.z - s.z) > 0.5 || !G.alive)
          Object.assign(s, { x: G.pp.x, z: G.pp.z, since: G.raidT });
        s.worst = Math.max(s.worst, G.raidT - s.since);
      }
    }, 1000);
  });
  await page.waitForFunction(
    (limit) => {
      const { G } = window.__g,
        b = window.__g.boss();
      // (the bonk's banner comes up a moment after the bonk: the callouts check watches a few seconds more)
      if (!G.alive) window.__bonkedAt ??= performance.now();
      const bonked = !!window.__bonkedAt && performance.now() - window.__bonkedAt > 4000;
      return (
        bonked || !b || (b.state === "down" && G.raidT - b.koAt > 2) || G.raidT - window.__bossFixture.start > limit
      );
    },
    limit,
    { timeout: (limit * 1000) / (video || cast ? 1 : 3) + 60000, polling: 250 },
  );
  const row = await page.evaluate(() => {
    const { G } = window.__g,
      b = window.__g.boss(),
      f = window.__bossFixture;
    return {
      won: b?.state === "down",
      bonked: !!window.__bonkedAt,
      fightT: +(b?.fightT ?? 0).toFixed(1),
      raidT: +(G.raidT - f.start).toFixed(1),
      hp: Math.round(G.hp),
      maxHp: G.maxHp,
      bossHp: b ? Math.max(0, Math.round(b.hp)) : null,
      phase: b?.phase,
      phaseAt: b?.stats.phaseAt.map((t) => +t.toFixed(1)),
      attacks: b?.stats.attacks,
      stuns: b?.stats.stuns,
      // the most one stun cost him, as a share of his max HP, and charges that braked short of clutter
      stunMax: b ? +(b.stats.stunMax / b.max).toFixed(3) : null,
      brakes: b?.stats.brakes,
      dealt: Object.fromEntries(Object.entries(b?.stats.dealt ?? {}).map(([k, v]) => [k, Math.round(v)])),
      shots: G.log.shots,
      hurt: Math.round(G.log.hurt),
      pack: G.pack.length,
      ctl: window.__ctl?.stats ?? null,
      deathCause: G.factionLog.deathCause,
      damageBy: G.factionLog.damage,
      hired: b?.hired?.length ?? 0,
      props: b?.props?.map((p) => p.kind),
      trace: b?.state === "down" ? undefined : window.__trace.slice(-12),
      text: window.__text,
      still: +(window.__still?.worst ?? 0).toFixed(1),
      callouts: window.__callouts,
      timeline: window.__timeline,
    };
  });
  if (kind === "idle") await page.screenshot({ path: `${out}/smoke-${seed}.jpg`, quality: 85 });
  if (caster) await caster.stop(`${out}/${kind}-${seed}.webm`);
  await context.close();
  return { kind, seed, gun, ...row, errors };
}

/** in the page: his callouts against the UI banners. overlap = samples with a bark bubble and a banner both up;
 *  afterBonk = barks that started once the player was down */
function watchCallouts() {
  const c = (window.__callouts = { barks: 0, overlap: 0, afterBonk: 0 });
  let was = false;
  setInterval(() => {
    const bark = !!document.querySelector(".h3-bark.on");
    const banner = !!document.querySelector(".h3-banner.on");
    if (bark && banner) c.overlap++;
    if (bark && !was) {
      c.barks++;
      if (!window.__g.G.alive) c.afterBonk++;
    }
    was = bark;
  }, 30);
}
/** in the page: each new bark, toast or banner text, with the raid time it appeared */
function logText() {
  window.__text = [];
  const seen = { bark: "", toast: "", banner: "" };
  setInterval(() => {
    const t = +(window.__g.G.raidT - window.__bossFixture.start).toFixed(1);
    for (const [kind, sel] of [
      ["bark", ".h3-bark.on"],
      ["toast", ".h3-toast.on"],
      ["banner", ".h3-banner.on"],
    ]) {
      const text = document.querySelector(sel)?.textContent?.trim() ?? "";
      if (text && text !== seen[kind]) window.__text.push([t, kind, text]);
      seen[kind] = text;
    }
  }, 100);
}

/** in the page: every change of his state or attack, and every hit you take, with the fight second it happened
 *  (row.timeline: [s, state, attack, distance, your HP, his HP]). TIMELINE=1 */
function logTimeline() {
  window.__timeline = [];
  let last = "";
  let lastHp = window.__g.G.hp;
  const { G } = window.__g;
  const note = (b, what) =>
    window.__timeline.push([
      +(G.raidT - window.__bossFixture.start).toFixed(2),
      what,
      b.state === "windup" || b.state === "active" ? b.attack : "",
      +Math.hypot(b.x - G.pp.x, b.z - G.pp.z).toFixed(1),
      Math.round(G.hp),
      Math.round(b.hp),
    ]);
  setInterval(() => {
    const b = window.__g.boss();
    if (!b) return;
    const key = b.state + (b.state === "windup" || b.state === "active" ? b.attack : "");
    if (key !== last) note(b, b.state);
    last = key;
    if (G.hp < lastHp - 0.5) note(b, "HIT -" + Math.round(lastHp - G.hp));
    lastHp = G.hp;
  }, 16);
}

const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const rows = [];
try {
  const kinds = mode === "matrix" ? ["skilled", "facetank"] : [mode === "smoke" ? "idle" : mode];
  const runs = mode === "smoke" ? 1 : Number(runsArg);
  for (const kind of kinds)
    for (let seed = Number(process.env.SEED_FROM ?? 1); seed < Number(process.env.SEED_FROM ?? 1) + runs; seed++) {
      const row = await runOne(browser, { kind, seed, gun: gunArg, video: process.env.VIDEO === "1" });
      rows.push(row);
      console.log(JSON.stringify(row));
      await writeFile(`${out}/rows.partial.json`, JSON.stringify(rows, null, 2));
    }
} finally {
  await browser.close();
}
const summary = {};
for (const kind of new Set(rows.map((r) => r.kind))) {
  const r = rows.filter((x) => x.kind === kind),
    wins = r.filter((x) => x.won),
    times = wins.map((x) => x.fightT).sort((a, b) => a - b);
  summary[kind] = {
    runs: r.length,
    wins: wins.length,
    winRate: +(wins.length / r.length).toFixed(2),
    bonked: r.filter((x) => x.bonked).length,
    fightT: times.length ? { min: times[0], median: times[Math.floor(times.length / 2)], max: times.at(-1) } : null,
    stunsPerWin: wins.length
      ? +(wins.reduce((s, x) => s + x.stuns.charge + x.stuns.stagger, 0) / wins.length).toFixed(1)
      : null,
    still: Math.max(...r.map((x) => x.still)),
    callouts: {
      barks: r.reduce((n, x) => n + x.callouts.barks, 0),
      overBanner: r.reduce((n, x) => n + x.callouts.overlap, 0),
      afterBonk: r.reduce((n, x) => n + x.callouts.afterBonk, 0),
    },
    errors: r.flatMap((x) => x.errors),
  };
}
const failed = [];
for (const [kind, sum] of Object.entries(summary)) {
  if (sum.errors.length) failed.push(`${kind}: page errors`);
  if (sum.callouts.overBanner || sum.callouts.afterBonk)
    failed.push(`${kind}: a callout over a banner or after the bonk`);
  if (kind === "skilled" && sum.still > STILL_MAX) failed.push(`skilled stood still ${sum.still} s (pinned?)`);
  if (kind === "callouts" && !sum.callouts.barks) failed.push("callouts: he never spoke, so nothing was checked");
}
console.log(JSON.stringify(summary, null, 2));
await writeFile(`${out}/${mode}-${gunArg}.json`, JSON.stringify({ base, mode, gun: gunArg, summary, rows }, null, 2));
if (failed.length) {
  console.log(`FAIL: ${failed.join("; ")}`);
  process.exit(1);
}
