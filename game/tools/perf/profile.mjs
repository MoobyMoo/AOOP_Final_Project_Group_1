// A CPU profile and an allocation-sampling profile of one perf-gate scene (research/perf/PERF_PLAN.md follow-up 10).
// It runs tools/perf/scenes.mjs runScene unchanged and records only between its `record` and `collect` steps, so
// the profile covers exactly the frames the gate judges. Open the .cpuprofile in Chrome DevTools (Performance) or
// summarise both with tools/perf/profsum.mjs.
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/perf/profile.mjs \
//     [--scene=boss] [--tier=medium] [--secs=12] [--out=/tmp/bv-perfprof] [--noprof]
// --noprof skips the profilers (they add their own stalls at start and stop) and only lists the slow frames.
import { chromium } from "playwright-core";
import { mkdir, writeFile } from "node:fs/promises";
import { runScene } from "./scenes.mjs";

const argv = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")));
const scene = argv.scene ?? "boss";
const out = argv.out ?? "/tmp/bv-perfprof";
const SIZE = { low: [1280, 720], medium: [1920, 1080], high: [1920, 1080] };
const tier = argv.tier ?? "medium";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: [
    "--use-angle=gl",
    "--enable-gpu",
    "--ignore-gpu-blocklist",
    "--disable-frame-rate-limit",
    "--disable-gpu-vsync",
  ],
});
const newPage = browser.newPage.bind(browser);
browser.newPage = async (options) => {
  const page = await newPage(options);
  const cdp = await page.context().newCDPSession(page);
  const evaluate = page.evaluate.bind(page);
  page.evaluate = async (fn, arg) => {
    const name = String(fn);
    if (name.startsWith("function record")) {
      programsBefore = await evaluate(programList);
      await start(cdp);
    }
    if (name.startsWith("function collect")) {
      await stop(cdp);
      const after = await evaluate(programList);
      newPrograms = after.filter((p) => !programsBefore.includes(p));
      const raw = await evaluate(fn, arg);
      slowFrames = slow(raw.f);
      return raw;
    }
    return evaluate(fn, arg);
  };
  return page;
};
let programsBefore = [];
let slowFrames = [];
/** the frames over 33 ms and their split: what the sim, the render prep and the submit took (the rest is outside
 *  the game's JS: style, layout, GC, the GPU) */
function slow(f) {
  const out = [];
  f.dt.forEach((dt, i) => {
    if (i < 5 || dt <= 33.4) return;
    const js = f.sim[i] + f.prep[i] + f.submit[i];
    out.push({
      frame: i,
      dt: +dt.toFixed(1),
      sim: +f.sim[i].toFixed(1),
      steps: f.steps[i],
      prep: +f.prep[i].toFixed(1),
      submit: +f.submit[i].toFixed(1),
      other: +(dt - js).toFixed(1),
    });
  });
  return out;
}
let newPrograms = [];
/** in the page: the compiled shader programs (three.js names them by material type) */
function programList() {
  return window.__G.stage.renderer.info.programs.map((p) => `${p.name} #${p.id}`);
}
const PROFILE = !("noprof" in argv);
async function start(cdp) {
  if (!PROFILE) return;
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
  await cdp.send("Profiler.start");
  await cdp.send("HeapProfiler.enable");
  await cdp.send("HeapProfiler.startSampling", { samplingInterval: 4096 });
}
async function stop(cdp) {
  if (!PROFILE) return;
  const { profile } = await cdp.send("Profiler.stop");
  const { profile: heap } = await cdp.send("HeapProfiler.stopSampling");
  await writeFile(`${out}/${scene}.cpuprofile`, JSON.stringify(profile));
  await writeFile(`${out}/${scene}.heapprofile`, JSON.stringify(heap));
}
const [w, h] = SIZE[tier];
const row = await runScene(browser, process.env.BASE, scene, {
  tier,
  w,
  h,
  throttle: 1,
  secs: Number(argv.secs ?? 12),
});
await browser.close();
const { median, p95, over33, cpu, load, active, errors } = row;
console.log(JSON.stringify({ scene, tier, median, p95, over33, perMin: row.perMin, cpu, load, active, errors }));
for (const x of slowFrames) console.log(JSON.stringify(x));
console.log(`programs compiled while recording: ${newPrograms.length ? newPrograms.join(", ") : "none"}`);
