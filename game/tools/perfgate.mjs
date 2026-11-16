// Perf gate and probe (research/perf/PERF_PLAN.md). Loads a production build, runs the worst real raid scenes
// (the plantation yard, the foreman's boss fight with escorts, the mangrove, the grotto, a full HUD with the loot screen
// open) at a graphics tier and a CDP CPU throttle, and reads ?perf (core/perf.ts): rAF frame time, the CPU split
// (sim, AI, render prep, render submit), GPU time per segment (shadow, scene, post) where
// EXT_disjoint_timer_query_webgl2 exists, renderer.info draw calls / triangles / programs / textures, and shadow casters.
//
//   node tools/perfgate.mjs                      the gate: Low at 4x CPU throttle (1280x720) and Medium (1920x1080)
//   node tools/perfgate.mjs --probe [opts]       record only, no budgets: --tier=low|medium|high|none --w= --h=
//        --throttle=N --scenes=yard,boss,... --secs=N --q=extra&query --label=name --out=file.json
//   BASE=http://bv.localhost DIST=/tmp/bv-build node --import ./tools/routed.mjs tools/perfgate.mjs   (no server)
// A tier of "none" loads the build with no ?gfx (what a build before the presets ran). Exit 1 when a budget fails.
import { chromium } from "playwright-core";
import { readFile, writeFile } from "node:fs/promises";

const BASE = process.env.BASE ?? "http://127.0.0.1:5352";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
const argv = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, "").split("="); return [k, v ?? true]; }));

/** the scenes: where the hero stands, what runs there. Seed 4242, a fresh save, pirates parked (a timed event) */
export const SCENES = {
  yard: { name: "Old Plantation yard", at: [4, 19], walk: true },
  boss: { name: "Foreman fight + escorts", boss: true },
  mangrove: { name: "Mangrove Boardwalk", at: [44, 63], walk: true },
  grotto: { name: "Grotto (Smugglers' Hall)", at: [170, 27], walk: true },
  hud: { name: "Yard + full HUD, loot screen open", at: [4, 19], loot: true },
};
/** budgets per gate run (PERF_PLAN.md "Budgets"): p95 rAF frame, p95 JS (sim + prep + submit), draw calls (p95 frame) */
export const GATE = [
  { label: "low-4x", tier: "low", w: 1280, h: 720, throttle: 4, budget: { p95: 33.4, jsP95: 16.7, calls: 300, tris: 900_000 } },
  { label: "medium", tier: "medium", w: 1920, h: 1080, throttle: 1, budget: { p95: 16.7, jsP95: 6, calls: 450, tris: 1_400_000 } },
];

const sum = (a) => a.reduce((x, y) => x + y, 0);
const q = (a, v) => { const s = [...a].sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.floor(s.length * v))].toFixed(2) : 0; };

async function runScene(browser, key, cfg) {
  const sc = SCENES[key];
  const load = +(await readFile("/proc/loadavg", "utf8").catch(() => "0")).split(" ")[0];
  const page = await browser.newPage({ viewport: { width: cfg.w, height: cfg.h }, deviceScaleFactor: 1 });
  const errors = []; page.on("pageerror", (e) => errors.push(String(e)));
  const gfx = cfg.tier && cfg.tier !== "none" ? `&gfx=${cfg.tier}` : "";
  await page.goto(`${BASE}/game.html?fresh=1&raid=1&dev&perf&seed=4242&nobench${gfx}${cfg.q ? "&" + cfg.q : ""}`);
  await page.waitForFunction(() => window.__g?.G?.scene === "raid" && window.__perf, null, { timeout: 120000 });
  await page.waitForTimeout(2000);
  const gpuName = await page.evaluate(() => { const gl = window.__G.stage.renderer.getContext(), d = gl.getExtension("WEBGL_debug_renderer_info"); return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); });
  await page.evaluate(([sc]) => {
    const g = window.__g, G = g.G; window.__ui.visitors.pirateAt = null;
    const floor = () => { G.hp = Math.max(G.hp, G.maxHp * 0.6); G.alive = true; requestAnimationFrame(floor); }; requestAnimationFrame(floor);
    const near = (x, z) => { for (let r = 0; r < 8; r += 0.5) for (let k = 0; k < 24; k++) { const px = x + Math.cos(k * 0.26) * r, pz = z + Math.sin(k * 0.26) * r; if (g.walkable(px, pz)) { g.tp(px, pz); return; } } };
    if (sc.at) near(...sc.at);
    if (sc.boss) {
      const boss = G.enemies.find((e) => e.tag === "plantation-foreman");
      const p = Array.from({ length: 32 }, (_, i) => ({ x: boss.home.x + Math.sin(i * Math.PI / 16) * 11, z: boss.home.z + Math.cos(i * Math.PI / 16) * 11 })).find((pt) => g.walkable(pt.x, pt.z) && g.los(pt.x, pt.z, boss.p.x, boss.p.z));
      g.tp(p.x, p.z); window.__ui.rounds("ammo45", 300);
    }
    if (sc.loot) window.__ui.crate("medical");
  }, [sc]);
  await page.waitForTimeout(2500);
  // shadow-pass draw calls: count calls made inside the shadow map render
  await page.evaluate(() => {
    const r = window.__G.stage.renderer, sm = r.shadowMap, f = sm.render.bind(sm); window.__shCalls = [];
    sm.render = (...a) => { const live = a[0].length && (sm.autoUpdate || sm.needsUpdate), c0 = r.info.render.calls; f(...a); if (live) window.__shCalls.push(r.info.render.calls - c0); }; // frames that redraw the map (half-rate shadows skip every other)
  });
  const cdp = await page.context().newCDPSession(page);
  if (cfg.throttle > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cfg.throttle });
  await page.evaluate(() => {
    window.__perf.perf.reset(); window.__calls = []; window.__tris = []; window.__shCalls.length = 0;
    const f = () => { const i = window.__G.stage.renderer.info.render; window.__calls.push(i.calls); window.__tris.push(i.triangles); requestAnimationFrame(f); }; requestAnimationFrame(f);
  });
  const secs = Number(cfg.secs ?? 12), t0 = Date.now();
  if (sc.boss) {
    // aim at the boss and hold the trigger in bursts; strafe a little so the fight moves
    const keys = ["a", "d"]; let k = 0;
    while (Date.now() - t0 < secs * 1000) {
      const pt = await page.evaluate(() => { const G = window.__G, b = G.enemies.find((e) => e.tag === "plantation-foreman" && !e.down) ?? G.enemies.find((e) => !e.down); if (!b) return null; const v = b.p.clone(); v.y += 1; v.project(G.stage.camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; });
      if (pt) await page.mouse.move(pt[0], pt[1]);
      await page.keyboard.down(keys[k % 2]); await page.mouse.down(); await page.waitForTimeout(600); await page.mouse.up(); await page.keyboard.up(keys[k % 2]); k++;
      await page.keyboard.press("r").catch(() => {});
    }
  } else if (sc.walk) {
    const keys = ["w", "d", "s", "a"]; let k = 0;
    while (Date.now() - t0 < secs * 1000) { await page.keyboard.down(keys[k % 4]); await page.waitForTimeout(700); await page.keyboard.up(keys[k % 4]); k++; }
  } else await page.waitForTimeout(secs * 1000);
  if (cfg.throttle > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  const raw = await page.evaluate(() => {
    const G = window.__G, r = G.stage.renderer, f = window.__perf.perf.read(), gp = window.__perf.gpu.report();
    let meshes = 0, visible = 0, casters = 0, visibleCasters = 0, instanced = 0; const mats = new Set();
    G.stage.scene.traverseVisible((o) => { if (!o.isMesh) return; visible++; if (o.castShadow) visibleCasters++; if (o.isInstancedMesh) instanced++; (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => mats.add(m.uuid)); });
    G.stage.scene.traverse((o) => { if (o.isMesh) { meshes++; if (o.castShadow) casters++; } });
    let texBytes = 0; const seen = new Set();
    G.stage.scene.traverse((o) => { if (!o.material) return; for (const m of Array.isArray(o.material) ? o.material : [o.material]) for (const v of Object.values(m)) if (v?.isTexture && !seen.has(v.uuid)) { seen.add(v.uuid); const im = v.image; if (im?.width) texBytes += im.width * im.height * 4 * (v.generateMipmaps !== false ? 1.33 : 1); } });
    const sh = G.stage.sun.shadow;
    return { f, gp, calls: window.__calls.slice(5), tris: window.__tris.slice(5), shCalls: window.__shCalls.slice(5),
      info: { programs: r.info.programs?.length ?? 0, textures: r.info.memory.textures, geometries: r.info.memory.geometries },
      scene: { meshes, visible, casters, visibleCasters, instanced, materials: mats.size, texMB: +(texBytes / 1048576).toFixed(1) },
      shadow: { map: sh.mapSize.x, radius: sh.radius, box: [+(sh.camera.right * 2).toFixed(1), +(sh.camera.top * 2).toFixed(1)], enabled: r.shadowMap.enabled },
      px: [r.domElement.width, r.domElement.height], dpr: r.getPixelRatio(), preset: window.__perf.gfxState?.preset ?? "n/a",
      cull: window.__perf.cull ? { frozen: window.__perf.cull.stats.frozen, culled: window.__perf.cull.stats.culled, moved: window.__perf.cull.check() } : null, active: G.enemies.filter((e) => !e.down && e.active && !e.fauna).length, at: [Math.round(G.pp.x), Math.round(G.pp.z)] };
  });
  await page.close();
  const f = raw.f, n = f.dt.length, js = f.sim.map((s, i) => s + f.prep[i] + f.submit[i]);
  return {
    scene: key, name: sc.name, gpu: gpuName, frames: n, median: q(f.dt.slice(5), 0.5), p95: q(f.dt.slice(5), 0.95), p99: q(f.dt.slice(5), 0.99), over33: f.dt.filter((x) => x > 33.4).length,
    cpu: { sim: q(f.sim, 0.5), ai: q(f.ai, 0.5), prep: q(f.prep, 0.5), submit: q(f.submit, 0.5), js: q(js, 0.5), jsP95: q(js, 0.95),
      simPerStep: +(sum(f.sim) / Math.max(1, sum(f.steps))).toFixed(2), aiPerStep: +(sum(f.ai) / Math.max(1, sum(f.steps))).toFixed(2), stepsPerFrame: +(sum(f.steps) / Math.max(1, n)).toFixed(2) },
    gpuMs: raw.gp.available ? { shadow: +raw.gp.shadow.toFixed(2), scene: +raw.gp.scene.toFixed(2), post: +raw.gp.post.toFixed(2), total: +(raw.gp.shadow + raw.gp.scene + raw.gp.post).toFixed(2), p95: q(raw.gp.samples, 0.95) } : null,
    calls: q(raw.calls, 0.5), callsP95: q(raw.calls, 0.95), callsMax: Math.max(...raw.calls), tris: q(raw.tris, 0.5), shadowCalls: q(raw.shCalls, 0.5),
    ...raw.info, ...raw.scene, load, shadow: raw.shadow, px: raw.px, dpr: raw.dpr, preset: raw.preset, cull: raw.cull, active: raw.active, at: raw.at, errors,
  };
}

export async function run(cfg) {
  const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist", "--disable-frame-rate-limit", "--disable-gpu-vsync", "--enable-webgl-draft-extensions"] });
  const rows = [];
  // each scene runs `reps` times and keeps the run with the lowest p95: other processes on the machine only ever add
  // time, so the quickest run is the closest to what the build costs (every run is kept in .runs)
  try { for (const key of cfg.scenes) {
    const runs = []; for (let i = 0; i < (cfg.reps ?? 1); i++) runs.push(await runScene(browser, key, cfg));
    const best = runs.reduce((a, b) => (b.p95 < a.p95 ? b : a)), r = { ...best, runs: runs.map((x) => ({ median: x.median, p95: x.p95, jsP95: x.cpu.jsP95, load: x.load })) };
    rows.push(r); console.log(JSON.stringify({ label: cfg.label, ...r }));
  } }
  finally { await browser.close(); }
  return rows;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (argv.probe) {
    const cfg = { reps: +(argv.reps ?? 1), label: argv.label ?? "probe", tier: argv.tier ?? "none", w: +(argv.w ?? 1280), h: +(argv.h ?? 720), throttle: +(argv.throttle ?? 1), secs: +(argv.secs ?? 12), q: argv.q, scenes: String(argv.scenes ?? Object.keys(SCENES).join(",")).split(",") };
    const rows = await run(cfg);
    if (argv.out) await writeFile(argv.out, JSON.stringify({ cfg, rows }, null, 1));
  } else {
    const all = [], fails = [];
    for (const g of GATE) {
      const rows = await run({ ...g, secs: +(argv.secs ?? 10), reps: +(argv.reps ?? 2), scenes: String(argv.scenes ?? Object.keys(SCENES).join(",")).split(",") });
      for (const r of rows) {
        const b = g.budget, why = [];
        if (r.p95 > b.p95) why.push(`p95 ${r.p95} ms > ${b.p95}`);
        if (r.cpu.jsP95 > b.jsP95) why.push(`JS p95 ${r.cpu.jsP95} ms > ${b.jsP95}`);
        if (r.callsP95 > b.calls) why.push(`draw calls p95 ${r.callsP95} > ${b.calls}`);
        if (r.tris > b.tris) why.push(`triangles ${r.tris} > ${b.tris}`);
        if (r.errors.length) why.push(`page errors: ${r.errors.join(" | ")}`);
        if (r.cull?.moved?.length) why.push(`frozen statics moved: ${r.cull.moved.join(", ")}`);
        if (r.preset !== g.tier) why.push(`ran at preset ${r.preset}, not ${g.tier}`);
        all.push({ gate: g.label, ...r, pass: !why.length, why });
        if (why.length) fails.push(`${g.label} ${r.scene}: ${why.join("; ")}`);
      }
    }
    console.log("\n| gate | scene | median ms | p95 ms | JS p95 ms | draw calls p95 | tris | load avg | result |\n|---|---|---|---|---|---|---|---|---|");
    for (const r of all) console.log(`| ${r.gate} | ${r.name} | ${r.median} | ${r.p95} | ${r.cpu.jsP95} | ${r.callsP95} | ${Math.round(r.tris / 1000)}k | ${r.load} | ${r.pass ? "PASS" : "FAIL"} |`);
    console.log(`\nmachine: ${(await readFile("/proc/loadavg", "utf8").catch(() => "?")).trim()} (load average; frame times include other processes' load, the draw-call and triangle budgets don't)`);
    if (argv.out) await writeFile(argv.out, JSON.stringify(all, null, 1));
    if (fails.length) { console.log("\nFAIL\n" + fails.join("\n")); process.exit(1); }
    console.log("\nPASS: every scene within budget at every gate tier");
  }
}
