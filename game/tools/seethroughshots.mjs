// See-through captures (research/look/seethrough): the hero in the situations the Duckov footage was studied in, at
// the gameplay camera: inside dense forest, behind one tree, behind a wall and a watchtower, behind / inside / aiming
// at a building, aiming across the forest, an animal behind cover. Plus two moving clips (forest walk, into the
// farmhouse) with the game clock burnt in, because the timing is part of the feel.
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/seethroughshots.mjs <outdir>
//   [--no-clips] [--no-checks] [--query "&nocap"]   (--no-checks: capturing an older build for a before sheet)
// It is also the see-through's check: the hidden hero's silhouette shows behind the watchtower and not in the open, the
// roof stays on from outside (behind it or aiming into it) and goes only inside, where the camera-side walls go too.
// Exit 1 on any page error or failed check.
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";

const out = process.argv[2] ?? "/tmp/bv-seethrough/shots";
const noClips = process.argv.includes("--no-clips");
const noChecks = process.argv.includes("--no-checks");
const queryAt = process.argv.indexOf("--query");
const extra = queryAt < 0 ? "" : process.argv[queryAt + 1];
const base = process.env.BASE ?? "http://127.0.0.1:5356";
if (["5318", "5340"].includes(new URL(base).port)) throw new Error("ports 5318 and 5340 are not ours");
mkdirSync(out, { recursive: true });
/** the densest walkable forest on the demo map, and the farmhouse (building space centre) */
const FOREST = [13, -17];
const FARM = [-6.5, 12.5];
/** clip speed (u/s): the hero's walk */
const WALK = 4.6;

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
await page.goto(`${base}/game.html?fresh=1&raid=1&peace=1&dev=1&seed=4242&notutorial=1${extra}`);
await page.waitForFunction(() => window.__g?.world?.() && window.__g.level, null, { timeout: 180000 });
await page.waitForTimeout(2500);

const failed = [];
function check(name, ok, detail) {
  if (noChecks) return;
  console.log(`${ok ? "ok  " : "FAIL"} ${name} ${detail ?? ""}`);
  if (!ok) failed.push(name);
}
/** how many silhouette-coloured pixels lie in the 240 px box round the hero on the page */
async function silhouettePixels() {
  const [hx, hy] = await page.evaluate(() => {
    const g = window.__g;
    const v = g.G.pp
      .clone()
      .setY(g.G.pp.y + 1)
      .project(g.G.stage.camera);
    return [(v.x * 0.5 + 0.5) * innerWidth, (0.5 - v.y * 0.5) * innerHeight];
  });
  const clip = { x: Math.max(0, hx - 120), y: Math.max(0, hy - 120), width: 240, height: 240 };
  const png = (await page.screenshot({ type: "png", clip })).toString("base64");
  return page.evaluate(async (data) => {
    const img = new Image();
    img.src = "data:image/png;base64," + data;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const x = c.getContext("2d");
    x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 2] > 190 && d[i + 1] > 160 && d[i + 2] - d[i] > 80) n++;
    return n;
  }, png);
}
/** the farmhouse's fades: [roof, camera-side walls], 0 = solid, 1 = gone */
const farmFades = () =>
  page.evaluate(() => {
    const h = window.__g.houses.find((q) => q.id === "farmhouse");
    return [h.roof?.value, h.near?.value];
  });
const shot = (n) => page.screenshot({ path: `${out}/${n}.jpg`, type: "jpeg", quality: 90 });
/** put the hero somewhere and let the camera and the fades settle */
async function tp(x, z, settle = 1600) {
  await page.evaluate(([x, z]) => window.__g.tp(x, z), [x, z]);
  await page.waitForTimeout(settle);
}
/** where a ground point is on the page (CSS px) */
function screenOf(x, z) {
  return page.evaluate(
    ([x, z]) => {
      const g = window.__g;
      const v = g.G.pp
        .clone()
        .set(x, g.G.pp.y + 1, z)
        .project(g.G.stage.camera);
      return [(v.x * 0.5 + 0.5) * innerWidth, (0.5 - v.y * 0.5) * innerHeight];
    },
    [x, z],
  );
}
/** aim the mouse at a ground point, or at the hero's own feet side (a neutral aim) */
async function aimAt(x, z) {
  const [sx, sy] = await screenOf(x, z);
  await page.mouse.move(Math.max(4, Math.min(1596, sx)), Math.max(4, Math.min(896, sy)));
  await page.waitForTimeout(900);
}
/** the walkable spot behind the nearest object of a kind, seen from the camera: [x, z] or null */
function behind(kind, from, gap) {
  return page.evaluate(
    ([kind, from, gap]) => {
      const g = window.__g;
      const cam = g.G.stage.camera.position;
      const focus = g.G.pp;
      const dx = focus.x - cam.x;
      const dz = focus.z - cam.z;
      const l = Math.hypot(dx, dz);
      const list = g.level.objects().filter((o) => o[2] === kind);
      list.sort((a, b) => Math.hypot(a[0] - from[0], a[1] - from[1]) - Math.hypot(b[0] - from[0], b[1] - from[1]));
      for (const [ox, oz] of list) {
        const x = ox + (dx / l) * gap;
        const z = oz + (dz / l) * gap;
        if (g.walkable(x, z)) return [x, z, ox, oz];
      }
      return null;
    },
    [kind, from, gap],
  );
}
async function still(name, x, z, aim) {
  await tp(x, z);
  if (aim) await aimAt(aim[0], aim[1]);
  else await aimAt(x + 2, z + 2);
  await shot(name);
  console.log(name, x.toFixed(1), z.toFixed(1));
}

async function stills() {
  await tp(FOREST[0], FOREST[1], 2500);
  await still("01_forest_inside", FOREST[0], FOREST[1]);
  await still("02_forest_aim_across", FOREST[0], FOREST[1], [FOREST[0] + 7, FOREST[1] + 3]);
  const tree = await behind("tree", FOREST, 1.5);
  if (tree) await still("03_behind_tree", tree[0], tree[1]);
  const palm = await behind("palm", [-24, 100], 1.3);
  if (palm) await still("04_behind_palm", palm[0], palm[1]);
  await still("04b_open_beach", -24, 100.4);
  const open = await silhouettePixels();
  check("no silhouette in the open", open < 20, `${open} px`);
  const wall = await behind("wall:stone", [0, 0], 1.2);
  if (wall) await still("05_behind_wall", wall[0], wall[1]);
  const tower = await behind("watchtower", [0, 0], 1.6);
  if (tower) {
    await still("06_behind_tower", tower[0], tower[1]);
    const n = await silhouettePixels();
    check("silhouette behind the watchtower", n > 150, `${n} px`);
  }
  const crate = await behind("crate_stack", [0, 0], 1.1);
  if (crate) await still("07_behind_crates", crate[0], crate[1]);
  // the farmhouse: standing behind it, standing in front and aiming into it, inside it
  await tp(FARM[0], FARM[1] - 12, 1200);
  const back = await page.evaluate(([fx, fz]) => {
    const g = window.__g;
    const cam = g.G.stage.camera.position;
    const dx = g.G.pp.x - cam.x;
    const dz = g.G.pp.z - cam.z;
    const l = Math.hypot(dx, dz);
    for (let d = 4; d < 12; d += 0.5) {
      const x = fx + (dx / l) * d;
      const z = fz + (dz / l) * d;
      const inside = g.houses.some((h) => Math.abs(x - h.p.x) < h.hx + 0.6 && Math.abs(z - h.p.z - 1) < h.hz + 0.6);
      if (!inside && g.walkable(x, z)) return [x, z];
    }
    return null;
  }, FARM);
  if (back) {
    await still("08_behind_house", back[0], back[1]);
    const [roof, walls] = await farmFades();
    check(
      "behind the house: roof stays (Moo: only inside opens it)",
      roof === 0 && walls === 0,
      `roof ${roof} walls ${walls}`,
    );
    await still("09_house_aim_in", 2 * FARM[0] - back[0], 2 * FARM[1] - back[1] + 2, FARM);
    const [roofAim, wallsAim] = await farmFades();
    const aimOk = roofAim === 0 && wallsAim === 0;
    check("aiming into the house from outside: roof stays", aimOk, `roof ${roofAim} walls ${wallsAim}`);
    await aimAt(2 * FARM[0] - back[0] + 6, 2 * FARM[1] - back[1] + 8);
    const [roofAway] = await farmFades();
    check("aiming away from the house: roof still on", roofAway === 0, `roof ${roofAway}`);
  }
  await still("10_inside_house", FARM[0], FARM[1]);
  const [roofIn, wallsIn] = await farmFades();
  const insideOk = roofIn === 1 && wallsIn === 1;
  check("inside the house: roof and camera-side walls gone", insideOk, `roof ${roofIn} walls ${wallsIn}`);
  // an animal behind a tree, the hero off to the side aiming at it
  if (tree) {
    await tp(tree[2] - 6, tree[3] + 1.5, 1500);
    const home = await page.evaluate(
      ([x, z]) => {
        const e = window.__g.G.enemies.find((q) => !q.down);
        if (!e) return null;
        const from = [e.p.x, e.p.z];
        e.p.set(x, e.p.y, z);
        return from;
      },
      [tree[0], tree[1]],
    );
    await aimAt(tree[0], tree[1]);
    await shot("11_animal_behind_tree_aimed");
    // send it home and mend the hero: it must not hunt him through the clips
    await page.evaluate((home) => {
      const g = window.__g.G;
      const e = g.enemies.find((q) => !q.down);
      if (e && home) e.p.set(home[0], e.p.y, home[1]);
      g.hp = Math.max(g.hp, 100);
    }, home);
  }
}

/** glide the hero along a polyline at walking speed while the screencast records; the game clock is burnt in */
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
  await tp(line[0][0], line[0][1], 1500);
  await page.evaluate(() => {
    const el = document.createElement("div");
    el.id = "st-clock";
    el.style.cssText = "position:fixed;left:8px;top:8px;z-index:99999;padding:2px 6px";
    el.style.cssText += ";font:700 22px monospace;color:#ff0;background:#000a";
    document.body.appendChild(el);
  });
  const cast = { format: "jpeg", quality: 80, maxWidth: 1280, maxHeight: 720, everyNthFrame: 1 };
  await cdp.send("Page.startScreencast", cast);
  await page.evaluate(
    ([line, speed]) =>
      new Promise((done) => {
        const clock = document.getElementById("st-clock");
        const t0 = window.__g.G.time;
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
          clock.textContent = (window.__g.G.time - t0).toFixed(2) + " s";
          if (i >= line.length - 1) done();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    [line, WALK],
  );
  await page.waitForTimeout(700);
  await cdp.send("Page.stopScreencast").catch(() => {});
  await cdp.detach().catch(() => {});
  await page.evaluate(() => document.getElementById("st-clock")?.remove());
  const frames = ["-y", "-loglevel", "error", "-framerate", "20", "-i", `${dir}/f%05d.jpg`];
  const vp8 = ["-c:v", "libvpx", "-b:v", "2400k", "-deadline", "realtime", "-cpu-used", "6"];
  execFileSync("ffmpeg", [...frames, ...vp8, `${out}/clip_${name}.webm`]);
  const every = Math.max(1, Math.floor(n / 12));
  const tile = ["-vf", `select=not(mod(n\\,${every})),scale=640:-2,tile=4x3`, "-frames:v", "1", "-q:v", "3"];
  execFileSync("ffmpeg", [...frames, ...tile, `${out}/strip_${name}.jpg`]);
  rmSync(dir, { recursive: true, force: true });
  console.log(`clip_${name}.webm: ${n} frames`);
}

await stills();
if (!noClips) {
  await page.mouse.move(900, 380);
  const [fx, fz] = FOREST;
  await clip("forest_walk", [
    [fx - 9, fz + 6],
    [fx + 3, fz - 1],
    [fx + 12, fz + 4],
  ]);
  await page.evaluate(() => {
    for (const g of window.__g.gates) window.__g.setGate(g.id, true);
  });
  const [hx, hz] = FARM;
  await clip("into_house", [
    [hx + 1, hz + 12],
    [hx + 1, hz + 5.5],
    [hx, hz],
    [hx - 3, hz],
  ]);
}
console.log(errors.length ? "errors:\n" + errors.slice(0, 8).join("\n") : "no page errors", "->", out);
if (failed.length) console.log("failed checks:", failed.join("; "));
await browser.close();
process.exit(errors.length || failed.length ? 1 : 0);
