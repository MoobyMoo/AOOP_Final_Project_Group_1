// Look v2 frame-time A/B: the hero stands at fixed spots (beach, plantation yard, forest) on the High preset with post
// on and the resolution pinned; prints the GPU time per frame (mean and p95 of core/perf.ts timer queries: shadow +
// scene + post, so the display refresh cap cannot hide a cost) per spot for each candidate query.
//   DIST=/tmp/bv-look/dist BASE=http://bv.localhost node --import ./tools/routed.mjs tools/look/lookfps.mjs \
//     name=query name2=query2 ...        (ROUNDS=3 SECS=5; 1470x956 at 2x like tools/fps.mjs)
import { chromium } from "playwright-core";

const BASE = process.env.BASE ?? "http://127.0.0.1:5352";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
const ROUNDS = Number(process.env.ROUNDS ?? 3);
const SECS = Number(process.env.SECS ?? 5);
const W = Number(process.env.W ?? 1470);
const H = Number(process.env.H ?? 956);
const SPOTS = [
  ["beach", -22, 104.5],
  ["plantation", 4, 19],
  ["forest", 13, -17],
];
const candidates = process.argv.slice(2).map((a) => {
  const cut = a.indexOf("=");
  return [a.slice(0, cut), a.slice(cut + 1)];
});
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

async function measure(query) {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
  await page.goto(`${BASE}/game.html?fresh=1&raid=1&dev&peace=1&seed=4242&gfx=high&fixdpr&dpr=2&perf&${query}`);
  await page.waitForFunction(() => window.__g?.G?.scene === "raid" && window.__ui && window.__perf, null, {
    timeout: 120000,
  });
  await page.waitForTimeout(2500);
  const out = {};
  for (const [name, x, z] of SPOTS) {
    await page.evaluate(([px, pz]) => window.__g.tp(px, pz), [x, z]);
    await page.waitForTimeout(2500);
    out[name] = await page.evaluate(async (ms) => {
      const timer = window.__perf.gpu;
      timer.reset();
      await new Promise((done) => setTimeout(done, ms));
      const r = timer.report();
      const sorted = [...r.samples].sort((x, y) => x - y);
      return [r.shadow + r.scene + r.post, sorted[Math.floor(sorted.length * 0.95)] ?? NaN, r.frames];
    }, SECS * 1000);
  }
  await page.close();
  return out;
}

const runs = Object.fromEntries(candidates.map(([name]) => [name, []]));
for (let round = 0; round < ROUNDS; round++)
  for (const [name, query] of candidates) runs[name].push(await measure(query));
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
for (const [name] of candidates) {
  const cells = SPOTS.map(([spot]) => {
    const med = mean(runs[name].map((r) => r[spot][0]));
    const p95 = mean(runs[name].map((r) => r[spot][1]));
    return `${spot} ${med.toFixed(2)} / ${p95.toFixed(2)}`;
  });
  const all = mean(runs[name].flatMap((r) => SPOTS.map(([spot]) => r[spot][0])));
  console.log(`${name.padEnd(12)} GPU mean/p95 ms: ${cells.join("   ")}   mean ${all.toFixed(2)}`);
}
await browser.close();
