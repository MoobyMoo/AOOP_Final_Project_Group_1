// Render-interpolation A/B that machine load cannot touch (G1.5 council Track D; core/interp.ts, `?nolerp`).
//   node tools/g15/jitter_vclock.mjs [hz,hz,...] [runs]      BASE=http://127.0.0.1:5356 (5352-5359; never 5318 or 5340)
// Same lane, sprint and metric as tools/g15/jitter.mjs, but every frame is stepped on a virtual clock (an init script
// replaces performance.now and requestAnimationFrame): frame k is drawn at exactly k / hz seconds, in-page and
// synchronously, so frame pacing is exact whatever else the machine is doing. The sim runs fixed 1/60 s steps; at a
// display rate that is not a multiple of 60 (75, 144 Hz) a frame gets 0, 1 or 2 sim steps. Without interpolation the
// hero and the camera then move in uneven jumps; with it they move evenly. 60 Hz is the control (one step a frame,
// nothing to smooth). jitterPxS = RMS of each frame's screen speed of a fixed world point minus the 9-frame moving
// median, over the steady middle of a 3.2 s sprint.
import { chromium } from "playwright-core";
const HZ = (process.argv[2] ?? "60,75,144").split(",").map(Number),
  RUNS = Number(process.argv[3] ?? 3);
const BASE = process.env.BASE ?? "http://127.0.0.1:5356";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const rows = [];
for (let run = 0; run < RUNS; run++)
  for (const hz of HZ)
    for (const mode of ["lerp", "nolerp"]) {
      const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
      await p.addInitScript(() => {
        const realNow = performance.now.bind(performance),
          realRaf = window.requestAnimationFrame.bind(window);
        const vc = (window.__vc = { on: false, t: 0, q: [] });
        performance.now = () => (vc.on ? vc.t : realNow());
        window.requestAnimationFrame = (cb) => {
          if (vc.on) {
            vc.q.push(cb);
            return 0;
          }
          return realRaf(cb);
        };
        window.__vcFreeze = () => {
          vc.t = realNow();
          vc.on = true;
        };
        window.__vcStep = (ms) => {
          const q = vc.q;
          vc.q = [];
          vc.t += ms;
          for (const cb of q) cb(vc.t);
        };
      });
      await p.goto(
        `${BASE}/game.html?fresh=1&raid=1&dev&peace=1&nofauna=1&seed=4242${mode === "nolerp" ? "&nolerp" : ""}`,
      );
      await p.waitForFunction(() => window.__g?.G?.scene === "raid", null, { timeout: 120000 });
      await p.waitForTimeout(2500);
      await p.evaluate(() => {
        window.__g.tp(-58, 103.5);
      });
      await p.waitForTimeout(1500);
      await p.keyboard.down("Shift");
      await p.keyboard.down("d");
      // freeze, then let the frame already booked on the real clock land in the virtual queue before stepping
      await p.evaluate(() => window.__vcFreeze());
      await p.waitForTimeout(300);
      const A = await p.evaluate((hz) => {
        const G = window.__g.G,
          st = G.stage,
          cam = st.camera,
          anchor = G.pp.clone(),
          orig = st.render.bind(st),
          out = [];
        let rec = false;
        st.render = (...a) => {
          const r = orig(...a);
          if (rec) {
            cam.updateMatrixWorld();
            const v = anchor.clone().project(cam),
              h = G.rig.root.position.clone().project(cam);
            out.push([
              window.__vc.t,
              (v.x * 0.5 + 0.5) * innerWidth,
              (-v.y * 0.5 + 0.5) * innerHeight,
              (h.x * 0.5 + 0.5) * innerWidth,
              (-h.y * 0.5 + 0.5) * innerHeight,
            ]);
          }
          return r;
        };
        const ms = 1000 / hz,
          n = Math.round(3.2 * hz);
        rec = true;
        for (let k = 0; k < n; k++) window.__vcStep(ms);
        rec = false;
        return out;
      }, hz);
      await p.keyboard.up("d");
      await p.keyboard.up("Shift");
      const t0 = A[0][0],
        t1 = A.at(-1)[0],
        S = A.filter((f) => f[0] - t0 > 1000 && t1 - f[0] > 200);
      const speed = [];
      for (let i = 1; i < S.length; i++) {
        const dt = (S[i][0] - S[i - 1][0]) / 1000;
        speed.push(Math.hypot(S[i][1] - S[i - 1][1], S[i][2] - S[i - 1][2]) / dt);
      }
      const dev = speed.map((v, i) => v - med(speed.slice(Math.max(0, i - 4), i + 5))),
        rms = Math.sqrt(dev.reduce((s, v) => s + v * v, 0) / dev.length);
      const row = {
        run,
        hz,
        mode,
        frames: speed.length,
        scrollPxS: +(speed.reduce((s, v) => s + v, 0) / speed.length).toFixed(0),
        jitterPxS: +rms.toFixed(0),
      };
      rows.push(row);
      console.log(JSON.stringify(row));
      await p.close();
    }
const sum = HZ.flatMap((hz) =>
  ["lerp", "nolerp"].map((mode) => {
    const r = rows.filter((x) => x.hz === hz && x.mode === mode);
    return {
      hz,
      mode,
      runs: r.length,
      jitterPxS: med(r.map((x) => x.jitterPxS)),
      scrollPxS: med(r.map((x) => x.scrollPxS)),
    };
  }),
);
console.log("SUMMARY", JSON.stringify(sum));
await b.close();
