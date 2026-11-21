// Run with DIST and BASE set, using --import ./tools/routed.mjs for a port-free capture.
// Pass an output directory outside Git. TIER=low selects the gate's 4x CPU throttle.
import { chromium } from "playwright-core";
import { mkdir, writeFile } from "node:fs/promises";
import { loadavg } from "node:os";
import { resolve } from "node:path";
import { runJourney } from "./journey.mjs";

const out = resolve(process.argv[2]);
const base = process.env.BASE;
if (!process.env.DIST || base !== "http://bv.invalid") {
  throw new Error("Use the routed preloader with BASE=http://bv.invalid and DIST set");
}
await mkdir(out, { recursive: true });
const tier = process.env.TIER ?? "medium";
const low = tier === "low";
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

function recordResources() {
  const r = window.__G.stage.renderer;
  const gl = r.getContext();
  const counts = {};
  const frames = [];
  for (const name of ["compileShader", "linkProgram", "texImage2D", "texSubImage2D", "texStorage2D", "bufferData"]) {
    const original = gl[name];
    gl[name] = function (...args) {
      const t = performance.now();
      try {
        return original.apply(this, args);
      } finally {
        const entry = (counts[name] ??= { count: 0, ms: 0 });
        entry.count++;
        entry.ms += performance.now() - t;
      }
    };
  }
  performance.mark("journey-clock");
  const tick = (t) => {
    const { geometries, textures } = r.info.memory;
    frames.push({ t, geometries, textures, ...counts });
    for (const name of Object.keys(counts)) delete counts[name];
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  window.__resourceFrames = frames;
}

const trace = await browser.newBrowserCDPSession();
const events = [];
trace.on("Tracing.dataCollected", ({ value }) => events.push(...value));
const complete = new Promise((done) => trace.once("Tracing.tracingComplete", done));
const loads = [];
const loadTimer = setInterval(() => loads.push({ at: Date.now(), load: loadavg() }), 1000);
const newPage = browser.newPage.bind(browser);
let raw;
browser.newPage = async (options) => {
  const page = await newPage(options);
  page.on("pageerror", (error) => console.error(error));
  const evaluate = page.evaluate.bind(page);
  page.evaluate = async (fn, arg) => {
    if (fn.name === "instrument") {
      console.error("Tracing vault through return");
      await trace.send("Tracing.start", {
        categories: [
          "devtools.timeline",
          "blink.user_timing",
          "v8",
          "blink",
          "gpu",
          "disabled-by-default-v8.gc",
          "disabled-by-default-v8.cpu_profiler",
        ].join(","),
      });
      await evaluate(recordResources);
    }
    if (String(fn) === "() => window.__journey") {
      raw = await evaluate(() => ({
        origin: performance.timeOrigin,
        journey: window.__journey,
        profile: window.__prof,
        navProf: window.__navProf,
        resources: window.__resourceFrames,
      }));
      await trace.send("Tracing.end");
      console.error("Collecting trace");
      await complete;
    }
    return evaluate(fn, arg);
  };
  return page;
};
try {
  const result = await runJourney(browser, base, {
    tier,
    w: low ? 1280 : 1920,
    h: low ? 720 : 1080,
    throttle: low ? 4 : 1,
    q: "prof",
  });
  await writeFile(resolve(out, "trace.json"), JSON.stringify({ traceEvents: events }));
  await writeFile(resolve(out, "journey.json"), JSON.stringify({ result, loads, ...raw }));
  console.log(JSON.stringify(result));
} finally {
  clearInterval(loadTimer);
  await browser.close();
}
