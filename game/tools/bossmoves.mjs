// One capture strip per Foreman move at the gameplay camera (research/look/boss/FOREMAN_V2.md): the production
// build at real speed with post-processing on, his yard with everyone else removed, the hero standing still at the
// move's range so the whole tell, hit and recovery are on screen. Each strip is six frames, left to right, top to
// bottom, at the times listed per move (seconds after the wind-up starts). The move is served by setting his pattern
// step (the brain, the clips and the hits are untouched); the hero's HP is topped up so every move plays to its end.
//   DIST=<build> BASE=http://127.0.0.1:535x node --import ./tools/routed.mjs tools/bossmoves.mjs [outDir] [move,...]
import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";
import { setup } from "./bosskit.mjs";

const base = process.env.BASE ?? "http://127.0.0.1:5355";
assert.ok(Number(new URL(base).port) >= 5352 && Number(new URL(base).port) <= 5359, "systems port 5352-5359");
const out = process.argv[2] ?? "research/look/boss/v2";
const only = process.argv[3]?.split(",");
await mkdir(out, { recursive: true });

/** phase, the pattern step that serves the move, how far off the hero stands (u), and when the six frames are taken */
const MOVES = {
  double: { phase: 1, step: 0, range: 2.4, at: [0.3, 0.58, 0.8, 1.02, 1.2, 1.8] },
  pound: { phase: 1, step: 2, range: 6.5, at: [0.45, 0.95, 1.1, 1.5, 2.0, 2.5] },
  charge: { phase: 1, step: 1, range: 10, at: [0.4, 1.0, 1.3, 1.55, 1.9, 2.6] },
  leap: { phase: 1, step: 3, range: 10, at: [0.35, 0.72, 1.0, 1.3, 1.7, 2.3] },
  crate: { phase: 2, step: 0, range: 9, at: [0.3, 0.7, 1.0, 1.5, 1.85, 2.4] },
  spill: { phase: 2, step: 3, range: 9, at: [0.6, 1.6, 2.4, 3.0, 3.6, 4.3], from: "fetch" },
  platesoff: { phase: 3, range: 8, at: [0.4, 1.2, 1.55, 1.9, 2.8, 4.3], from: "roar" },
  leappound: { phase: 3, step: 0, range: 10, at: [0.3, 0.6, 1.0, 1.5, 1.8, 2.3] },
  triple: { phase: 3, step: 1, range: 2.4, at: [0.3, 0.52, 0.95, 1.5, 1.95, 2.6] },
};

const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const errors = [];
for (const [name, move] of Object.entries(MOVES)) {
  if (only && !only.includes(name)) continue;
  const dir = `/tmp/bv-bossmoves-${name}`;
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(`${name}: ${e}`));
  await page.goto(`${base}/game.html?fresh=1&raid=1&bot=1&dev&ts=1&post=1&dpr=1&fixdpr=1&seed=3&notutorial`);
  await setup(page, { gun: "cash_flow", kind: "idle", alone: true });
  await page.evaluate(() => {
    const g = window.__g;
    g.setBot({ events: [], tick: () => ({ move: [0, 0] }) });
    setInterval(() => (g.G.hp = g.G.maxHp), 100); // the hero stands there so the move plays to its end
  });
  const until = (fn, arg, s = 30) =>
    page.waitForFunction(fn, arg, { timeout: s * 1000, polling: 16 }).catch(async (e) => {
      const b = await page.evaluate(() => JSON.stringify(window.__g.boss()));
      throw new Error(`${name}: ${e.message.split("\n")[0]}; boss ${b}; errors ${errors.slice(0, 3).join(" | ")}`);
    });
  // the intro is over (he attacks the moment it ends, so "chase" itself can pass between two frames)
  await until(() => window.__g.boss()?.fightT > 0 && window.__g.boss().state !== "roar");
  // serve the move: his phase, his pattern step, the hero at the move's range on the yard's open side
  await page.evaluate(
    ({ move }) => {
      const g = window.__g;
      const [e, f] = g.bossBrain();
      const b = f.brain;
      const marks = g.bossConst.phaseAt;
      if (move.phase === 3 && move.step === undefined) e.hp = e.max * marks[1] + 1;
      else {
        b.phase = move.phase;
        e.hp = e.max * (move.phase === 1 ? 0.95 : move.phase === 2 ? marks[0] - 0.05 : marks[1] - 0.05);
        if (move.phase === 3) e.rig.shedPlates?.();
      }
      for (let i = 0; i < 32; i++) {
        const a = (i * Math.PI) / 16 + Math.PI;
        const x = e.p.x + Math.sin(a) * move.range;
        const z = e.p.z + Math.cos(a) * move.range;
        if (!g.walkable(x, z) || !g.los(x, z, e.p.x, e.p.z)) continue;
        g.tp(x, z);
        break;
      }
      b.state = "chase";
      b.chaseT = 0;
      b.busy = false;
      b.lastMove = null;
      if (move.step !== undefined) b.step = move.step;
      else e.hp -= 5; // over the phase mark: the phase change plays
    },
    { move },
  );
  await until((from) => window.__g.boss()?.state === from, move.from ?? "windup");
  const t0 = Date.now();
  for (let i = 0; i < move.at.length; i++) {
    await page.waitForTimeout(Math.max(0, move.at[i] * 1000 - (Date.now() - t0)));
    await page.screenshot({ path: `${dir}/f${i}.jpg`, quality: 88 });
  }
  await context.close();
  // six frames, 3 x 2, each cropped to the middle of the screen where the two of them stand
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-i",
    `${dir}/f%d.jpg`,
    "-vf",
    "crop=960:540:160:90,scale=640:360,tile=3x2:margin=2:padding=2",
    "-frames:v",
    "1",
    "-q:v",
    "3",
    `${out}/${name}.jpg`,
  ]);
  console.log(`${name}: ${out}/${name}.jpg`);
}
await browser.close();
if (errors.length) {
  console.log(errors.join("\n"));
  process.exit(1);
}
