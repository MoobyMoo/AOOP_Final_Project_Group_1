// Level-design captures (research/look/level/DEMO_LEVEL_DESIGN.md): the M map and the raw surface bake (with its world
// frame, the base the plan image is drawn over), each landmark from both of its approaches at the gameplay camera, the
// dead ends' payoffs, and each designed route travelled as a short webm (the camera glides the hero along the grid
// path at twice walking speed; screencast frames encoded with the system ffmpeg).
// DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/levelshots.mjs <outdir> [--quick]
// --quick: the map and the bake only. Exit 1 on any page error.
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";

const out = process.argv[2] ?? "/tmp/bv-level/shots";
const quick = process.argv.includes("--quick");
const base = process.env.BASE ?? "http://127.0.0.1:5356";
if (["5318", "5340"].includes(new URL(base).port)) throw new Error("ports 5318 and 5340 are not ours");
mkdirSync(out, { recursive: true });
/** how fast the route clips travel (u/s): twice the walk, so a 60 s route is a 30 s clip */
const GLIDE = 9.2;
/** how far from a landmark its view is taken (u): inside the 9 u+ the levelcheck proves it is in view */
const VIEW_U = 9.5;
const DEAD_ENDS = {
  spit: [-15.4, 114],
  skiff: [-46.5, 111],
  headland: [-99.4, 109],
  gull: [29.4, 110.6],
  spring: [-67.6, 51],
  "east-beach": [80, 102],
  "jetty-end": [46, 68.6],
  "yard-west": [-15.4, 50],
  breach: [-42.6, 25.8],
};

const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => {
  if (m.type() === "error" && !m.text().includes("404")) errors.push(m.text());
});
await page.goto(`${base}/game.html?fresh=1&raid=1&peace=1&dev=1&seed=4242&notutorial=1`);
await page.waitForFunction(() => window.__g?.world?.() && window.__map && window.__g.level, null, { timeout: 120000 });
await page.waitForTimeout(2500);
const shot = (n) => page.screenshot({ path: `${out}/${n}.jpg`, type: "jpeg", quality: 86 });
const tp = async (x, z, settle = 1400) => {
  await page.evaluate(([x, z]) => window.__g.tp(x, z), [x, z]);
  await page.waitForTimeout(settle);
};

async function mapAndBake() {
  await page.keyboard.press("KeyM");
  await page.waitForTimeout(1500);
  await shot("map_default");
  const bake = await page.evaluate(() => {
    const img = window.__map.imgs?.surface;
    if (!img) return null;
    return {
      png: img.canvas.toDataURL("image/png"),
      frame: { minX: img.minX, maxX: img.maxX, minZ: img.minZ, maxZ: img.maxZ, w: img.w, h: img.h, ppu: img.ppu },
    };
  });
  await page.keyboard.press("KeyM");
  if (!bake) {
    errors.push("no surface bake on window.__map.imgs");
    return;
  }
  writeFileSync(`${out}/bake_surface.png`, Buffer.from(bake.png.split(",")[1], "base64"));
  writeFileSync(`${out}/bake_surface.json`, JSON.stringify(bake.frame, null, 1));
  const svg = await page.evaluate(() => window.__g.svg?.());
  if (svg) writeFileSync(`${out}/blockout.svg`, svg);
}
async function landmarks(D) {
  for (const l of D.landmarks) {
    for (const [i, [ax, az]] of l.approaches.entries()) {
      const d = Math.hypot(l.x - ax, l.z - az);
      const t = Math.max(0, 1 - VIEW_U / d);
      await tp(ax + (l.x - ax) * t, az + (l.z - az) * t);
      await shot(`landmark_${l.id}_${i + 1}`);
    }
  }
}
async function deadEnds() {
  for (const [id, [x, z]] of Object.entries(DEAD_ENDS)) {
    await tp(x, z);
    await shot(`deadend_${id}`);
  }
}
/** a route's polyline: grid paths between its nodes */
async function routeLine(D, nodes) {
  const pts = [];
  for (let i = 0; i < nodes.length - 1; i++) {
    const a = D.nodes[nodes[i].replace("*", "")];
    const b = D.nodes[nodes[i + 1].replace("*", "")];
    const p = await page.evaluate(([a, b]) => window.__g.level.pathAvoid(a[0], a[1], b[0], b[1], []), [a, b]);
    pts.push(a, ...p.pts.map((q) => [q.x, q.z]));
  }
  return pts;
}
async function clip(name, line) {
  const dir = `${out}/frames_${name}`;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  let n = 0;
  const cdp = await ctx.newCDPSession(page);
  cdp.on("Page.screencastFrame", async (f) => {
    writeFileSync(`${dir}/f${String(n++).padStart(5, "0")}.jpg`, Buffer.from(f.data, "base64"));
    await cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  });
  await tp(line[0][0], line[0][1], 800);
  await cdp.send("Page.startScreencast", {
    format: "jpeg",
    quality: 70,
    maxWidth: 960,
    maxHeight: 540,
    everyNthFrame: 3,
  });
  await page.evaluate(
    ([line, speed]) =>
      new Promise((done) => {
        let i = 0;
        let x = line[0][0];
        let z = line[0][1];
        let last = performance.now();
        const step = (now) => {
          let left = speed * Math.min(0.05, (now - last) / 1000);
          last = now;
          while (left > 0 && i < line.length - 1) {
            const [tx, tz] = line[i + 1];
            const d = Math.hypot(tx - x, tz - z);
            if (d <= left) {
              x = tx;
              z = tz;
              i++;
              left -= d;
            } else {
              x += ((tx - x) * left) / d;
              z += ((tz - z) * left) / d;
              left = 0;
            }
          }
          window.__g.tp(x, z);
          if (i >= line.length - 1) done();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    [line, GLIDE],
  );
  await page.waitForTimeout(600);
  await cdp.send("Page.stopScreencast").catch(() => {});
  await cdp.detach().catch(() => {});
  const args = [
    "-y",
    "-loglevel",
    "error",
    "-framerate",
    "20",
    "-i",
    `${dir}/f%05d.jpg`,
    "-c:v",
    "libvpx",
    "-b:v",
    "1400k",
    "-vf",
    "scale=960:-2",
    `${out}/route_${name}.webm`,
  ];
  execFileSync("ffmpeg", args);
  rmSync(dir, { recursive: true, force: true });
  console.log(`route_${name}.webm: ${n} frames`);
}

await mapAndBake();
if (!quick) {
  const D = await page.evaluate(() => window.__g.level.data());
  await landmarks(D);
  await deadEnds();
  for (const [id, nodes] of Object.entries(D.routes)) await clip(id, await routeLine(D, nodes));
}
console.log(errors.length ? "errors:\n" + errors.slice(0, 8).join("\n") : "no page errors", "->", out);
await browser.close();
process.exit(errors.length ? 1 : 0);
