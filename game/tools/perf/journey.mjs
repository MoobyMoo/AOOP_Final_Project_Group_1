// The stutter journey (DUCKOV_PLAYER_PAIN.md F10; research/perf/PERF_PLAN.md section 8): one real trip with mouse and
// keys, recorded frame by frame. The vault, the pod launch and the raid start (behind the loading curtain), the first
// fight (every first-time shot, hit and spark), the extraction and the return to the vault. Reports per phase the
// worst frame and the hitches (frames over twice the median) per minute, every save write (localStorage.setItem) and
// the shader programs compiled after the raid's warm-up (each a first-time compile hitch).
import { readFile } from "node:fs/promises";
import { quantile, hitches, SPIKE_MS } from "./stats.mjs";

const VAULT_MS = 3000;
const ARRIVE_MS = 3000;
const FIGHT_MS = 6000;
const HOME_MS = 3000;
const AFTER_MS = 1000;
const FIGHT_AT = [4, 19];

/** in the page: frames, scene, programs and save writes, timestamped; marks come from the tool */
function instrument() {
  const r = window.__G.stage.renderer;
  const log = { frames: [], programs: [], saves: [], marks: [] };
  window.__journey = log;
  let last = performance.now();
  let progs = r.info.programs?.length ?? 0;
  const tick = (t) => {
    log.frames.push({ t, dt: t - last, scene: window.__G.scene });
    last = t;
    const n = r.info.programs?.length ?? 0;
    if (n !== progs) {
      const made = (r.info.programs ?? []).slice(progs).map((p) => `${p.name}:${p.cacheKey.slice(0, 24)}`);
      log.programs.push({ t, n, scene: window.__G.scene, made });
    }
    progs = n;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  const setItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    const t0 = performance.now();
    setItem.call(this, k, v);
    log.saves.push({ t: t0, ms: performance.now() - t0, key: k, bytes: String(v).length });
  };
}
const mark = (page, name) => page.evaluate((n) => window.__journey.marks.push({ t: performance.now(), name: n }), name);

async function newSaveInVault(page, base, gfx) {
  await page.goto(`${base}/game.html?dev&fresh${gfx}`);
  await page.waitForFunction(() => window.__G?.save, null, { timeout: 120000 });
  await page.evaluate(() => {
    const save = { ...window.__G.save, lookDone: true, money: 300 };
    localStorage.setItem("bv_g1", JSON.stringify(save));
  });
  await page.goto(`${base}/game.html?dev&perf&notutorial${gfx}`);
  const inVault = () => window.__G?.scene === "bunker" && window.__g?.home && window.__perf;
  await page.waitForFunction(inVault, null, { timeout: 120000 });
  await page.waitForTimeout(1500);
}
async function launchPod(page) {
  await page.evaluate(() => window.__g.home.pos.set(0, 0, -8.2));
  await page.keyboard.down("w");
  await page.waitForFunction(() => document.getElementById("hp")?.classList.contains("on"), null, { timeout: 8000 });
  await page.keyboard.up("w");
  await page.waitForTimeout(150);
  await page.keyboard.press("e");
  await page.click('.dcard[data-a="dest:beach"]');
  await mark(page, "launch");
  await page.click('button[data-a="launch:beach"]');
  await page.waitForFunction(() => window.__G.scene === "raid", null, { timeout: 60000 });
}
/** in the page: the nearest standing enemy's screen point */
function nearestEnemyOnScreen() {
  const G = window.__G;
  let best = null;
  let bestD = Infinity;
  for (const e of G.enemies) {
    if (e.down || e.fauna) continue;
    const d = e.p.distanceTo(G.pp);
    if (d < bestD) {
      best = e;
      bestD = d;
    }
  }
  if (!best) return null;
  const v = best.p.clone();
  v.y += 1;
  v.project(G.stage.camera);
  return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight];
}
async function firstFight(page) {
  await page.evaluate(([x, z]) => {
    const G = window.__G;
    window.__ui.visitors.pirateAt = null;
    const floor = () => {
      G.hp = Math.max(G.hp, G.maxHp * 0.6);
      requestAnimationFrame(floor);
    };
    requestAnimationFrame(floor);
    window.__g.tp(x, z);
  }, FIGHT_AT);
  await page.waitForTimeout(800);
  await mark(page, "fight");
  const t0 = Date.now();
  while (Date.now() - t0 < FIGHT_MS) {
    const pt = await page.evaluate(nearestEnemyOnScreen);
    if (pt) await page.mouse.move(pt[0], pt[1]);
    await page.mouse.down();
    await page.waitForTimeout(400);
    await page.mouse.up();
    await page.keyboard.press("r");
  }
}
async function extract(page) {
  await mark(page, "extract");
  const ex = await page.evaluate(() => window.__g.exits().find((e) => e.open && /hatch|tube/.test(e.kind)));
  await page.evaluate(([x, z]) => window.__g.tp(x + 10, z - 4), [ex.x, ex.z]);
  await page.waitForTimeout(400);
  await page.evaluate(([x, z]) => window.__g.tp(x, z), [ex.x, ex.z]);
  await page.waitForFunction(() => window.__G.scene === "bunker", null, { timeout: 30000 });
}

/** frames between two times */
const between = (frames, a, b) => frames.filter((f) => f.t > a && f.t <= b);
function phase(frames, a, b) {
  const dt = frames.filter((f) => f.t > a && f.t <= b).map((f) => f.dt);
  return { frames: dt.length, median: quantile(dt, 0.5), ...hitches(dt) };
}
function analyse(log) {
  const at = (name) => log.marks.find((m) => m.name === name)?.t ?? 0;
  const firstIn = (scene, after) => log.frames.find((f) => f.t > after && f.scene === scene)?.t ?? after;
  const end = log.frames.at(-1)?.t ?? 0;
  const launch = at("launch");
  const raidAt = firstIn("raid", launch);
  const fight = at("fight");
  const ext = at("extract");
  const homeAt = firstIn("bunker", ext);
  const worst = (a, b) => +Math.max(0, ...between(log.frames, a, b).map((f) => f.dt)).toFixed(1);
  const compiled = (a, b) => log.programs.filter((p) => p.t > a && p.t <= b).length;
  const saves = log.saves.filter((s) => s.key !== "bv_gfx");
  return {
    vault: phase(log.frames, 0, launch),
    raidStart: {
      worst: worst(launch, raidAt + AFTER_MS),
      behindCurtain: true,
      programs: compiled(launch, raidAt + AFTER_MS),
    },
    arrival: phase(log.frames, raidAt + AFTER_MS, fight),
    fight: { ...phase(log.frames, fight, ext), programsCompiled: compiled(fight, ext) },
    extraction: { worst: worst(ext, homeAt + AFTER_MS), programs: compiled(ext, homeAt + AFTER_MS) },
    home: phase(log.frames, homeAt + AFTER_MS, end),
    saves: {
      count: saves.length,
      maxMs: +Math.max(0, ...saves.map((s) => s.ms)).toFixed(2),
      totalMs: +saves.reduce((x, s) => x + s.ms, 0).toFixed(1),
      maxKB: +(Math.max(0, ...saves.map((s) => s.bytes)) / 1024).toFixed(1),
    },
    programsAfterWarmup: compiled(raidAt + AFTER_MS, end),
    // what to look at: every frame over SPIKE_MS and every program compile, in ms after the pod launch
    spikes: log.frames.filter((f) => f.dt > SPIKE_MS).map((f) => [Math.round(f.t - launch), Math.round(f.dt), f.scene]),
    compiles: log.programs.map((p) => [Math.round(p.t - launch), p.n, p.scene, p.made.join("+")]),
    marks: Object.fromEntries(log.marks.map((m) => [m.name, Math.round(m.t - launch)])),
  };
}

/** the whole trip at one setup: { tier, w, h, throttle, q } */
export async function runJourney(browser, base, cfg) {
  const load = +(await readFile("/proc/loadavg", "utf8").catch(() => "0")).split(" ")[0];
  const page = await browser.newPage({ viewport: { width: cfg.w, height: cfg.h }, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  const gfx = `${cfg.tier && cfg.tier !== "none" ? `&gfx=${cfg.tier}` : ""}${cfg.q ? "&" + cfg.q : ""}`;
  await newSaveInVault(page, base, gfx);
  await page.evaluate(instrument);
  const cdp = await page.context().newCDPSession(page);
  if (cfg.throttle > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cfg.throttle });
  await page.waitForTimeout(VAULT_MS);
  await launchPod(page);
  await page.waitForTimeout(ARRIVE_MS);
  await firstFight(page);
  await extract(page);
  await page.waitForTimeout(HOME_MS);
  if (cfg.throttle > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  const log = await page.evaluate(() => window.__journey);
  await page.close();
  return { load, ...analyse(log), errors };
}
