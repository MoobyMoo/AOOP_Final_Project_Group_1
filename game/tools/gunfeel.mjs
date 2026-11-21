/* eslint-disable max-lines -- standalone Playwright gun feel test and capture harness */
// Gun-handling checks (scatter, recoil, ADS, ?tune, the Esc settings plate): real mouse and keys on the built game,
// numbers read from the page (combat/handling.ts __gun, core/raid.ts __cam, core/tune.ts __tune), crops saved.
//   node tools/gunfeel.mjs <outdir> [scenario,...]     BASE=http://127.0.0.1:5356 (never 5318 or 5340)
// scenarios: burst rest kick ads tune menu sights comp supp laser   (the last four: G1.5 row 36 attachments)
//            identity: every gun, a full magazine hip and aimed with the cursor still: recoil traces and the aimed
//            sight picture (gun identity, 2026-11-21); writes identity.json, recoil_sheet.png, identity/<id>_*.png
//            arsenal: every gun in combat/guns.ts measured in game (time to kill a still 48 HP target, the resting
//            cone hip and aimed, the first shot's kick in px at 1440, the aimed camera lead and FOV) and set against
//            Duckov's class bands (research/duckov-re/balance_ranges.json); writes arsenal.md and arsenal.json
//            bench: the TTK bench (G1.5 council Track D). Per gun, TRIALS (default 30) seeded trials of observed hip
//            fire against a still 48 HP target, beside the direct-hit model; writes bench.md and bench.json
//            (env TRIALS, GUNS=id,id to limit)
import { chromium } from "playwright-core";
import fs from "node:fs";
import { equip, gunList, hero, simWait } from "./gunlab.mjs";
const [OUT = "/tmp/bv-gun-shots", only = ""] = process.argv.slice(2);
const BASE = process.env.BASE ?? "http://127.0.0.1:5356";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
fs.mkdirSync(OUT, { recursive: true });
const want = (s) => !only || only.split(",").includes(s);
const W = 1600,
  H = 900;
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"],
});
const log = {};
const r2 = (v) => Math.round(v * 100) / 100;

async function open(query) {
  const ctx = await b.newContext({ viewport: { width: W, height: H } });
  const p = await ctx.newPage();
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("dialog", (d) => d.accept(p.nextPrompt ?? undefined));
  await p.goto(`${BASE}/game.html?fresh=1&raid=1&dev&${query}`);
  await p.waitForFunction(() => window.__g?.G?.scene === "raid", null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  await p.evaluate(() => {
    for (const c of [".h3-banner", ".h3-help"]) {
      const el = document.querySelector(c);
      if (el) el.style.display = "none";
    }
  });
  p.errs = errs;
  p.ctx = ctx;
  return p;
}
/** start a per-frame recorder of the handling state and the crosshair */
const record = (p) =>
  p.evaluate(() => {
    window.__rec = [];
    window.__recOn = true;
    const G = window.__g.G;
    const f = () => {
      const g = window.__gun,
        c = document.querySelector(".h3-cross"),
        m = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(c?.style.transform || "");
      window.__rec.push({
        t: +G.raidT.toFixed(4),
        sc: +g.currentScatter().toFixed(3),
        base: +g.HS.scatter.toFixed(3),
        mv: +g.HS.move.toFixed(3),
        ads: +g.HS.ads.toFixed(3),
        rx: +g.HS.rx.toFixed(2),
        ry: +g.HS.ry.toFixed(2),
        shots: g.HS.shots,
        mag: G.mag,
        cx: m ? +m[1] : null,
        cy: m ? +m[2] : null,
        gap: parseFloat(c?.style.getPropertyValue("--spread") || "0"),
        speed: +Math.hypot(G.vel.x, G.vel.z).toFixed(2),
        sprint: G.sprinting,
      });
      if (window.__recOn) requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  });
const stop = (p) =>
  p.evaluate(() => {
    window.__recOn = false;
    return window.__rec;
  });
/** a fast clicker on the left button until `done` holds in the page: the Kingpin is semi (one round per pull,
 *  combat/trigger.ts), and a click every ~50 ms keeps a pull inside the 0.12 s buffer, so it fires at its interval */
async function clickUntil(p, done, timeout) {
  const t0 = Date.now();
  while (!(await p.evaluate(done))) {
    if (Date.now() - t0 > timeout) throw new Error(`clickUntil: not done after ${timeout} ms`);
    await p.mouse.down();
    await p.waitForTimeout(20);
    await p.mouse.up();
    await p.waitForTimeout(30);
  }
}
async function crop(p, name, x, y, w = 260, h = 260) {
  const f = `${OUT}/${name}.png`;
  await p.screenshot({
    path: f,
    clip: {
      x: Math.max(0, Math.min(W - w, x - w / 2)),
      y: Math.max(0, Math.min(H - h, y - h / 2)),
      width: w,
      height: h,
    },
  });
  return f;
}

if (want("burst")) {
  // scatter grows over a 6-shot burst, then recovers
  const p = await open("peace=1&ts=0.5");
  const [hx, hy] = await hero(p);
  const ax = hx + 260,
    ay = hy - 40;
  await p.mouse.move(ax, ay);
  await p.waitForTimeout(800);
  await crop(p, "burst_0_rest", ax, ay);
  await record(p);
  await p.waitForTimeout(300);
  await clickUntil(p, () => window.__gun.HS.shots >= 6, 15000);
  await crop(p, "burst_1_after6", ax, ay);
  await p.waitForTimeout(500);
  await crop(p, "burst_2_recovering", ax, ay);
  await p.waitForTimeout(2500);
  await crop(p, "burst_3_recovered", ax, ay);
  const rec = await stop(p);
  const shots = [];
  for (let i = 1; i < rec.length; i++)
    if (rec[i].shots > rec[i - 1].shots)
      shots.push({ shot: rec[i].shots, t: rec[i].t, coneUsed: rec[i - 1].sc, after: rec[i].sc, gapPx: rec[i].gap });
  const last = shots[shots.length - 1],
    rest = rec[0].sc;
  const back = rec.find((q) => q.t > last.t && q.sc <= rest + 0.05);
  const peak = Math.max(...rec.map((q) => q.sc));
  log.burst = {
    restDeg: rest,
    perShot: shots,
    peakDeg: peak,
    recoveredToRestAfterS: back ? r2(back.t - last.t) : null,
    gapRestPx: rec[0].gap,
    gapPeakPx: Math.max(...rec.map((q) => q.gap)),
    errs: p.errs,
  };
  fs.writeFileSync(`${OUT}/burst_series.json`, JSON.stringify(rec));
  await p.ctx.close();
}

if (want("rest")) {
  // resting cone standing vs walking vs sprinting, hip and ADS
  const p = await open("peace=1");
  const [hx, hy] = await hero(p);
  await p.mouse.move(hx + 240, hy - 30);
  await p.waitForTimeout(600);
  const read = () =>
    p.evaluate(() => {
      const g = window.__gun,
        G = window.__g.G;
      return {
        sc: +g.currentScatter().toFixed(2),
        move: +g.HS.move.toFixed(2),
        ads: +g.HS.ads.toFixed(2),
        speed: +Math.hypot(G.vel.x, G.vel.z).toFixed(2),
        sprint: G.sprinting,
        gap: parseFloat(document.querySelector(".h3-cross").style.getPropertyValue("--spread")),
      };
    });
  const out = {};
  out.standHip = await read();
  const cx = (await hero(p))[0],
    cy = (await hero(p))[1];
  await p.keyboard.down("d");
  await p.waitForTimeout(700);
  out.walkHip = await read();
  await crop(
    p,
    "rest_walk_hip",
    ...(await p.evaluate(() => {
      const c = document.querySelector(".h3-cross");
      const m = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(c.style.transform);
      return [+m[1], +m[2]];
    })),
  );
  await p.keyboard.down("Shift");
  await p.waitForTimeout(700);
  out.sprintHip = await read();
  await p.keyboard.up("Shift");
  await p.keyboard.up("d");
  await p.waitForTimeout(900);
  out.standAgain = await read();
  void cx;
  void cy;
  await p.mouse.down({ button: "right" });
  await p.waitForTimeout(800);
  out.standAds = await read();
  await p.keyboard.down("a");
  await p.waitForTimeout(700);
  out.walkAds = await read();
  await p.keyboard.up("a");
  await p.mouse.up({ button: "right" });
  await p.waitForTimeout(600);
  log.rest = { ...out, errs: p.errs };
  await p.ctx.close();
}

if (want("kick")) {
  // the crosshair kicks with each shot and settles back to the cursor
  const p = await open("peace=1&ts=0.25");
  const [hx, hy] = await hero(p);
  const ax = hx + 260,
    ay = hy - 80;
  await p.mouse.move(ax, ay);
  await p.waitForTimeout(800);
  await record(p);
  await p.waitForTimeout(300);
  const frames = [];
  for (let s = 0; s < 3; s++) {
    await p.mouse.down();
    await p.waitForTimeout(30);
    await p.mouse.up();
    if (s === 0)
      for (let i = 0; i < 8; i++) {
        frames.push(await crop(p, `kick_${String(i).padStart(2, "0")}`, ax, ay, 200, 200));
        await p.waitForTimeout(25);
      }
    await p.waitForTimeout(1600);
  }
  const rec = await stop(p);
  const base = rec[0],
    per = [];
  for (let i = 1; i < rec.length; i++)
    if (rec[i].shots > rec[i - 1].shots) {
      // d: crosshair to the (fixed) cursor on screen; r: the recoil offset itself
      const after = rec.slice(i).filter((q) => q.t - rec[i].t < 0.6),
        off = after.map((q) => ({ t: q.t - rec[i].t, d: Math.hypot(q.cx - ax, q.cy - ay), r: Math.hypot(q.rx, q.ry) }));
      const pk = off.reduce((a, q) => (q.r > a.r ? q : a), off[0]);
      const settle = off.find((q) => q.t > pk.t && q.r < 0.5);
      per.push({
        shot: rec[i].shots,
        peakPx: r2(pk.r),
        crossToCursorAtPeakPx: r2(pk.d),
        peakAtS: r2(pk.t),
        settledAtS: settle ? r2(settle.t) : null,
        crossToCursorSettledPx: settle ? r2(settle.d) : null,
      });
    }
  log.kick = {
    cursor: [r2(ax), r2(ay)],
    crossAtRest: [base.cx, base.cy],
    perShot: per,
    frames: frames.length,
    windowH: H,
    errs: p.errs,
  };
  fs.writeFileSync(`${OUT}/kick_series.json`, JSON.stringify(rec));
  await p.ctx.close();
}

if (want("ads")) {
  // ADS pushes the camera and zooms; measured from the focus lead and the FOV
  const p = await open("peace=1");
  const [hx, hy] = await hero(p);
  const ax = hx + 300,
    ay = hy - 120;
  await p.mouse.move(ax, ay);
  await p.waitForTimeout(1000);
  await p.mouse.move(ax - 1, ay);
  await p.waitForTimeout(800);
  const read = () =>
    p.evaluate(() => {
      const G = window.__g.G,
        c = window.__cam;
      const v = G.pp
        .clone()
        .setY(G.pp.y + 1)
        .project(G.stage.camera);
      return {
        lead: +c.lead.length().toFixed(3),
        focusFromHero: +Math.hypot(c.focus.x - G.pp.x, c.focus.z - G.pp.z).toFixed(3),
        aimDist: +Math.hypot(G.aimPoint.x - G.pp.x, G.aimPoint.z - G.pp.z).toFixed(2),
        fov: +G.stage.camera.fov.toFixed(3),
        ads: +window.__gun.HS.ads.toFixed(2),
        heroScreen: [Math.round((v.x * 0.5 + 0.5) * innerWidth), Math.round((-v.y * 0.5 + 0.5) * innerHeight)],
        scatter: +window.__gun.currentScatter().toFixed(2),
      };
    });
  await p.mouse.move(ax + 1, ay);
  await p.mouse.move(ax, ay);
  await p.waitForTimeout(100);
  const hip = await read();
  await p.screenshot({ path: `${OUT}/ads_0_hip.png` });
  await crop(p, "ads_cross_hip", ax, ay, 220, 220);
  await p.mouse.down({ button: "right" });
  const ramp = [];
  for (let i = 0; i < 8; i++) {
    ramp.push(await p.evaluate(() => [+window.__g.G.raidT.toFixed(2), +window.__gun.HS.ads.toFixed(2)]));
    await p.waitForTimeout(50);
  }
  await p.waitForTimeout(1500);
  const ads = await read();
  await p.screenshot({ path: `${OUT}/ads_1_aimed.png` });
  const cross = await p.evaluate(() => {
    const m = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(document.querySelector(".h3-cross").style.transform);
    return [+m[1], +m[2]];
  });
  await crop(p, "ads_cross_aimed", cross[0], cross[1], 220, 220);
  await p.mouse.down();
  await p.waitForTimeout(20);
  await p.mouse.up();
  await p.waitForTimeout(60);
  await crop(p, "ads_cross_shot", cross[0], cross[1], 220, 220);
  await p.mouse.up({ button: "right" });
  await p.mouse.move(ax + 1, ay);
  await p.waitForTimeout(1200);
  await p.mouse.move(ax, ay);
  await p.waitForTimeout(100);
  const back = await read();
  log.ads = {
    hip,
    ads,
    released: back,
    pushU: r2(ads.lead - hip.lead),
    fovScale: r2(ads.fov / hip.fov),
    heroShiftPx: [ads.heroScreen[0] - hip.heroScreen[0], ads.heroScreen[1] - hip.heroScreen[1]],
    ramp,
    errs: p.errs,
  };
  await p.ctx.close();
}

if (want("tune")) {
  // ?tune panel: a slider change applies live, persists, and reset restores it
  const p = await open("peace=1&tune");
  const [hx, hy] = await hero(p);
  await p.mouse.move(hx + 240, hy - 40);
  await p.waitForTimeout(500);
  const before = await p.evaluate(() => ({
    rest: window.__tune.get("gun", "rest"),
    sc: window.__gun.currentScatter(),
    gap: parseFloat(document.querySelector(".h3-cross").style.getPropertyValue("--spread")),
    groups: window.__tune.groups(),
  }));
  // through the panel UI: open the "gun" folder and type 14 into its first number box
  await p.locator(".lil-gui.bv-tune > .children > .lil-gui > .title", { hasText: /^gun$/ }).click();
  const box = p
    .locator(".lil-gui.bv-tune .lil-gui", { has: p.locator(".title", { hasText: /^gun$/ }) })
    .locator(".controller.number input")
    .first();
  await box.fill("14");
  await box.press("Enter");
  await p.waitForTimeout(400);
  await p.screenshot({ path: `${OUT}/tune_panel.png`, clip: { x: W - 420, y: 0, width: 420, height: 620 } });
  const after = await p.evaluate(() => ({
    rest: window.__tune.get("gun", "rest"),
    sc: window.__gun.currentScatter(),
    gap: parseFloat(document.querySelector(".h3-cross").style.getPropertyValue("--spread")),
    stored: localStorage.getItem("bv_tune"),
  }));
  await crop(
    p,
    "tune_cross_after",
    ...(await p.evaluate(() => {
      const m = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(document.querySelector(".h3-cross").style.transform);
      return [+m[1], +m[2]];
    })),
  );
  // a camera value through the API, read back from the camera
  const cam = await p.evaluate(async () => {
    const d0 = window.__g.G.stage.camera.position.distanceTo(window.__g.G.stage.focus);
    window.__tune.set("camera", "dist", 30);
    await new Promise((r) => setTimeout(r, 300));
    const d1 = window.__g.G.stage.camera.position.distanceTo(window.__g.G.stage.focus);
    window.__tune.reset("camera");
    return { before: +d0.toFixed(2), after: +d1.toFixed(2) };
  });
  const exported = await p.evaluate(() => window.__tune.export());
  await p.reload();
  await p.waitForFunction(() => window.__g?.G?.scene === "raid", null, { timeout: 90000 });
  await p.waitForTimeout(800);
  const reloaded = await p.evaluate(() => ({ rest: window.__tune.get("gun", "rest") }));
  await p.evaluate(() => window.__tune.reset("gun"));
  await p.waitForTimeout(300);
  const reset = await p.evaluate(() => ({
    rest: window.__tune.get("gun", "rest"),
    stored: localStorage.getItem("bv_tune"),
    sc: window.__gun.currentScatter(),
  }));
  const imported = await p.evaluate((j) => {
    const n = window.__tune.import(j);
    const v = window.__tune.get("gun", "rest");
    window.__tune.reset("gun");
    return { n, rest: v };
  }, exported);
  log.tune = {
    before,
    after,
    cam,
    exported: JSON.parse(exported),
    afterReload: reloaded,
    afterReset: reset,
    importRoundTrip: imported,
    errs: p.errs,
  };
  await p.ctx.close();
}

if (want("menu")) {
  // the Esc settings plate: open/pause/volume/controls/resume, Esc priority, quit to bunker, bunker Esc
  const p = await open("");
  const out = {};
  const state = () =>
    p.evaluate(() => ({
      open: !!document.querySelector(".set3"),
      raidT: +window.__g.G.raidT.toFixed(2),
      scene: window.__g.G.scene,
      loot: !!document.querySelector(".lv"),
      map: !!document.querySelector(".mv3, .mapview, [class*=mv3]"),
    }));
  await p.mouse.move(W / 2 + 200, H / 2);
  await p.waitForTimeout(300);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(300);
  const s1 = await state();
  await p.waitForTimeout(700);
  const s2 = await state();
  out.openPaused = { opened: s1.open, raidTBefore: s1.raidT, raidTAfter700ms: s2.raidT };
  await p.screenshot({ path: `${OUT}/menu_raid.png` });
  await p.click('.set3 [data-tab="audio"]'); // UI v6: the pause screen's Settings are in tabs
  const slider = p.locator('.set3 input[data-bus="master"]');
  await slider.focus();
  for (let i = 0; i < 10; i++) await slider.press("ArrowLeft");
  out.master = await p.evaluate(() => ({
    shown: document.querySelector('.set3 [data-v="master"]').textContent,
    stored: JSON.parse(localStorage.getItem("bv_volume") ?? "{}").master,
  }));
  // the "show controls" key list is gone (UI v6, STATUS 2026-11-19): keys live in Settings > Controls
  out.controls = await p.evaluate(() => ({
    tab: !!document.querySelector('.set3 [data-tab="controls"]'),
    keyList: !!document.querySelector(".h3-help"),
  }));
  await p.locator('.set3 button[data-a="resume"]').click();
  await p.waitForTimeout(400);
  const s3 = await state();
  out.resume = { closed: !s3.open, raidTRuns: s3.raidT > s2.raidT };
  await p.keyboard.press("Escape");
  await p.waitForTimeout(200);
  out.escOpens = (await state()).open;
  await p.keyboard.press("Escape");
  await p.waitForTimeout(200);
  out.escCloses = !(await state()).open;
  // Tab loot screen: Esc closes it and does not open settings
  await p.keyboard.press("Tab");
  await p.waitForTimeout(600);
  const l1 = await state();
  await p.keyboard.press("Escape");
  await p.waitForTimeout(400);
  const l2 = await state();
  out.lootFirst = { lootOpened: l1.loot, afterEsc: { loot: l2.loot, settings: l2.open } };
  // map: Esc closes it and does not open settings
  await p.keyboard.press("m");
  await p.waitForTimeout(600);
  const m1 = await p.evaluate(() => window.__ui?.mapOpen?.() ?? null);
  const mapBefore = await p.evaluate(() => document.querySelectorAll("body > div").length);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(500);
  const m2 = await state();
  out.mapFirst = {
    mapOpenedProbe: m1,
    bodyDivsWithMap: mapBefore,
    afterEsc: { settings: m2.open, bodyDivs: await p.evaluate(() => document.querySelectorAll("body > div").length) },
  };
  // quit to bunker: two clicks; counts as a bonk-out
  await p.keyboard.press("Escape");
  await p.waitForTimeout(300);
  await p.locator('.set3 button[data-a="quit"]').click();
  await p.waitForTimeout(200);
  out.quitArmed = await p.evaluate(() => ({
    label: document.querySelector('.set3 button[data-a="quit"]').textContent,
    scene: window.__g.G.scene,
  }));
  await p.screenshot({ path: `${OUT}/menu_quit_armed.png` });
  await p.locator('.set3 button[data-a="quit"]').click();
  await p.waitForFunction(() => window.__g.G.scene === "bunker", null, { timeout: 20000 });
  await p.waitForTimeout(1500);
  out.quit = await p.evaluate(() => ({
    scene: window.__g.G.scene,
    raids: window.__raids?.map((r) => r.how),
    bonkOuts: window.__g.G.save.stats.bonkOuts,
    resultPanel: window.__g.home.panelOpen(),
  }));
  // bunker: Esc closes the result panel first, then opens settings (no quit button there)
  await p.keyboard.press("Escape");
  await p.waitForTimeout(400);
  const k1 = await p.evaluate(() => ({
    panel: window.__g.home.panelOpen(),
    settings: !!document.querySelector(".set3"),
  }));
  await p.keyboard.press("Escape");
  await p.waitForTimeout(400);
  const k2 = await p.evaluate(() => ({
    panel: window.__g.home.panelOpen(),
    settings: !!document.querySelector(".set3"),
    quitButton: !!document.querySelector('.set3 button[data-a="quit"]'),
  }));
  await p.screenshot({ path: `${OUT}/menu_bunker.png` });
  await p.keyboard.press("Escape");
  await p.waitForTimeout(300);
  await p.evaluate(() => window.__g.home.open("bench"));
  await p.waitForTimeout(300);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(400);
  const k3 = await p.evaluate(() => ({
    panel: window.__g.home.panelOpen(),
    settings: !!document.querySelector(".set3"),
  }));
  out.bunker = { firstEsc: k1, secondEsc: k2, stationPanelEsc: k3 };
  await p.evaluate(() => {
    localStorage.removeItem("bv_settings");
    localStorage.setItem("bv_volume", "{}");
  });
  log.menu = { ...out, errs: p.errs };
  await p.ctx.close();
}
// ---------------------------------------------------------------- attachments (G1.5 row 36)
/** fit exactly this set on the Kingpin (setup through the capture hook; the loot-screen fitting is uitest's job) */
const fitOnly = (p, ids) =>
  p.evaluate((ids) => {
    const S = window.__gunStats,
      G = window.__g.G;
    window.__arsenal.switchTo(0);
    const g = G.save.guns[0].atts;
    for (const k of Object.keys(g)) {
      const old = S.unfit(k, 0);
      if (old) G.pack.push(old);
    }
    /* into the pack: nothing vanishes from the ledger */ for (const id of ids) S.fit(window.__ui.own(id), 0);
    return { ...S.GUN };
  }, ids);
const crossAt = (p) =>
  p.evaluate(() => {
    const m = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(document.querySelector(".h3-cross").style.transform);
    return [+m[1], +m[2]];
  });

if (want("sights")) {
  // bare vs holo vs 2x: ADS camera lead, FOV, time to full aim; full-frame shots aimed
  const p = await open("peace=1");
  const [hx, hy] = await hero(p);
  const ax = hx + 330,
    ay = hy - 140;
  const read = () =>
    p.evaluate(() => {
      const G = window.__g.G,
        c = window.__cam;
      return {
        lead: +c.lead.length().toFixed(3),
        aimDist: +Math.hypot(G.aimPoint.x - G.pp.x, G.aimPoint.z - G.pp.z).toFixed(2),
        fov: +G.stage.camera.fov.toFixed(3),
        ads: +window.__gun.HS.ads.toFixed(3),
      };
    });
  const out = {};
  for (const [name, ids] of [
    ["bare", []],
    ["holo", ["att_sight_holo"]],
    ["2x", ["att_sight_2x"]],
  ]) {
    const gun = await fitOnly(p, ids);
    await p.mouse.move(ax + 1, ay);
    await p.mouse.move(ax, ay);
    await p.waitForTimeout(1200);
    const hip = await read();
    // time to full aim, from a per-frame record of the aim amount and the game clock
    await p.evaluate(() => {
      window.__ar = [];
      window.__arOn = true;
      const f = () => {
        window.__ar.push([window.__g.G.raidT, window.__gun.HS.ads]);
        if (window.__arOn) requestAnimationFrame(f);
      };
      requestAnimationFrame(f);
    });
    await p.mouse.down({ button: "right" });
    await p.waitForTimeout(1800);
    const ar = await p.evaluate(() => {
      window.__arOn = false;
      return window.__ar;
    });
    const t0 = (ar.find((q) => q[1] > 0) ?? ar[0])[0],
      full = ar.find((q) => q[1] >= 0.999);
    const aimed = await read();
    await p.screenshot({ path: `${OUT}/sight_${name}_aimed.png` });
    await p.mouse.up({ button: "right" });
    await p.waitForTimeout(900);
    out[name] = {
      adsDistFactor: r2(gun.adsDist),
      adsFovScale: +gun.adsFov.toFixed(3),
      adsTimeStat: r2(gun.adsTime),
      measuredFullAimS: full ? r2(full[0] - t0 + 1 / 60) : null,
      hipLeadU: hip.lead,
      aimedLeadU: aimed.lead,
      leadPushU: r2(aimed.lead - hip.lead),
      hipFov: hip.fov,
      aimedFov: aimed.fov,
      fovScaleMeasured: +(aimed.fov / hip.fov).toFixed(3),
      aimDistU: aimed.aimDist,
    };
  }
  await fitOnly(p, []);
  log.sights = { ...out, errs: p.errs };
  await p.ctx.close();
}

if (want("comp")) {
  // compensator: recoil kick px over 6 single shots, bare vs fitted (same raid seed, so the same random picks)
  const out = {};
  for (const [name, ids] of [
    ["bare", []],
    ["comp", ["att_muzzle_comp"]],
  ]) {
    const p = await open("peace=1");
    const gun = await fitOnly(p, ids);
    const [hx, hy] = await hero(p);
    const ax = hx + 260,
      ay = hy - 80;
    await p.mouse.move(ax, ay);
    await p.waitForTimeout(800);
    await record(p);
    await p.waitForTimeout(200);
    for (let s = 0; s < 6; s++) {
      await p.mouse.down();
      await p.waitForTimeout(30);
      await p.mouse.up();
      if (s === 0) {
        await p.waitForTimeout(40);
        await crop(p, `comp_${name}_kick`, ax, ay - 20, 200, 200);
      }
      await p.waitForTimeout(900);
    }
    const rec = await stop(p),
      peaks = [],
      starts = [];
    for (let i = 1; i < rec.length; i++) if (rec[i].shots > rec[i - 1].shots) starts.push(i);
    starts.forEach((i, k) => {
      const end = starts[k + 1] ?? rec.length;
      const w = rec.slice(i, end).filter((q) => q.t - rec[i].t < 0.3);
      peaks.push(r2(Math.max(...w.map((q) => Math.hypot(q.rx, q.ry)))));
    });
    out[name] = {
      scaleV: r2(gun.scaleV),
      scaleH: r2(gun.scaleH),
      shots: peaks.length,
      peakKickPx: peaks,
      meanPeakPx: r2(peaks.reduce((a, b) => a + b, 0) / Math.max(1, peaks.length)),
      errs: p.errs,
    };
    await p.ctx.close();
  }
  out.reduction = out.bare.meanPeakPx ? r2(1 - out.comp.meanPeakPx / out.bare.meanPeakPx) : null;
  log.comp = out;
}

if (want("supp")) {
  // suppressor: AI hearing radius, a bandit 12 u behind you, the noise ring, and the shot's loudness
  const out = {};
  for (const [name, ids] of [
    ["bare", []],
    ["supp", ["att_muzzle_supp"]],
  ]) {
    const p = await open("");
    const gun = await fitOnly(p, ids);
    const [hx, hy] = await hero(p);
    await p.mouse.move(hx + 260, hy - 60);
    await p.waitForTimeout(500);
    // a patrolling bandit 12 u behind (outside its 10 u sight), the rest parked far away
    const setup = await p.evaluate(() => {
      const G = window.__g.G,
        aim = G.aimYaw,
        b = G.enemies.find((e) => e.kind === "bandit" && !e.down);
      for (const e of G.enemies)
        if (e !== b) {
          e.p.set(e.p.x + 400, e.p.y, e.p.z + 400);
        }
      b.p.set(G.pp.x - Math.sin(aim) * 12, G.pp.y, G.pp.z - Math.cos(aim) * 12);
      b.state = "patrol";
      b.lastSeen = null;
      b.vel.set(0, 0, 0);
      window.__rings = 0;
      const hud = window.__ui?.hud;
      if (hud && !hud.__wrapped) {
        const f = hud.noiseRing;
        hud.noiseRing = (...a) => {
          window.__rings++;
          return f.apply(hud, a);
        };
        hud.__wrapped = true;
      }
      return { banditDistU: +Math.hypot(b.p.x - G.pp.x, b.p.z - G.pp.z).toFixed(2), state: b.state };
    });
    // the loudness of one shot, read off the sfx bus (peak and RMS in dBFS, and the spectral centroid in Hz)
    await p.mouse.click(hx + 260, hy - 60, { button: "right" });
    await p.waitForTimeout(300); // a click unlocks audio
    const tapOk = await p.evaluate(() => {
      window.__tap = window.__audio.tap();
      window.__tapShot = window.__audio.tap(true);
      return !!window.__tap;
    });
    // the whole sfx bus for loudness; the shot's crack + tail chain alone for its brightness (the brass and the slide
    // click are not muffled, so they would skew a whole-bus centroid)
    await p.evaluate(() => {
      const a = window.__tap,
        sh = window.__tapShot,
        ctx = window.__audio.ctx();
      window.__lv = { peak: 0, sumSq: 0, n: 0, cent: [], shotSumSq: 0, shotN: 0 };
      window.__lvOn = true;
      const buf = new Float32Array(a.fftSize),
        sb = new Float32Array(sh.fftSize),
        fb = new Float32Array(sh.frequencyBinCount);
      const f = () => {
        a.getFloatTimeDomainData(buf);
        let pk = 0,
          ss = 0;
        for (const v of buf) {
          pk = Math.max(pk, Math.abs(v));
          ss += v * v;
        }
        const L = window.__lv;
        L.peak = Math.max(L.peak, pk);
        L.sumSq += ss;
        L.n += buf.length;
        sh.getFloatTimeDomainData(sb);
        let spk = 0,
          sss = 0;
        for (const v of sb) {
          spk = Math.max(spk, Math.abs(v));
          sss += v * v;
        }
        L.shotSumSq += sss;
        L.shotN += sb.length;
        if (spk > 0.005) {
          sh.getFloatFrequencyData(fb);
          let num = 0,
            den = 0;
          for (let i = 0; i < fb.length; i++) {
            const m = Math.pow(10, fb[i] / 20);
            num += (m * i * ctx.sampleRate) / sh.fftSize;
            den += m;
          }
          L.cent.push(num / Math.max(1e-9, den));
        }
        if (window.__lvOn) requestAnimationFrame(f);
      };
      requestAnimationFrame(f);
    });
    await p.mouse.down();
    await p.waitForTimeout(30);
    await p.mouse.up();
    await p.waitForTimeout(500);
    const lv = await p.evaluate(() => {
      window.__lvOn = false;
      const L = window.__lv;
      return {
        busPeakDb: +(20 * Math.log10(L.peak + 1e-9)).toFixed(1),
        busRmsDb: +(10 * Math.log10(L.sumSq / Math.max(1, L.n) + 1e-12)).toFixed(1),
        shotLayerRmsDb: +(10 * Math.log10(L.shotSumSq / Math.max(1, L.shotN) + 1e-12)).toFixed(1),
        shotCentroidHz: L.cent.length ? Math.round(L.cent.reduce((a, b) => a + b, 0) / L.cent.length) : null,
      };
    });
    const after = await p.evaluate(() => {
      const G = window.__g.G,
        b = G.enemies.find((e) => e.kind === "bandit" && !e.down && Math.hypot(e.p.x - G.pp.x, e.p.z - G.pp.z) < 30);
      return { state: b?.state, rings: window.__rings, shots: window.__gun.HS.shots };
    });
    out[name] = {
      noiseRadiusU: r2(gun.noise),
      suppressedFlag: gun.suppressed,
      shotLevel: await p.evaluate(() => (window.__audio.tone.suppressed ? window.__audio.tone.level : 1)),
      banditAt: setup.banditDistU,
      banditBefore: setup.state,
      banditAfter: after.state,
      noiseRingsDrawn: after.rings,
      tap: tapOk,
      loudness: lv,
      errs: p.errs,
    };
    await p.ctx.close();
  }
  if (out.bare.loudness && out.supp.loudness) {
    out.busDropDb = r2(out.bare.loudness.busRmsDb - out.supp.loudness.busRmsDb);
    out.shotLayerDropDb = r2(out.bare.loudness.shotLayerRmsDb - out.supp.loudness.shotLayerRmsDb);
  }
  log.supp = out;
}

if (want("laser")) {
  // laser: the resting hip cone, standing and walking, bare vs fitted
  const p = await open("peace=1");
  const [hx, hy] = await hero(p);
  await p.mouse.move(hx + 240, hy - 30);
  await p.waitForTimeout(600);
  const read = () =>
    p.evaluate(() => {
      const g = window.__gun;
      return {
        sc: +g.currentScatter().toFixed(2),
        gapPx: parseFloat(document.querySelector(".h3-cross").style.getPropertyValue("--spread")),
      };
    });
  const out = {};
  for (const [name, ids] of [
    ["bare", []],
    ["laser", ["att_laser"]],
  ]) {
    const gun = await fitOnly(p, ids);
    await p.waitForTimeout(1500);
    const stand = await read();
    const c = await crossAt(p);
    await crop(p, `laser_${name}_cross`, c[0], c[1], 200, 200);
    await p.keyboard.down("d");
    await p.waitForTimeout(800);
    const walk = await read();
    await p.keyboard.up("d");
    await p.waitForTimeout(1200);
    out[name] = {
      restHipDeg: r2(gun.rest),
      maxHipDeg: r2(gun.max),
      standingDeg: stand.sc,
      standingGapPx: stand.gapPx,
      walkingDeg: walk.sc,
    };
  }
  await fitOnly(p, []);
  log.laser = { ...out, errs: p.errs };
  await p.ctx.close();
}
if (want("arsenal")) {
  const bands = JSON.parse(fs.readFileSync(new URL("../research/duckov-re/balance_ranges.json", import.meta.url)));
  // LMG: Duckov's belt-fed guns are rifle-class (POLISH_FINDINGS 17)
  const BY = { pistol: "pistol", smg: "SMG", rifle: "rifle", shotgun: "shotgun", sniper: "sniper", lmg: "rifle" };
  const band = (cls, stat) => bands.categories.guns.by_class[BY[cls]].stats[stat];
  const ttkBand = (cls) =>
    bands.ttk.find((t) => t.tier === "ordinary.hp_0_60" && t.class === BY[cls] && t.ammo === "neutral_ammo").stats
      .seconds;
  const rows = [];
  const p = await open("peace=1");
  const defs = await p.evaluate(() => JSON.parse(JSON.stringify(window.__arsenal.defs())));
  for (const id of Object.keys(defs)) {
    const d = defs[id],
      cal = d.caliber;
    // in hand, drawn, with a full magazine and rounds to spare (all through the real pickup and reload paths)
    await equip(p, id, cal, 300);
    await p.waitForTimeout(300);
    for (let k = 0; k < 4 && (await p.evaluate(() => window.__g.G.mag < window.__g.G.magSize)); k++) {
      await p.keyboard.press("r");
      await p.waitForFunction(() => window.__g.G.reloadT < 0, null, { timeout: 20000 });
      await p.waitForTimeout(100);
    }
    // the resting cone, hip then aimed; the camera lead and FOV at full aim
    const [hx, hy] = await hero(p);
    await p.mouse.move(hx + 420, hy - 40);
    await p.waitForTimeout(1500);
    const hip = await p.evaluate(() => ({
      cone: window.__gun.currentScatter(),
      lead: window.__cam.lead.length(),
      fov: window.__g.G.stage.camera.fov,
    }));
    await p.mouse.down({ button: "right" });
    await p.waitForTimeout(d.h.adsTime * 1000 + 2500); // the cone settles from the hip rest to the aimed one
    const ads = await p.evaluate(() => ({
      cone: window.__gun.currentScatter(),
      lead: window.__cam.lead.length(),
      fov: window.__g.G.stage.camera.fov,
      ads: window.__gun.HS.ads,
    }));
    await p.mouse.up({ button: "right" });
    await p.waitForTimeout(900);
    // the first shot's kick: the recoil offset's peak, px scaled to the 1440 reference
    await record(p);
    await p.mouse.click(hx + 420, hy - 40);
    await p.waitForTimeout(450);
    const rec = await stop(p),
      kick = (Math.max(0, ...rec.map((q) => Math.hypot(q.rx, q.ry))) * 1440) / H;
    await p.waitForTimeout(Math.max(900, d.interval * 1000 + 400));
    if (await p.evaluate(() => window.__g.G.mag < window.__g.G.magSize)) {
      await p.keyboard.press("r");
      await p.waitForFunction(() => window.__g.G.reloadT < 0, null, { timeout: 20000 });
    }
    // time to kill a still 48 HP target (Duckov's ordinary hp_0_60 median), hip at 6 u; snipers aimed at 12 u, shotguns
    // at 5 u
    const dist = d.cls === "sniper" ? 12 : d.cls === "shotgun" ? 5 : 6,
      aimed = d.cls === "sniper";
    const spot = await p.evaluate((dist) => {
      const g = window.__g,
        G = g.G;
      for (let a = 0; a < 16; a++) {
        const yaw = Math.PI + (((a * Math.PI) / 8) * (a % 2 ? 1 : -1)) / 2;
        const x = G.pp.x + Math.sin(yaw) * dist,
          z = G.pp.z + Math.cos(yaw) * dist;
        if (g.walkable(x, z) && g.los(G.pp.x, G.pp.z, x, z)) return { x, z };
      }
      return null;
    }, dist);
    if (!spot) {
      rows.push({ id, err: "no clear line for the target" });
      continue;
    }
    await p.evaluate(({ x, z }) => {
      window.__dummy = window.__ui.dummy(x, z, 48);
    }, spot);
    const aimAt = async () => {
      const [x, y] = await p.evaluate(() => {
        if (!window.__g.G.enemies.some((q) => q.id === window.__dummy && !q.down))
          return [innerWidth / 2, innerHeight / 2];
        const G = window.__g.G,
          e = G.enemies.find((q) => q.id === window.__dummy),
          v = e.p
            .clone()
            .setY(G.pp.y + 1)
            .project(G.stage.camera);
        /* the game picks the aim on the plane at the hero's chest */ return [
          (v.x * 0.5 + 0.5) * innerWidth,
          (-v.y * 0.5 + 0.5) * innerHeight,
        ];
      });
      await p.mouse.move(x, y, { steps: 2 });
    };
    await aimAt();
    await p.waitForTimeout(500);
    if (aimed) {
      await p.mouse.down({ button: "right" });
      await p.waitForTimeout(d.h.adsTime * 1000 + 500);
      await aimAt();
    }
    const s0 = await p.evaluate(() => ({
      shots: window.__g.G.log.shots,
      hits: window.__g.G.log.hits,
      t: window.__g.G.raidT,
    }));
    // a sniper waits for the aimed cone to settle between shots (it grows 30 deg a shot)
    const deliberate = d.cls === "sniper";
    // an auto gun's trigger is held; a semi, bolt or burst gun is clicked every loop (one round or burst per pull,
    // combat/trigger.ts; the loop's ~50 ms keeps a pull inside the 0.12 s buffer, so it fires at its interval)
    const held = !deliberate && d.fire === "auto",
      clicked = !deliberate && !held;
    if (held) await p.mouse.down();
    const t0 = Date.now();
    let first = null,
      killed = null;
    while (Date.now() - t0 < 20000) {
      const st = await p.evaluate(() => {
        const G = window.__g.G,
          e = G.enemies.find((q) => q.id === window.__dummy);
        return { t: G.raidT, shots: G.log.shots, down: !e || e.down, mag: G.mag, rl: G.reloadT };
      });
      if (first === null && st.shots > s0.shots) first = st.t;
      if (st.down) {
        killed = st.t;
        break;
      }
      if (st.mag === 0 && st.rl < 0) {
        await p.mouse.up();
        await p.keyboard.press("r");
        await p.waitForTimeout(150);
        if (held) await p.mouse.down();
      }
      if (clicked && st.rl < 0 && st.mag > 0) {
        await p.mouse.down();
        await p.waitForTimeout(20);
        await p.mouse.up();
      }
      if (
        deliberate &&
        st.rl < 0 &&
        (await p.evaluate(
          () =>
            window.__g.G.fireCd <= 0 &&
            window.__gun.currentScatter() <= window.__gun.restScatter() * window.__gun.HS.move + 0.3,
        ))
      ) {
        await p.mouse.down();
        await p.waitForTimeout(30);
        await p.mouse.up();
      }
      await aimAt(); // track the target as the camera's aim lead moves the view, as a player does
      await p.waitForTimeout(16);
    }
    await p.mouse.up();
    if (aimed) await p.mouse.up({ button: "right" });
    const s1 = await p.evaluate(() => ({ shots: window.__g.G.log.shots, hits: window.__g.G.log.hits }));
    await p.evaluate(() => {
      const G = window.__g.G,
        e = G.enemies.find((q) => q.id === window.__dummy);
      if (e) {
        e.down = true;
        e.rig.root.visible = false;
      }
    });
    // Duckov's modelled TTK with our numbers (BALANCE_RANGES "Modeled time to kill": 48 HP, armour 0.5823)
    const armor = 0.5823,
      m = 2 / (Math.max(0, armor - d.pen) + 2),
      per = Math.max(1, (d.damage / d.pellets) * m) * d.pellets,
      N = Math.ceil(48 / per),
      sps = 1 / d.interval;
    const L = Math.floor((N - 1) / d.mag),
      rl = d.reloadMode === "round" ? d.perRound * d.mag : d.reload,
      modelled = (N - 1 - L) / sps + L * Math.max(rl, 1 / sps);
    const B = (stat) => {
      const b = band(d.cls, stat);
      return b ? [b.p10, b.median, b.p90] : null;
    };
    const tb = ttkBand(d.cls);
    rows.push({
      id,
      name: d.name,
      cls: d.cls,
      tier: d.tier,
      damage: d.damage,
      pellets: d.pellets,
      sps: r2(sps),
      mag: d.mag,
      reload: d.reloadMode === "round" ? `${d.perRound}/rd` : d.reload,
      ttkMeasured: killed !== null && first !== null ? r2(killed - first) : null,
      shots: s1.shots - s0.shots,
      hits: s1.hits - s0.hits,
      ttkModelled: r2(modelled),
      ttkBand: [r2(tb.p10), r2(tb.median), r2(tb.p90)],
      coneHip: r2(hip.cone),
      coneAds: r2(ads.cone),
      kickPx: r2(kick),
      adsLead: r2(ads.lead),
      adsFovScale: r2(ads.fov / hip.fov),
      adsLeadHip: r2(hip.lead),
      bands: {
        damage: B("Damage"),
        sps: B("ShootSpeed"),
        mag: B("Capacity"),
        reload: B("ReloadTime"),
        coneHip: B("effective.DefaultScatter"),
        coneAds: B("effective.DefaultScatterADS"),
        kick: B("RecoilScaleV"),
        adsTime: B("ADSTime"),
        lead: B("ADSAimDistanceFactor"),
      },
      errs: [...p.errs],
    });
    console.log(
      `arsenal ${id}: ttk ${rows.at(-1).ttkMeasured} s (model ${rows.at(-1).ttkModelled}, band ${rows.at(-1).ttkBand.join("/")}), cone ${rows.at(-1).coneHip}/${rows.at(-1).coneAds}, kick ${rows.at(-1).kickPx} px`,
    );
  }
  await p.ctx.close();
  // a markdown table: each number and its Duckov class band p10 / median / p90; a mark when it sits outside
  const fmt = (v, b, lowerBetter = false) => {
    if (v === null || v === undefined) return "-";
    if (!b) return `${v}`;
    const tol = 0.01 * Math.max(Math.abs(b[0]), Math.abs(b[2])),
      out = v < b[0] - tol ? " ▼" : v > b[2] + tol ? " ▲" : "";
    void lowerBetter;
    return `${typeof v === "number" ? r2(v) : v}${out}`;
  };
  const md = [
    `| Gun | Class / tier | Damage | Shots/s | Mag | Reload | TTK measured (shots, hits) | TTK modelled vs band | Cone hip / ADS deg | Kick px | ADS lead, FOV |`,
    `|---|---|---|---|---|---|---|---|---|---|---|`,
  ];
  for (const r of rows) {
    if (r.err) {
      md.push(`| ${r.id} | ${r.err} |`);
      continue;
    }
    const bb = (b) => (b ? `${r2(b[0])}/${r2(b[1])}/${r2(b[2])}` : "-");
    md.push(
      `| ${r.name} | ${r.cls} / ${r.tier} | ${fmt(r.damage, r.bands.damage)} ${r.pellets > 1 ? `(${r.pellets} pellets)` : ""} [${bb(r.bands.damage)}] | ${fmt(r.sps, r.bands.sps)} [${bb(r.bands.sps)}] | ${fmt(r.mag, r.bands.mag)} [${bb(r.bands.mag)}] | ${typeof r.reload === "number" ? fmt(r.reload, r.bands.reload) : r.reload} [${bb(r.bands.reload)}] | ${r.ttkMeasured ?? "-"} s (${r.shots}, ${r.hits}) | ${fmt(r.ttkModelled, r.ttkBand)} s [${bb(r.ttkBand)}] | ${fmt(r.coneHip, r.bands.coneHip)} / ${fmt(r.coneAds, r.bands.coneAds)} [${bb(r.bands.coneHip)} / ${bb(r.bands.coneAds)}] | ${r.kickPx} | ${r.adsLead} u, ×${r.adsFovScale} |`,
    );
  }
  fs.writeFileSync(
    `${OUT}/arsenal.md`,
    md.join("\n") +
      "\n\n▲ / ▼ = above p90 / below p10 of the Duckov class band. Bands in brackets are p10 / median / p90. LMG rows use the rifle band (Duckov's belt-fed guns are rifle-class). Measured TTK here is ONE real-mouse trial against an inactive target (the aim magnet ignores it), so it is noisy and slow: the TTK numbers to quote are the 30-trial bench (gunfeel.mjs bench, research/look/G1_5_council/feel/TTK_BENCH.md). This table's job is the cone, kick and ADS columns. Measured TTK: a still 48 HP target tracked by the mouse, hip at 6 u (shotguns 5 u; snipers aimed at 12 u, each shot taken once the aimed cone has settled), first shot to knockout, no armour, body aim (no head crits). Modelled TTK: Duckov's formula with our numbers against its ordinary hp_0_60 tier (48 HP, armour 0.58).\n",
  );
  fs.writeFileSync(`${OUT}/arsenal.json`, JSON.stringify(rows, null, 1));
  log.arsenal = rows.map((r) => ({ id: r.id, ttk: r.ttkMeasured, model: r.ttkModelled, err: r.err }));
}

if (want("bench")) {
  // DIRECT-HIT MODEL vs OBSERVED. The model is every round hitting: shot times from the gun's own rules (cadence,
  // bursts, magazine, reload) until the 48 HP are gone; no armour (the target has none). OBSERVED is the real game:
  // the real fire path, scatter, recoil, magnet and bullets, with the RNG seeded per trial (trial k uses seed 1000+k).
  // Conditions: the hero stands still; a still, active 48 HP target (the magnet sees it, as it sees a real enemy) at
  // 6 u (shotguns 5 u, snipers 12 u); the aim tracks the target's centre every sim step (a perfect mouse); hip fire
  // with the trigger held (the Kingpin and every semi gun repeat while held, at their interval); snipers aim down
  // sights and fire each shot once the aimed cone has settled; a dry gun reloads (R). Each trial starts with a full
  // magazine, the cone at rest and the recoil settled. TTK = first shot to knockout.
  const TRIALS = Number(process.env.TRIALS ?? 30),
    ONLY = (process.env.GUNS ?? "").split(",").filter(Boolean);
  const bands = JSON.parse(fs.readFileSync(new URL("../research/duckov-re/balance_ranges.json", import.meta.url)));
  const BY = { pistol: "pistol", smg: "SMG", rifle: "rifle", shotgun: "shotgun", sniper: "sniper", lmg: "rifle" };
  const ttkBand = (cls) =>
    bands.ttk.find((t) => t.tier === "ordinary.hp_0_60" && t.class === BY[cls] && t.ammo === "neutral_ammo").stats
      .seconds;
  const q = (a, f) => {
    const s = [...a].sort((x, y) => x - y);
    if (!s.length) return null;
    const i = (s.length - 1) * f,
      lo = Math.floor(i);
    return s[lo] + (s[Math.min(s.length - 1, lo + 1)] - s[lo]) * (i - lo);
  };
  /** the direct-hit model: shot times by the gun's rules, every pellet hits, until 48 HP are gone */
  function model(d, hp = 48, armor = 0) {
    const m = armor > 0 ? 2 / (Math.max(0, armor - d.pen) + 2) : 1,
      perShot = Math.max(1, Math.round((d.damage / d.pellets) * m)) * d.pellets;
    let t = 0,
      mag = d.mag,
      dealt = 0,
      burst = 0;
    for (let k = 0; k < 200; k++) {
      dealt += perShot;
      mag--;
      if (dealt >= hp) return t;
      if (mag === 0) {
        t += d.reloadMode === "round" ? d.perRound * d.mag : d.reload;
        mag = d.mag;
        burst = 0;
        continue;
      }
      if (d.fire === "burst") {
        burst++;
        t += burst % (d.burst ?? 3) === 0 ? d.interval + (d.burstGap ?? 0.2) : d.interval;
      } else t += d.interval;
    }
    return t;
  }
  const p = await open("peace=1&nofauna=1&ts=8");
  // the per-step driver: injects the aim and trigger into the input each sim step, and records the trial per step
  await p.evaluate(() => {
    const G = window.__g.G,
      inp = G.input,
      read = inp.read.bind(inp),
      gun = window.__gun;
    const mulberry = (a) => () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const B = (window.__bench = {
      on: false,
      mode: "hold",
      ads: false,
      id: -1,
      trial: null,
      reloadOnce: false,
      seed: (s) => {
        G.rng = mulberry(s);
      },
    });
    window.__shotLog = [];
    inp.read = (dt) => {
      const i = read(dt);
      if (B.reloadOnce) {
        i.reload = true;
        B.reloadOnce = false;
      }
      if (!B.on) {
        if (B.ads) i.ads = true;
        return i;
      }
      const e = G.enemies.find((q) => q.id === B.id),
        T = B.trial;
      if (!e) return i;
      // body aim: the point 0.5 u short of the target on the line from the hero (same yaw, the cursor clear of the head
      // sphere; at this camera pitch the head covers the chest point on screen and every round would crit)
      const L = Math.hypot(e.p.x - G.pp.x, e.p.z - G.pp.z),
        k = Math.max(0, L - 0.5) / Math.max(1e-6, L);
      const v = G.pp
        .clone()
        .set(G.pp.x + (e.p.x - G.pp.x) * k, G.pp.y + 1, G.pp.z + (e.p.z - G.pp.z) * k)
        .project(G.stage.camera);
      i.aimNdc = { x: v.x, y: v.y };
      i.ads = B.ads;
      i.move = { x: 0, z: 0 };
      const now = G.raidT;
      if (T.firstHit < 0 && e.hp < e.max) T.firstHit = now;
      if (e.down) {
        if (T.kill < 0) T.kill = now;
        i.fire = i.firePressed = false;
        return i;
      }
      if (G.reloadT >= 0) T.reloadSteps++;
      if (G.mag === 0 && G.reloadT < 0) {
        i.reload = true;
        i.fire = i.firePressed = false;
        return i;
      }
      if (B.mode === "deliberate") {
        const ok = G.fireCd <= 0 && G.reloadT < 0 && gun.currentScatter() <= gun.restScatter() * gun.HS.move + 0.3;
        i.fire = ok;
        i.firePressed = ok;
      }
      // hold: an auto gun's trigger held down; a semi, bolt or burst gun (one round or burst per pull,
      // combat/trigger.ts) pulled every step, a fast clicker, so it fires at its interval
      else {
        const pulls = window.__arsenal.defs()[gun.GUN.id].fire !== "auto";
        i.fire = true;
        i.firePressed = !T.pressed || pulls;
        T.pressed = true;
      }
      return i;
    };
  });
  const { defs, ids } = await gunList(p, ONLY);
  // one clear lane for every gun: the first direction with 13 u of open, visible ground
  const lane = await p.evaluate(() => {
    const g = window.__g,
      G = g.G;
    for (let a = 0; a < 32; a++) {
      const yaw = (a * Math.PI) / 16;
      let ok = true;
      for (const r of [5, 6, 12, 13]) {
        const x = G.pp.x + Math.sin(yaw) * r,
          z = G.pp.z + Math.cos(yaw) * r;
        if (!g.walkable(x, z) || !g.los(G.pp.x, G.pp.z, x, z)) ok = false;
      }
      if (ok) return yaw;
    }
    return null;
  });
  if (lane === null) throw new Error("no clear lane for the bench");
  const rows = [];
  for (const id of ids) {
    const d = defs[id],
      dist = d.cls === "sniper" ? 12 : d.cls === "shotgun" ? 5 : 6,
      aimed = d.cls === "sniper";
    await equip(p, id, d.caliber, 900);
    // recoil recovery is measured where the cursor stands still: tools/feelcapture.mjs steps one shot at exactly 60 fps
    // (feel/recoil.json). Here the tracking cursor moves a little every step as the camera leads, and the game counts
    // that as counter-pulling the kick, so a recoil number from this loop would understate it
    const rec = { peak: null, back: null };
    const trials = [];
    for (let k = 0; k < TRIALS; k++) {
      const t = await p.evaluate(
        async ({ dist, lane, aimed, seed }) => {
          const G = window.__g.G,
            B = window.__bench;
          const wait = (s) =>
            new Promise((r) => {
              const t0 = G.raidT;
              const f = () => (G.raidT - t0 >= s ? r() : requestAnimationFrame(f));
              f();
            });
          B.on = false;
          B.ads = aimed;
          if (G.mag < G.magSize) {
            B.reloadOnce = true;
            await wait(0.2);
            let n = 0;
            while ((G.reloadT >= 0 || G.mag < G.magSize) && n++ < 200) {
              if (G.reloadT < 0) B.reloadOnce = true;
              await wait(0.1);
            }
          }
          // the cone back at rest, the recoil settled (and the aim fully down for snipers)
          await wait(aimed ? 2.5 : 1.5);
          const x = G.pp.x + Math.sin(lane) * dist,
            z = G.pp.z + Math.cos(lane) * dist;
          B.id = window.__ui.dummy(x, z, 48, true);
          const e = G.enemies.find((q) => q.id === B.id);
          B.trial = { firstHit: -1, kill: -1, reloadSteps: 0, pressed: false };
          B.seed(seed);
          B.mode = aimed ? "deliberate" : "hold";
          const log0 = window.__shotLog.length,
            s0 = G.log.shots,
            h0 = G.log.hits;
          B.on = true;
          const start = G.raidT;
          while (B.trial.kill < 0 && G.raidT - start < 12) await wait(1 / 60);
          B.on = false;
          const shots = window.__shotLog.slice(log0).filter((s) => s.team === "player");
          // each round's lateral offset from the target's centre (u): + = to the right of the line from the hero
          const off = shots.map((s) => {
            const ex = e.p.x - s.x,
              ez = e.p.z - s.z,
              dx = Math.sin(s.yaw),
              dz = Math.cos(s.yaw);
            return ex * dz - ez * dx;
          });
          const triggers = G.log.shots - s0,
            times = [...new Set(shots.map((s) => s.t))];
          const out = {
            crits: shots.filter((s) => s.crit).length,
            kill: B.trial.kill,
            first: times[0] ?? -1,
            last: times.at(-1) ?? -1,
            firstHit: B.trial.firstHit,
            triggers,
            pellets: shots.length,
            hits: G.log.hits - h0,
            reload: B.trial.reloadSteps / 60,
            off,
            radius: e.rig.bounds.radius + 0.12,
          };
          e.down = true;
          e.rig.root.visible = false;
          G.enemies.splice(G.enemies.indexOf(e), 1);
          return out;
        },
        { dist, lane, aimed, seed: 1000 + k },
      );
      trials.push(t);
    }
    const done = trials.filter((t) => t.kill >= 0 && t.first >= 0),
      ttk = done.map((t) => t.kill - t.first);
    const allOff = trials.flatMap((t) => t.off),
      mean = allOff.reduce((a, b) => a + b, 0) / Math.max(1, allOff.length);
    const sd = Math.sqrt(allOff.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, allOff.length));
    const cadence = done.filter((t) => t.triggers > 1).map((t) => (t.triggers - 1) / Math.max(1e-6, t.last - t.first));
    const tb = ttkBand(d.cls);
    const row = {
      id,
      name: d.name,
      cls: d.cls,
      tier: d.tier,
      dist,
      aimed,
      trials: TRIALS,
      killed: done.length,
      model: +model(d).toFixed(3),
      modelBand: +model(d, 48, 0.5823).toFixed(3),
      band: [tb.p10, tb.median, tb.p90].map((v) => +v.toFixed(2)),
      median: q(ttk, 0.5),
      p90: q(ttk, 0.9),
      hitRate:
        trials.reduce((a, t) => a + t.hits, 0) /
        Math.max(
          1,
          trials.reduce((a, t) => a + t.pellets, 0),
        ),
      firstHit: q(
        done.map((t) => t.firstHit - t.first),
        0.5,
      ),
      cadence: q(cadence, 0.5),
      sps: 1 / d.interval,
      shots: q(
        done.map((t) => t.triggers),
        0.5,
      ),
      reload: done.reduce((a, t) => a + t.reload, 0) / Math.max(1, done.length),
      reloadShare:
        done.reduce((a, t) => a + t.reload, 0) /
        Math.max(
          1e-6,
          ttk.reduce((a, b) => a + b, 0),
        ),
      critRate:
        trials.reduce((a, t) => a + t.crits, 0) /
        Math.max(
          1,
          trials.reduce((a, t) => a + t.pellets, 0),
        ),
      bias: mean,
      spread: sd,
      halfWidth: trials[0]?.radius,
      recoilPeak: rec.peak,
      recoilBack: rec.back,
      errs: [...p.errs],
    };
    rows.push(row);
    const f = (v, n = 2) => (v === null || v === undefined ? "-" : (+v).toFixed(n));
    console.log(
      `bench ${id}: model ${f(row.model)} s, observed median ${f(row.median)} p90 ${f(row.p90)} (${row.killed}/${TRIALS}), hits ${f(row.hitRate * 100, 0)}%, first hit +${f(row.firstHit)} s, cadence ${f(row.cadence, 1)}/${f(row.sps, 1)} /s, reload ${f(row.reload)} s, crits ${f(row.critRate * 100, 0)}%, bias ${f(row.bias)} u, spread ${f(row.spread)} u`,
    );
  }
  await p.ctx.close();
  const f = (v, n = 2) => (v === null || v === undefined ? "-" : (+v).toFixed(n));
  const mark = (v, b) => (v === null ? "" : v > b[2] * 1.01 ? " ▲" : v < b[0] * 0.99 ? " ▼" : "");
  const md = [
    `| Gun | Class / tier | Range | Model (direct hit) | Observed median / p90 | Band (direct hit, armour 0.58) | Hit rate | First hit | Cadence obs / rated | Reload in TTK | Crits | Aim bias / spread at target |`,
    `|---|---|---|---:|---:|---|---:|---:|---:|---:|---:|---|`,
    ...rows.map(
      (r) =>
        `| ${r.name} | ${r.cls} / ${r.tier} | ${r.dist} u${r.aimed ? " ADS" : " hip"} | ${r.model === 0 ? "one shot" : f(r.model) + " s"} | ${f(r.median)} / ${f(r.p90)} s${mark(r.median, r.band)} | ${f(r.modelBand)} s [${r.band.join("/")}] | ${f(r.hitRate * 100, 0)}% | +${f(r.firstHit)} s | ${f(r.cadence, 1)} / ${f(r.sps, 1)} | ${f(r.reload)} s (${f(r.reloadShare * 100, 0)}%) | ${f(r.critRate * 100, 0)}% | ${f(r.bias)} / ${f(r.spread)} u (hit if < ${f(r.halfWidth)}) |`,
    ),
  ];
  fs.writeFileSync(
    `${OUT}/bench.md`,
    md.join("\n") +
      `\n\n${TRIALS} seeded trials per gun (seeds 1000-${1000 + TRIALS - 1}). Model = every round hits, no armour, shot times from the gun's cadence, bursts, magazine and reload. Band = Duckov's class TTK (BALANCE_RANGES "Modeled time to kill", ordinary hp_0_60: 48 HP, armour 0.58, also direct-hit). Observed = the real game (fire path, scatter, recoil, magnet, bullets) with a perfect tracking body aim (0.5 u short of the target's centre on the line from the hero: the same yaw, the cursor clear of the head), hero still; ▲ / ▼ = observed median above p90 / below p10 of the band. "One shot" = one trigger pull is the whole 48 HP (TTK runs first shot to knockout, so the model is 0 and the observed time is flight and misses). Recoil recovery per class: tools/feelcapture.mjs (frame-stepped, feel/recoil.json). Crits come from the recoil walking the crosshair up onto the head during sustained fire (the aim is not corrected for recoil). Bias / spread = mean and SD of each round's lateral offset from the target centre where it crosses; a round hits within the half-width.\n`,
  );
  fs.writeFileSync(`${OUT}/bench.json`, JSON.stringify(rows, null, 1));
  log.bench = rows.map((r) => ({ id: r.id, model: r.model, median: r.median, p90: r.p90, hitRate: r.hitRate }));
}
if (want("identity")) {
  // GUN IDENTITY (2026-11-21; Moo: "no two guns should play the same right? the fire rate... the recoil.... and
  // default scope?"). Per gun: the cursor held still 0.3 of the screen above the hero (so the outward kick reads as
  // up and the sideways kick as left/right), a full magazine from the hip with the trigger held (semi, bolt and burst
  // guns pulled every step, a fast clicker), then a full magazine fully aimed; the recoil offset (px at 1440) every
  // sim step, through 0.6 s after the last round. At full aim, before the aimed magazine, a screenshot: the gun's
  // sight picture (zoom, lead, reticle). Writes identity.json, recoil_sheet.png and sights_sheet.png.
  const ONLY = (process.env.GUNS ?? "").split(",").filter(Boolean);
  const p = await open("peace=1&nofauna=1");
  await p.evaluate(() => {
    const G = window.__g.G,
      inp = G.input,
      read = inp.read.bind(inp),
      gun = window.__gun;
    const D = (window.__idr = { on: false, ads: false, ndc: null, rec: [], pulls: false, reload: false });
    inp.read = (dt) => {
      const i = read(dt);
      if (!D.ndc) return i;
      i.aimNdc = { x: D.ndc.x, y: D.ndc.y };
      i.ads = D.ads;
      i.move = { x: 0, z: 0 };
      i.fire = i.firePressed = false;
      if (D.reload) {
        i.reload = true;
        D.reload = false;
      }
      if (!D.on) return i;
      const k = 1440 / innerHeight;
      D.rec.push({
        t: +G.raidT.toFixed(4),
        x: +(gun.HS.rx * k).toFixed(2),
        y: +(gun.HS.ry * k).toFixed(2),
        n: gun.HS.shots,
      });
      // the trigger: held for an auto gun, pulled every step for the others (D.pulls, set per gun)
      i.fire = G.mag > 0;
      i.firePressed = i.fire && (D.pulls || D.rec.length === 1);
      return i;
    };
  });
  const { defs, ids } = await gunList(p, ONLY);
  const rows = [];
  fs.mkdirSync(`${OUT}/identity`, { recursive: true });
  for (const id of ids) {
    const d = defs[id];
    const wait = (s) => simWait(p, s);
    await equip(p, id, d.caliber, 900);
    const mags = {};
    for (const ads of [false, true]) {
      // full magazine, cone at rest, recoil settled, the aim all the way in (or out)
      await p.evaluate(() => {
        const G = window.__g.G,
          v = G.pp
            .clone()
            .setY(G.pp.y + 1)
            .project(G.stage.camera);
        window.__idr.ndc = { x: v.x, y: v.y + 0.6 };
        window.__idr.on = false;
      });
      await p.evaluate((ads) => (window.__idr.ads = ads), ads);
      // reload through the game (R), as the bench does
      for (let n = 0; n < 200; n++) {
        const full = await p.evaluate(() => {
          const G = window.__g.G;
          if (G.mag < G.magSize && G.reloadT < 0) window.__idr.reload = true;
          return G.mag >= G.magSize && G.reloadT < 0;
        });
        if (full) break;
        await wait(0.1);
      }
      await wait(1.6);
      // the last pass's recoil settled (a belt-fed spray takes many seconds to come back)
      for (let n = 0; n < 300; n++) {
        if (await p.evaluate(() => Math.hypot(window.__gun.HS.rx, window.__gun.HS.ry) < 0.5)) break;
        await wait(0.1);
      }
      if (ads) {
        const box = await p.evaluate(() => {
          const c = document.querySelector(".h3-cross").getBoundingClientRect();
          return { x: c.x, y: c.y };
        });
        await p.screenshot({ path: `${OUT}/identity/${id}_sight.png` });
        await p.screenshot({
          path: `${OUT}/identity/${id}_reticle.png`,
          clip: { x: Math.max(0, box.x - 90), y: Math.max(0, box.y - 90), width: 180, height: 180 },
        });
      }
      const view = await p.evaluate(() => ({
        fov: window.__g.G.stage.camera.fov,
        ads: window.__gun.HS.ads,
      }));
      await p.evaluate((pulls) => {
        const D = window.__idr;
        D.rec = [];
        D.pulls = pulls;
        D.on = true;
      }, d.fire !== "auto");
      const t0 = Date.now();
      while (Date.now() - t0 < 60000) {
        const dry = await p.evaluate(() => window.__g.G.mag === 0);
        if (dry) break;
        await wait(0.1);
      }
      await wait(0.6);
      const rec = await p.evaluate(() => {
        window.__idr.on = false;
        return window.__idr.rec;
      });
      mags[ads ? "ads" : "hip"] = { view, rec };
    }
    const sum = (r) => {
      const shots = r.length ? r.at(-1).n - r[0].n : 0,
        ys = r.map((q) => q.y),
        xs = r.map((q) => q.x);
      return {
        shots,
        peakOut: Math.max(...ys),
        sideMin: Math.min(...xs),
        sideMax: Math.max(...xs),
        end: r.at(-1) ? [r.at(-1).x, r.at(-1).y] : null,
      };
    };
    rows.push({
      id,
      name: d.name,
      cls: d.cls,
      hip: { ...sum(mags.hip.rec), rec: mags.hip.rec },
      ads: { ...sum(mags.ads.rec), rec: mags.ads.rec, fov: mags.ads.view.fov, aim: mags.ads.view.ads },
      fovHip: mags.hip.view.fov,
    });
    const r = rows.at(-1);
    console.log(
      `identity ${id}: hip ${r.hip.shots} rounds, peak out ${r.hip.peakOut} px, side ${r.hip.sideMin}..${r.hip.sideMax}; ` +
        `ADS ${r.ads.shots} rounds, peak out ${r.ads.peakOut} px, FOV ${r.fovHip?.toFixed?.(1)} -> ${r.ads.fov.toFixed(1)}`,
    );
  }
  await p.ctx.close();
  fs.writeFileSync(`${OUT}/identity.json`, JSON.stringify(rows));
  // the recoil sheet: per gun, left the cursor's path (sideways x, outward up) over the magazine, right the same over
  // time (outward solid, sideways dashed), so the shape reads: a climb, a zigzag, the hold before it settles. Both on
  // the gun's own scale, printed on the panel (a still cursor never counter-pulls, so an auto gun's spray runs to
  // hundreds of px). Hip gold, aimed teal, a dot per round
  const cell = (r) => {
    const S = Math.max(
        1,
        ...[r.hip.rec, r.ads.rec].flatMap((rec) => rec.map((q) => Math.max(q.y / 185, Math.abs(q.x) / 90))),
      ),
      path = (rec, col) => {
        const pts = rec.map((q) => `${(100 + q.x / S).toFixed(1)},${(200 - q.y / S).toFixed(1)}`);
        const dots = rec
          .filter((q, k) => k > 0 && q.n !== rec[k - 1].n)
          .map(
            (q) =>
              `<circle cx="${(100 + q.x / S).toFixed(1)}" cy="${(200 - q.y / S).toFixed(1)}" r="2" fill="${col}"/>`,
          );
        return `<polyline points="${pts.join(" ")}" fill="none" stroke="${col}" stroke-width="1.4" opacity=".85"/>${dots.join("")}`;
      };
    const span = Math.max(...[r.hip.rec, r.ads.rec].map((rec) => (rec.at(-1)?.t ?? 0) - (rec[0]?.t ?? 0)), 0.1),
      top = Math.max(
        5,
        ...[r.hip.rec, r.ads.rec].flatMap((rec) => rec.map((q) => Math.max(Math.abs(q.y), Math.abs(q.x)))),
      );
    const time = (rec, col) => {
      const t0 = rec[0]?.t ?? 0,
        X = (q) => (210 + ((q.t - t0) / span) * 200).toFixed(1),
        Y = (v) => (110 - (v / top) * 90).toFixed(1);
      return (
        `<polyline points="${rec.map((q) => `${X(q)},${Y(q.y)}`).join(" ")}" fill="none" stroke="${col}" stroke-width="1.4"/>` +
        `<polyline points="${rec.map((q) => `${X(q)},${Y(q.x)}`).join(" ")}" fill="none" stroke="${col}" stroke-width="1" stroke-dasharray="3 2" opacity=".8"/>`
      );
    };
    return `<div class="c"><svg viewBox="0 0 420 215" width="420" height="215">
        <line x1="100" y1="10" x2="100" y2="210" stroke="#3a3040"/><line x1="10" y1="200" x2="190" y2="200" stroke="#3a3040"/>
        <text x="4" y="16" fill="#999" font-size="10">path, ${S.toFixed(1)} px per unit</text>
        ${path(r.hip.rec, "#f6c453")}${path(r.ads.rec, "#5fd3c4")}
        <line x1="210" y1="110" x2="410" y2="110" stroke="#3a3040"/><line x1="210" y1="20" x2="210" y2="200" stroke="#3a3040"/>
        <text x="214" y="16" fill="#999" font-size="10">±${Math.round(top)} px over ${span.toFixed(1)} s</text>
        ${time(r.hip.rec, "#f6c453")}${time(r.ads.rec, "#5fd3c4")}</svg>
        <b>${r.name}</b><i>${r.cls} · hip ${r.hip.shots} rds, peak ${Math.round(r.hip.peakOut)} px · aimed ${r.ads.shots} rds, peak ${Math.round(r.ads.peakOut)} px · FOV ${r.fovHip.toFixed(1)} → ${r.ads.fov.toFixed(1)}</i></div>`;
  };
  const html = `<html><body style="margin:0;background:#1b1420;font:12px system-ui;color:#eee">
    <style>.g{display:grid;grid-template-columns:repeat(4,430px);gap:8px;padding:12px}.c{background:#251c2b;padding:4px;border-radius:6px}
    b{display:block;font-size:14px;margin:2px 4px}i{display:block;font-style:normal;color:#bbb;margin:0 4px 4px}</style>
    <div style="padding:12px 12px 0;font-size:15px">Recoil over one magazine: the cursor's offset (px at 1440 tall), sideways
    → and outward ↑, cursor held still (left: the path; right: over time, outward solid, sideways dashed; each gun on
    its own scale). <span style="color:#f6c453">hip</span> · <span style="color:#5fd3c4">aimed</span> · a dot per round</div>
    <div class="g">${rows.map(cell).join("")}</div></body></html>`;
  const sp = await b.newPage({ viewport: { width: 1780, height: 400 } });
  await sp.setContent(html);
  await sp.screenshot({ path: `${OUT}/recoil_sheet.png`, fullPage: true });
  await sp.close();
  // the sight sheet: each gun fully aimed, the whole view (zoom and lead) and the reticle up close
  const sights = `<html><body style="margin:0;background:#1b1420;font:13px system-ui;color:#eee">
    <div style="padding:12px 12px 0;font-size:15px">Default sight picture, fully aimed, no attachments, cursor 0.3 of the
    screen above the hero: the view (FOV and lead) and the reticle up close</div>
    <div style="display:grid;grid-template-columns:repeat(4,430px);gap:8px;padding:12px">${rows
      .map(
        (r) => `<div style="background:#251c2b;padding:4px;border-radius:6px;position:relative">
          <img src="file://${fs.realpathSync(OUT)}/identity/${r.id}_sight.png" style="width:422px;display:block">
          <img src="file://${fs.realpathSync(OUT)}/identity/${r.id}_reticle.png" style="position:absolute;right:8px;top:8px;width:110px;border:2px solid #fff3">
          <b style="display:block;margin:4px">${r.name}</b>
          <i style="display:block;font-style:normal;color:#bbb;margin:0 4px 4px">${r.cls} · FOV ${r.fovHip.toFixed(1)} → ${r.ads.fov.toFixed(1)}</i></div>`,
      )
      .join("")}</div></body></html>`;
  fs.writeFileSync(`${OUT}/identity/sights.html`, sights);
  const ss = await b.newPage({ viewport: { width: 1780, height: 400 } });
  await ss.goto(`file://${fs.realpathSync(OUT)}/identity/sights.html`);
  await ss.screenshot({ path: `${OUT}/sights_sheet.png`, fullPage: true });
  await ss.close();
  log.identity = rows.map((r) => ({ id: r.id, hip: r.hip.peakOut, ads: r.ads.peakOut }));
}
fs.writeFileSync(`${OUT}/gunfeel.json`, JSON.stringify(log, null, 1));
console.log(JSON.stringify(log, null, 1));
await b.close();
