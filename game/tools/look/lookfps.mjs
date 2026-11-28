// Look v2 frame-time A/B: the hero stands at fixed spots (beach, plantation yard, forest) on the High preset with post
// on and the resolution pinned, the frame rate uncapped; prints the median and p95 frame time per spot for each
// candidate query. Candidates run interleaved, ROUNDS times, so a busy machine hits them alike.
//   DIST=/tmp/bv-look/dist BASE=http://bv.localhost node --import ./tools/routed.mjs tools/look/lookfps.mjs \
//     name=query name2=query2 ...        (ROUNDS=2 SECS=6 W=2560 H=1440)
import { chromium } from "playwright-core";

const BASE = process.env.BASE ?? "http://127.0.0.1:5352";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
const ROUNDS = Number(process.env.ROUNDS ?? 2);
const SECS = Number(process.env.SECS ?? 6);
const W = Number(process.env.W ?? 2560);
const H = Number(process.env.H ?? 1440);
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
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  await page.goto(`${BASE}/game.html?fresh=1&raid=1&dev&peace=1&seed=4242&gfx=high&fixdpr&${query}`);
  await page.waitForFunction(() => window.__g?.G?.scene === "raid" && window.__ui, null, { timeout: 120000 });
  await page.waitForTimeout(2500);
  const out = {};
  for (const [name, x, z] of SPOTS) {
    await page.evaluate(([px, pz]) => window.__g.tp(px, pz), [x, z]);
    await page.waitForTimeout(2500);
    out[name] = await page.evaluate(
      (ms) =>
        new Promise((done) => {
          const frames = [];
          let last = performance.now();
          const end = last + ms;
          const tick = (t) => {
            frames.push(t - last);
            last = t;
            if (t < end) return requestAnimationFrame(tick);
            frames.sort((a, b) => a - b);
            done([frames[Math.floor(frames.length / 2)], frames[Math.floor(frames.length * 0.95)]]);
          };
          requestAnimationFrame(tick);
        }),
      SECS * 1000,
    );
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
  console.log(`${name.padEnd(12)} median/p95 ms: ${cells.join("   ")}   mean of medians ${all.toFixed(2)}`);
}
await browser.close();
