/* eslint-disable max-lines -- standalone Playwright gamepad end-to-end test */
// Controller support, end to end with a shimmed gamepad (PLAN: "Controller support is in the demo"; UI v6 phase 1).
// navigator.getGamepads is replaced before the game loads, so the game reads a W3C standard-mapping pad that this
// script moves: sticks, triggers, buttons. Checks: device switching (keycaps -> Xbox glyphs), analog movement, no drift
// at rest, right-stick aim, the light aim assist, fire, reload, dash, a quick slot, the pause screen with the pad,
// the loot screen's B and Y, and a short raid played with the pad only (a still dummy knocked out with stick aim and
// the trigger, the nearest crate walked to and looted, then Leave the raid from the pause menu).
// UI v6 phase 3: the vault's station plates, the Fence, the Banana Express and build mode with the pad only (focus
// ring on at once, every control in the d-pad's reach, B backs out, Y builds; the palm placed with stick, d-pad, X, A);
// the creator from the mirror (LB and RB categories, the d-pad to every option, A picks, a slider, the right stick
// turns him, Y front view, B backs out to Done; the kit is saved and the bound kit keeps its slots).
// UI v6 phase 2, every new screen with the pad only: the Tab screen (focus by d-pad with its card, X move, RT drop,
// A wear, A into a gun's parts and B out, LB and RB through Jobs and Map), the loot screen (A takes the focused item),
// the vault's dialogue (A advances, Y skips, d-pad across the offer, A takes it, B closes), the job log (View,
// RB to Notes, B) and the payout slip (A, A).
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/padtest.mjs [--shots DIR]
//   [--video DIR] (the gamepad-only loop, recorded)
import { chromium } from "playwright-core";
import { FULL_VAULT, openOnSave } from "./vaultfixture.mjs";
import { startCast } from "./screencast.mjs";
import { PAD_SHIM, padButtonTo, readOn } from "./test-helpers.mjs";
const BASE = process.env.BASE ?? "http://bv.localhost";
const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const VIDEO = process.argv.includes("--video") ? process.argv[process.argv.indexOf("--video") + 1] : null;
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
let failed = 0,
  passed = 0;
const log = (ok, what, extra = "") => {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${extra ? "  " + extra : ""}`);
};

const SHIM = PAD_SHIM;
async function page(query, w = 1280, h = 800) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("console", (m) => {
    if (m.type() === "error") errs.push(m.text());
  });
  await p.addInitScript(SHIM);
  await p.goto(`${BASE}/game.html?${query}`);
  await p.waitForFunction(() => window.__ui && window.__G?.scene === "raid", null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  return { p, errs };
}
const G = (p, fn, arg) => p.evaluate(fn, arg);
const until = async (p, fn, arg, ms = 4000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (await G(p, fn, arg)) return true;
    await p.waitForTimeout(40);
  }
  return false;
};
const axes = (p, a) =>
  G(
    p,
    (v) => {
      window.__pad.axes = v;
      window.__pad.timestamp++;
    },
    a,
  );
const btn = padButtonTo;
const tap = async (p, i, ms = 150) => {
  await btn(p, i, 1);
  await p.waitForTimeout(ms);
  await btn(p, i, 0);
  await p.waitForTimeout(60);
};
/** B until the vault panel is gone: one step back each, so a card still talking jumps to its end first
 *  (ui/backout.ts); true when it closed */
async function backToClosed(p) {
  for (let k = 0; k < 2 && (await G(p, () => !!document.querySelector("#ui > .panel"))); k++) {
    await tap(p, 1);
    await p.waitForTimeout(250);
  }
  return until(p, () => !document.querySelector("#ui > .panel"), null, 1000);
}
const capText = (p, sel) => G(p, (s) => document.querySelector(s)?.textContent ?? null, sel);
const pos = (p) => G(p, () => ({ x: window.__G.pp.x, z: window.__G.pp.z }));
/** screen-space vector from the hero to the aim point, in px */
const aimVec = (p) =>
  G(p, () => {
    const g = window.__G,
      cam = g.stage.camera,
      W = innerWidth,
      H = innerHeight;
    const s = (v) => {
      const q = v.clone().project(cam);
      return [(q.x * 0.5 + 0.5) * W, (-q.y * 0.5 + 0.5) * H];
    };
    const h = s(g.pp.clone().setY(g.pp.y + 1)),
      a = s(g.aimPoint);
    return { x: a[0] - h[0], y: a[1] - h[1] };
  });
/** the stick that walks toward a world point (camera-relative, botdrive's rotation) */
const stickToward = (p, x, z) =>
  G(
    p,
    ([x, z]) => {
      const g = window.__G,
        yaw = g.stage.cam.yaw,
        c = Math.cos(yaw),
        s = Math.sin(yaw);
      const dx = x - g.pp.x,
        dz = z - g.pp.z,
        l = Math.hypot(dx, dz) || 1;
      return { sx: (dx * c - dz * s) / l, sz: (dx * s + dz * c) / l, d: l };
    },
    [x, z],
  );
/** the right stick that points at a world point on screen */
const stickAt = (p, x, y, z) =>
  G(
    p,
    ([x, y, z]) => {
      const g = window.__G,
        cam = g.stage.camera,
        W = innerWidth,
        H = innerHeight;
      const s = (v) => {
        const q = v.clone().project(cam);
        return [(q.x * 0.5 + 0.5) * W, (-q.y * 0.5 + 0.5) * H];
      };
      const h = s(g.pp.clone().setY(g.pp.y + 1)),
        t = s(g.pp.clone().set(x, y, z)),
        dx = t[0] - h[0],
        dy = t[1] - h[1],
        l = Math.hypot(dx, dy) || 1;
      return { x: dx / l, y: dy / l, ang: Math.atan2(dy, dx) };
    },
    [x, y, z],
  );
/** the nearest unopened crate (not a body) */
const nearestCrate = (p) =>
  G(p, () => {
    const g = window.__G;
    let best = null,
      bd = 1e9;
    for (const c of g.crates) {
      if (c.opened || c.kind === "body") continue;
      const d = Math.hypot(c.x - g.pp.x, c.z - g.pp.z);
      if (d < bd) {
        bd = d;
        best = { x: c.x, z: c.z, d };
      }
    }
    return best;
  });
/** a dummy's place and state */
const foeOf = (p, id) =>
  G(
    p,
    (id) => {
      const q = window.__G.enemies.find((k) => k.id === id);
      return q ? { x: q.p.x, y: q.p.y, z: q.p.z, down: q.down, hp: q.hp } : null;
    },
    id,
  );
/** knock a dummy out: the right stick on him, the trigger, X to reload when empty */
async function knockOut(p, id) {
  for (let i = 0; i < 60 && !(await foeOf(p, id))?.down; i++) {
    const q = await foeOf(p, id);
    if (!q) break;
    const s = await stickAt(p, q.x, q.y + 1, q.z);
    await axes(p, [0, 0, s.x, s.y]);
    if (await G(p, () => window.__G.mag === 0 && window.__G.reloadT < 0)) await tap(p, 2);
    await btn(p, 7, 1);
    await p.waitForTimeout(160);
    await btn(p, 7, 0);
    await p.waitForTimeout(60);
  }
  await axes(p, [0, 0, 0, 0]);
  return (await foeOf(p, id))?.down === true;
}
/** at a crate: A opens it, Y takes everything once searched, B closes */
async function lootHere(p, tag) {
  for (let k = 0; k < 3 && !(await G(p, () => !!document.querySelector(".lv"))); k++) {
    await tap(p, 0);
    await p.waitForTimeout(400);
  }
  log(await until(p, () => !!document.querySelector(".lv"), null, 3000), `${tag}A opens the crate`);
  await until(p, () => !window.__ui.lootDebug().them.includes("?"), null, 15000);
  await tap(p, 3);
  await p.waitForTimeout(300);
  await tap(p, 1);
  log(await until(p, () => !document.querySelector(".lv"), null, 1500), `${tag}Y takes, B closes`);
}
/** walk the raid's own path to a point with the stick (the thumb follows the game's route) */
async function raidWalk(p, x, z, near = 1.2, max = 25000) {
  const route = await G(p, ([x, z]) => window.__g.path(window.__G.pp.x, window.__G.pp.z, x, z), [x, z]);
  let wp = 0;
  const t = Date.now();
  while (Date.now() - t < max) {
    const s = await stickToward(p, x, z);
    if (s.d < near) break;
    while (route && wp < route.length - 1) {
      const w = await stickToward(p, route[wp].x, route[wp].z);
      if (w.d > 0.7) break;
      wp++;
    }
    const target = route?.[wp] ?? { x, z },
      m = await stickToward(p, target.x, target.z);
    await axes(p, [m.sx, m.sz, 0, 0]);
    await p.waitForTimeout(50);
  }
  await axes(p, [0, 0, 0, 0]);
  await p.waitForTimeout(200);
  return (await stickToward(p, x, z)).d < near + 0.5;
}
const shot = async (p, name) => {
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png` });
};

// ================================================================ focused checks (a quiet beach)
{
  const { p, errs } = await page("raid&dev&fresh&notutorial&peace&nofauna");
  log(
    (await capText(p, '.h3-weapons [data-cap="melee"]')) === "V",
    "keyboard keycaps until the pad is used",
    await capText(p, '.h3-weapons [data-cap="melee"]'),
  );
  // walking speed in sim time (a hitch on a busy machine drops wall-clock steps, not sim steps)
  const walk = async (tilt) => {
    const a = await G(p, () => ({ x: window.__G.pp.x, z: window.__G.pp.z, t: window.__G.raidT }));
    await axes(p, [tilt, 0, 0, 0]);
    await p.waitForTimeout(400);
    const b0 = await G(p, () => ({ x: window.__G.pp.x, z: window.__G.pp.z, t: window.__G.raidT }));
    await p.waitForTimeout(700);
    const b1 = await G(p, () => ({ x: window.__G.pp.x, z: window.__G.pp.z, t: window.__G.raidT }));
    await axes(p, [0, 0, 0, 0]);
    await p.waitForTimeout(300);
    return {
      moved: Math.hypot(b1.x - a.x, b1.z - a.z),
      speed: Math.hypot(b1.x - b0.x, b1.z - b0.z) / Math.max(1e-3, b1.t - b0.t),
    };
  };
  const full = await walk(1);
  log(full.moved > 0.5 && full.speed > 1.5, "the left stick walks", `${full.speed.toFixed(2)} u/s`);
  log(
    (await capText(p, '.h3-weapons [data-cap="melee"]')) === "RB",
    "glyphs switch to Xbox on the last device used",
    await capText(p, '.h3-weapons [data-cap="melee"]'),
  );
  log(
    await G(p, () => document.querySelector('.h3-ammo [data-cap="reload"]')?.classList.contains("face")),
    "Reload shows the X face button on the ammo pill",
  );
  // a small tilt walks slowly (analog)
  const small = await walk(0.35);
  log(
    small.speed > 0.1 && small.speed < full.speed * 0.6,
    "a small tilt walks slower",
    `${small.speed.toFixed(2)} u/s`,
  );
  // drift inside the dead zone: nothing moves
  const a0 = await G(p, () => ({ ...window.__G.intent.aimNdc })),
    d0 = await pos(p);
  await axes(p, [0.08, -0.06, -0.07, 0.09]);
  await p.waitForTimeout(1000);
  const a1 = await G(p, () => ({ ...window.__G.intent.aimNdc })),
    d1 = await pos(p);
  log(
    Math.hypot(d1.x - d0.x, d1.z - d0.z) < 0.02 && Math.hypot(a1.x - a0.x, a1.y - a0.y) < 0.005,
    "stick drift inside the dead zone moves nothing",
    JSON.stringify({
      move: Math.hypot(d1.x - d0.x, d1.z - d0.z).toFixed(3),
      aim: Math.hypot(a1.x - a0.x, a1.y - a0.y).toFixed(4),
    }),
  );
  // the right stick aims
  await axes(p, [0, 0, 0, -1]);
  await p.waitForTimeout(500);
  const up = await aimVec(p);
  await axes(p, [0, 0, -1, 0]);
  await p.waitForTimeout(500);
  const left = await aimVec(p);
  log(
    up.y < -60 && Math.abs(up.x) < Math.abs(up.y) * 0.35 && left.x < -60 && Math.abs(left.y) < Math.abs(left.x) * 0.35,
    "the right stick aims up, then left",
    JSON.stringify({ up, left }),
  );
  // steady at rest: hold the stick still and sample the aim for jitter
  // (measured against the hero on screen: the camera's follow may still be settling, which moves both together)
  const jitter = await G(p, async () => {
    const g = window.__G,
      out = [];
    for (let i = 0; i < 20; i++) {
      const h = g.pp
          .clone()
          .setY(g.pp.y + 1)
          .project(g.stage.camera),
        a = g.intent.aimNdc;
      out.push({ x: ((a.x - h.x) * innerWidth) / 2, y: ((a.y - h.y) * innerHeight) / 2 });
      await new Promise((r) => setTimeout(r, 16));
    }
    return out;
  });
  const spread = Math.max(...jitter.map((q) => Math.hypot(q.x - jitter[0].x, q.y - jitter[0].y)));
  log(spread < 0.75, "a held stick holds the aim still (no jitter)", `${spread.toFixed(3)} px`);
  await axes(p, [0, 0, 0, 0]);
  await shot(p, "pad-aim-left");
  // fire, reload, dash
  const mag0 = await G(p, () => window.__G.mag);
  await btn(p, 7, 1);
  await p.waitForTimeout(450);
  await btn(p, 7, 0);
  const mag1 = await G(p, () => window.__G.mag);
  log(mag1 < mag0, "the right trigger fires", `${mag0} -> ${mag1}`);
  await tap(p, 2);
  log(await until(p, () => window.__G.reloadT >= 0, null, 1000), "X reloads");
  await until(p, () => window.__G.reloadT < 0, null, 5000);
  const st0 = await G(p, () => window.__G.stamina);
  await axes(p, [0, 1, 0, 0]);
  await tap(p, 1, 60);
  const dashed = await until(p, () => window.__G.rollT >= 0 || window.__G.stamina < 95, null, 800);
  await axes(p, [0, 0, 0, 0]);
  log(dashed, "B dashes", `stamina ${st0.toFixed(0)}`);
  // a quick slot (dpad left = slot 3)
  await G(p, () => {
    window.__ui.give("bandage");
    window.__G.hp = 50;
    window.__ui.hud.health();
    window.__ui.hud.pack();
  });
  await p.waitForTimeout(200);
  await tap(p, 14);
  log(await until(p, () => window.__G.hp > 50, null, 4000), "the dpad's quick slot uses the bandage");
  // the pause screen with the pad
  await p.waitForTimeout(400);
  await tap(p, 9);
  log(await until(p, () => !!document.querySelector(".pause6"), null, 1000), "Start opens the pause screen");
  log(
    await G(p, () => document.querySelector('.pause6 [data-ctab="pad"]')?.classList.contains("on")),
    "Controls opens on the Controller tab after pad play",
  );
  await shot(p, "pad-pause");
  const f0 = await G(p, () => document.activeElement?.textContent);
  await tap(p, 13);
  await p.waitForTimeout(80);
  await tap(p, 13);
  const f1 = await G(p, () => document.activeElement?.textContent);
  log(f0 !== f1, "the dpad moves the focus", `${f0} -> ${f1}`);
  await tap(p, 5);
  log(
    await until(p, () => document.querySelector(".pause6 .stabs .on")?.textContent === "Graphics", null, 800),
    "RB switches to the next tab",
  );
  await tap(p, 1);
  log(await until(p, () => !document.querySelector(".pause6"), null, 800), "B closes it");
  // the loot screen: B closes, Y takes what's searched
  await G(p, () => window.__ui.crate("medical", ["bandage"]));
  await until(
    p,
    () => window.__ui.lootDebug().them.length > 0 && !window.__ui.lootDebug().them.includes("?"),
    null,
    9000,
  );
  const pack0 = await G(p, () => window.__G.pack.length);
  await tap(p, 3);
  log(await until(p, (n) => window.__G.pack.length > n, pack0, 2000), "Y takes everything searched");
  await tap(p, 1);
  log(await until(p, () => !document.querySelector(".lv"), null, 1000), "B closes the loot screen");
  log(!errs.length, "no console errors (quiet beach)", errs.join(" | "));
  await p.close();
}

// ================================================================ phase 2: the Tab and loot screens with the pad only
{
  const { p, errs } = await page("raid&dev&fresh&notutorial&peace&nofauna", 1280, 800);
  const dbg = () => G(p, () => window.__ui.lootDebug());
  const card = () => G(p, () => document.querySelector(".lv-card h3")?.textContent ?? null);
  await G(p, () => {
    const u = window.__ui,
      g = window.__G;
    u.clearPack();
    for (const id of ["leaf_vest", "brass_compass", "bandage", "banana"]) g.pack.push(u.own(id));
    u.hud.pack();
  });
  await tap(p, 8); // View: the pack (the binding "Open pack")
  log(await until(p, () => !!document.querySelector(".lv"), null, 1500), "View opens the Tab screen");
  log(
    (await dbg()).sel === "pack:0" && (await card()) === "Banana-Leaf Vest",
    "the pad starts on the first item with its card",
    JSON.stringify({ sel: (await dbg()).sel, card: await card() }),
  );
  await tap(p, 15);
  log(
    (await dbg()).sel === "pack:1" && (await card()) === "Brass Compass",
    "the d-pad moves the focus and the card follows",
    String(await card()),
  );
  await tap(p, 2); // X: pick it up
  log((await dbg()).moving === "pack:1", "X picks the item up to move it");
  await tap(p, 14);
  await tap(p, 0); // left, A: put it down there
  const swapped = (await dbg()).packCells;
  log(
    swapped[0] === "brass_compass~1" && swapped[1] === "leaf_vest~1",
    "A puts it down: the compass and vest swap pouch cells",
    JSON.stringify(swapped.slice(0, 2)),
  );
  const n0 = await G(p, () => window.__G.pack.length);
  await tap(p, 7); // RT on the focused compass: drop
  log(
    await until(
      p,
      (n) => window.__G.pack.length === n - 1 && !window.__G.pack.some((i) => i.startsWith("brass_compass")),
      n0,
      1000,
    ),
    "RT drops the focused item",
  );
  // The empty first cell loses focus. Reopen the pack to focus the first occupied cell, still the second pouch cell.
  await tap(p, 1);
  await tap(p, 8);
  log((await dbg()).sel === "pack:1" && (await card()) === "Banana-Leaf Vest", "reopening focuses the swapped vest");
  await tap(p, 0);
  log(await until(p, () => (window.__G.gear.body ?? "").startsWith("leaf_vest"), null, 4000), "A wears the vest");
  log(
    await padTo(p, '.lv-me [data-src="gun:0"]'),
    "the d-pad climbs into the equipment row",
    String((await dbg()).sel),
  );
  await tap(p, 0);
  log(
    await until(p, async () => (window.__ui.lootDebug().focus ?? "").startsWith("att:0."), null, 800),
    "A on a gun steps into its parts on the card",
    String((await dbg()).focus),
  );
  await tap(p, 1);
  log(
    (await dbg()).focus === "gun:0" && !!(await G(p, () => document.querySelector(".lv"))),
    "B steps back out to the gun, the screen stays",
  );
  await shot(p, "pad-tab");
  await tap(p, 5); // RB: Jobs
  log(
    await until(p, () => !!document.querySelector(".mb3-page .jlog6") && !document.querySelector(".lv"), null, 1000),
    "RB switches to the Jobs tab",
  );
  await tap(p, 5);
  log(await until(p, () => !!document.querySelector(".mv3"), null, 1500), "RB again: the Map");
  log(
    await G(p, () => !document.querySelector(".mb3-page")),
    "the d-pad up of the menus never opened or closed the map itself",
  );
  await tap(p, 4);
  await tap(p, 4);
  log(await until(p, () => !!document.querySelector(".lv"), null, 1500), "LB, LB: back to the Pack");
  await tap(p, 1);
  log(await until(p, () => !document.querySelector(".lv, .mb3-page, .mv3"), null, 1000), "B closes the menu");
  // the loot screen: walk the focus into the container and take one item with A
  await G(p, () => window.__ui.crate("medical", ["bandage", "brass_compass"]));
  await until(
    p,
    () => window.__ui.lootDebug().them.length > 0 && !window.__ui.lootDebug().them.includes("?"),
    null,
    12000,
  );
  for (let k = 0; k < 8 && !((await dbg()).focus ?? "").startsWith("them:"); k++) await tap(p, 15);
  const took = await G(p, () => window.__ui.lootDebug().them.length);
  log(
    ((await dbg()).focus ?? "").startsWith("them:"),
    "the d-pad crosses into the container",
    String((await dbg()).focus),
  );
  await tap(p, 0);
  log(await until(p, (n) => window.__ui.lootDebug().them.length === n - 1, took, 1500), "A takes the focused item");
  await tap(p, 1);
  log(!errs.length, "no console errors (Tab and loot with the pad)", errs.join(" | "));
  await p.close();
}

// ============================================================== phase 2: the vault's dialogue, job log and payout slip
{
  const { p, errs } = await openOnSave(
    b,
    BASE,
    {
      ...FULL_VAULT,
      quests: {
        ...FULL_VAULT.quests,
        active: [],
        tracked: null,
        unlocks: ["flag:salMovedIn", "npc:fence", "npc:sal"],
      },
    },
    { init: SHIM },
  );
  await p.waitForFunction(() => window.__G?.scene === "bunker" && window.__g?.home, null, { timeout: 120000 });
  await p.waitForTimeout(1500);
  const sal = await G(p, () => window.__g.home.stations().find((s) => s.id === "sal"));
  await G(p, ([x, z]) => window.__g.home.pos.set(x, 0, z + 1.6), [sal.x, sal.z]); // setup: stand at his desk
  await p.waitForTimeout(400);
  await tap(p, 0);
  const offer = p.locator('.talk-offer button[data-a="q:accept:sal_payroll"]');
  const lines = p.locator(".panel.npc .talk-sub .npc3-lines");
  log((await lines.isVisible()) && !(await offer.isVisible()), "A talks to Sal: the lines appear before the offer");
  const firstPage = await lines.getAttribute("data-page");
  for (let k = 0; k < 2 && (await lines.getAttribute("data-page")) === firstPage; k++) {
    await tap(p, 0);
    await p.waitForTimeout(140);
  }
  log(
    (await lines.getAttribute("data-page")) === String(Number(firstPage) + 1) && !(await offer.isVisible()),
    "A advances to the next line without taking the job",
  );
  await tap(p, 3); // Y: skip to the last page
  log(
    await until(p, () => document.querySelector(".panel.npc .npc3-lines")?.dataset.state === "end", null, 1500),
    "Y skips his lines to the end",
  );
  const acceptFocused = () => G(p, () => document.activeElement?.dataset?.a === "q:accept:sal_payroll");
  await readOn(p, () => tap(p, 0));
  log(
    (await offer.isVisible()) && (await acceptFocused()),
    "A opens the offer and Take the job has focus",
    await G(p, () => document.activeElement?.textContent ?? ""),
  );
  await tap(p, 14);
  const later = await G(p, () => document.activeElement?.hasAttribute("data-talk-later"));
  await tap(p, 15);
  log(later && (await acceptFocused()), "the d-pad moves to Not now and back to Take the job");
  await shot(p, "pad-talk");
  // The visible offer card keeps its accept row outside the scroll area.
  const side = () =>
    G(p, () => {
      const s = document.querySelector(".panel.npc .talk-offer .talk-card");
      return { end: s.scrollTop + s.clientHeight >= s.scrollHeight - 2, cue: s.classList.contains("cue") };
    });
  await tap(p, 12); // up into his panel; down then scrolls it before leaving it
  for (let k = 0; k < 30 && !(await side()).end; k++) await tap(p, 13);
  const end = await side();
  log(end.end && !end.cue, "the d-pad reaches the end of Sal's panel, and the scroll cue goes", JSON.stringify(end));
  for (let k = 0; k < 30 && !(await acceptFocused()); k++) {
    await tap(p, 13); // the pinned button sits below his panel
  }
  await tap(p, 0);
  log(await until(p, () => window.__G.save.quests.active.includes("sal_payroll"), null, 1500), "A takes the job");
  log(await backToClosed(p), "B closes the dialogue");
  await p.waitForTimeout(300);
  await tap(p, 8); // View: the job log in the vault
  log(
    await until(
      p,
      () =>
        /Foreman's Payroll/.test(document.querySelector('.panel.qlog[data-part="jobs"]')?.textContent ?? "") &&
        !document.querySelector(".lv"),
      null,
      1500,
    ),
    "View opens the vault's job log",
    await G(p, () =>
      JSON.stringify({ panel: document.querySelector("#ui > .panel")?.className ?? null, scene: window.__G.scene }),
    ),
  );
  await tap(p, 5);
  log(await until(p, () => document.querySelector(".panel.qlog")?.dataset.part === "notes", null, 1000), "RB: Notes");
  await tap(p, 13);
  log(await G(p, () => !!document.activeElement?.closest(".jlog6")), "the d-pad focuses a note");
  await tap(p, 1);
  log(await until(p, () => !document.querySelector("#ui > .panel"), null, 1000), "B closes the log");
  await tap(p, 8);
  await tap(p, 4);
  log(await until(p, () => !!document.querySelector(".lv"), null, 1000), "LB from the vault's job log opens the pack");
  await tap(p, 1);
  await G(p, () => window.__ui.slip(false));
  await until(p, () => !!document.querySelector(".panel.result .slip6"), null, 2000);
  await tap(p, 0);
  await tap(p, 0);
  log(
    await until(p, () => !document.querySelector(".panel.result"), null, 1500),
    "A, A: Continue closes the payout slip",
  );
  log(!errs.length, "no console errors (vault screens with the pad)", errs.join(" | "));
  await p.close();
}

// ============================================================== phase 3: the vault's stations, the Express, build mode
async function vaultPage(save) {
  const out = await openOnSave(b, BASE, save, { init: SHIM });
  await out.p.waitForFunction(() => window.__G?.scene === "bunker" && window.__g?.home, null, { timeout: 120000 });
  await out.p.waitForTimeout(1500);
  return out;
}
/** walk-free setup: stand where the station's prompt shows (each side of it in turn) */
async function standAt(p, id, label) {
  const st = await G(p, (id) => window.__g.home.stations().find((s) => s.id === id), id);
  if (!st) return false;
  for (const [dx, dz] of [
    [0, 1.6],
    [0, -1.6],
    [1.6, 0],
    [-1.6, 0],
    [0, 2.4],
    [2.4, 0],
    [-2.4, 0],
  ]) {
    await G(p, ([x, z]) => window.__g.home.pos.set(x, 0, z), [st.x + dx, st.z + dz]);
    await p.waitForTimeout(250);
    const t = await G(p, () => document.querySelector("#hp.on")?.textContent ?? "");
    if (t.includes(label)) return true;
  }
  return false;
}
/** the focused control: its text, and whether the focus ring shows */
const focused = (p) =>
  G(p, () => {
    const el = document.activeElement;
    if (!el || el === document.body) return null;
    const cs = getComputedStyle(el);
    return {
      text: (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40),
      ring: cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2,
      in: el.closest(".st6, .talk-side, .bld3, .creator, .c6-stage")?.className ?? "",
      // every control spends (a price): the plate itself takes the focus (ui/menunav.ts focusFirst)
      plate: el.matches(".panel"),
    };
  });
{
  const { p, errs } = await vaultPage(FULL_VAULT);
  await tap(p, 13); // any pad input: the glyphs switch to the pad
  log(
    await until(p, () => document.querySelector('.home-hint [data-cap="build"]')?.classList.contains("face")),
    "the vault's keys show pad glyphs (View, Y)",
    await G(p, () => document.querySelector(".home-hint")?.textContent ?? ""),
  );
  // the workbench: A opens it, the focus ring is on its first control at once, the d-pad moves, B closes
  log(await standAt(p, "bench", "Workbench"), "stand at the workbench (setup)");
  await tap(p, 0);
  log(await until(p, () => !!document.querySelector(".panel.station .st6")), "A opens the workbench plate (v6)");
  const f0 = await focused(p);
  log(
    !!f0 && ((/st6/.test(f0.in) && f0.ring) || f0.plate),
    "the plate takes the focus at once (its first control, or the plate when every control spends)",
    JSON.stringify(f0),
  );
  await tap(p, 13);
  let f1 = await focused(p);
  if (f1?.text === f0?.text) {
    await tap(p, 12); // the focus opened on the last control: up instead
    f1 = await focused(p);
  }
  log(!!f1 && f1.text !== f0?.text && f1.ring, "the d-pad moves the focus", `${f0?.text} -> ${f1?.text}`);
  log(
    await G(p, () => {
      const b = document.querySelector('.back-chip.on [data-padbtn="1"]'),
        k = document.querySelector('.back-chip.on [data-cap="menu"]');
      return !!b && getComputedStyle(b).display !== "none" && (!k || getComputedStyle(k).display === "none");
    }),
    "Close shows B, not Esc, with the pad",
  );
  const reach = await G(p, () => window.__ui.padReach(".panel.station .st6"));
  log(
    reach && !reach.missed.length && !reach.mouseOnly.length,
    "every control on the plate is in the d-pad's reach",
    JSON.stringify(reach),
  );
  await shot(p, "pad-bench");
  // the keyboard on the same plate: the arrow keys move the same focus, with its ring
  const k0 = await focused(p);
  await p.keyboard.press("ArrowDown");
  let k1 = await focused(p);
  if (k1?.text === k0?.text) {
    await p.keyboard.press("ArrowUp");
    k1 = await focused(p);
  }
  log(
    !!k1 && k1.text !== k0?.text && k1.ring && /st6/.test(k1.in),
    "the arrow keys move the focus too",
    `${k0?.text} -> ${k1?.text}`,
  );
  await shot(p, "kb-bench");
  await tap(p, 1);
  log(await until(p, () => !document.querySelector("#ui > .panel"), null, 1000), "B closes the plate");
  // the Fence: his counter is his side panel; the d-pad reaches Sell, and everything on it
  log(await standAt(p, "sell", "Fence"), "stand at the Fence's window (setup)");
  await tap(p, 0);
  await until(p, () => !!document.querySelector(".panel.fence .talk-side"));
  const fr = await G(p, () => window.__ui.padReach(".panel.fence"));
  log(
    fr && !fr.missed.length && !fr.mouseOnly.length,
    "every control at the Fence is in the d-pad's reach",
    JSON.stringify(fr),
  );
  log(await backToClosed(p), "B closes the Fence");
  // the Banana Express: A on a card, the confirm's Launch focused first, right to Back, A goes back, B closes
  log(await standAt(p, "deploy", "Banana Express"), "stand at the pod (setup)");
  await tap(p, 0);
  log(await until(p, () => !!document.querySelector(".panel.dest .dcard")), "A opens the Banana Express");
  const d0 = await focused(p);
  log(!!d0 && /Exile Beach/.test(d0.text) && d0.ring, "the first destination has the focus", JSON.stringify(d0));
  const er = await G(p, () => window.__ui.padReach(".panel.dest"));
  log(er && !er.missed.length && !er.mouseOnly.length, "every destination is in the d-pad's reach", JSON.stringify(er));
  await tap(p, 0);
  log(await until(p, () => !!document.querySelector(".panel.dest.confirm")), "A picks it: the confirm");
  // the affordance standard (fable/ui-affordance 5.5): a screen never opens on a control that starts a raid, so the
  // confirm opens on Back and Launch is one press to its left
  const c0 = await focused(p);
  log(/Back/.test(c0?.text ?? ""), "Back has the focus (never Launch)", c0?.text);
  await tap(p, 14);
  const c1 = await focused(p);
  log(/Launch/.test(c1?.text ?? ""), "the d-pad reaches Launch", c1?.text);
  await shot(p, "pad-express");
  await tap(p, 15);
  await tap(p, 0);
  log(
    await until(p, () => !!document.querySelector(".panel.dest:not(.confirm) .dcard")),
    "A on Back: the destinations again",
  );
  await tap(p, 1);
  log(await until(p, () => !document.querySelector("#ui > .panel"), null, 1000), "B closes the Express");
  // build mode: Y opens it, the d-pad reaches the Potted Palm, A picks it, the stick and d-pad place, X turns, A builds
  await G(p, () => window.__g.home.pos.set(0, 0, -4));
  await p.waitForTimeout(300);
  await tap(p, 3);
  log(await until(p, () => !!document.querySelector(".bld3")), "Y opens build mode");
  log(
    await G(
      p,
      () =>
        !!document.querySelector('.bld3-keys [data-padbtn="4"]') &&
        getComputedStyle(document.querySelector('.bld3-keys [data-padbtn="4"]')).display !== "none",
    ),
    "the keys bar shows LB and RB for Select",
  );
  const br = await G(p, () => window.__ui.padReach(".bld3"));
  log(
    br && !br.missed.length && !br.mouseOnly.length,
    "every control in build mode is in the d-pad's reach",
    JSON.stringify(br),
  );
  let palm = false;
  for (let k = 0; k < 40 && !palm; k++) {
    const f = await G(p, () => ({
      b: document.activeElement?.dataset?.b,
      sum: document.activeElement?.tagName === "SUMMARY",
      open: document.querySelector(".bmore")?.open,
    }));
    if (f.b === "plant") palm = true;
    else if (f.sum && !f.open) await tap(p, 0);
    else await tap(p, 13);
  }
  log(palm, "the d-pad reaches the Potted Palm in All blueprints");
  await tap(p, 0);
  log(await until(p, () => window.__g.home.build.state().mode === "place"), "A picks it: placing");
  const cf0 = await G(p, () => window.__g.home.build.state().cursor);
  await axes(p, [0.8, 0, 0, 0]);
  await p.waitForTimeout(500);
  await axes(p, [0, 0, 0, 0]);
  await p.waitForTimeout(200);
  const cf1 = await G(p, () => window.__g.home.build.state().cursor);
  log(cf1.x !== cf0.x || cf1.z !== cf0.z, "the left stick moves the ghost", `${cf0.x},${cf0.z} -> ${cf1.x},${cf1.z}`);
  await tap(p, 14);
  await p.waitForTimeout(150);
  const cf2 = await G(p, () => window.__g.home.build.state().cursor);
  log(
    Math.abs(cf2.x - cf1.x) + Math.abs(cf2.z - cf1.z) === 1,
    "the d-pad nudges it one cell",
    `${cf1.x},${cf1.z} -> ${cf2.x},${cf2.z}`,
  );
  const r0 = await G(p, () => window.__g.home.build.state().rot);
  await tap(p, 2);
  log((await G(p, () => window.__g.home.build.state().rot)) === ((r0 + 1) & 3), "X turns it");
  for (let k = 0; k < 12 && !(await G(p, () => window.__g.home.build.state().cursor.ok)); k++) await tap(p, 15);
  await shot(p, "pad-build-place");
  const n0 = await G(p, () => window.__G.save.base.items.length);
  await tap(p, 0);
  log(
    await until(
      p,
      (n0) => window.__G.save.base.items.length === n0 + 1 && window.__g.home.build.state().mode === "browse",
      n0,
    ),
    "A builds the palm",
  );
  await tap(p, 5);
  log(await until(p, () => window.__g.home.build.state().selected !== null), "RB selects a built facility");
  const sf = await focused(p);
  log(/Move/.test(sf?.text ?? "") && sf.ring, "its Move button has the focus", sf?.text);
  await shot(p, "pad-build-select");
  await tap(p, 0);
  log(await until(p, () => window.__g.home.build.state().mode === "move"), "A on Move: moving it");
  await tap(p, 1);
  log(await until(p, () => window.__g.home.build.state().mode === "browse"), "B cancels the move");
  await tap(p, 1);
  log(await until(p, () => window.__g.home.build.state().selected === null), "B lets go of the selection");
  await tap(p, 1);
  log(await until(p, () => !document.querySelector(".bld3")), "B leaves build mode");
  await tap(p, 3);
  await until(p, () => !!document.querySelector(".bld3"));
  await tap(p, 3);
  log(await until(p, () => !document.querySelector(".bld3")), "Y opens and closes build mode");
  log(!errs.length, "no console errors (stations, Express, build mode with the pad)", errs.join(" | "));
  await p.close();
}

// ============================================================== phase 3: a heal onto a quick slot from the Tab screen
{
  const { p, errs } = await page("raid&dev&fresh&notutorial&peace&nofauna");
  await G(p, () => {
    window.__ui.give("bandage");
    window.__ui.give("smoothie");
  });
  await p.waitForTimeout(300);
  const slotOf = (id) =>
    G(p, (id) => [...document.querySelectorAll(".h3-q")].findIndex((q) => q.title && q.title.includes(id)), id);
  await tap(p, 8); // View: the Tab screen
  await until(p, () => !!document.querySelector(".lv .lv-hot"));
  const i = await G(p, () => window.__G.pack.findIndex((x) => x.startsWith("smoothie")));
  log(await padTo(p, `.lv [data-src="pack:${i}"]`), "the d-pad reaches the smoothie in the pack");
  await tap(p, 2); // X: pick it up
  log(
    await until(p, () => document.querySelectorAll(".lv-hot .c6.drop-ok").length === 6),
    "X picks it up: all six quick slots show they take it",
  );
  log(await padTo(p, '.lv-hot [data-drop="hot:3"]'), "the d-pad reaches quick slot 6");
  await tap(p, 0);
  log(
    await until(p, () =>
      /Smoothie/.test(document.querySelector('.lv-hot [data-drop="hot:3"]')?.getAttribute("aria-label") ?? ""),
    ),
    "A puts it on slot 6",
    await G(p, () => document.querySelector('.lv-hot [data-drop="hot:3"]')?.getAttribute("aria-label")),
  );
  await shot(p, "pad-hotbar-bind");
  // the keyboard: a quick-slot key over the bandage puts it on that slot
  const j = await G(p, () => window.__G.pack.findIndex((x) => x.startsWith("bandage")));
  const bb = await p.locator(`.lv [data-src="pack:${j}"]`).boundingBox();
  await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await p.waitForTimeout(200);
  await p.keyboard.press("Digit8");
  log(
    await until(p, () =>
      /Bandage/i.test(document.querySelector('.lv-hot [data-drop="hot:5"]')?.getAttribute("aria-label") ?? ""),
    ),
    "the keyboard: 8 over the bandage puts it on slot 8",
  );
  await tap(p, 1);
  await until(p, () => !document.querySelector(".lv"));
  log(
    await until(p, () => /Smoothie/.test(document.querySelectorAll(".h3-q")[3]?.title ?? ""), null, 2000),
    "the HUD's slot 6 shows the smoothie",
    String(await slotOf("Smoothie")),
  );
  log(!errs.length, "no console errors (quick slots with the pad)", errs.join(" | "));
  await p.close();
}

// ============================================================== phase 3: the creator from the mirror, pad only
/** walk the focus to the control matching sel with real d-pad presses, toward it each time (it must be reachable) */
async function padTo(p, sel, max = 30) {
  for (let k = 0; k < max; k++) {
    const d = await G(
      p,
      (sel) => {
        const t = document.querySelector(sel),
          a = document.activeElement;
        if (!t) return "gone";
        if (a === t) return "here";
        const tr = t.getBoundingClientRect(),
          ar = a && a !== document.body ? a.getBoundingClientRect() : { left: 0, top: 0, right: 0, bottom: 0 };
        const dx = (tr.left + tr.right - ar.left - ar.right) / 2,
          dy = (tr.top + tr.bottom - ar.top - ar.bottom) / 2;
        return Math.abs(dy) > Math.abs(dx) * 0.6 ? (dy > 0 ? "down" : "up") : dx > 0 ? "right" : "left";
      },
      sel,
    );
    if (d === "here") return true;
    if (d === "gone") return false;
    await tap(p, { up: 12, down: 13, left: 14, right: 15 }[d]);
  }
  return false;
}
{
  const { p, errs } = await vaultPage(FULL_VAULT);
  log(await standAt(p, "mirror", "Dressing mirror"), "stand at the Dressing Mirror (setup)");
  await tap(p, 0);
  log(
    await until(p, () => window.__G.scene === "creator" && !!document.querySelector(".creator .cats")),
    "A opens the creator (v6)",
  );
  const c0 = await focused(p);
  log(!!c0 && /Presets/.test(c0.text) && c0.ring, "the picked category has the focus at once", JSON.stringify(c0));
  await tap(p, 5);
  await tap(p, 5);
  log(
    await until(p, () => document.querySelector('.creator [data-tab="face"]')?.getAttribute("aria-pressed") === "true"),
    "RB, RB: Face",
  );
  const reach = await G(p, () => window.__ui.padReach(".creator"));
  log(
    reach && !reach.missed.length && !reach.mouseOnly.length,
    "every option in Face is in the d-pad's reach",
    JSON.stringify(reach),
  );
  log(await padTo(p, '.creator .opt[data-v="round"]'), "the d-pad walks to the Round glasses");
  await tap(p, 0);
  const kit = () => G(p, () => window.__G.save.look);
  const shown = () => G(p, () => window.__G.players[0].rig.root.getObjectByName("shades")?.userData.mesh ?? null);
  await p.waitForTimeout(200);
  log((await shown()) === "c_round", "A picks them: he wears the round glasses", await shown());
  log(await padTo(p, '.creator .sw[data-k="x.kit.glasses.main"][data-v="#c9302c"]'), "the d-pad reaches the red frame");
  await tap(p, 0);
  await shot(p, "pad-creator-face");
  log(await padTo(p, '.creator input[data-k="eyes.spacing"]'), "the d-pad reaches Eye spacing");
  const s0 = await G(p, () => Number(document.querySelector('.creator input[data-k="eyes.spacing"]').value));
  await tap(p, 15);
  await tap(p, 15);
  const s1 = await G(p, () => Number(document.querySelector('.creator input[data-k="eyes.spacing"]').value));
  log(s1 > s0 + 0.02, "right moves the slider", `${s0} -> ${s1}`);
  const y0 = await G(p, () => window.__G.players[0].rig.root.rotation.y);
  await axes(p, [0, 0, 1, 0]);
  await p.waitForTimeout(500);
  await axes(p, [0, 0, 0, 0]);
  await p.waitForTimeout(300);
  const y1 = await G(p, () => window.__G.players[0].rig.root.rotation.y);
  log(Math.abs(y1 - y0) > 0.3, "the right stick turns him", `${y0.toFixed(2)} -> ${y1.toFixed(2)}`);
  await tap(p, 3);
  await p.waitForTimeout(800);
  const y2 = await G(p, () => window.__G.players[0].rig.root.rotation.y);
  log(Math.abs(y2 - y1) > 0.2, "Y turns him back to the front", `${y1.toFixed(2)} -> ${y2.toFixed(2)}`);
  // Your suit: the Tuxedo and no hat
  await tap(p, 5);
  log(
    await until(
      p,
      () => document.querySelector('.creator [data-tab="outfit"]')?.getAttribute("aria-pressed") === "true",
    ),
    "RB: Your suit",
  );
  log(await padTo(p, '.creator .opt[data-v="tux"]'), "the d-pad walks to the Tuxedo");
  await tap(p, 0);
  log(await padTo(p, '.creator .pill[data-k="x.kit.hat.style"][data-v="none"]'), "the d-pad reaches Hat: None");
  await tap(p, 0);
  log(
    await G(p, () => !window.__G.players[0].rig.root.getObjectByName("bowler")),
    "Hat: None hides the bowler (it stays worn, with its stats)",
  );
  await shot(p, "pad-creator-suit");
  await tap(p, 1);
  log(/Your suit/.test((await focused(p))?.text ?? ""), "B: back to the category", (await focused(p))?.text);
  await tap(p, 1);
  log(/Done/.test((await focused(p))?.text ?? ""), "B again: the confirm has the focus", (await focused(p))?.text);
  await tap(p, 0);
  log(await until(p, () => window.__G.scene === "bunker", null, 5000), "A on Done: back in the vault");
  const sv = await kit();
  const k = sv.x?.kit ?? {};
  log(
    k.glasses?.style === "round" && k.glasses?.main === "#c9302c" && k.hat?.style === "none" && sv.x?.jacket === "tux",
    "the kit is saved: round red glasses, no hat, the tux",
    JSON.stringify({ kit: k, jacket: sv.x?.jacket }),
  );
  const worn = await G(p, () => window.__G.save.gear);
  const type = (inst) => (inst ? inst.split(/[#@~]/)[0] : null);
  log(
    type(worn.head) === "bowler" && type(worn.face) === "shades" && type(worn.back) === "satchel",
    "the bound kit still sits in its slots (stats unchanged)",
    JSON.stringify(worn),
  );
  log(!errs.length, "no console errors (the creator with the pad)", errs.join(" | "));
  await p.close();
}

// ============================================================== phase 3: the gamepad-only proof
// One full loop with the pad and nothing else: the vault (walk to the mirror), the creator (new glasses, Done), the
// Banana Express (walk to the pod, pick Exile Beach, Launch), the raid (a crate looted, a still dummy knocked out with
// stick aim and the trigger, a heal from quick slot 3, walk to an open exit and stand in it), and home: the payout
// slip continued with A. Setup only: the save, the dummy, and a scratch so the heal has something to heal.
/** hold the left stick toward a vault point until the prompt names the station (or we're there) */
async function vaultWalk(p, x, z, label, max = 12000) {
  const t = Date.now();
  while (Date.now() - t < max) {
    const s = await G(
      p,
      ([x, z, label]) => {
        const g = window.__G,
          at = window.__g.home.pos,
          yaw = g.stage.cam.yaw,
          c = Math.cos(yaw),
          sn = Math.sin(yaw);
        const dx = x - at.x,
          dz = z - at.z,
          l = Math.hypot(dx, dz) || 1;
        const here = label && (document.querySelector("#hp.on")?.textContent ?? "").includes(label);
        return { sx: (dx * c - dz * sn) / l, sz: (dx * sn + dz * c) / l, d: l, here };
      },
      [x, z, label],
    );
    if (s.here || s.d < 0.5) break;
    await axes(p, [s.sx, s.sz, 0, 0]);
    await p.waitForTimeout(60);
  }
  await axes(p, [0, 0, 0, 0]);
  await p.waitForTimeout(250);
  return label ? (await G(p, () => document.querySelector("#hp.on")?.textContent ?? "")).includes(label) : true;
}
{
  const { p, errs } = await openOnSave(b, BASE, FULL_VAULT, { init: SHIM, query: "dev&nofauna&peace" });
  const cast = VIDEO ? await startCast(p.context(), p, { width: 1280, height: 800 }) : null;
  await p.waitForFunction(() => window.__G?.scene === "bunker" && window.__g?.home, null, { timeout: 120000 });
  await p.waitForTimeout(1500);
  // the vault: walk to the mirror and change the glasses
  const st = await G(p, () => window.__g.home.stations());
  const mirror = st.find((q) => q.id === "mirror"),
    pod = st.find((q) => q.id === "deploy");
  log(await vaultWalk(p, mirror.x + 1, mirror.z + 0.4, "Dressing mirror"), "loop: the stick walks to the mirror");
  // the body is drawn where he is (it stayed by the pod before UI v6 phase 3: stale rig matrices in the vault)
  const drawnAt = () =>
    G(p, () => {
      const r = window.__G.players[0].rig;
      let body = null;
      r.root.traverse((o) => {
        if (o.isSkinnedMesh && o.parent?.name === "MonkeyRig") body = o;
      });
      const w = body.getWorldPosition(body.position.clone());
      return Math.hypot(w.x - r.root.position.x, w.z - r.root.position.z);
    });
  log((await drawnAt()) < 0.3, "loop: his body is drawn where he walked to", (await drawnAt()).toFixed(2));
  await tap(p, 0);
  log(await until(p, () => window.__G.scene === "creator"), "loop: A opens the creator");
  await tap(p, 5);
  await tap(p, 5);
  await padTo(p, '.creator .opt[data-v="wide"]');
  await tap(p, 0);
  await tap(p, 1);
  await tap(p, 1);
  await tap(p, 0);
  log(
    await until(p, () => window.__G.scene === "bunker" && window.__G.save.look.x?.kit?.glasses?.style === "wide"),
    "loop: wide visor picked, B, B, A: back in the vault",
  );
  await shot(p, "loop-1-vault");
  // the Banana Express
  log(await vaultWalk(p, pod.x, pod.z + 1.6, "Banana Express"), "loop: the stick walks to the pod");
  await tap(p, 0);
  await until(p, () => !!document.querySelector(".panel.dest .dcard"));
  await tap(p, 0); // Exile Beach has the focus
  await until(p, () => !!document.querySelector(".panel.dest.confirm"));
  await tap(p, 14); // the confirm opens on Back: left to Launch
  await tap(p, 0);
  log(await until(p, () => window.__G.scene === "raid", null, 30000), "loop: A, A, left, A: launched to Exile Beach");
  await p.waitForTimeout(2500);
  await shot(p, "loop-2-raid");
  // the nearest way home this raid opened (the hatch or a return tube: world/exit-pick.ts draws them per raid)
  const hatch = await G(p, () => {
    const me = window.__G.pp;
    const open = window.__g.exits().filter((e) => e.open && /hatch|tube/.test(e.kind));
    return open.sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))[0];
  });
  // loot: the nearest crate
  const crate = await nearestCrate(p);
  log(!!crate && (await raidWalk(p, crate.x, crate.z, 1.4)), "loop: the stick walks to the nearest crate");
  await lootHere(p, "loop: ");
  // fight: a still dummy ahead (setup), stick aim and the trigger
  // a clear spot 6 u away in plain sight (the crate we just emptied may stand in the way of "straight ahead")
  const at = await G(p, () => {
    const g = window.__G,
      w = window.__g;
    for (let k = 0; k < 16; k++) {
      const f = g.aimYaw + (k * Math.PI) / 8,
        x = g.pp.x + Math.sin(f) * 6,
        z = g.pp.z + Math.cos(f) * 6;
      if (w.walkable(x, z) && w.los(g.pp.x, g.pp.z, x, z)) return { x, z };
    }
    return { x: g.pp.x + Math.sin(g.aimYaw) * 6, z: g.pp.z + Math.cos(g.aimYaw) * 6 };
  });
  const id = await G(p, ([x, z]) => window.__ui.dummy(x, z, 30, true), [at.x, at.z]);
  log(await knockOut(p, id), "loop: stick aim and the trigger knock the dummy out");
  await shot(p, "loop-3-fight");
  // heal: a scratch (setup) and a bandage on quick slot 3 (setup: give), used with the d-pad's left
  await G(p, () => {
    window.__ui.give("bandage");
    window.__G.hp = window.__G.maxHp - 20;
  });
  await p.waitForTimeout(400);
  const hp0 = await G(p, () => window.__G.hp);
  await tap(p, 14);
  log(await until(p, (h) => window.__G.hp > h, hp0, 6000), "loop: the d-pad's left uses quick slot 3: healed");
  // extract: to the nearest open exit, stand in it
  log(await raidWalk(p, hatch.x, hatch.z, 0.8, 70000), "loop: the stick walks to an open exit");
  log(await until(p, () => window.__G.scene === "bunker", null, 25000), "loop: standing in the exit: home");
  log(await until(p, () => !!document.querySelector(".panel.result"), null, 5000), "loop: the payout slip");
  await p.waitForTimeout(1500); // the arrival's fade
  await shot(p, "loop-4-slip");
  for (let k = 0; k < 4 && (await G(p, () => !!document.querySelector(".panel.result"))); k++) {
    await tap(p, 0);
    await p.waitForTimeout(300);
  }
  log(await until(p, () => !document.querySelector(".panel.result"), null, 3000), "loop: A continues: the vault");
  log((await drawnAt()) < 0.3, "loop: home again, his body is drawn where he stands", (await drawnAt()).toFixed(2));
  await shot(p, "loop-5-home");
  log(!errs.length, "loop: no console errors over the whole loop", errs.join(" | "));
  if (cast) await cast.stop(`${VIDEO}/padloop.webm`);
  await p.close();
}

// ================================================================ a short raid with the pad only
{
  const { p, errs } = await page("raid&dev&fresh&notutorial&nofauna", 1280, 800);
  // setup only: a still bandit-sized dummy 7 u ahead and a bit off to the side of where the stick will point
  const at = await G(p, () => {
    const g = window.__G,
      f = g.aimYaw;
    return { x: g.pp.x + Math.sin(f) * 7 + Math.cos(f) * 0.9, z: g.pp.z + Math.cos(f) * 7 - Math.sin(f) * 0.9 };
  });
  const id = await G(p, ([x, z]) => window.__ui.dummy(x, z, 30, true), [at.x, at.z]);
  await p.waitForTimeout(300);
  const e = () => foeOf(p, id);
  const t = await e();
  // aim assist: point the stick 6 deg off him; the aim settles nearer him than the stick
  const aim = await stickAt(p, t.x, t.y + 1, t.z),
    off = aim.ang + (6 * Math.PI) / 180;
  await axes(p, [0, 0, Math.cos(off), Math.sin(off)]);
  await p.waitForTimeout(600);
  const v = await aimVec(p),
    got = Math.atan2(v.y, v.x);
  const dAim = (Math.abs(Math.atan2(Math.sin(got - aim.ang), Math.cos(got - aim.ang))) * 180) / Math.PI;
  log(
    dAim < 4.6,
    "the aim assist pulls a stick 6 deg off a target toward him",
    `${dAim.toFixed(1)} deg off after assist`,
  );
  // knock him out: trigger held, re-aiming as he is hit, reloading with X when empty
  log(await knockOut(p, id), "stick aim and the trigger knock out the dummy");
  await btn(p, 7, 0);
  await shot(p, "pad-raid-fight");
  // walk to the nearest unopened crate with the stick and loot it
  // the route is the game's own path (world/grid.ts); the stick follows it the way a player's thumb would
  const crate = await nearestCrate(p);
  const reached = !!crate && (await raidWalk(p, crate.x, crate.z, 1.5));
  log(reached, "the left stick walks to the nearest crate", crate ? `${crate.d.toFixed(1)} u away` : "no crate");
  if (reached) await lootHere(p, "");
  // leave: Start, down to Leave the raid, A twice
  await tap(p, 9);
  await until(p, () => !!document.querySelector(".pause6"), null, 1000);
  for (let k = 0; k < 4 && !(await G(p, () => document.activeElement?.dataset?.a === "quit")); k++) {
    await tap(p, 13);
    await p.waitForTimeout(60);
  }
  await tap(p, 0);
  await p.waitForTimeout(150);
  await tap(p, 0);
  log(await until(p, () => window.__G.scene === "bunker", null, 20000), "Leave the raid with A, A: home to the vault");
  log(!errs.length, "no console errors (pad-only raid)", errs.join(" | "));
  await p.close();
}
await b.close();
console.log(`\n${failed ? `${failed} failed` : "all passed"} (${passed} passed)`);
process.exit(failed ? 1 : 0);
