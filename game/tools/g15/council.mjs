/* eslint-disable max-lines -- standalone G1.5 visual review capture script */
// G1.5 council packet captures (research/look/G1_5_council): 1920x1080 PNG at the default camera on the built game.
//   node tools/g15/council.mjs <outdir> [part,...]     BASE=http://127.0.0.1:5358 (never 5318 or 5340)
// parts: areas combat ui vault creator
//   areas   every demo area: the hero teleported to a walkable spot, enemies frozen where they stand (wakeAt), fauna
//           live
//   combat  an armed wild monkey firing (tracer), the Hired Guns pair moving on you, the pirate landing, a boar charge,
//           the boss fight with escorts, a headshot crit (marker + number), reload ring and bar, dash ghosts, a long
//           gun
//   ui      raid HUD (two guns, quick slots, tracker), Tab, loot mid-search, settings, ?tune, M map
//           surface/pins/underground, the minimap
//   vault   empty, built up, build mode, the Banana Express board
//   creator the character creator on a brand-new save, and turned by a drag
// Setup (teleports, freezing, hand-outs) goes through the ?dev hooks; keys and the mouse are real. Slow motion (?ts=)
// only where a fast event (a tracer, a crit number, a dash) would otherwise fall between two screenshots.
// Writes <outdir>/<name>.png and <outdir>/log[_parts].json (states and positions behind each frame).
import { chromium } from "playwright-core";
import fs from "node:fs";
const [OUT = "/tmp/bv-g15/shots", onlyArg = ""] = process.argv.slice(2);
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
const log = {},
  errs = [];
const QUIET = ".h3-banner,.h3-help{display:none!important}";

async function open(query = "", savePatch = null) {
  const ctx = await b.newContext({ viewport: { width: W, height: H } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(String(e)));
  if (savePatch) {
    await p.goto(`${BASE}/game.html?dev&fresh`);
    await p.waitForFunction(() => window.__G?.save, null, { timeout: 120000 });
    await p.evaluate((pt) => {
      const s = window.__G.save;
      localStorage.setItem("bv_g1", JSON.stringify({ ...s, ...pt, quests: { ...s.quests, ...(pt.quests ?? {}) } }));
    }, savePatch);
    await p.goto(`${BASE}/game.html?dev&raid=1&${query}`);
  } else await p.goto(`${BASE}/game.html?fresh=1&raid=1&dev&${query}`);
  await p.waitForFunction(() => window.__g?.G?.scene === "raid" && window.__ui, null, { timeout: 120000 });
  await p.waitForTimeout(2000);
  p.ctx = ctx;
  return p;
}
const ev = (p, fn, arg) => p.evaluate(fn, arg);
const shot = async (p, name, wait = 0) => {
  if (wait) await p.waitForTimeout(wait);
  await p.screenshot({ path: `${OUT}/${name}.png` });
  console.log("shot", name);
};
const quiet = (p) => p.addStyleTag({ content: QUIET });
/** every non-fauna enemy stands still (except the groups listed); the hero cannot be bonked */
const freeze = (p, keep = []) =>
  ev(
    p,
    (keep) => {
      const G = window.__g.G;
      for (const e of G.enemies)
        if (!e.fauna && !keep.includes(e.group)) {
          e.wakeAt = 1e9;
          e.active = false;
        }
      if (!window.__immortal) {
        window.__immortal = true;
        const f = () => {
          G.hp = Math.max(G.hp, G.maxHp * 0.8);
          requestAnimationFrame(f);
        };
        requestAnimationFrame(f);
      }
    },
    keep,
  );
/** the nearest walkable spot to x, z (optionally with a clear line to a point) */
const tpNear = (p, x, z, los = null) =>
  ev(
    p,
    ([x, z, los]) => {
      const g = window.__g;
      for (let r = 0; r < 12; r += 0.5)
        for (let k = 0; k < 24; k++) {
          const px = x + Math.cos(k * 0.2618) * r,
            pz = z + Math.sin(k * 0.2618) * r;
          if (!g.walkable(px, pz)) continue;
          if (los && !g.los(px, pz, los[0], los[1])) continue;
          g.tp(px, pz);
          return [+px.toFixed(1), +pz.toFixed(1)];
        }
      return null;
    },
    [x, z, los],
  );
/** screen pixel of a world point */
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
const hero = (p) =>
  ev(p, () => {
    const G = window.__g.G;
    return [G.pp.x, G.pp.y, G.pp.z];
  });
async function settle(p) {
  let last = null;
  for (let i = 0; i < 60; i++) {
    const s = await scr(p, ...(await hero(p)));
    if (last && Math.hypot(s[0] - last[0], s[1] - last[1]) < 1.5) return;
    last = s;
    await p.waitForTimeout(150);
  }
}
/** a walkable point `dist` u from (x, z) with a clear line to it, preferring one that puts (x, z) up-screen right of
 *  the hero */
const standOff = (p, x, z, dist) =>
  ev(
    p,
    ([x, z, dist]) => {
      const g = window.__g,
        G = g.G,
        cam = G.stage.camera;
      let best = null;
      for (let k = 0; k < 36; k++) {
        const a = (k * Math.PI) / 18,
          px = x + Math.cos(a) * dist,
          pz = z + Math.sin(a) * dist;
        if (!g.walkable(px, pz) || !g.los(px, pz, x, z)) continue;
        // where the target would sit on screen relative to the hero (camera offset is constant, so a direction test
        // works)
        const h = G.pp.clone().set(px, 0, pz).project(cam),
          t = G.pp.clone().set(x, 0, z).project(cam);
        const sx = t.x - h.x,
          sy = t.y - h.y,
          score = sx * 0.7 + sy - Math.abs(sx - 0.25) * 0.5;
        if (!best || score > best.score) best = { px, pz, score };
      }
      if (best) g.tp(best.px, best.pz);
      return best ? [+best.px.toFixed(1), +best.pz.toFixed(1)] : null;
    },
    [x, z, dist],
  );
const aimAt = async (p, x, y, z) => {
  const [sx, sy] = await scr(p, x, y, z);
  await p.mouse.move(sx, sy);
  return [sx, sy];
};

// ================================================================ areas
if (want("areas")) {
  const p = await open("seed=4242");
  await freeze(p);
  await ev(p, () => {
    window.__ui.visitors.pirateAt = null;
  }); // no landing mid-tour
  // the beach spawn as it comes up (area sign and controls card on screen: the first seconds of a raid)
  await p.mouse.move(W * 0.6, H * 0.45);
  await shot(p, "area_00_beach_spawn_as_landed", 600);
  await quiet(p);
  const AREAS = [
    ["area_01_exile_beach", -22, 104.5, "crabs on the sand, a parrot in the palms"],
    ["area_02_palm_edge_checkpoint", 1, 73, "the checkpoint hut and its sentries (frozen)"],
    ["area_03_lookout_bend", -35, 64, "the bandit lookout over the west trail"],
    ["area_04_peel_gang_camp", -60, 27, "the Peel Gang camp, bandits at their posts"],
    ["area_05_plantation_yard", 4, 19, "the Old Plantation yard: farmhouse, barn, tractor"],
    ["area_06_farmhouse_interior", -6.5, 11.5, "inside the farmhouse, roof see-through"],
    ["area_07_barn_r1", 16.6, 25.6, "inside the barn with Prototype R-1"],
    ["area_08_foremans_yard", 1, 43, "the foreman's loading yard: the boss and his two escorts (frozen)"],
    ["area_09_mangrove_boardwalk", 44, 63, "the boardwalk and jetty over the swamp"],
    ["area_10_smugglers_cove_boat", -90, 105.6, "Smuggler's Cove and the beached boat (second extract)"],
    ["area_11_grotto_mouth", 150, 60, "Grotto Mouth (underground)"],
    ["area_12_grotto_smugglers_hall", 170, 27, "Smugglers' Hall (underground)"],
    ["area_13_grotto_root_chamber", 154, -22, "Root Chamber (underground)"],
  ];
  log.areas = [];
  for (const [name, x, z, what] of AREAS) {
    const at = await tpNear(p, x, z);
    await p.mouse.move(W * 0.62, H * 0.42);
    await p.waitForTimeout(2600);
    await settle(p);
    await shot(p, name, 300);
    log.areas.push({
      name,
      at,
      what,
      zone: await ev(p, () => document.querySelector(".h3-clock")?.innerText.split("\n")[1] ?? null),
    });
  }
  // the croc: stand on the jetty's edge beside it and let it ambush (fauna are live)
  const croc = await ev(p, () =>
    window.__g
      .faunaList()
      .hostile.filter((h) => h.id === "croc" && !h.down)
      .map((h) => [h.x, h.z]),
  );
  log.croc = { crocs: croc, frames: [] };
  if (croc.length) {
    const [cx, cz] = croc.sort((a, c) => Math.hypot(a[0] - 44, a[1] - 63) - Math.hypot(c[0] - 44, c[1] - 63))[0];
    await tpNear(p, cx + 3.4, cz - 0.6);
    await p.mouse.move(W * 0.62, H * 0.42);
    await p.waitForTimeout(1500);
    await shot(p, "area_09b_mangrove_croc_lurk");
    const t0 = Date.now();
    let n = 0;
    while (Date.now() - t0 < 25000 && n < 3) {
      const st = await ev(p, () =>
        window.__g
          .faunaList()
          .hostile.filter((h) => h.id === "croc")
          .map((h) => h.state),
      );
      if (st.some((s) => s && /wind|bite|attack|ambush|surface/.test(s))) {
        await shot(p, `area_09c_mangrove_croc_${n}`);
        log.croc.frames.push(st);
        n++;
        await p.waitForTimeout(250);
      } else await p.waitForTimeout(60);
    }
  }
  await p.ctx.close();
}

// ================================================================ combat
if (want("combat")) {
  log.combat = {};
  // ---- an armed wild monkey firing: the tracer in flight
  {
    const p = await open("seed=4242&ts=0.35");
    await freeze(p);
    await quiet(p);
    await tpNear(p, -4, 70);
    await p.waitForTimeout(3000);
    const e = await ev(p, () => {
      const g = window.__g,
        G = g.G,
        cam = G.stage.camera,
        h = G.pp.clone().project(cam);
      let best = null;
      for (let k = 0; k < 36; k++) {
        const a = (k * Math.PI) / 18,
          x = G.pp.x + Math.cos(a) * 6,
          z = G.pp.z + Math.sin(a) * 6;
        if (!g.walkable(x, z) || !g.los(G.pp.x, G.pp.z, x, z)) continue;
        const v = G.pp.clone().set(x, 1, z).project(cam);
        const s = -Math.hypot(v.x - h.x - 0.32, v.y - h.y - 0.1);
        if (!best || s > best.s) best = { x, z, s };
      }
      const en = window.__ui.spawnFaction(best.x, best.z, "wild", "peel_sprayer", "g15-wild");
      en.face = Math.atan2(G.pp.x - en.p.x, G.pp.z - en.p.z);
      en.lastSeen = G.pp.clone();
      return { id: en.id, x: en.p.x, z: en.p.z };
    });
    await aimAt(p, e.x, 1, e.z);
    const n0 = await ev(p, () => window.__g.G.factionLog.shots.wild ?? 0);
    let got = 0;
    const t0 = Date.now();
    while (got < 4 && Date.now() - t0 < 25000) {
      const n = await ev(p, () => window.__g.G.factionLog.shots.wild ?? 0);
      if (n > n0 + got) {
        await shot(p, `combat_01_wild_monkey_fires_${got}`);
        got++;
        await p.waitForTimeout(40);
        await shot(p, `combat_01_wild_monkey_fires_${got - 1}b`);
      } else await p.waitForTimeout(15);
    }
    log.combat.wild = { enemy: e, frames: got };
    await p.ctx.close();
  }
  // ---- a Hired Guns pair (the elite squad, spawned the way tools/factions-live.mjs does) coming at you from two sides
  // in the plantation yard: one pushes, one goes for cover, they relay by radio
  {
    const p = await open("seed=4242&ts=0.5");
    await freeze(p);
    await quiet(p);
    await tpNear(p, 4, 22);
    await p.waitForTimeout(3000);
    const pair = await ev(p, () => {
      const g = window.__g,
        G = g.G,
        cam = G.stage.camera,
        h = G.pp.clone().project(cam),
        out = [];
      for (const want of [
        [-0.38, 0.2],
        [0.4, 0.16],
      ]) {
        let best = null;
        for (let k = 0; k < 72; k++) {
          const a = (k * Math.PI) / 36,
            x = G.pp.x + Math.cos(a) * 9,
            z = G.pp.z + Math.sin(a) * 9;
          if (!g.walkable(x, z) || !g.los(G.pp.x, G.pp.z, x, z)) continue;
          const v = G.pp.clone().set(x, 1, z).project(cam);
          const s = -Math.hypot(v.x - h.x - want[0], v.y - h.y - want[1]);
          if (!best || s > best.s) best = { x, z, s };
        }
        const en = window.__ui.spawnFaction(best.x, best.z, "hired", "cash_flow", "g15-hired");
        en.face = Math.atan2(G.pp.x - en.p.x, G.pp.z - en.p.z);
        en.lastSeen = G.pp.clone();
        out.push({ id: en.id, x: en.p.x, z: en.p.z });
      }
      return out;
    });
    const frames = [];
    for (let i = 0; i < 10; i++) {
      const s = await ev(p, () =>
        window.__g.G.enemies
          .filter((e) => e.group === "g15-hired")
          .map((e) => ({ st: e.state, x: +e.p.x.toFixed(1), z: +e.p.z.toFixed(1) })),
      );
      const c = s[i % s.length];
      await aimAt(p, c.x, 1, c.z);
      await shot(p, `combat_02_hired_guns_${i}`);
      frames.push(s);
      await p.waitForTimeout(600);
    }
    log.combat.hired = {
      pair,
      frames,
      alerts: await ev(p, () => window.__g.G.factionLog.alerts),
      shots: await ev(p, () => window.__g.G.factionLog.shots),
    };
    await p.ctx.close();
  }
  // ---- the Rum Runners land on the beach
  {
    const p = await open("seed=4242&ts=0.6");
    await freeze(p, ["rum-runners"]);
    await quiet(p);
    await tpNear(p, 22, 92, [26, 100]);
    await p.mouse.move(W * 0.66, H * 0.36);
    await settle(p);
    await ev(p, () => window.__ui.triggerPirates(0));
    await p.waitForFunction(() => window.__ui.visitors.landed, null, { timeout: 10000 }).catch(() => {});
    const frames = [];
    for (const [i, ms] of [
      [0, 500],
      [1, 1600],
      [2, 1600],
      [3, 1600],
    ]) {
      await p.waitForTimeout(ms);
      const s = await ev(p, () =>
        window.__g.G.enemies
          .filter((e) => e.group === "rum-runners")
          .map((e) => ({ st: e.state, x: +e.p.x.toFixed(1), z: +e.p.z.toFixed(1) })),
      );
      if (s.length) {
        const c = s.reduce((a, e) => [a[0] + e.x / s.length, a[1] + e.z / s.length], [0, 0]);
        await aimAt(p, c[0], 1, c[1]);
      }
      await shot(p, `combat_03_pirate_landing_${i}`);
      frames.push(s);
    }
    log.combat.pirates = { frames, landings: await ev(p, () => window.__g.G.factionLog.landings) };
    await p.ctx.close();
  }
  // ---- a boar charge
  {
    const p = await open("seed=4242&ts=0.4");
    await freeze(p);
    await quiet(p);
    const boars = await ev(p, () =>
      window.__g.G.enemies.filter((e) => e.fauna === "boar" && !e.down).map((e) => ({ id: e.id, x: e.p.x, z: e.p.z })),
    );
    const boar = boars.sort((a, c) => Math.hypot(a.x + 30, a.z - 46) - Math.hypot(c.x + 30, c.z - 46))[0];
    const at = await standOff(p, boar.x, boar.z, 6.5);
    await settle(p);
    await aimAt(p, boar.x, 0.6, boar.z);
    const seen = [];
    let wind = 0,
      charge = 0;
    const t0 = Date.now();
    while (charge < 3 && Date.now() - t0 < 30000) {
      const st = await ev(
        p,
        (id) => {
          const e = window.__g.G.enemies.find((q) => q.id === id);
          return { st: e.state, x: e.p.x, z: e.p.z };
        },
        boar.id,
      );
      if (seen.at(-1) !== st.st) seen.push(st.st);
      if (/wind/.test(st.st) && !wind) {
        await aimAt(p, st.x, 0.6, st.z);
        await shot(p, "combat_04_boar_windup");
        wind++;
      } else if (/charge/.test(st.st)) {
        await shot(p, `combat_04_boar_charge_${charge}`);
        charge++;
        await p.waitForTimeout(90);
      } else {
        if (!/wind|charge/.test(st.st) && Date.now() - t0 > 6000 && seen.length < 2)
          await ev(
            p,
            (id) => {
              const G = window.__g.G,
                e = G.enemies.find((q) => q.id === id);
              window.__g.tp(e.p.x + (G.pp.x - e.p.x) * 0.7, e.p.z + (G.pp.z - e.p.z) * 0.7);
            },
            boar.id,
          );
        await p.waitForTimeout(25);
      }
    }
    const got = wind + charge;
    log.combat.boar = { boar, at, states: seen, frames: got };
    await p.ctx.close();
  }
  // ---- the boss fight: Foreman Knucklebark and both escorts awake, the hero firing back
  {
    const p = await open("seed=4242&ts=0.5");
    await freeze(p, ["plantation-boss"]);
    await quiet(p);
    const boss = await ev(p, () => {
      const e = window.__g.G.enemies.find((q) => q.tag === "plantation-foreman");
      return { id: e.id, x: e.p.x, z: e.p.z, hp: e.hp };
    });
    const at = await standOff(p, boss.x, boss.z, 11);
    await settle(p);
    await ev(p, () => {
      const G = window.__g.G;
      window.__ui.rounds("ammo45", 160);
      for (const e of G.enemies) if (e.group === "plantation-boss") e.lastSeen = G.pp.clone();
    });
    const frames = [];
    for (let i = 0; i < 10; i++) {
      const s = await ev(
        p,
        (id) =>
          window.__g.G.enemies
            .filter((e) => e.group === "plantation-boss")
            .map((e) => ({
              boss: e.id === id,
              st: e.state,
              hp: Math.round(e.hp),
              x: +e.p.x.toFixed(1),
              z: +e.p.z.toFixed(1),
            })),
        boss.id,
      );
      const bs = s.find((e) => e.boss);
      if (bs) await aimAt(p, bs.x, 1.2, bs.z);
      await p.mouse.down();
      await p.waitForTimeout(260);
      await p.mouse.up();
      await shot(p, `combat_05_boss_fight_${i}`);
      frames.push(s);
      if (await ev(p, () => window.__g.G.mag < 3)) await p.keyboard.press("r");
      await p.waitForTimeout(500);
    }
    log.combat.boss = { boss, at, frames };
    await p.ctx.close();
  }
  // ---- a headshot crit: the hit marker and the crit number
  {
    const p = await open("seed=4242&ts=0.25");
    await freeze(p);
    await quiet(p);
    const e = await ev(p, () => {
      const g = window.__g,
        G = g.G;
      const e = G.enemies
        .filter((q) => q.kind === "bandit" && !q.down && !q.armed)
        .sort((a, c) => Math.hypot(a.p.x - G.pp.x, a.p.z - G.pp.z) - Math.hypot(c.p.x - G.pp.x, c.p.z - G.pp.z))[0];
      for (let k = 0; k < 16; k++) {
        const a = Math.PI * 0.5 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.35,
          x = e.p.x + Math.cos(a) * 6,
          z = e.p.z + Math.sin(a) * 6;
        if (g.walkable(x, z) && g.los(x, z, e.p.x, e.p.z)) {
          g.tp(x, z);
          break;
        }
      }
      e.wakeAt = 0;
      e.active = true;
      e.state = "notice";
      e.t = 30;
      e.vel.set(0, 0, 0);
      return { id: e.id, x: e.p.x, z: e.p.z, hp: e.hp };
    });
    await p.waitForTimeout(3500);
    let onHead = null;
    for (let k = 0; k < 12 && onHead !== e.id; k++) {
      const hd = await ev(
        p,
        (id) => {
          const G = window.__g.G,
            e = G.enemies.find((q) => q.id === id),
            c = G.pp.clone();
          window.__combat.headCenter(e, c);
          return [c.x, c.y, c.z];
        },
        e.id,
      );
      await aimAt(p, ...hd);
      await p.waitForTimeout(350);
      onHead = await ev(p, () => window.__combat.aimHead.enemy?.id ?? null);
    }
    await p.mouse.down();
    await p.waitForTimeout(40);
    await p.mouse.up();
    const t0 = Date.now();
    let got = 0;
    while (got < 3 && Date.now() - t0 < 4000) {
      const vis = await ev(p, () =>
        [...document.querySelectorAll(".dmgnum")]
          .filter((d) => d.style.display === "block")
          .map((d) => [d.className, d.textContent]),
      );
      if (vis.length) {
        await shot(p, `combat_06_headshot_crit_${got}`);
        got++;
        log.combat.crit = { enemy: e, onHead, numbers: vis };
        await p.waitForTimeout(140);
      } else await p.waitForTimeout(10);
    }
    await p.ctx.close();
  }
  // ---- reload: the ring at the cursor and the bar, mid-reload
  {
    const p = await open("seed=4242&peace=1&ts=0.5");
    await quiet(p);
    await tpNear(p, -4, 70);
    await settle(p);
    await p.mouse.move(W / 2 + 260, H / 2 - 90);
    await p.waitForTimeout(300);
    await ev(p, () => {
      window.__g.G.mag = 2;
      window.__ui.rounds("ammo45", 30);
    });
    await p.keyboard.press("r");
    await p.waitForFunction(() => window.__g.G.reloadT > 0.3, null, { timeout: 5000 }).catch(() => {});
    await shot(p, "combat_07_reload_ring_bar");
    log.combat.reload = await ev(p, () => {
      const G = window.__g.G;
      return { t: G.reloadT, time: G.reloadTime, mag: G.mag };
    });
    await p.ctx.close();
  }
  // ---- the dash: the afterimage ghosts
  {
    const p = await open("seed=4242&peace=1&ts=0.1");
    await quiet(p);
    await ev(p, () => {
      const g = window.__g,
        G = g.G;
      for (let x = G.pp.x + 2; x < G.pp.x + 40; x += 1) {
        let ok = true;
        for (let k = 0; k <= 7; k++) ok = ok && g.walkable(x - k, G.pp.z) && g.los(x, G.pp.z, x - 7, G.pp.z);
        if (ok) {
          g.tp(x, G.pp.z);
          return;
        }
      }
    });
    await settle(p);
    await p.mouse.move(W / 2 - 360, H / 2 - 80);
    await p.keyboard.down("a");
    await p.waitForTimeout(800);
    await p.keyboard.press(" ");
    for (let i = 0; i < 4; i++) {
      await p.waitForTimeout(i ? 280 : 160);
      await shot(p, `combat_08_dash_ghosts_${i}`);
    }
    await p.keyboard.up("a");
    log.combat.dash = await ev(p, () => {
      let n = 0;
      window.__g.G.stage.scene.traverse((o) => {
        if (o.name === "dashGhost") n++;
      });
      return { ghostsAfter: n };
    });
    await p.ctx.close();
  }
  // ---- a two-handed long gun in hand (the Contraband carbine, gun 2), aimed and at rest
  {
    const p = await open("seed=4242&peace=1");
    await quiet(p);
    await tpNear(p, -4, 70);
    await ev(p, () => {
      const ui = window.__ui,
        G = window.__g.G;
      ui.gun2("contraband_carbine");
      ui.rounds("ammo_rifle", 60);
      window.__arsenal.switchTo(1);
      G.drawT = 1;
    });
    await settle(p);
    const [hx, hy] = await scr(p, ...(await hero(p)));
    await p.mouse.move(hx + 420, hy + 20);
    await shot(p, "combat_09_long_gun_in_hand", 900);
    await p.mouse.move(hx + 380, hy - 120);
    await p.mouse.down({ button: "right" });
    await shot(p, "combat_09b_long_gun_ads", 900);
    await p.mouse.up({ button: "right" });
    await p.ctx.close();
  }
}

// ================================================================ ui
if (want("ui")) {
  log.ui = {};
  const quests = {
    intro: true,
    done: ["sal_roadmap", "sal_office", "sal_supplies", "radio_static"],
    active: ["sal_payroll"],
    tracked: "sal_payroll",
    unlocks: ["dest:plantation", "flag:salMovedIn", "fac:radio", "stock:firstaid"],
    notes: ["note_guard_log"],
    seen: [],
  };
  const p = await open("seed=4242&peace=1", { lookDone: true, money: 320, raids: 4, quests });
  await quiet(p);
  await tpNear(p, -4, 70);
  await ev(p, () => {
    const ui = window.__ui,
      G = window.__g.G;
    ui.gun2("contraband_carbine");
    ui.rounds("ammo_rifle", 45);
    for (const id of [
      "bandage",
      "bandage",
      "firstaid",
      "smoothie",
      "banana",
      "golden_banana",
      "honey_pot",
      "brass_compass",
    ])
      ui.give(id);
    G.hp = 74;
    ui.hud.health();
    ui.hud.pack();
  });
  await settle(p);
  await p.mouse.move(W * 0.62, H * 0.42);
  await shot(p, "ui_01_hud_raid", 1200);
  await p.screenshot({
    path: `${OUT}/ui_01b_hud_minimap_crop.png`,
    clip: { x: W - 420, y: 0, width: 420, height: 380 },
  });
  console.log("shot ui_01b_hud_minimap_crop");
  await p.screenshot({ path: `${OUT}/ui_01c_hud_bottom_crop.png`, clip: { x: 160, y: 860, width: 1600, height: 220 } });
  console.log("shot ui_01c_hud_bottom_crop");
  await p.keyboard.press("Tab");
  await p.waitForSelector(".lv");
  await shot(p, "ui_02_tab_pack", 700);
  await p.keyboard.press("Tab");
  await p.waitForTimeout(400);
  await ev(p, () => window.__ui.body());
  await p.waitForSelector(".lv");
  await shot(p, "ui_03_loot_mid_search", 900);
  await p.waitForTimeout(5200);
  await shot(p, "ui_03b_loot_revealed", 200);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(400);
  await ev(p, () => window.__ui.crate("medical"));
  await p.waitForSelector(".lv");
  await shot(p, "ui_03c_crate_mid_search", 1300);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(500);
  if (await p.locator(".lv").count()) {
    await p.keyboard.press("Escape");
    await p.waitForTimeout(300);
  }
  await p.keyboard.press("Escape");
  await p.waitForSelector(".set3", { timeout: 3000 }).catch(() => {});
  await shot(p, "ui_04_settings", 600);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(400);
  // the M map: surface, pins, underground
  await p.keyboard.press("m");
  await p.waitForSelector(".mv3");
  await shot(p, "ui_05_map_surface", 1000);
  const view = await p.locator(".mv3-view").boundingBox();
  if (view) {
    if (await p.locator(".mv3-mk-icons button").nth(3).count()) await p.locator(".mv3-mk-icons button").nth(3).click();
    if (await p.locator(".mv3-mk-cols button").nth(2).count()) await p.locator(".mv3-mk-cols button").nth(2).click();
    const v5 = !!(await p.locator(".mv3-mk").count());
    for (const [fx, fy] of [
      [0.42, 0.42],
      [0.55, 0.58],
      [0.62, 0.36],
    ])
      await p.mouse.click(view.x + view.width * fx, view.y + view.height * fy, { button: v5 ? "right" : "left" });
    await shot(p, "ui_06_map_markers", 600);
    await ev(p, () => localStorage.removeItem("bv_pins"));
  }
  await p.keyboard.press("m");
  await p.waitForTimeout(300);
  await tpNear(p, 168, 26);
  await p.waitForTimeout(1500);
  await p.keyboard.press("m");
  await p.waitForSelector(".mv3");
  await shot(p, "ui_07_map_underground", 1000);
  await p.keyboard.press("m");
  await p.waitForTimeout(300);
  await p.ctx.close();
  // ?tune: the dev panel over the shared registry, the gun group open
  {
    const q = await open("seed=4242&peace=1&tune");
    await quiet(q);
    await q
      .locator(".lil-gui.bv-tune > .children > .lil-gui > .title", { hasText: /^gun$/ })
      .click()
      .catch(() => {});
    await shot(q, "ui_08_tune_panel", 600);
    log.ui.tuneGroups = await ev(q, () => window.__tune?.groups?.() ?? null);
    await q.ctx.close();
  }
}

// ================================================================ vault
if (want("vault")) {
  const ctx = await b.newContext({ viewport: { width: W, height: H } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(String(e)));
  const at = async (x, z) => {
    await ev(p, ([x, z]) => window.__g.home.pos.set(x, 0, z), [x, z]);
    await p.waitForTimeout(1400);
  };
  const boot = async (extra) => {
    await p.goto(`${BASE}/game.html?dev&fresh&notutorial`);
    await p.waitForFunction(() => window.__G?.save, null, { timeout: 120000 });
    await ev(
      p,
      (extra) => {
        const s = window.__G.save;
        localStorage.setItem(
          "bv_g1",
          JSON.stringify({
            ...s,
            lookDone: true,
            ...extra,
            quests: { ...s.quests, intro: true, ...(extra.quests ?? {}) },
          }),
        );
      },
      extra,
    );
    await p.goto(`${BASE}/game.html?dev&notutorial`);
    await p.waitForFunction(() => window.__G?.scene === "bunker" && window.__g?.home, null, { timeout: 120000 });
    await p.waitForTimeout(1800);
    if (await p.locator(".panel.review").count()) {
      await p.keyboard.press("Escape");
      await p.waitForTimeout(400);
    }
  };
  await boot({ money: 300 });
  await shot(p, "vault_01_empty", 300);
  await at(-13, 9);
  await shot(p, "vault_01b_empty_open_corner");
  await p.keyboard.press("b");
  await p.waitForSelector(".bld3-cat").catch(() => {});
  await shot(p, "vault_02_build_mode_empty", 900);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(300);
  await boot({
    money: 5000,
    salMovedIn: true,
    upgrades: { mag: 1, pack: 1, heart: 1 },
    trophies: ["golden_banana", "banana_idol", "brass_compass"],
    quests: {
      done: ["sal_roadmap", "sal_office", "sal_supplies", "radio_static"],
      unlocks: ["dest:plantation", "flag:salMovedIn", "fac:radio", "stock:firstaid", "fac:ripen"],
    },
  });
  const LAYOUT = [
    ["fence", -14, -12, 0],
    ["stash", 11, -12, 0],
    ["stash", 14, -12, 0],
    ["trophy", 16, -9, 3],
    ["sal", 15, -4, 3],
    ["med", 16, 1, 3],
    ["bench", 4, -7, 0],
    ["generator", 10, -5, 0],
    ["press", 12, -5, 0],
    ["desk", -9, -6, 0],
    ["radio", -12, -2, 1],
    ["ripen", -4, 4, 0],
    ["plant", -10, -7, 0],
    ["plant", -5, -7, 0],
    ["plant", 4, -12, 0],
  ];
  const placed = await ev(
    p,
    (L) => {
      const B = window.__g.home.build;
      B.open();
      const out = L.map(([id, x, z, r]) => {
        B.choose(id);
        return [id, !!B.confirmAt(x, z, r)];
      });
      B.close();
      return out;
    },
    LAYOUT,
  );
  log.vault = { placed };
  await p.waitForTimeout(1200);
  await at(0, -8.2);
  await shot(p, "vault_03_built_spawn");
  await at(-10, -8);
  await shot(p, "vault_03b_built_fence_desk");
  await at(7, -6.4);
  await shot(p, "vault_03c_built_bench_machines");
  await at(12.5, -1.5);
  await shot(p, "vault_03d_built_sal_med");
  await p.keyboard.press("b");
  await p.waitForSelector(".bld3-cat").catch(() => {});
  await shot(p, "vault_04_build_mode_built", 900);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(300);
  await ev(p, () => window.__g.home.open("deploy"));
  await p.waitForSelector(".panel");
  await shot(p, "vault_05_banana_express_board", 600);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(300);
  await ctx.close();
}

// ================================================================ creator (a brand-new save opens on it)
if (want("creator")) {
  const ctx = await b.newContext({ viewport: { width: W, height: H } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto(`${BASE}/game.html?dev&fresh`);
  await p.waitForSelector('button[data-go="1"]', { timeout: 120000 });
  await shot(p, "creator_01", 1500);
  await p.mouse.move(W * 0.42, H * 0.5);
  await p.mouse.down();
  await p.mouse.move(W * 0.52, H * 0.5, { steps: 10 });
  await p.mouse.up();
  await shot(p, "creator_02_turned", 600);
  await ctx.close();
}

fs.writeFileSync(
  `${OUT}/log${only.length ? "_" + only.join("_") : ""}.json`,
  JSON.stringify({ log, errs: [...new Set(errs)] }, null, 1),
);
console.log(JSON.stringify({ errs: [...new Set(errs)].slice(0, 10) }));
await b.close();
