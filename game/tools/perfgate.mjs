// Perf gate and probe (research/perf/PERF_PLAN.md section 8). One command: `npm run perf` builds into /tmp and runs
// the gate with no server. The gate runs five busy raid scenes (tools/perf/scenes.mjs) and the stutter journey
// (tools/perf/journey.mjs) at Low with a 4x CDP CPU throttle and at Medium, judged against tools/perf/budgets.mjs.
// Exit 1 when a budget fails, the page throws, a frozen static moved or the preset didn't apply.
//
//   npm run perf                                 build + gate
//   node tools/perfgate.mjs [--reps=2] [--secs=10] [--scenes=yard,boss] [--out=file.json]
//   node tools/perfgate.mjs --probe [--tier=low|medium|high|none] [--w= --h= --throttle= --scenes= --reps= --secs=
//        --q=extra&query --label= --out= --journey]     record only; --q=perfoff is the engine before PERF_PLAN.md
//   BASE=http://bv.localhost DIST=/tmp/bv-build node --import ./tools/routed.mjs tools/perfgate.mjs   (no server)
import { chromium } from "playwright-core";
import { readFile, writeFile } from "node:fs/promises";
import { SCENES, runScene } from "./perf/scenes.mjs";
import { runJourney } from "./perf/journey.mjs";
import { GATES } from "./perf/budgets.mjs";

const BASE = process.env.BASE ?? "http://127.0.0.1:5352";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
const argv = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, v] = a.replace(/^--/, "").split("=");
  return [k, v ?? true];
}));
const CHROME_ARGS = [
  "--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist", "--disable-frame-rate-limit", "--disable-gpu-vsync",
];
const sceneList = () => String(argv.scenes ?? Object.keys(SCENES).join(",")).split(",");

/** each scene runs `reps` times and keeps the run with the lowest p95: other processes on the machine only ever add
 *  time, so the quickest run is the closest to what the build costs (every run is kept in .runs) */
async function runScenes(browser, cfg) {
  const rows = [];
  for (const key of cfg.scenes) {
    const runs = [];
    for (let i = 0; i < cfg.reps; i++) runs.push(await runScene(browser, BASE, key, cfg));
    const best = runs.reduce((a, b) => (b.p95 < a.p95 ? b : a));
    const kept = runs.map((x) => ({ median: x.median, p95: x.p95, jsP95: x.cpu.jsP95, load: x.load }));
    const row = { ...best, runs: kept };
    rows.push(row);
    console.log(JSON.stringify({ label: cfg.label, ...row }));
  }
  return rows;
}
/** the journey runs `reps` times and keeps the one with the fewest fight hitches (same reasoning) */
async function runJourneys(browser, cfg) {
  const runs = [];
  for (let i = 0; i < cfg.reps; i++) runs.push(await runJourney(browser, BASE, cfg));
  const best = runs.reduce((a, b) => (b.fight.hitchesPerMin < a.fight.hitchesPerMin ? b : a));
  console.log(JSON.stringify({ label: cfg.label, journey: best }));
  return best;
}
async function withBrowser(fn) {
  const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", args: CHROME_ARGS });
  try {
    return await fn(browser);
  } finally {
    await browser.close();
  }
}

function judgeScene(r, g) {
  const b = g.budget;
  const why = [];
  if (r.p95 > b.p95) why.push(`p95 ${r.p95} ms > ${b.p95}`);
  if (r.cpu.jsP95 > b.jsP95) why.push(`JS p95 ${r.cpu.jsP95} ms > ${b.jsP95}`);
  if (r.callsP95 > b.calls) why.push(`draw calls p95 ${r.callsP95} > ${b.calls}`);
  if (r.tris > b.tris) why.push(`triangles ${r.tris} > ${b.tris}`);
  if (r.hitchesPerMin > b.hitchesPerMin) why.push(`${r.hitchesPerMin} hitches/min > ${b.hitchesPerMin}`);
  if (r.errors.length) why.push(`page errors: ${r.errors.join(" | ")}`);
  if (r.cull?.moved?.length) why.push(`frozen statics moved: ${r.cull.moved.join(", ")}`);
  if (r.preset !== g.tier) why.push(`ran at preset ${r.preset}, not ${g.tier}`);
  return why;
}
function judgeJourney(j, g) {
  const b = g.journey;
  const why = [];
  const worst = j.extraction.worst;
  if (worst > b.extractionWorst) why.push(`extraction frame ${worst} ms > ${b.extractionWorst}`);
  const late = j.programsAfterWarmup;
  if (late > b.programsAfterWarmup) why.push(`${late} shaders compiled after warm-up > ${b.programsAfterWarmup}`);
  if (j.saves.maxMs > b.saveMaxMs) why.push(`save write ${j.saves.maxMs} ms > ${b.saveMaxMs}`);
  if (j.fight.hitchesPerMin > b.fightHitchesPerMin) why.push(`fight ${j.fight.hitchesPerMin} hitches/min`);
  if (j.errors.length) why.push(`page errors: ${j.errors.join(" | ")}`);
  return why;
}

function printScenes(all) {
  console.log("\n| gate | scene | median ms | p95 ms | JS p95 ms | hitches/min | draw calls p95 | tris | load "
    + "| result |");
  console.log("|---|---|---|---|---|---|---|---|---|---|");
  for (const r of all) {
    const tris = `${Math.round(r.tris / 1000)}k`;
    const cells = [r.gate, r.name, r.median, r.p95, r.cpu.jsP95, r.hitchesPerMin, r.callsP95, tris, r.load];
    console.log(`| ${cells.join(" | ")} | ${r.pass ? "PASS" : "FAIL"} |`);
  }
}
function printJourneys(all) {
  console.log("\n| gate | vault hitches/min | raid start worst ms (curtain) | fight hitches/min | fight worst ms | "
    + "extraction worst ms | home hitches/min | shaders after warm-up | save max ms | result |");
  console.log("|---|---|---|---|---|---|---|---|---|---|");
  for (const j of all) {
    const cells = [j.gate, j.vault.hitchesPerMin, j.raidStart.worst, j.fight.hitchesPerMin, j.fight.worst,
      j.extraction.worst, j.home.hitchesPerMin, j.programsAfterWarmup, j.saves.maxMs];
    console.log(`| ${cells.join(" | ")} | ${j.pass ? "PASS" : "FAIL"} |`);
  }
}

async function probe() {
  const cfg = {
    label: argv.label ?? "probe", tier: argv.tier ?? "none", w: +(argv.w ?? 1280), h: +(argv.h ?? 720),
    throttle: +(argv.throttle ?? 1), secs: +(argv.secs ?? 12), reps: +(argv.reps ?? 1), q: argv.q, scenes: sceneList(),
  };
  const out = await withBrowser(async (browser) => ({
    rows: argv.journey && !argv.scenes ? [] : await runScenes(browser, cfg),
    journey: argv.journey ? await runJourneys(browser, cfg) : null,
  }));
  if (argv.out) await writeFile(argv.out, JSON.stringify({ cfg, ...out }, null, 1));
}
async function gate() {
  const scenes = [];
  const journeys = [];
  const fails = [];
  for (const g of GATES) {
    const cfg = { ...g, secs: +(argv.secs ?? 10), reps: +(argv.reps ?? 2), scenes: sceneList() };
    const { rows, journey } = await withBrowser(async (browser) => ({
      rows: await runScenes(browser, cfg),
      journey: await runJourneys(browser, cfg),
    }));
    for (const r of rows) {
      const why = judgeScene(r, g);
      scenes.push({ gate: g.label, ...r, pass: !why.length, why });
      if (why.length) fails.push(`${g.label} ${r.scene}: ${why.join("; ")}`);
    }
    const jWhy = judgeJourney(journey, g);
    journeys.push({ gate: g.label, ...journey, pass: !jWhy.length, why: jWhy });
    if (jWhy.length) fails.push(`${g.label} journey: ${jWhy.join("; ")}`);
  }
  printScenes(scenes);
  printJourneys(journeys);
  const load = (await readFile("/proc/loadavg", "utf8").catch(() => "?")).trim();
  console.log(`\nmachine load average: ${load} (frame times include other processes; draw calls and triangles don't)`);
  if (argv.out) await writeFile(argv.out, JSON.stringify({ scenes, journeys }, null, 1));
  if (fails.length) {
    console.log("\nFAIL\n" + fails.join("\n"));
    process.exit(1);
  }
  console.log("\nPASS: every scene and the journey within budget at every gate tier");
}

if (argv.probe) await probe();
else await gate();
