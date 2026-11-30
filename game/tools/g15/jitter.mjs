// Render-interpolation A/B (G1.5 row 45, core/interp.ts): on-screen jitter while sprinting, with and without ?nolerp.
//   node tools/g15/jitter.mjs [runs]      BASE=http://127.0.0.1:5358 (never 5318 or 5340)
// Uncapped frame rate (no vsync), 1920x1080. The hero sprints in a straight line across Exile Beach; every drawn frame
// (G.stage.render wrapped in the page, after the camera and the interpolation are applied) records where a fixed world
// point lands on screen, stamped with that frame's requestAnimationFrame time (the time the frame is meant for; an
// init script wraps rAF so scheduling noise inside the frame does not count). While the hero runs at a steady speed,
// that point should scroll at a steady speed. jitterPxS = RMS of each frame's screen speed (px/s) minus the 9-frame
// moving median around it, over the steady middle of the run: frame-to-frame unevenness, not the camera's slow ease.
// Also reported: the global std dev of the speed, the mean scroll speed, frame count and median frame time.
import { chromium } from "playwright-core";
const RUNS = Number(process.argv[2] ?? 3);
const BASE = process.env.BASE ?? "http://127.0.0.1:5358";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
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
const std = (a) => {
  const m = a.reduce((s, v) => s + v, 0) / a.length;
  return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length);
};
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const rows = [];
for (let run = 0; run < RUNS; run++)
  for (const mode of ["lerp", "nolerp"]) {
    const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
    await p.addInitScript(() => {
      const raf = window.requestAnimationFrame.bind(window);
      window.__rafT = 0;
      window.requestAnimationFrame = (cb) =>
        raf((t) => {
          window.__rafT = t;
          cb(t);
        });
    });
    await p.goto(
      `${BASE}/game.html?fresh=1&raid=1&dev&peace=1&nofauna=1&seed=4242${mode === "nolerp" ? "&nolerp" : ""}`,
    );
    await p.waitForFunction(() => window.__g?.G?.scene === "raid", null, { timeout: 120000 });
    await p.waitForTimeout(2500);
    // a straight sprint lane: find the key (of WASD) and the start that give 20 u of open sand
    await p.evaluate(() => {
      const g = window.__g;
      g.tp(-58, 103.5);
    });
    await p.waitForTimeout(1500);
    await p.evaluate(() => {
      const G = window.__g.G,
        st = G.stage,
        cam = st.camera,
        anchor = G.pp.clone(),
        orig = st.render.bind(st);
      window.__jit = [];
      window.__jitOn = false;
      st.render = (...a) => {
        const r = orig(...a);
        if (window.__jitOn) {
          cam.updateMatrixWorld();
          const v = anchor.clone().project(cam),
            h = G.rig.root.position.clone().project(cam);
          window.__jit.push([
            window.__rafT,
            (v.x * 0.5 + 0.5) * innerWidth,
            (-v.y * 0.5 + 0.5) * innerHeight,
            (h.x * 0.5 + 0.5) * innerWidth,
            (-h.y * 0.5 + 0.5) * innerHeight,
            G.pp.x,
            G.pp.z,
          ]);
        }
        return r;
      };
    });
    await p.keyboard.down("Shift");
    await p.keyboard.down("d");
    await p.evaluate(() => {
      window.__jitOn = true;
    });
    await p.waitForTimeout(3200);
    await p.evaluate(() => {
      window.__jitOn = false;
    });
    await p.keyboard.up("d");
    await p.keyboard.up("Shift");
    const A = await p.evaluate(() => window.__jit);
    // steady middle: drop the first 1.0 s (acceleration, camera catch-up) and the last 0.2 s
    const t0 = A[0][0],
      t1 = A.at(-1)[0],
      S = A.filter((f) => f[0] - t0 > 1000 && t1 - f[0] > 200);
    const speed = [],
      dts = [];
    for (let i = 1; i < S.length; i++) {
      const dt = (S[i][0] - S[i - 1][0]) / 1000;
      if (dt <= 0) continue;
      dts.push(dt * 1000);
      speed.push(Math.hypot(S[i][1] - S[i - 1][1], S[i][2] - S[i - 1][2]) / dt);
    }
    const world = Math.hypot(S.at(-1)[5] - S[0][5], S.at(-1)[6] - S[0][6]) / ((S.at(-1)[0] - S[0][0]) / 1000);
    const dev = speed.map((v, i) => v - med(speed.slice(Math.max(0, i - 4), i + 5))),
      rms = Math.sqrt(dev.reduce((s, v) => s + v * v, 0) / dev.length);
    const row = {
      run,
      mode,
      frames: speed.length,
      frameMs: +med(dts).toFixed(2),
      scrollPxS: +(speed.reduce((s, v) => s + v, 0) / speed.length).toFixed(0),
      jitterPxS: +rms.toFixed(0),
      speedStdPxS: +std(speed).toFixed(0),
      heroWobblePx: +Math.hypot(std(S.map((f) => f[3])), std(S.map((f) => f[4]))).toFixed(2),
      heroUs: +world.toFixed(2),
    };
    rows.push(row);
    console.log(JSON.stringify(row));
    await p.close();
  }
const sum = (mode) => {
  const r = rows.filter((x) => x.mode === mode);
  return {
    mode,
    runs: r.length,
    jitterPxS: med(r.map((x) => x.jitterPxS)),
    speedStdPxS: med(r.map((x) => x.speedStdPxS)),
    scrollPxS: med(r.map((x) => x.scrollPxS)),
    frameMs: med(r.map((x) => x.frameMs)),
    heroWobblePx: med(r.map((x) => x.heroWobblePx)),
  };
};
console.log("SUMMARY", JSON.stringify([sum("lerp"), sum("nolerp")]));
await b.close();
