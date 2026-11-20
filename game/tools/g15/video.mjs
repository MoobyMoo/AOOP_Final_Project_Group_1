/* eslint-disable max-lines -- standalone G1.5 council video capture script */
// G1.5 council videos: real-time clips (ts=1) recorded through the CDP screencast, assembled with the system ffmpeg
// into VP9 webm, plus a 12-frame contact sheet each (judges who only see stills).
//   node tools/g15/video.mjs <outdir> [raid,dash]      BASE=http://127.0.0.1:5358 (never 5318 or 5340)
//   raid   Palm Edge: walk to a container with WASD, E, the search reveals item by item, take searched, walk on; an
//          armed wild monkey opens fire, the hero strafes and shoots it down, walks over and searches the body
//   dash   the beach, twice through: sprint, ninja dashes in four directions, a magazine emptied into a target dummy,
//          the dry click and the reload ring, more dashes, a top-up reload on the move
// Movement is real keys steered toward waypoints from the game's own A* (window.__g.path); aim and fire are the real
// mouse. Setup via ?dev: the start teleport, the spawned monkey, and a health floor so a bad roll can't end the clip.
import { chromium } from "playwright-core";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
const [OUT = "/tmp/bv-g15/video", onlyArg = ""] = process.argv.slice(2);
const only = onlyArg.split(",").filter(Boolean),
  want = (s) => !only.length || only.includes(s);
const BASE = process.env.BASE ?? "http://127.0.0.1:5358";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
const W = 1920,
  H = 1080;
fs.mkdirSync(OUT, { recursive: true });
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"],
});
const report = {};

async function open(query) {
  const ctx = await b.newContext({ viewport: { width: W, height: H } });
  const p = await ctx.newPage();
  p.errs = [];
  p.on("pageerror", (e) => p.errs.push(String(e)));
  await p.goto(`${BASE}/game.html?fresh=1&raid=1&dev&${query}`);
  await p.waitForFunction(() => window.__g?.G?.scene === "raid" && window.__ui, null, { timeout: 120000 });
  await p.waitForTimeout(2000);
  await p.addStyleTag({ content: ".h3-help{display:none!important}" });
  await p.evaluate(() => {
    const G = window.__g.G;
    window.__ui.visitors.pirateAt = null;
    for (const e of G.enemies)
      if (!e.fauna) {
        e.wakeAt = 1e9;
        e.active = false;
      }
    const f = () => {
      G.hp = Math.max(G.hp, G.maxHp * 0.45);
      requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  });
  p.ctx = ctx;
  return p;
}
const ev = (p, fn, arg) => p.evaluate(fn, arg);
const scr = (p, x, y, z) =>
  ev(
    p,
    ([x, y, z]) => {
      const G = window.__g.G,
        v = G.pp.clone().set(x, y, z).project(G.stage.camera);
      return [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight];
    },
    [x, y, z],
  );

async function record(p, dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const cdp = await p.ctx.newCDPSession(p),
    stamps = [];
  let n = 0;
  cdp.on("Page.screencastFrame", async (f) => {
    const name = `${dir}/f${String(n++).padStart(5, "0")}.jpg`;
    fs.writeFileSync(name, Buffer.from(f.data, "base64"));
    stamps.push([name, f.metadata.timestamp]);
    await cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 85, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
  return {
    stop: async () => {
      await cdp.send("Page.stopScreencast");
      await p.waitForTimeout(300);
      return stamps;
    },
  };
}
/** ffmpeg concat with real frame durations -> VP9 webm; then a 12-frame sheet */
function assemble(stamps, dir, name) {
  const list =
    stamps
      .map(([f, t], i) => `file '${f}'\nduration ${Math.max(0.005, (stamps[i + 1]?.[1] ?? t + 1 / 30) - t).toFixed(4)}`)
      .join("\n") + `\nfile '${stamps.at(-1)[0]}'\n`;
  fs.writeFileSync(`${dir}/list.txt`, list);
  const webm = `${OUT}/${name}.webm`;
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-f",
    "concat",
    "-safe",
    "0",
    "-i",
    `${dir}/list.txt`,
    "-vf",
    "fps=30,scale=1280:720:flags=lanczos",
    "-c:v",
    "libvpx-vp9",
    "-crf",
    "34",
    "-b:v",
    "0",
    "-row-mt",
    "1",
    "-deadline",
    "good",
    "-cpu-used",
    "4",
    webm,
  ]);
  const t0 = stamps[0][1],
    dur = stamps.at(-1)[1] - t0,
    picks = [];
  for (let k = 0; k < 12; k++) {
    const t = t0 + (dur * (k + 0.5)) / 12;
    picks.push(stamps.reduce((a, c) => (Math.abs(c[1] - t) < Math.abs(a[1] - t) ? c : a)));
  }
  const args = [`${OUT}/${name}_sheet.jpg`, ...picks.flatMap(([f, t]) => [f, (t - t0).toFixed(1)])];
  execFileSync("python3", [new URL("./sheet12.py", import.meta.url).pathname, ...args]);
  return {
    frames: stamps.length,
    seconds: +dur.toFixed(2),
    fps: +(stamps.length / dur).toFixed(1),
    webm,
    sheet: `${OUT}/${name}_sheet.jpg`,
  };
}

/** WASD basis: which world direction each key moves the hero (measured, the camera is yawed) */
async function calibrate(p) {
  const out = {};
  for (const k of ["w", "d"]) {
    const a = await ev(p, () => [window.__g.G.pp.x, window.__g.G.pp.z]);
    await p.keyboard.down(k);
    await p.waitForTimeout(350);
    await p.keyboard.up(k);
    await p.waitForTimeout(250);
    const c = await ev(p, () => [window.__g.G.pp.x, window.__g.G.pp.z]);
    const l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
    out[k] = [(c[0] - a[0]) / l, (c[1] - a[1]) / l];
  }
  return out;
}
const held = new Set();
async function keys(p, want) {
  for (const k of [...held])
    if (!want.includes(k)) {
      await p.keyboard.up(k);
      held.delete(k);
    }
  for (const k of want)
    if (!held.has(k)) {
      await p.keyboard.down(k);
      held.add(k);
    }
}
/** steer with WASD along the game's A* path to (x, z); stops within `near` u or after `ms` */
async function walkTo(p, basis, x, z, { near = 1.2, ms = 9000, sprint = false, aim = null } = {}) {
  const pts = await ev(
    p,
    ([x, z]) => {
      const G = window.__g.G;
      return window.__g.path(G.pp.x, G.pp.z, x, z) ?? [];
    },
    [x, z],
  );
  const way = pts.length ? pts.slice(1) : [{ x, z }];
  let i = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const [px, pz] = await ev(p, () => [window.__g.G.pp.x, window.__g.G.pp.z]);
    if (Math.hypot(x - px, z - pz) < near) break;
    while (i < way.length - 1 && Math.hypot(way[i].x - px, way[i].z - pz) < 0.9) i++;
    const tx = way[i]?.x ?? x,
      tz = way[i]?.z ?? z,
      l = Math.hypot(tx - px, tz - pz) || 1,
      dx = (tx - px) / l,
      dz = (tz - pz) / l;
    const a = dx * basis.w[0] + dz * basis.w[1],
      c = dx * basis.d[0] + dz * basis.d[1],
      k = [];
    if (a > 0.38) k.push("w");
    if (a < -0.38) k.push("s");
    if (c > 0.38) k.push("d");
    if (c < -0.38) k.push("a");
    if (sprint) k.push("Shift");
    await keys(p, k);
    if (aim) {
      const [sx, sy] = await scr(p, ...aim());
      await p.mouse.move(sx, sy);
    } else {
      const [sx, sy] = await scr(p, px + dx * 6, 1, pz + dz * 6);
      await p.mouse.move(sx, sy);
    }
    await p.waitForTimeout(60);
  }
  await keys(p, []);
}
async function lootHere(p, label) {
  await p.keyboard.press("e");
  const opened = await p
    .waitForSelector(".lv", { timeout: 2500 })
    .then(() => true)
    .catch(() => false);
  if (!opened) return { opened };
  await p.waitForTimeout(3600);
  const take = p.locator('[data-act="takeall"]');
  const n = await take.count();
  if (n && (await take.isEnabled())) {
    const bb = await take.boundingBox();
    await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2, { steps: 8 });
    await p.waitForTimeout(200);
    await take.click();
  }
  await p.waitForTimeout(700);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(300);
  return { opened, took: n > 0, label };
}

if (want("raid")) {
  const p = await open("seed=4242");
  // a container at Palm Edge with a clear walk to it
  const plan = await ev(p, () => {
    const g = window.__g,
      G = g.G;
    const c = G.crates
      .filter((q) => !q.opened && q.kind === "container" && q.x > -20 && q.x < 20 && q.z > 60 && q.z < 90)
      .sort((a, b) => Math.hypot(a.x + 2, a.z - 72) - Math.hypot(b.x + 2, b.z - 72))[0];
    for (let r = 7; r < 10; r += 0.5)
      for (let k = 0; k < 24; k++) {
        const x = c.x + Math.cos(k * 0.2618) * r,
          z = c.z + Math.sin(k * 0.2618) * r;
        if (g.walkable(x, z) && g.los(x, z, c.x, c.z) && (g.path(x, z, c.x, c.z)?.length ?? 99) < 14) {
          g.tp(x, z);
          return { crate: { x: c.x, z: c.z, label: c.label, type: c.type ?? c.kind }, start: [x, z] };
        }
      }
    return { crate: { x: c.x, z: c.z }, start: null };
  });
  await p.waitForTimeout(2500);
  const basis = await calibrate(p);
  await p.waitForTimeout(1200);
  const rec = await record(p, `${OUT}/raid_frames`);
  await p.waitForTimeout(600);
  await walkTo(p, basis, plan.crate.x, plan.crate.z, { near: 1.3 });
  const loot1 = await lootHere(p, "container");
  // the armed wild monkey, ahead and up-screen
  const foe = await ev(p, () => {
    const g = window.__g,
      G = g.G,
      cam = G.stage.camera,
      h = G.pp.clone().project(cam);
    let best = null;
    for (let k = 0; k < 48; k++) {
      const a = (k * Math.PI) / 24,
        x = G.pp.x + Math.cos(a) * 10,
        z = G.pp.z + Math.sin(a) * 10;
      if (!g.walkable(x, z) || !g.los(G.pp.x, G.pp.z, x, z)) continue;
      const v = G.pp.clone().set(x, 1, z).project(cam);
      const s = -Math.hypot(v.x - h.x - 0.3, v.y - h.y - 0.25);
      if (!best || s > best.s) best = { x, z, s };
    }
    const e = window.__ui.spawnFaction(best.x, best.z, "wild", "peel_sprayer", "g15-video");
    e.face = Math.atan2(G.pp.x - e.p.x, G.pp.z - e.p.z);
    e.lastSeen = G.pp.clone();
    return { id: e.id };
  });
  const foePos = () =>
    ev(
      p,
      (id) => {
        const e = window.__g.G.enemies.find((q) => q.id === id);
        return e ? [e.p.x, 1, e.p.z, e.down] : null;
      },
      foe.id,
    );
  const t0 = Date.now();
  let strafe = 0,
    shots = 0;
  while (Date.now() - t0 < 14000) {
    const f = await foePos();
    if (!f || f[3]) break;
    const [sx, sy] = await scr(p, f[0], 1, f[2]);
    await p.mouse.move(sx, sy);
    if (Date.now() - t0 > 900) {
      await p.mouse.down();
      await p.waitForTimeout(35);
      await p.mouse.up();
      shots++;
    }
    if (await ev(p, () => window.__g.G.mag === 0)) await p.keyboard.press("r");
    const k = Math.floor((Date.now() - t0) / 700) % 2 ? "a" : "d";
    if (k !== strafe) {
      await keys(p, [k]);
      strafe = k;
    }
    await p.waitForTimeout(170);
  }
  await keys(p, []);
  const down = await foePos();
  await p.waitForTimeout(900);
  await walkTo(p, basis, down[0], down[2], { near: 1.1, ms: 6000 });
  const loot2 = await lootHere(p, "body");
  await walkTo(p, basis, plan.crate.x - 6, plan.crate.z - 14, { ms: 3000, sprint: true });
  await p.waitForTimeout(400);
  const stamps = await rec.stop();
  report.raid = {
    plan,
    loot1,
    foe,
    shots,
    knocked: !!down?.[3],
    loot2,
    errs: p.errs,
    ...assemble(stamps, `${OUT}/raid_frames`, "g15_raid_segment"),
  };
  await p.ctx.close();
}

if (want("dash")) {
  const p = await open("seed=4242&peace=1");
  const spot = await ev(p, () => {
    const g = window.__g,
      G = g.G;
    for (const [x, z] of [
      [-34, 104],
      [-40, 103],
      [-30, 102],
      [-46, 102],
    ]) {
      let ok = true;
      for (let a = 0; a < 6.28; a += 0.5) ok = ok && g.walkable(x + Math.cos(a) * 6, z + Math.sin(a) * 4);
      if (ok) {
        g.tp(x, z);
        return [x, z];
      }
    }
    return [G.pp.x, G.pp.z];
  });
  const dummy = await ev(p, ([x, z]) => window.__ui.dummy(x + 4.5, z - 3, 400), spot);
  await p.waitForTimeout(2500);
  const rec = await record(p, `${OUT}/dash_frames`);
  const aimDummy = async () => {
    const d = await ev(
      p,
      (id) => {
        const e = window.__g.G.enemies.find((q) => q.id === id);
        return [e.p.x, 1, e.p.z];
      },
      dummy,
    );
    const [sx, sy] = await scr(p, ...d);
    await p.mouse.move(sx, sy);
  };
  for (let rep = 0; rep < 2; rep++) {
    // twice through: the clip runs past 20 s
    await p.waitForTimeout(500);
    for (const [k, ms] of [
      ["a", 700],
      ["w", 600],
      ["d", 700],
      ["s", 600],
    ]) {
      await keys(p, [k, "Shift"]);
      await aimDummy();
      await p.waitForTimeout(ms * 0.5);
      await p.keyboard.press(" ");
      await p.waitForTimeout(ms * 0.5 + 250);
    }
    await keys(p, []);
    await p.waitForTimeout(300);
    // empty the magazine into the dummy, the dry click, then the reload ring
    for (let i = 0; i < 20; i++) {
      await aimDummy();
      await p.mouse.down();
      await p.waitForTimeout(35);
      await p.mouse.up();
      await p.waitForTimeout(150);
      if (await ev(p, () => window.__g.G.mag === 0)) {
        await p.waitForTimeout(250);
        break;
      }
    }
    await p.mouse.down();
    await p.waitForTimeout(35);
    await p.mouse.up(); // dry: the click starts the reload
    await p.waitForTimeout(1700);
    for (const [k, ms] of [
      ["d", 500],
      ["a", 500],
    ]) {
      await keys(p, [k]);
      await aimDummy();
      await p.waitForTimeout(ms * 0.4);
      await p.keyboard.press(" ");
      await p.waitForTimeout(ms * 0.6 + 200);
    }
    await keys(p, []);
    // a top-up reload with R while strafing
    for (let i = 0; i < 4; i++) {
      await aimDummy();
      await p.mouse.down();
      await p.waitForTimeout(35);
      await p.mouse.up();
      await p.waitForTimeout(170);
    }
    await keys(p, ["w"]);
    await p.keyboard.press("r");
    await p.waitForTimeout(1500);
    await keys(p, []);
  }
  await p.keyboard.press(" ");
  await p.waitForTimeout(800);
  const stamps = await rec.stop();
  report.dash = { spot, errs: p.errs, ...assemble(stamps, `${OUT}/dash_frames`, "g15_dash_reload") };
  await p.ctx.close();
}
fs.writeFileSync(`${OUT}/video_log.json`, JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
await b.close();
