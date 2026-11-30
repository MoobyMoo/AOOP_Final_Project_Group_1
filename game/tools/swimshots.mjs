// Feel-review captures of the hero in the sea at the game camera: the sprint crawl in deep water, and walking into
// and out of the water (normal and sprint). The game runs at TS x speed (default 0.25: four frames per game frame),
// every frame is kept with a label (water state, the hero's height, speed), and each scene is written as a real-speed
// video, a slow one and labels.json. The frames feed tools/swimsheet.py. Needs a build that plays the swim clips
// (actors/rig.ts swimLayer) and the dev hooks __g.swim and __g.tp.
//   BASE=http://127.0.0.1:5371 node tools/swimshots.mjs <outDir>   SCENES=sprint,entry,entry-sprint,entry-back  TS=0.25
// Videos stay out of git: point <outDir> outside the repo.
import { mkdir, writeFile, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";

const base = process.env.BASE ?? "http://127.0.0.1:5371";
if (["5318", "5340"].includes(new URL(base).port)) throw new Error("that port belongs to another server");
const out = process.argv[2];
if (!out) throw new Error("usage: node tools/swimshots.mjs <outDir>");
const TS = Number(process.env.TS ?? 0.25);
const ONLY = process.env.SCENES?.split(",");
const URL_ARGS = "fresh=1&raid=1&peace=1&dev=1&seed=4242";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});

/** on every frame: the label on screen, and the numbers behind it for the sheet and the pop check */
const LABEL = () => {
  const div = document.createElement("div");
  div.style.cssText =
    "position:fixed;left:8px;bottom:8px;z-index:99999;font:13px monospace;color:#fff;background:#000a;padding:3px 6px";
  document.body.appendChild(div);
  const tick = () => {
    const { G } = window.__g;
    const s = window.__g.swim();
    const speed = Math.hypot(G.vel.x, G.vel.z);
    // how far the aim is off the way he moves: on land the body faces the aim, in deep water the way he swims
    const off = Math.round(Math.atan2(Math.sin(G.aimYaw - G.moveYaw), Math.cos(G.aimYaw - G.moveYaw)) * 57.3);
    div.textContent =
      `t ${G.raidT.toFixed(2)} | ${s.state} depth ${s.depth.toFixed(2)} y ${G.pp.y.toFixed(2)}` +
      ` | ${speed.toFixed(1)} u/s${G.sprinting ? " sprint" : ""} | aim off ${off}`;
    const v = G.pp
      .clone()
      .setY(G.pp.y + 0.8)
      .project(G.stage.camera);
    const hero = [Math.round((v.x * 0.5 + 0.5) * innerWidth), Math.round((0.5 - v.y * 0.5) * innerHeight)];
    (window.__labels ??= []).push({
      t: Date.now() / 1000,
      text: div.textContent,
      hero,
      raidT: G.raidT,
      state: s.state,
      depth: s.depth,
      y: G.pp.y,
      x: G.pp.x,
      z: G.pp.z,
      speed,
      off,
    });
    requestAnimationFrame(tick);
  };
  tick();
};

async function scene(name, script) {
  if (ONLY && !ONLY.includes(name)) return;
  const dir = `${out}/frames-${name}`;
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  const errors = [];
  const frames = [];
  let recording = false;
  const cdp = await context.newCDPSession(page);
  cdp.on("Page.screencastFrame", async ({ data, sessionId, metadata }) => {
    if (recording) {
      const file = `${dir}/f${String(frames.length).padStart(5, "0")}.jpg`;
      frames.push({ file, t: metadata.timestamp });
      await writeFile(file, Buffer.from(data, "base64"));
    }
    await cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(`${base}/game.html?${URL_ARGS}&ts=${TS}&post=1&dpr=1&fixdpr=1&notutorial`);
  await page.waitForFunction(() => window.__g?.world?.() && window.__ui && window.__g.swim, null, { timeout: 120000 });
  await page.waitForTimeout(2500);
  await page.mouse.click(640, 300);
  const ctx = makeCtx(page);
  ctx.rec = async (on) => {
    if (on && !recording) {
      await page.evaluate(LABEL);
      await cdp.send("Page.startScreencast", { format: "jpeg", quality: 85, maxWidth: 1280, maxHeight: 720 });
    }
    recording = on;
  };
  try {
    await script(ctx);
  } catch (e) {
    errors.push(`script: ${e}`);
  } finally {
    await cdp.send("Page.stopScreencast").catch(() => {});
    const labels = await page.evaluate(() => window.__labels ?? []).catch(() => []);
    await writeFile(`${dir}/labels.json`, JSON.stringify({ frames, labels }));
    await context.close();
    encode(name, dir, frames);
    console.log(`${name}: ${frames.length} frames; errors ${errors.length}`);
    errors.forEach((e) => console.log("  ", e));
  }
}
function makeCtx(page) {
  const wait = (gameSeconds) => page.waitForTimeout((gameSeconds * 1000) / TS);
  const S = () => page.evaluate(() => ({ ...window.__g.swim(), x: window.__g.G.pp.x, z: window.__g.G.pp.z }));
  const tp = (x, z) => page.evaluate(([x, z]) => window.__g.tp(x, z), [x, z]);
  const hold = async (key, gameSeconds) => {
    await page.keyboard.down(key);
    await wait(gameSeconds);
    await page.keyboard.up(key);
  };
  return { page, wait, S, tp, hold };
}
function encode(name, dir, frames) {
  if (!frames.length) return;
  const list =
    frames
      .map((f, i) => `file '${f.file}'\nduration ${Math.max(0.01, (frames[i + 1]?.t ?? f.t + 0.04) - f.t).toFixed(3)}`)
      .join("\n") + `\nfile '${frames.at(-1).file}'\n`;
  execFileSync("bash", ["-c", `cat > ${dir}/list.txt`], { input: list });
  const vp9 = ["-c:v", "libvpx-vp9", "-b:v", "1.6M", "-row-mt", "1", "-deadline", "realtime", "-cpu-used", "8"];
  const cat = ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", `${dir}/list.txt`];
  execFileSync("ffmpeg", [...cat, "-vf", "fps=30,scale=1280:-2", ...vp9, `${out}/${name}-slow.webm`]);
  execFileSync("ffmpeg", [...cat, "-vf", `setpts=${TS}*PTS,fps=30,scale=1280:-2`, ...vp9, `${out}/${name}.webm`]);
}

/** the beach off the hatch bay: the last dry spot, the first deep one, and which keys walk out to sea and back */
async function findShore({ S, tp, wait, hold }) {
  let dry = null;
  let deep = null;
  for (let z = 100; z < 126 && !deep; z += 0.4) {
    await tp(2, z);
    await wait(0.2);
    const s = await S();
    if (s.state === "dry") dry = z;
    if (s.state === "swim") deep = z;
  }
  if (dry === null || deep === null) throw new Error("no shore found off the hatch bay");
  const keys = ["KeyW", "KeyA", "KeyS", "KeyD"];
  let sea = 0;
  let best = -1;
  for (let i = 0; i < keys.length; i++) {
    await tp(2, deep + 1.5);
    await wait(0.3);
    const a = await S();
    await hold(keys[i], 0.5);
    const c = await S();
    if (c.z - a.z > best) ((best = c.z - a.z), (sea = i));
  }
  const back = { KeyW: "KeyS", KeyS: "KeyW", KeyA: "KeyD", KeyD: "KeyA" };
  return { dry, deep, sea: keys[sea], land: back[keys[sea]] };
}
/** the cursor 5 u ahead of the hero along the way he is moving (sign -1: behind him), so he faces the way he walks:
 *  on land the body faces the aim, and backing into the sea is a different take */
async function aimAlong(page, sign = 1) {
  const [x, y] = await page.evaluate((k) => {
    const { G } = window.__g;
    const l = Math.hypot(G.vel.x, G.vel.z) || 1;
    const v = G.pp.clone();
    v.x += (G.vel.x / l) * 5 * k;
    v.z += (G.vel.z / l) * 5 * k;
    v.project(G.stage.camera);
    return [(v.x * 0.5 + 0.5) * innerWidth, (0.5 - v.y * 0.5) * innerHeight];
  }, sign);
  await page.mouse.move(Math.max(20, Math.min(1260, x)), Math.max(20, Math.min(700, y)));
}
const fill = (page) => page.evaluate(() => (window.__G.stamina = 100));
const state = (want) => window.__g.swim().state === want;
const until = (page, want, s = 30) =>
  page.waitForFunction(state, want, { timeout: (s * 1000) / Math.min(1, TS), polling: 30 }).catch(() => {});

/** the dog paddle, then the sprint crawl: out to sea (toward or away from the camera), then along the shore */
await scene("sprint", async (ctx) => {
  const { page, wait, tp, rec } = ctx;
  const shore = await findShore(ctx);
  const along = shore.sea === "KeyW" || shore.sea === "KeyS" ? "KeyD" : "KeyW";
  await rec(true);
  for (const key of [shore.sea, along]) {
    await fill(page);
    await tp(2, shore.deep + 2.5);
    await wait(0.5);
    await page.keyboard.down(key);
    await wait(1.3);
    await page.keyboard.down("ShiftLeft");
    await wait(1.7);
    await page.keyboard.up("ShiftLeft");
    await page.keyboard.up(key);
    await wait(0.5);
  }
});

/** in from dry sand until he has swum a second, a breath, then back out until he has walked a second on the sand.
 *  `back`: the cursor stays on the land, so he backs into the sea and turns round when he starts to swim */
async function inAndOut(ctx, sprint, back = false) {
  const { page, wait, tp, rec } = ctx;
  const shore = await findShore(ctx);
  await fill(page);
  await tp(2, shore.dry - 3.5);
  await wait(0.6);
  if (sprint) await page.keyboard.down("ShiftLeft");
  await page.keyboard.down(shore.sea);
  await wait(0.2);
  await aimAlong(page, back ? -1 : 1);
  await rec(true);
  await until(page, "swim");
  await wait(1.0);
  await page.keyboard.up(shore.sea);
  await wait(0.5);
  await page.keyboard.down(shore.land);
  await wait(0.2);
  await aimAlong(page);
  await until(page, "dry");
  await wait(1.0);
  await page.keyboard.up(shore.land);
  if (sprint) await page.keyboard.up("ShiftLeft");
  await wait(0.4);
}
await scene("entry", (ctx) => inAndOut(ctx, false));
await scene("entry-sprint", (ctx) => inAndOut(ctx, true));
await scene("entry-back", (ctx) => inAndOut(ctx, false, true));

await browser.close();
