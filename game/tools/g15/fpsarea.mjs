// Frame time per demo area (G1.5 council): tools/fps.mjs's method (1470x956 @2x, uncapped, a WASD loop, median/p95
// frame time and draw calls) run in each named area instead of only at the spawn. Enemies stay live (a busy area is a
// busy area), with a health floor so the loop finishes.
//   node tools/g15/fpsarea.mjs [seconds]      BASE=http://127.0.0.1:5358 (never 5318 or 5340)
import { chromium } from "playwright-core";
const secs = Number(process.argv[2] ?? 15);
const BASE = process.env.BASE ?? "http://127.0.0.1:5358";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
const AREAS = [
  ["beach spawn", null, null],
  ["Palm Edge checkpoint", 1, 73],
  ["Peel Gang camp", -60, 27],
  ["Old Plantation yard", 4, 19],
  ["foreman's yard", 1, 43],
  ["Mangrove Boardwalk", 44, 63],
  ["Smugglers' Hall", 170, 27],
];
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: [
    "--use-angle=gl",
    "--enable-gpu",
    "--ignore-gpu-blocklist",
    "--disable-frame-rate-limit",
    "--disable-gpu-vsync",
  ],
});
const out = [];
for (const [name, x, z] of AREAS) {
  const p = await b.newPage({ viewport: { width: 1470, height: 956 }, deviceScaleFactor: 2 });
  await p.goto(`${BASE}/game.html?fresh=1&raid=1&dev&dpr=2&seed=4242`);
  await p.waitForFunction(() => window.__g?.G?.scene === "raid", null, { timeout: 120000 });
  await p.waitForTimeout(2500);
  await p.evaluate(
    ([x, z]) => {
      const g = window.__g,
        G = g.G;
      window.__ui.visitors.pirateAt = null;
      const f = () => {
        G.hp = Math.max(G.hp, G.maxHp * 0.6);
        requestAnimationFrame(f);
      };
      requestAnimationFrame(f);
      if (x !== null)
        for (let r = 0; r < 8; r += 0.5)
          for (let k = 0; k < 24; k++) {
            const px = x + Math.cos(k * 0.26) * r,
              pz = z + Math.sin(k * 0.26) * r;
            if (g.walkable(px, pz)) {
              g.tp(px, pz);
              return;
            }
          }
    },
    [x, z],
  );
  await p.waitForTimeout(3000);
  await p.evaluate(() => {
    window.__ft = [];
    window.__calls = [];
    let last = performance.now();
    const f = (t) => {
      window.__ft.push(t - last);
      last = t;
      window.__calls.push(window.__g.G.stage.renderer.info.render.calls);
      requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  });
  const keys = ["w", "d", "s", "a"];
  const t0 = Date.now();
  let k = 0;
  while (Date.now() - t0 < secs * 1000) {
    await p.keyboard.down(keys[k % 4]);
    await p.waitForTimeout(700);
    await p.keyboard.up(keys[k % 4]);
    k++;
  }
  const r = await p.evaluate(() => {
    const a = window.__ft.slice(10).sort((x, y) => x - y),
      c = window.__calls.slice(10).sort((x, y) => x - y);
    const q = (arr, v) => arr[Math.floor(arr.length * v)];
    const G = window.__g.G;
    return {
      frames: a.length,
      median: +q(a, 0.5).toFixed(2),
      p95: +q(a, 0.95).toFixed(2),
      p99: +q(a, 0.99).toFixed(2),
      over33: a.filter((x) => x > 33).length,
      callsMedian: q(c, 0.5),
      callsMax: c.at(-1),
      tris: window.__g.info().tris,
      activeEnemies: G.enemies.filter((e) => !e.down && e.active && !e.fauna).length,
      at: [Math.round(G.pp.x), Math.round(G.pp.z)],
    };
  });
  out.push({ area: name, ...r });
  console.log(JSON.stringify(out.at(-1)));
  await p.close();
}
console.log("RESULT", JSON.stringify(out));
await b.close();
