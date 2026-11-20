// The perf gate's raid scenes (research/perf/PERF_PLAN.md section 3): five busy places on seed 4242 with a fresh save,
// each run at a graphics tier and a CDP CPU throttle. Reads ?perf (src/game/core/perf.ts): rAF frame time, the CPU
// split, GPU time per segment, renderer.info, shadow-pass calls, casters, and the frozen-matrix check.
import { readFile } from "node:fs/promises";
import { quantile, sum, hitches } from "./stats.mjs";

/** where the hero stands and what runs there; pirates parked (a timed event) */
export const SCENES = {
  yard: { name: "Old Plantation yard", at: [4, 19], walk: true },
  boss: { name: "Foreman fight + escorts", boss: true },
  mangrove: { name: "Mangrove Boardwalk", at: [44, 63], walk: true },
  grotto: { name: "Grotto (Smugglers' Hall)", at: [170, 27], walk: true },
  hud: { name: "Yard + full HUD, loot screen open", at: [4, 19], loot: true },
};
const SETTLE_MS = 2500;
const WALK_KEYS = ["w", "d", "s", "a"];
const WALK_HOLD_MS = 700;
const BURST_MS = 600;
const SKIP = 5;

/** in the page: hold health up, stand the hero in the scene, start the fight or open the loot screen */
function stage([sc]) {
  const g = window.__g;
  const G = g.G;
  window.__ui.visitors.pirateAt = null;
  const floor = () => {
    G.hp = Math.max(G.hp, G.maxHp * 0.6);
    G.alive = true;
    requestAnimationFrame(floor);
  };
  requestAnimationFrame(floor);
  const near = (x, z) => {
    for (let r = 0; r < 8; r += 0.5) {
      for (let k = 0; k < 24; k++) {
        const px = x + Math.cos(k * 0.26) * r;
        const pz = z + Math.sin(k * 0.26) * r;
        if (g.walkable(px, pz)) return g.tp(px, pz);
      }
    }
  };
  if (sc.at) near(...sc.at);
  if (sc.boss) {
    const boss = G.enemies.find((e) => e.tag === "plantation-foreman");
    const ring = Array.from({ length: 32 }, (_, i) => ({
      x: boss.home.x + Math.sin((i * Math.PI) / 16) * 11,
      z: boss.home.z + Math.cos((i * Math.PI) / 16) * 11,
    }));
    const p = ring.find((pt) => g.walkable(pt.x, pt.z) && g.los(pt.x, pt.z, boss.p.x, boss.p.z));
    g.tp(p.x, p.z);
    window.__ui.rounds("ammo45", 300); // through the real pickup path: the settlement ledger must see them
  }
  if (sc.loot) window.__ui.crate("medical");
}
/** in the page: count shadow-pass calls on frames that redraw the map (half-rate shadows skip every other) */
function countShadowCalls() {
  const r = window.__G.stage.renderer;
  const sm = r.shadowMap;
  const draw = sm.render.bind(sm);
  window.__shCalls = [];
  sm.render = (...a) => {
    const live = a[0].length && (sm.autoUpdate || sm.needsUpdate);
    const c0 = r.info.render.calls;
    draw(...a);
    if (live) window.__shCalls.push(r.info.render.calls - c0);
  };
}
/** in the page: start recording renderer.info per frame */
function record() {
  window.__perf.perf.reset();
  window.__calls = [];
  window.__tris = [];
  window.__shCalls.length = 0;
  const f = () => {
    const i = window.__G.stage.renderer.info.render;
    window.__calls.push(i.calls);
    window.__tris.push(i.triangles);
    requestAnimationFrame(f);
  };
  requestAnimationFrame(f);
}
/** in the page: the boss's screen point (or any standing enemy's) to aim at */
function bossOnScreen() {
  const G = window.__G;
  const b = G.enemies.find((e) => e.tag === "plantation-foreman" && !e.down) ?? G.enemies.find((e) => !e.down);
  if (!b) return null;
  const v = b.p.clone();
  v.y += 1;
  v.project(G.stage.camera);
  return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight];
}
/** in the page: everything the row reports */
function collect() {
  const G = window.__G;
  const r = G.stage.renderer;
  let meshes = 0;
  let visible = 0;
  let casters = 0;
  G.stage.scene.traverse((o) => {
    if (!o.isMesh) return;
    meshes++;
    if (o.castShadow) casters++;
  });
  G.stage.scene.traverseVisible((o) => {
    if (o.isMesh) visible++;
  });
  const sh = G.stage.sun.shadow;
  const cull = window.__perf.cull;
  return {
    f: window.__perf.perf.read(),
    gp: window.__perf.gpu.report(),
    calls: window.__calls.slice(5),
    tris: window.__tris.slice(5),
    shCalls: window.__shCalls.slice(5),
    info: {
      programs: r.info.programs?.length ?? 0,
      textures: r.info.memory.textures,
      geometries: r.info.memory.geometries,
    },
    scene: { meshes, visible, casters },
    shadow: {
      map: sh.mapSize.x,
      radius: sh.radius,
      box: [+(sh.camera.right * 2).toFixed(1), +(sh.camera.top * 2).toFixed(1)],
    },
    px: [r.domElement.width, r.domElement.height],
    dpr: r.getPixelRatio(),
    preset: window.__perf.gfxState?.preset ?? "n/a",
    cull: cull ? { frozen: cull.stats.frozen, culled: cull.stats.culled, moved: cull.check() } : null,
    active: G.enemies.filter((e) => !e.down && e.active && !e.fauna).length,
  };
}

async function drive(page, sc, secs) {
  const t0 = Date.now();
  let k = 0;
  while (Date.now() - t0 < secs * 1000) {
    if (sc.boss) {
      const pt = await page.evaluate(bossOnScreen);
      if (pt) await page.mouse.move(pt[0], pt[1]);
      await page.keyboard.down(k % 2 ? "d" : "a");
      await page.mouse.down();
      await page.waitForTimeout(BURST_MS);
      await page.mouse.up();
      await page.keyboard.up(k % 2 ? "d" : "a");
      await page.keyboard.press("r");
    } else if (sc.walk) {
      const key = WALK_KEYS[k % WALK_KEYS.length];
      await page.keyboard.down(key);
      await page.waitForTimeout(WALK_HOLD_MS);
      await page.keyboard.up(key);
    } else {
      await page.waitForTimeout(1000);
    }
    k++;
  }
}

function summarise(key, raw, gpuName, load, errors) {
  const f = raw.f;
  const dt = f.dt.slice(SKIP);
  const js = f.sim.map((s, i) => s + f.prep[i] + f.submit[i]);
  const steps = Math.max(1, sum(f.steps));
  const g = raw.gp;
  const gpuMs = !g.available
    ? null
    : {
        shadow: +g.shadow.toFixed(2),
        scene: +g.scene.toFixed(2),
        post: +g.post.toFixed(2),
        total: +(g.shadow + g.scene + g.post).toFixed(2),
        p95: quantile(g.samples, 0.95),
      };
  return {
    scene: key,
    name: SCENES[key].name,
    gpu: gpuName,
    load,
    frames: f.dt.length,
    median: quantile(dt, 0.5),
    p95: quantile(dt, 0.95),
    p99: quantile(dt, 0.99),
    over33: dt.filter((x) => x > 33.4).length,
    ...hitches(dt),
    cpu: {
      sim: quantile(f.sim, 0.5),
      ai: quantile(f.ai, 0.5),
      prep: quantile(f.prep, 0.5),
      submit: quantile(f.submit, 0.5),
      js: quantile(js, 0.5),
      jsP95: quantile(js, 0.95),
      simPerStep: +(sum(f.sim) / steps).toFixed(2),
      aiPerStep: +(sum(f.ai) / steps).toFixed(2),
      stepsPerFrame: +(sum(f.steps) / Math.max(1, f.dt.length)).toFixed(2),
    },
    gpuMs,
    calls: quantile(raw.calls, 0.5),
    callsP95: quantile(raw.calls, 0.95),
    callsMax: Math.max(...raw.calls),
    tris: quantile(raw.tris, 0.5),
    shadowCalls: quantile(raw.shCalls, 0.5),
    ...raw.info,
    ...raw.scene,
    shadow: raw.shadow,
    px: raw.px,
    dpr: raw.dpr,
    preset: raw.preset,
    cull: raw.cull,
    active: raw.active,
    errors,
  };
}

/** one scene at one setup: { tier, w, h, throttle, secs, q } */
export async function runScene(browser, base, key, cfg) {
  const sc = SCENES[key];
  const load = +(await readFile("/proc/loadavg", "utf8").catch(() => "0")).split(" ")[0];
  const page = await browser.newPage({ viewport: { width: cfg.w, height: cfg.h }, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  const gfx = cfg.tier && cfg.tier !== "none" ? `&gfx=${cfg.tier}` : "";
  await page.goto(`${base}/game.html?fresh=1&raid=1&dev&perf&seed=4242${gfx}${cfg.q ? "&" + cfg.q : ""}`);
  await page.waitForFunction(() => window.__g?.G?.scene === "raid" && window.__perf, null, { timeout: 120000 });
  await page.waitForTimeout(2000);
  const gpuName = await page.evaluate(() => {
    const gl = window.__G.stage.renderer.getContext();
    const d = gl.getExtension("WEBGL_debug_renderer_info");
    return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  });
  await page.evaluate(stage, [sc]);
  await page.waitForTimeout(SETTLE_MS);
  await page.evaluate(countShadowCalls);
  const cdp = await page.context().newCDPSession(page);
  if (cfg.throttle > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cfg.throttle });
  await page.evaluate(record);
  await drive(page, sc, Number(cfg.secs ?? 12));
  if (cfg.throttle > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  const raw = await page.evaluate(collect);
  await page.close();
  return summarise(key, raw, gpuName, load, errors);
}
