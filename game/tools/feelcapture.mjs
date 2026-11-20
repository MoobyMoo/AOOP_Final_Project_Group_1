// Real-time feel evidence (G1.5 council, Track D): per gun class, on the built game with the real fire path.
//   node tools/feelcapture.mjs <outdir>      BASE=http://127.0.0.1:5356 (5352-5359; never 5318 or 5340)
// 1 FRAME STEPPING at exactly 60 fps: an init script virtualises the page clock (performance.now and rAF), so each
//   step is one rendered frame 16.67 ms later. One trigger pull at a still target 6 u away (snipers aimed, 12 u;
//   shotguns 5 u); frames 0-11 saved (frame 0 = the step the trigger is read), plus per frame for 60 frames: the
//   crosshair recoil offset (px, 1440 reference), live rounds, the target's flash and hit count. -> frames_<class>.png,
//   frames.json, recoil.json
// 2 REAL TIME (ts=1) video per class: fire to a knockout (hit flash, numbers, knockback, KO), a tactical reload
//   (a few rounds out, R), firing the magazine dry into an empty reload, then dry fire with no rounds left (the click
//   and the "out of" toast). -> video_<class>.webm and a 4 fps contact sheet
// Every round and gun comes through the real pickup path (ui/devhooks.ts), so the settlement ledger stays whole.
import { chromium } from "playwright-core";
import fs from "node:fs";
const [OUT = "/tmp/bv-feel-capture"] = process.argv.slice(2);
const BASE = process.env.BASE ?? "http://127.0.0.1:5356";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
fs.mkdirSync(OUT, { recursive: true });
const CLASSES = [
  ["pistol", "kingpin45"],
  ["smg", "cash_flow"],
  ["rifle", "contraband_carbine"],
  ["shotgun", "coconut_cracker"],
  ["sniper", "bean_counter"],
  ["lmg", "hostile_takeover"],
];
const W = 1280,
  H = 720;
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"],
});
const errs = [];

/** the virtual clock (frame stepping) and the per-step input driver (aim at a target, trigger, reload) */
const INIT = () => {
  const realNow = performance.now.bind(performance),
    realRaf = window.requestAnimationFrame.bind(window);
  const vc = (window.__vc = { on: false, t: 0, q: [] });
  performance.now = () => (vc.on ? vc.t : realNow());
  window.requestAnimationFrame = (cb) => {
    if (vc.on) {
      vc.q.push(cb);
      return 0;
    }
    return realRaf(cb);
  };
  window.__vcFreeze = () => {
    vc.t = realNow();
    vc.on = true;
  };
  window.__vcStep = () => {
    const q = vc.q;
    vc.q = [];
    vc.t += 1000 / 60;
    for (const cb of q) cb(vc.t);
  };
  window.__vcThaw = () => {
    vc.on = false;
    const q = vc.q;
    vc.q = [];
    for (const cb of q) realRaf(cb);
  };
};
const DRIVER = () => {
  const G = window.__g.G,
    inp = G.input,
    read = inp.read.bind(inp),
    gun = window.__gun;
  const D = (window.__drv = { target: -1, fire: false, press: 0, reload: false, ads: false, deliberate: false });
  inp.read = (dt) => {
    const i = read(dt),
      e = G.enemies.find((q) => q.id === D.target);
    if (e && !e.down) {
      const v = G.pp
        .clone()
        .set(e.p.x, G.pp.y + 1, e.p.z)
        .project(G.stage.camera);
      i.aimNdc = { x: v.x, y: v.y };
    }
    i.ads = D.ads;
    i.move = { x: 0, z: 0 };
    if (D.reload) {
      i.reload = true;
      D.reload = false;
    }
    if (D.press > 0) {
      i.fire = i.firePressed = true;
      D.press--;
    }
    // a semi, bolt or burst gun fires once per pull (combat/trigger.ts): "fire" on one is a finger pulling every
    // step, a fast clicker, so it fires at the gun's interval; an auto gun's trigger is simply held
    else if (D.fire) {
      const ok = !D.deliberate || (G.fireCd <= 0 && gun.currentScatter() <= gun.restScatter() * gun.HS.move + 0.3);
      const pulls = window.__arsenal.defs()[gun.GUN.id].fire !== "auto";
      i.fire = ok;
      i.firePressed = ok && (D.deliberate || pulls);
    } else {
      i.fire = i.firePressed = false;
    }
    return i;
  };
};
async function open(query, video) {
  const ctx = await b.newContext({
    viewport: { width: W, height: H },
    ...(video ? { recordVideo: { dir: OUT, size: { width: W, height: H } } } : {}),
  });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.addInitScript(INIT);
  await p.goto(`${BASE}/game.html?fresh=1&raid=1&dev&peace=1&nofauna=1&dist=20&${query}`);
  await p.waitForFunction(() => window.__g?.G?.scene === "raid" && window.__ui, null, { timeout: 120000 });
  await p.waitForTimeout(1500);
  await p.evaluate(() => {
    for (const c of [".h3-banner", ".h3-help"]) {
      const el = document.querySelector(c);
      if (el) el.style.display = "none";
    }
  });
  await p.evaluate(DRIVER);
  p.ctx = ctx;
  return p;
}
/** the clear lane (13 u of open, visible ground) that points closest to screen-right, so hero and target share the
 *  frame */
const lane = (p) =>
  p.evaluate(() => {
    const g = window.__g,
      G = g.G,
      cam = G.stage.camera,
      scr = (x, z) => {
        const v = G.pp
          .clone()
          .set(x, G.pp.y + 1, z)
          .project(cam);
        return [v.x * innerWidth, -v.y * innerHeight];
      };
    let best = Math.PI / 2,
      bestScore = -1e9;
    const h = scr(G.pp.x, G.pp.z);
    for (let a = 0; a < 64; a++) {
      const yaw = (a * Math.PI) / 32;
      let ok = true;
      for (const r of [5, 6, 12, 13]) {
        const x = G.pp.x + Math.sin(yaw) * r,
          z = G.pp.z + Math.cos(yaw) * r;
        if (!g.walkable(x, z) || !g.los(G.pp.x, G.pp.z, x, z)) ok = false;
      }
      if (!ok) continue;
      const t = scr(G.pp.x + Math.sin(yaw) * 6, G.pp.z + Math.cos(yaw) * 6),
        dx = t[0] - h[0],
        dy = t[1] - h[1],
        score = dx / Math.hypot(dx, dy);
      if (score > bestScore) {
        bestScore = score;
        best = yaw;
      }
    }
    return best;
  });
const arm = (p, id) =>
  p.evaluate((id) => {
    const ui = window.__ui,
      G = window.__g.G,
      d = window.__arsenal.defs()[id];
    if (id === "kingpin45") window.__arsenal.switchTo(0);
    else {
      ui.gun2(id);
      window.__arsenal.switchTo(1);
    }
    ui.rounds(d.caliber, 120);
    G.drawT = 1;
    document.querySelector(".h3-toast")?.style.setProperty("display", "none");
    return { cls: d.cls, cal: d.caliber };
  }, id);
/** a found gun arrives empty: reload (and keep pressing R for shell-by-shell guns) until the magazine is full */
async function loadFull(p) {
  for (let k = 0; k < 40 && (await p.evaluate(() => window.__g.G.mag < window.__g.G.magSize)); k++) {
    await p.evaluate(() => {
      if (window.__g.G.reloadT < 0) window.__drv.reload = true;
    });
    await p.waitForTimeout(250);
  }
  await until(p, () => window.__g.G.reloadT < 0, 10000);
}
const target = (p, yaw, dist, hp, still) =>
  p.evaluate(
    ({ yaw, dist, hp, still }) => {
      const G = window.__g.G;
      window.__drv.target = window.__ui.dummy(G.pp.x + Math.sin(yaw) * dist, G.pp.z + Math.cos(yaw) * dist, hp, still);
      return window.__drv.target;
    },
    { yaw, dist, hp, still },
  );
const until = async (p, fn, ms = 15000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (await p.evaluate(fn)) return true;
    await p.waitForTimeout(40);
  }
  return false;
};
const removeTarget = (p) =>
  p.evaluate(() => {
    const G = window.__g.G,
      e = G.enemies.find((q) => q.id === window.__drv.target);
    if (e) {
      e.down = true;
      e.rig.root.visible = false;
      G.enemies.splice(G.enemies.indexOf(e), 1);
    }
    window.__drv.target = -1;
  });

// ---- 1 frame stepping
const frames = {},
  recoil = {};
{
  const p = await open("");
  const yaw = await lane(p);
  for (const [cls, id] of CLASSES) {
    await arm(p, id);
    await loadFull(p);
    const dist = cls === "sniper" ? 12 : cls === "shotgun" ? 5 : 6,
      aimed = cls === "sniper";
    await target(p, yaw, dist, 500, "knock");
    await p.evaluate((aimed) => {
      window.__drv.ads = aimed;
    }, aimed);
    await p.waitForTimeout(aimed ? 2600 : 1600);
    // the crop: centred between the hero and the target, on screen
    const box = await p.evaluate(() => {
      const G = window.__g.G,
        e = G.enemies.find((q) => q.id === window.__drv.target),
        pr = (v) => {
          const q = v.clone().project(G.stage.camera);
          return [(q.x * 0.5 + 0.5) * innerWidth, (-q.y * 0.5 + 0.5) * innerHeight];
        };
      const a = pr(G.pp.clone().setY(G.pp.y + 1)),
        c = pr(e.p.clone().setY(e.p.y + 1));
      return [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
    });
    const cw = 820,
      ch = 440,
      clip = {
        x: Math.max(0, Math.min(W - cw, box[0] - cw / 2)),
        y: Math.max(0, Math.min(H - ch, box[1] - ch / 2)),
        width: cw,
        height: ch,
      };
    await p.evaluate(() => window.__vcFreeze());
    const rows = [];
    const sample = () =>
      p.evaluate(() => {
        const G = window.__g.G,
          e = G.enemies.find((q) => q.id === window.__drv.target),
          gun = window.__gun;
        return {
          t: +G.raidT.toFixed(4),
          recoilPx: +((Math.hypot(gun.HS.rx, gun.HS.ry) * 1440) / innerHeight).toFixed(2),
          cone: +gun.currentScatter().toFixed(2),
          shots: G.log.shots,
          hits: G.log.hits,
          live: window.__combat.live(),
          flash: e ? +e.flash.toFixed(3) : 0,
          hp: e ? e.hp : 0,
          fireT: +G.fireT.toFixed(3),
        };
      });
    await p.evaluate(() => {
      window.__drv.press = 1;
    });
    for (let f = 0; f < 60; f++) {
      await p.evaluate(() => window.__vcStep());
      rows.push({ frame: f, ms: +((f * 1000) / 60).toFixed(1), ...(await sample()) });
      if (f < 12) await p.screenshot({ path: `${OUT}/f_${cls}_${String(f).padStart(2, "0")}.png`, clip });
    }
    await p.evaluate(() => window.__vcThaw());
    frames[cls] = { id, rows: rows.slice(0, 12) };
    recoil[cls] = { id, rows: rows.map((r) => ({ ms: r.ms, px: r.recoilPx })) };
    const firstShot = rows.find((r) => r.shots > rows[0].shots - 0 && r.fireT < 0.2),
      hit = rows.find((r) => r.flash > 0);
    console.log(
      `frames ${cls}: shot on frame ${rows.findIndex((r) => r.fireT < 0.2)}, first hit flash on frame ${hit ? hit.frame : "-"}, recoil peak ${Math.max(...rows.map((r) => r.recoilPx))} px`,
    );
    void firstShot;
    await p.evaluate(() => {
      window.__drv.ads = false;
    });
    await removeTarget(p);
  }
  await p.ctx.close();
}
fs.writeFileSync(`${OUT}/frames.json`, JSON.stringify(frames, null, 1));
fs.writeFileSync(`${OUT}/recoil.json`, JSON.stringify(recoil, null, 1));

// ---- 2 real-time video per class (FRAMES_ONLY=1 skips them)
for (const [cls, id] of process.env.FRAMES_ONLY ? [] : CLASSES) {
  const p = await open("", true);
  const yaw = await lane(p);
  const { cal } = await arm(p, id);
  await loadFull(p);
  const dist = cls === "sniper" ? 12 : cls === "shotgun" ? 5 : 6,
    aimed = cls === "sniper";
  const mark = (s) =>
    p.evaluate((s) => {
      (window.__marks ??= []).push([performance.now(), s]);
    }, s);
  await p.evaluate(
    ({ aimed }) => {
      const D = window.__drv;
      D.ads = aimed;
      D.deliberate = aimed;
    },
    { aimed },
  );
  await target(p, yaw, dist, 48, "knock");
  await p.waitForTimeout(aimed ? 2400 : 900);
  await mark("fire to KO");
  await p.evaluate(() => {
    window.__drv.fire = true;
  });
  await until(
    p,
    () => {
      const G = window.__g.G,
        e = G.enemies.find((q) => q.id === window.__drv.target);
      return !e || e.down;
    },
    15000,
  );
  await p.evaluate(() => {
    window.__drv.fire = false;
  });
  await p.waitForTimeout(1300);
  await removeTarget(p);
  // tactical reload: top the magazine up, take a few rounds out, press R
  await target(p, yaw, dist, 5000, "knock");
  await p.evaluate(() => {
    const G = window.__g.G;
    if (G.mag < G.magSize) window.__drv.reload = true;
  });
  await until(p, () => window.__g.G.reloadT < 0 && window.__g.G.mag === window.__g.G.magSize, 20000);
  await p.waitForTimeout(400);
  await mark("tactical reload");
  const few = cls === "sniper" || cls === "shotgun" ? 1 : 3;
  for (let k = 0; k < few; k++) {
    await p.evaluate(() => {
      window.__drv.press = 1;
    });
    await p.waitForTimeout(aimed ? 1400 : 300);
  }
  await p.waitForTimeout(300);
  await p.evaluate(() => {
    window.__drv.reload = true;
  });
  await until(p, () => window.__g.G.reloadT >= 0, 3000);
  await until(p, () => window.__g.G.reloadT < 0, 20000);
  await p.waitForTimeout(500);
  // fire the magazine dry, then the empty reload
  await mark("empty the magazine, empty reload");
  await p.evaluate(() => {
    window.__drv.fire = true;
  });
  await until(p, () => window.__g.G.mag === 0, 25000);
  await p.evaluate(() => {
    window.__drv.fire = false;
  });
  await p.waitForTimeout(250);
  await p.evaluate(() => {
    window.__drv.reload = true;
  });
  await until(p, () => window.__g.G.reloadT >= 0, 3000);
  await until(p, () => window.__g.G.reloadT < 0, 20000);
  await p.waitForTimeout(500);
  // dry fire: no rounds left of this caliber (spent, never conjured), the magazine emptied, the trigger pulled
  await mark("dry fire");
  await p.evaluate((cal) => {
    window.__g.G.reserve[cal] = 0;
    window.__drv.fire = true;
  }, cal);
  await until(p, () => window.__g.G.mag === 0, 25000);
  await p.evaluate(() => {
    window.__drv.fire = false;
  });
  for (let k = 0; k < 4; k++) {
    await p.waitForTimeout(350);
    await p.evaluate(() => {
      window.__drv.press = 1;
    });
  }
  await p.waitForTimeout(1200);
  const marks = await p.evaluate(() => window.__marks);
  const v = p.video();
  await p.ctx.close();
  const path = await v.path();
  fs.renameSync(path, `${OUT}/video_${cls}.webm`);
  fs.writeFileSync(`${OUT}/video_${cls}.marks.json`, JSON.stringify(marks));
  console.log(`video ${cls}: ${id}`);
}
fs.writeFileSync(`${OUT}/errors.json`, JSON.stringify(errs, null, 1));
console.log(`done; ${errs.length} page errors`);
await b.close();
