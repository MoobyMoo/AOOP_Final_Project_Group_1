// The UI's per-frame cost in a fight, one build per run (interleave runs of two builds for an A/B on a busy machine):
// a still dummy with lots of health 6 u ahead, the carbine on full auto for 6 s (damage numbers, floaters, the ammo
// pill and the reload), then Chrome's own counters over that window per rendered frame: script, style, layout.
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/uiab.mjs <label>
import { chromium } from "playwright-core";
const BASE = process.env.BASE ?? "http://bv.localhost";
const label = process.argv[2] ?? "build";
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
await p.goto(`${BASE}/game.html?raid&dev&fresh&nofauna&peace&at=-20,100`);
await p.waitForFunction(() => window.__ui && window.__G?.scene === "raid", null, { timeout: 120000 });
await p.waitForTimeout(3500);
const t = await p.evaluate(() => {
  const g = window.__G,
    u = window.__ui;
  u.gun2("contraband_carbine");
  u.rounds("ammo_rifle", 240);
  const f = g.aimYaw,
    id = u.dummy(g.pp.x + Math.sin(f) * 6, g.pp.z + Math.cos(f) * 6, 100000, true);
  const e = g.enemies.find((k) => k.id === id),
    v = e.p
      .clone()
      .setY(e.p.y + 1)
      .project(g.stage.camera);
  return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
});
await p.keyboard.press("2");
await p.waitForTimeout(400);
await p.mouse.move(t.x, t.y);
const cdp = await p.context().newCDPSession(p);
await cdp.send("Performance.enable");
const m = async () =>
  Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((q) => [q.name, q.value]));
const frames = () =>
  p.evaluate(
    () =>
      new Promise((r) => {
        let n = 0;
        const t0 = performance.now();
        const f = () => {
          n++;
          if (performance.now() - t0 < 6000) requestAnimationFrame(f);
          else r(n);
        };
        requestAnimationFrame(f);
      }),
  );
const a = await m();
await p.mouse.down();
const n = await frames();
await p.mouse.up();
const z = await m();
const per = (k) => (((z[k] - a[k]) * 1000) / n).toFixed(3);
console.log(
  JSON.stringify({
    label,
    frames: n,
    scriptMs: per("ScriptDuration"),
    styleMs: per("RecalcStyleDuration"),
    layoutMs: per("LayoutDuration"),
    taskMs: per("TaskDuration"),
  }),
);
await b.close();
