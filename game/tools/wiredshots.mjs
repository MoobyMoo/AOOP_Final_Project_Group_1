/* eslint-disable max-lines -- standalone Playwright asset wiring capture script */
// Captures for the feel review of the wave-1 wiring (Fable's boss and swim clips, the boss kit, the ship, the demo
// landmarks): short videos of each boss phase's tells and a swim, stills of the ship, the landmarks and the yard's
// props. Each video is recorded with the game at TS x speed (default 0.25: four times the frames per game second, for
// frame-by-frame review) and written twice: <scene>-slow.webm as recorded, <scene>.webm sped back up to real time. A
// small label in the corner shows the foreman's state, move and timer on every frame.
//   BASE=http://127.0.0.1:5366 node tools/wiredshots.mjs [outDir]        SCENES=p1,swim  TS=0.25  KEEP=1 (frames)
import { mkdir, writeFile, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";
import { CONTROLLER_PATH, setup } from "./bosskit.mjs";

const base = process.env.BASE ?? "http://127.0.0.1:5366";
if (["5318", "5340"].includes(new URL(base).port)) throw new Error("that port belongs to another server");
const out = process.argv[2] ?? "research/look/boss/wired";
const TS = Number(process.env.TS ?? 0.25);
const ONLY = process.env.SCENES?.split(",");
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});

/** the label: the foreman's state on every frame (and the hero's swim state) */
const LABEL = () => {
  const div = document.createElement("div");
  div.style.cssText =
    "position:fixed;left:8px;bottom:8px;z-index:99999;font:13px monospace;color:#fff;background:#000a;padding:3px 6px";
  document.body.appendChild(div);
  const tick = () => {
    const b = window.__g.boss?.();
    const s = window.__g.swim?.();
    const parts = [`t ${window.__g.G.raidT.toFixed(2)}`];
    if (b) parts.push(`${b.state} ${b.attack} p${b.phase} timer ${b.timer.toFixed(2)}${b.locked ? " locked" : ""}`);
    if (s && s.state !== "dry")
      parts.push(`sea ${s.state}${s.drowning ? " drowning" : ""} stam ${s.stamina.toFixed(0)}`);
    div.textContent = parts.join(" | ");
    // for the frame review (tools/wiredreview.py): the label and where he and the hero are on screen, by wall clock
    const { G } = window.__g;
    const at = (p) => {
      const v = p
        .clone()
        .setY(p.y + 1.6)
        .project(G.stage.camera);
      return [Math.round((v.x * 0.5 + 0.5) * innerWidth), Math.round((0.5 - v.y * 0.5) * innerHeight)];
    };
    const boss = window.__g.bossBrain?.()?.[0];
    (window.__labels ??= []).push({
      t: Date.now() / 1000,
      text: div.textContent,
      boss: boss ? at(boss.p) : null,
      hero: at(G.pp),
    });
    requestAnimationFrame(tick);
  };
  tick();
};

async function scene(name, url, script) {
  if (ONLY && !ONLY.includes(name)) return;
  const dir = `/tmp/bv-wired-${name}`;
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
  await page.goto(`${base}/game.html?${url}&ts=${TS}&post=1&dpr=1&fixdpr=1&notutorial`);
  const shot = async (file) => {
    await page.screenshot({ path: `${out}/${file}.jpg`, quality: 88 });
    console.log(`${name}: ${file}.jpg`);
  };
  const until = (fn, arg, s = 60) =>
    page.waitForFunction(fn, arg, { timeout: (s * 1000) / Math.min(1, TS), polling: 30 }).then(
      () => true,
      () => false,
    );
  const rec = async (on) => {
    if (on && !recording) {
      await page.evaluate(LABEL);
      await cdp.send("Page.startScreencast", { format: "jpeg", quality: 85, maxWidth: 1280, maxHeight: 720 });
    }
    recording = on;
  };
  const wait = (gameSeconds) => page.waitForTimeout((gameSeconds * 1000) / TS);
  try {
    await script({ page, shot, until, rec, wait });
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

// ---------------------------------------------------------------- the foreman
const BOSS_URL = "fresh=1&raid=1&bot=1&dev&seed=3";
async function bossSetup(page) {
  await setup(page, { gun: "cash_flow", kind: "skilled" });
  await page.addScriptTag({ path: CONTROLLER_PATH });
  await page.evaluate(() => {
    const g = window.__g;
    const ctl = window.__makeBossCtl("skilled");
    window.__hold = false;
    g.setBot({
      events: [],
      tick: (v, dt) => {
        g.G.hp = g.G.maxHp; // the hero never falls in a capture
        if (window.__hold) return { move: [0, 0] };
        const i = ctl.tick(v, dt);
        if (window.__swap) {
          i.swap = 2;
          window.__swap = false;
        }
        return i;
      },
    });
  });
}
/** a move on demand, the same way every time: escorts out of the way (they hold his attacks), him back home in his
 *  yard, the hero standing still `d` u off in a clear direction, and the brain told the move is next */
const force = (page, move, d) =>
  page.evaluate(
    ([move, d]) => {
      const { G, tp, walkable, los } = window.__g;
      const [e, f] = window.__g.bossBrain();
      for (const x of G.enemies) if (x !== e && !x.down) ((x.hp = 0), (x.down = true));
      const h = f.brain.home;
      // a charge needs its whole run (15 u) on open ground, or it thunks into something instead of skidding
      const run = move.startsWith("charge") ? 17 : d;
      const lane = (a) => {
        for (let r = 0.5; r <= run; r += 0.5) if (!walkable(h.x + Math.sin(a) * r, h.z + Math.cos(a) * r)) return false;
        return true;
      };
      const yaws = Array.from({ length: 32 }, (_, i) => (i * Math.PI) / 16 + 0.4);
      const yaw = yaws.find((a) => lane(a) && los(h.x + Math.sin(a) * d, h.z + Math.cos(a) * d, h.x, h.z)) ?? 0.4;
      const spot = { x: h.x + Math.sin(yaw) * d, z: h.z + Math.cos(yaw) * d };
      e.p.set(h.x, e.p.y, h.z);
      e.vel.set(0, 0, 0);
      tp(spot.x, spot.z);
      window.__hold = true;
      f.brain.state = "chase";
      f.brain.chaseT = 0;
      f.brain.queue = [];
      f.brain.move = move;
      f.brain.substitute = true;
    },
    [move, d],
  );
const release = (page) => page.evaluate(() => (window.__hold = false));
const sidestep = (page) =>
  page.evaluate(() => {
    const { G, tp, walkable } = window.__g;
    const [e] = window.__g.bossBrain();
    const yaw = Math.atan2(G.pp.x - e.p.x, G.pp.z - e.p.z);
    for (const side of [1, -1]) {
      const x = G.pp.x + Math.cos(yaw) * 3.2 * side;
      const z = G.pp.z - Math.sin(yaw) * 3.2 * side;
      if (walkable(x, z)) return tp(x, z);
    }
  });
const state = (s) => window.__g.boss()?.state === s;
/** one move, start to finish: forced, filmed, `still` shot when `at` holds, then back to the chase */
async function move(ctx, name, d, still, at, dodge = false) {
  const { page, until, wait, shot } = ctx;
  await force(page, name, d);
  await until(state, "windup", 20);
  if (dodge) {
    await until(() => window.__g.boss()?.locked, null, 5);
    if (still) await shot(still);
    await sidestep(page);
  } else if (still && (await until(at[0], at[1], 5))) await shot(still);
  await until(state, "chase", 12);
  await wait(0.8);
}
/** [predicate, arg]: page predicates can't close over node values, so the threshold goes in as the argument */
const timerUnder = (v) => [(v) => window.__g.boss()?.state === "windup" && window.__g.boss()?.timer < v, v];
const ready = async ({ page, until }) => {
  await page.waitForFunction(() => window.__g?.G.scene === "raid", null, { timeout: 120000 });
  await bossSetup(page);
  await until(state, "chase", 60);
};

await scene("p1-tells", BOSS_URL, async (ctx) => {
  const { page, until, rec } = ctx;
  await page.waitForFunction(() => window.__g?.G.scene === "raid", null, { timeout: 120000 });
  await bossSetup(page);
  await rec(true);
  await until(state, "roar", 40); // the intro roar
  await until(state, "chase", 20);
  await move(ctx, "swipe", 2.2, "p1-swipe-cocked", timerUnder(0.15));
  await move(ctx, "slam", 2.6, "p1-pound-rear", timerUnder(0.15));
  await move(ctx, "charge", 9, "p1-charge-crouch", null, true);
  await move(ctx, "toss", 8, "p1-toss-overhead", timerUnder(0.15));
});
await scene("skid", BOSS_URL, async (ctx) => {
  await ready(ctx);
  await ctx.shot("yard-props");
  await ctx.rec(true);
  await move(ctx, "charge", 9, "p1-charge-skid-lock", null, true);
});
await scene("stuns", BOSS_URL, async (ctx) => {
  const { page, until, rec, wait, shot } = ctx;
  await ready(ctx);
  await rec(true);
  // the charge into the west crate stack (tools/bossshots.mjs "charge-stun" bait)
  await page.evaluate(() => {
    const { G, tp } = window.__g;
    const [e, fight] = window.__g.bossBrain();
    for (const x of G.enemies) if (x !== e) ((x.hp = 0), (x.down = true));
    e.p.set(1, e.p.y, 48.5);
    tp(-6.4, 47.2);
    window.__hold = true;
    fight.brain.state = "chase";
    fight.brain.move = "charge";
    fight.brain.substitute = true;
  });
  await until(() => window.__g.boss()?.locked, null, 20);
  await release(page);
  if (await until(state, "stunned", 10)) {
    await wait(0.25);
    await shot("stun-thunk");
  }
  await until(state, "chase", 10);
  await wait(0.5);
  // a poise break: the meter one hit short, then the skilled player's next hit staggers him
  await page.evaluate(() => {
    const [, f] = window.__g.bossBrain();
    f.brain.poise = window.__g.bossConst.poise - 1;
    f.brain.staggerAt = -99;
  });
  if (await until(state, "stunned", 20)) {
    await wait(0.8);
    await shot("stagger");
  }
  await until(state, "chase", 10);
  await wait(0.5);
});
await scene("p2", BOSS_URL, async (ctx) => {
  const { page, until, rec, wait, shot } = ctx;
  await ready(ctx);
  await rec(true);
  await page.evaluate(() => {
    const [e] = window.__g.bossBrain();
    const B = window.__g.bossConst;
    e.hp = B.hp * B.phaseAt[0] + 4;
  });
  if (await until(state, "roar", 25)) {
    await wait(2.9);
    await shot("p2-radio");
  }
  await until(() => window.__g.boss()?.hired.length > 0, null, 10);
  await wait(1.5);
  await page.evaluate(() => (window.__g.bossBrain()[1].brain.supervise = 0));
  await move(ctx, "toss", 8, null, null);
  await wait(0.6);
  await shot("p2-crate-landed");
  // he charges through the crate he left, then through a sandbag run (phase 2 bursts them)
  for (const kind of ["crate", "sandbag"]) {
    const ok = await page.evaluate((kind) => {
      const { G, tp } = window.__g;
      const [e, f] = window.__g.bossBrain();
      const prop = window.__g.boss().props.find((p) => p.kind === kind);
      if (!prop) return false;
      for (const x of G.enemies) if (x !== e && !x.down) ((x.hp = 0), (x.down = true));
      const h = f.brain.home;
      let dx = prop.x - h.x;
      let dz = prop.z - h.z;
      let n = Math.hypot(dx, dz) || 1;
      ((dx /= n), (dz /= n));
      e.p.set(prop.x - dx * 7, e.p.y, prop.z - dz * 7);
      tp(prop.x + dx * 2.6, prop.z + dz * 2.6);
      window.__hold = true;
      f.brain.state = "chase";
      f.brain.chaseT = 0;
      f.brain.move = "charge";
      f.brain.substitute = true;
      return true;
    }, kind);
    if (!ok) continue;
    await until(() => window.__g.boss()?.locked, null, 15);
    await until(() => window.__g.boss()?.state !== "windup", null, 5);
    await wait(0.7);
    await shot(`p2-charged-${kind}`);
    await until(state, "chase", 10);
    await wait(0.6);
  }
});
await scene("p3", BOSS_URL, async (ctx) => {
  const { page, until, rec, wait, shot } = ctx;
  await ready(ctx);
  await page.evaluate(() => {
    const [e, f] = window.__g.bossBrain();
    const B = window.__g.bossConst;
    f.brain.phase = 2;
    f.brain.supervise = 0;
    e.hp = B.hp * B.phaseAt[1] + 4;
  });
  await rec(true);
  if (await until(() => window.__g.boss()?.phase === 3, null, 25)) {
    await wait(1.6);
    await shot("p3-drums-burst");
  }
  await until(state, "chase", 12);
  await move(ctx, "combo", 2.2, "p3-combo-pound", [() => window.__g.boss()?.attack === "slam", null]);
  await move(ctx, "charge2", 9, "p3-charge2", null, true);
  await release(page);
  await wait(0.6);
});
await scene("ko", BOSS_URL, async (ctx) => {
  const { page, until, rec, wait, shot } = ctx;
  await ready(ctx);
  await rec(true);
  await page.evaluate(() => {
    const [e, f] = window.__g.bossBrain();
    e.hp = 20;
    f.brain.phase = 3;
    f.brain.state = "stunned";
    f.brain.stunKind = "charge";
    f.brain.timer = 2.5;
  });
  if (await until(state, "down", 25)) {
    // the beat frames his fall; the card waits for the clip to end (boss-fixes 1)
    await wait(0.5);
    await shot("ko-fall");
    await wait(0.85);
    await shot("ko-ledger");
    await wait(0.5);
    await shot("ko-card");
  }
  await wait(1);
});
/** a toss and a swipe wind-up with his bark up: the bubble and his health bar ride his raised fists (boss-fixes 3) */
await scene("bubbles", BOSS_URL, async (ctx) => {
  await ready(ctx);
  await ctx.rec(true);
  for (const [name, d, still] of [
    ["toss", 8, "toss-bubble"],
    ["swipe", 2.2, "swipe-bubble"],
  ]) {
    await ctx.page.evaluate(() => {
      const [, f] = window.__g.bossBrain();
      f.barkCd = 0;
      f.lastLine = "";
    });
    await move(ctx, name, d, still, timerUnder(name === "toss" ? 0.25 : 0.12));
  }
});

// ---------------------------------------------------------------- the swim
await scene("swim", "fresh=1&raid=1&peace=1&dev=1&seed=4242", async ({ page, rec, wait, shot }) => {
  await page.waitForFunction(() => window.__g?.world?.() && window.__ui && window.__g.swim, null, { timeout: 120000 });
  await page.waitForTimeout(2500);
  await page.mouse.click(640, 300);
  const S = () => page.evaluate(() => window.__g.swim());
  const tp = (x, z) => page.evaluate(([x, z]) => window.__g.tp(x, z), [x, z]);
  const hold = async (key, gameSeconds) => {
    await page.keyboard.down(key);
    await wait(gameSeconds);
    await page.keyboard.up(key);
  };
  // deep water straight out from the hatch bay: step out until the game says the hero swims (teleports, no keys:
  // a key test from the sand misread east for south on a loaded host)
  let deep = null;
  for (let z = 104; z < 125 && !deep; z += 0.8) {
    await tp(2, z);
    await wait(0.25);
    if ((await S()).state === "swim") deep = [2, z + 1.2];
  }
  if (!deep) throw new Error("no deep water found off the hatch bay");
  // the stroke key: whichever carries him furthest out from the deep spot (out to sea stays deep)
  let sea = "KeyS";
  let bestDz = -1;
  for (const k of ["KeyW", "KeyA", "KeyS", "KeyD"]) {
    await tp(deep[0], deep[1]);
    await wait(0.3);
    const a = await S();
    await hold(k, 0.5);
    const c = await S();
    if (c.z - a.z > bestDz) ((bestDz = c.z - a.z), (sea = k));
  }
  // every stroke starts from this spot in deep water, short of the rip (9 u past the waterline)
  const home = async () => {
    await page.evaluate(() => (window.__G.stamina = 100));
    await tp(deep[0], deep[1]);
    await wait(0.4);
  };
  await rec(true);
  await home();
  await wait(2.4); // treading water
  await shot("swim-idle");
  await page.keyboard.down(sea); // the dog paddle, straight out
  await wait(1.0);
  await shot("swim-paddle");
  await wait(0.8);
  await page.keyboard.up(sea);
  await wait(0.6);
  await home();
  await page.keyboard.down("ShiftLeft"); // the sprint crawl
  await page.keyboard.down(sea);
  await wait(1.0);
  await shot("swim-sprint");
  await wait(0.6);
  await page.keyboard.up(sea);
  await page.keyboard.up("ShiftLeft");
  await wait(0.8);
  await home();
  await page.evaluate(() => (window.__G.stamina = 0)); // out of breath: flailing
  await wait(2.4);
  await shot("swim-drown");
  await page.evaluate(() => (window.__G.hp = window.__G.maxHp));
  await wait(1.2);
});

// ---------------------------------------------------------------- stills: the ship, the landmarks, the yard
await scene("stills", "fresh=1&raid=1&peace=1&dev=1&seed=4242", async ({ page, wait, shot }) => {
  await page.waitForFunction(() => window.__g?.world?.() && window.__ui, null, { timeout: 120000 });
  await page.waitForTimeout(2500);
  const look = async (x, z, file) => {
    await page.evaluate(([x, z]) => window.__g.tp(x, z), [x, z]);
    await wait(1.2);
    await shot(file);
  };
  await look(-86, 108, "ship-from-cove");
  await look(-84, 112, "ship-from-shallows");
  // each landmark 10 u out along its first approach in the level ledger (world/map/level.ts), the view the sight
  // gate measures; standing closer on the far side puts it between the camera and the hero, where the see-through
  // cut (render/cutout.ts) thins it on purpose
  const along = (lx, lz, ax, az, d = 10) => {
    const n = Math.hypot(ax - lx, az - lz);
    return [lx + ((ax - lx) / n) * d, lz + ((az - lz) / n) * d];
  };
  await look(...along(30.6, 114.2, 19, 100.2), "landmark-lighthouse");
  await look(...along(-89, 62.4, -73, 64.8), "landmark-beacon-tower");
  await look(...along(-15.8, 31.4, -1, 44), "landmark-water-tower");
  await look(...along(-8.8, 106, 3, 100.6), "landmark-sos-mast");
  await look(-8.8, 110.4, "landmark-sos-mast-close"); // from the sea side: the mast behind the hero, never cut
  // the cut itself: right behind the lighthouse, the tower thins and its lamp goes with it
  await look(30.6, 110.2, "landmark-lighthouse-cut");
});
await browser.close();
