/* eslint-disable max-lines -- standalone G1.5 Track C capture script */
// G1.5 council fix round, track C (light, grounding, visibility): before/after frames at the council's camera positions
// and the hero-visibility measure.
//   node tools/g15/trackc.mjs <outdir> [part,...] [--q "extra=query"]     BASE=http://127.0.0.1:5352 (never 5318 or 5340)
// parts: areas ground tut croc boar notice spots boss vault
//   areas  the council's area tour spots (tools/g15/council.mjs): beach, Palm Edge, plantation yard, mangrove, the two
//          grotto halls (their file names match the packet's g01, g02, g05, g09, g12, g13)
//   ground the five open areas with hero and loot masks (tools/g15/popstats.py reads them)
//   tut    the first (tutorial) raid at Barney's crate, where v15b lost the hero behind the crate and a palm
//   croc   the mangrove croc ambush at the jetty edge (g09b): frames through its windup and bite
//   boar   the boar windup in the palm grove (c04): the telegraph at onset, mid-windup and in the charge
//   spots  the Keeper's stilted deck and the zipline cable (track A) with the hero on and under them
//   notice a boar windup cue under Track B's compact in-fight notice (screen rectangles compared)
//   boss   the foreman fight at close range (c05b)
//   vault  the built-up vault (v03, v03c)
// Visibility: for the hero (and the attacking croc / boar), the share of its silhouette that shows in the final frame,
// measured by re-rendering the scene with the actor in flat magenta: once as drawn (occluders and their see-through
// dither included) and once alone. Logged per frame into <outdir>/visibility.json.
import { chromium } from "playwright-core";
import fs from "node:fs";
const args = process.argv.slice(2),
  qi = args.indexOf("--q"),
  EXTRA = qi >= 0 ? args.splice(qi, 2)[1] : "";
const [OUT = "/tmp/bv-trackc", onlyArg = ""] = args;
const only = onlyArg.split(",").filter(Boolean),
  want = (s) => !only.length || only.includes(s);
const BASE = process.env.BASE ?? "http://127.0.0.1:5352";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
const W = 1920,
  H = 1080;
fs.mkdirSync(OUT, { recursive: true });
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const vis = {},
  errs = [];
const QUIET = ".h3-banner,.h3-help{display:none!important}";
const ev = (p, fn, arg) => p.evaluate(fn, arg);
const shot = async (p, name, wait = 0) => {
  if (wait) await p.waitForTimeout(wait);
  await p.screenshot({ path: `${OUT}/${name}.png` });
  console.log("shot", name);
};
async function open(query = "") {
  const ctx = await b.newContext({ viewport: { width: W, height: H } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto(`${BASE}/game.html?fresh=1&raid=1&dev&${query}${EXTRA ? "&" + EXTRA : ""}`);
  await p.waitForFunction(() => window.__g?.G?.scene === "raid" && window.__ui, null, { timeout: 120000 });
  await p.waitForTimeout(2000);
  p.ctx = ctx;
  return p;
}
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
const tpNear = (p, x, z) =>
  ev(
    p,
    ([x, z]) => {
      const g = window.__g;
      for (let r = 0; r < 12; r += 0.5)
        for (let k = 0; k < 24; k++) {
          const px = x + Math.cos(k * 0.2618) * r,
            pz = z + Math.sin(k * 0.2618) * r;
          if (g.walkable(px, pz)) {
            g.tp(px, pz);
            return [+px.toFixed(1), +pz.toFixed(1)];
          }
        }
      return null;
    },
    [x, z],
  );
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
};

/** share of each actor's silhouette visible in the frame as drawn (see the header). who: "hero" or an enemy id */
const visible = (p, who) =>
  ev(
    p,
    (who) => {
      const g = window.__g,
        G = g.G,
        st = G.stage,
        r = st.renderer,
        scene = st.scene,
        cam = st.camera;
      const root = (w) => (w === "hero" ? G.rig.root : G.enemies.find((e) => e.id === w)?.rig.root);
      const RT = st.composer.inputBuffer.constructor;
      let Basic = null;
      scene.traverse((o) => {
        if (!Basic && o.isMesh && o.material?.isMeshBasicMaterial) Basic = o.material.constructor;
      });
      const magenta = new Basic({ color: 0xff00ff, fog: false, toneMapped: false });
      const w = r.domElement.width,
        h = r.domElement.height,
        rt = new RT(w, h),
        buf = new Uint8Array(w * h * 4);
      const hidden = [];
      scene.traverse((o) => {
        if ((o.isSprite || o.isPoints || o.isLine || o.name === "telegraphLane") && o.visible) {
          o.visible = false;
          hidden.push(o);
        }
      });
      const count = () => {
        r.setRenderTarget(rt);
        r.clear();
        r.render(scene, cam);
        r.readRenderTargetPixels(rt, 0, 0, w, h, buf);
        r.setRenderTarget(null);
        let n = 0;
        for (let i = 0; i < buf.length; i += 4) if (buf[i] > 230 && buf[i + 1] < 25 && buf[i + 2] > 230) n++;
        return n;
      };
      const out = {};
      for (const id of who) {
        const R = root(id);
        if (!R) continue;
        const swaps = [];
        R.traverse((o) => {
          if (o.isMesh) {
            swaps.push([o, o.material]);
            o.material = magenta;
          }
        });
        const shown = count();
        const off = [];
        scene.traverse((o) => {
          if (o.isMesh && o.visible && !swaps.some(([m]) => m === o)) {
            o.visible = false;
            off.push(o);
          }
        });
        const all = count();
        for (const o of off) o.visible = true;
        for (const [o, m] of swaps) o.material = m;
        out[id] = { shown, all, frac: all ? +(shown / all).toFixed(3) : null };
      }
      for (const o of hidden) o.visible = true;
      rt.dispose();
      magenta.dispose();
      return out;
    },
    who,
  );

// ================================================================ areas (the council's spots)
if (want("areas")) {
  const p = await open("seed=4242");
  await freeze(p);
  await ev(p, () => {
    window.__ui.visitors.pirateAt = null;
  });
  await p.addStyleTag({ content: QUIET });
  for (const [name, x, z] of [
    ["g01_exile_beach", -22, 104.5],
    ["g02_palm_edge", 1, 73],
    ["g05_plantation_yard", 4, 19],
    ["g09_mangrove", 44, 63],
    ["g12_grotto_hall", 170, 27],
    ["g13_root_chamber", 154, -22],
  ]) {
    await tpNear(p, x, z);
    await p.mouse.move(W * 0.62, H * 0.42);
    await p.waitForTimeout(2600);
    await settle(p);
    await shot(p, name, 300);
  }
  await p.ctx.close();
}

// ================================================================ ground: the open areas, with actor and loot masks
// The judged open ground (beach, Palm Edge, the plantation yard, the mangrove, the foreman's yard) at the council's
// spots (and three spots 3 u round each), plus <name>_mask.png: the hero in red, loot containers in green and enemies
// in blue, as drawn (what shows of them). A script (tools/g15/popstats.py) compares those pixels with the ground ring
// round them: does the actor pop off the ground?
const masks = (p, file) =>
  ev(p, () => {
    const g = window.__g,
      G = g.G,
      st = G.stage,
      r = st.renderer,
      scene = st.scene,
      cam = st.camera;
    const RT = st.composer.inputBuffer.constructor;
    let Basic = null;
    scene.traverse((o) => {
      if (!Basic && o.isMesh && o.material?.isMeshBasicMaterial) Basic = o.material.constructor;
    });
    const red = new Basic({ color: 0xff0000, fog: false, toneMapped: false }),
      green = new Basic({ color: 0x00ff00, fog: false, toneMapped: false }),
      blue = new Basic({ color: 0x0000ff, fog: false, toneMapped: false });
    const w = r.domElement.width,
      h = r.domElement.height,
      rt = new RT(w, h),
      buf = new Uint8Array(w * h * 4),
      swaps = [],
      hid = [];
    scene.traverse((o) => {
      if ((o.isSprite || o.isPoints || o.isLine || o.name === "telegraphLane") && o.visible) {
        o.visible = false;
        hid.push(o);
      }
    });
    G.rig.root.traverse((o) => {
      if (o.isMesh) {
        swaps.push([o, o.material]);
        o.material = red;
      }
    });
    for (const c of G.crates ?? [])
      c.obj?.traverse((o) => {
        if (o.isMesh) {
          swaps.push([o, o.material]);
          o.material = green;
        }
      });
    for (const e of G.enemies)
      if (!e.down && e.rig.root.visible)
        e.rig.root.traverse((o) => {
          if (o.isMesh && !o.isSprite) {
            swaps.push([o, o.material]);
            o.material = blue;
          }
        });
    r.setRenderTarget(rt);
    r.clear();
    r.render(scene, cam);
    r.readRenderTargetPixels(rt, 0, 0, w, h, buf);
    r.setRenderTarget(null);
    for (const [o, m] of swaps) o.material = m;
    for (const o of hid) o.visible = true;
    rt.dispose();
    red.dispose();
    green.dispose();
    blue.dispose();
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const x = c.getContext("2d"),
      img = x.createImageData(w, h);
    for (let yy = 0; yy < h; yy++)
      for (let xx = 0; xx < w; xx++) {
        const i = ((h - 1 - yy) * w + xx) * 4,
          o = (yy * w + xx) * 4,
          R = buf[i],
          Gc = buf[i + 1],
          B = buf[i + 2];
        img.data[o] = R > 230 && Gc < 25 && B < 25 ? 255 : 0;
        img.data[o + 1] = Gc > 230 && R < 25 && B < 25 ? 255 : 0;
        img.data[o + 2] = B > 230 && R < 25 && Gc < 25 ? 255 : 0;
        img.data[o + 3] = 255;
      }
    x.putImageData(img, 0, 0);
    return c.toDataURL("image/png");
  }).then((d) => fs.writeFileSync(file, Buffer.from(d.split(",")[1], "base64")));
if (want("ground")) {
  const p = await open("seed=4242");
  await freeze(p);
  await ev(p, () => {
    window.__ui.visitors.pirateAt = null;
  });
  await p.addStyleTag({ content: QUIET });
  // SPOTS='[["name",x,z],...]' replaces the list (look v2 adds the forest: tools/look/lookrun.sh)
  const groundSpots = process.env.SPOTS
    ? JSON.parse(process.env.SPOTS)
    : [
        ["g01_exile_beach", -22, 104.5],
        ["g02_palm_edge", 1, 73],
        ["g05_plantation_yard", 4, 19],
        ["g08_foremans_yard", 1, 43],
        ["g09_mangrove", 44, 63],
      ];
  for (const [name, x, z] of groundSpots) {
    // the council's spot, then three more standing spots 3 u round it (one frame can catch a cloud or a lucky shadow)
    for (const [k, [dx, dz]] of [
      [0, 0],
      [3, 0],
      [-1.5, 2.6],
      [-1.5, -2.6],
    ].entries()) {
      await tpNear(p, x + dx, z + dz);
      await p.mouse.move(W * 0.62, H * 0.42);
      await p.waitForTimeout(k ? 1600 : 2600);
      await settle(p);
      const nm = k ? `${name}~${k}` : name;
      await shot(p, nm, 300);
      await masks(p, `${OUT}/${nm}_mask.png`);
      (vis.ground ??= []).push({ spot: nm, ...(await visible(p, ["hero"])) });
    }
  }
  await p.ctx.close();
}

// ================================================================ tut: the first raid at Barney's crate (v15b)
if (want("tut")) {
  const ctx = await b.newContext({ viewport: { width: W, height: H } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto(`${BASE}/game.html?dev&fresh${EXTRA ? "&" + EXTRA : ""}`);
  await p.waitForSelector('button[data-go="1"]', { timeout: 120000 });
  await p.waitForTimeout(600);
  await p.click('button[data-go="1"]');
  await p.waitForTimeout(1500);
  await p.keyboard.press("Escape");
  await p.waitForFunction(() => window.__G.scene === "bunker", null, { timeout: 20000 });
  await p.waitForTimeout(800);
  for (let k = 0; k < 4 && (await p.locator("#ui > .panel").count()); k++) {
    await p.keyboard.press("Escape");
    await p.waitForTimeout(250);
  }
  // Barney's step 1 (walk, run, dash) opens the pod step; the first launch is then the tutorial raid with his crate
  for (let k = 0; k < 4 && !(await ev(p, () => window.__G.save.quests.done.includes("barney_legs"))); k++) {
    await p.keyboard.down(k % 2 ? "w" : "s");
    await p.waitForTimeout(1600);
    await p.keyboard.up(k % 2 ? "w" : "s");
    await p.keyboard.down("d");
    await p.keyboard.down("Shift");
    await p.waitForTimeout(900);
    await p.keyboard.up("Shift");
    await p.keyboard.up("d");
    await p.keyboard.press(" ");
    await p.waitForTimeout(1500);
  }
  for (let k = 0; k < 4 && (await p.locator("#ui > .panel").count()); k++) {
    await p.keyboard.press("Escape");
    await p.waitForTimeout(250);
  }
  await ev(p, () => window.__g.home.pos.set(0, 0, -8.2));
  await p.waitForTimeout(150);
  await p.keyboard.down("w");
  await p.waitForTimeout(900);
  await p.keyboard.up("w");
  await p.keyboard.press("e");
  await p.waitForSelector(".panel.dest .dcard", { timeout: 8000 });
  await p.click('.dcard[data-a="dest:beach"]');
  await p.waitForSelector(".panel.dest.confirm");
  await p.click('button[data-a="launch:beach"]');
  await p.waitForFunction(() => window.__G.scene === "raid", null, { timeout: 30000 });
  await p.waitForTimeout(1500);
  await p.addStyleTag({ content: QUIET + ".tut3,.h3-toast{display:none!important}" });
  const crate = await ev(p, () => {
    const c = window.__G.crates.find((q) => q.label === "Barney's crate");
    return c ? { x: c.x, z: c.z } : null;
  });
  const spots = await ev(
    p,
    ([x, z]) => {
      const g = window.__g,
        out = [];
      for (let r = 1; r <= 1.7; r += 0.2)
        for (let a = 0; a < 6.3; a += 0.4) {
          const px = x + Math.sin(a) * r,
            pz = z + Math.cos(a) * r;
          if (g.walkable(px, pz)) out.push([px, pz]);
        }
      return out;
    },
    [crate.x, crate.z],
  );
  vis.tut = { crate, frames: [] };
  // the tutorial's own stand-by spot (its first walkable one), then every spot round the crate that puts the crate or
  // the palm between the camera and the hero (up-screen of the crate): the worst case is the one v15b caught
  const behind = spots.filter(([, z]) => z < crate.z - 0.3);
  for (const [i, at] of [spots[0], ...behind.slice(0, 6)].entries()) {
    await ev(p, ([x, z]) => window.__g.tp(x, z), at);
    await p.mouse.move(800, 300);
    await p.waitForTimeout(900);
    const v = await visible(p, ["hero"]);
    vis.tut.frames.push({ at, ...v });
    console.log("tut", i, JSON.stringify(v));
    await shot(p, `v15b_tut_crate_${i}`);
  }
  await ctx.close();
}

// ================================================================ croc (g09b)
if (want("croc")) {
  const p = await open("seed=4242");
  await freeze(p);
  await p.addStyleTag({ content: QUIET });
  const crocs = await ev(p, () =>
    window.__g
      .faunaList()
      .hostile.filter((h) => h.id === "croc" && !h.down)
      .map((h) => [h.x, h.z]),
  );
  const [cx, cz] = crocs.sort((a, c) => Math.hypot(a[0] - 44, a[1] - 63) - Math.hypot(c[0] - 44, c[1] - 63))[0];
  await tpNear(p, cx + 3.4, cz - 0.6);
  await p.mouse.move(W * 0.62, H * 0.42);
  await p.waitForTimeout(1500);
  const id = await ev(
    p,
    ([x, z]) =>
      window.__g.G.enemies
        .filter((e) => e.fauna === "croc")
        .sort((a, c) => Math.hypot(a.p.x - x, a.p.z - z) - Math.hypot(c.p.x - x, c.p.z - z))[0].id,
    [cx, cz],
  );
  vis.croc = [];
  const t0 = Date.now();
  let n = 0,
    lastSt = "";
  while (Date.now() - t0 < 30000 && n < 6) {
    const st = await ev(p, (id) => window.__g.G.enemies.find((e) => e.id === id).state, id);
    if (/windup|bite/.test(st) && (st !== lastSt || n % 2)) {
      const v = await visible(p, ["hero", id]);
      vis.croc.push({ st, ...v });
      console.log("croc", st, JSON.stringify(v));
      await shot(p, `g09b_croc_${n}_${st}`);
      n++;
      lastSt = st;
      await p.waitForTimeout(120);
    } else {
      if (!/windup|bite/.test(st)) lastSt = "";
      await p.waitForTimeout(30);
    }
  }
  await p.ctx.close();
}

// ================================================================ boar (c04)
if (want("boar")) {
  const p = await open("seed=4242&ts=0.4");
  await freeze(p);
  await p.addStyleTag({ content: QUIET });
  const boars = await ev(p, () =>
    window.__g.G.enemies.filter((e) => e.fauna === "boar" && !e.down).map((e) => ({ id: e.id, x: e.p.x, z: e.p.z })),
  );
  const boar = boars.sort((a, c) => Math.hypot(a.x + 30, a.z - 46) - Math.hypot(c.x + 30, c.z - 46))[0];
  await standOff(p, boar.x, boar.z, 6.5);
  await settle(p);
  await aimAt(p, boar.x, 0.6, boar.z);
  vis.boar = [];
  let wind = 0,
    charge = 0;
  const t0 = Date.now();
  while (charge < 2 && Date.now() - t0 < 30000) {
    const st = await ev(
      p,
      (id) => {
        const e = window.__g.G.enemies.find((q) => q.id === id);
        return { st: e.state, t: e.t };
      },
      boar.id,
    );
    if (/wind/.test(st.st) && wind < 3) {
      const v = await visible(p, ["hero", boar.id]);
      vis.boar.push({ ...st, ...v });
      await shot(p, `c04_boar_windup_${wind}`);
      wind++;
      await p.waitForTimeout(wind === 1 ? 300 : 500);
    } else if (/charge/.test(st.st)) {
      await shot(p, `c04_boar_charge_${charge}`);
      charge++;
      await p.waitForTimeout(90);
    } else {
      if (!/wind|charge/.test(st.st) && Date.now() - t0 > 6000)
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
  await p.ctx.close();
}

// ============================================ spots: track A's new pieces under the see-through and the contact shades
// The Keeper's stilted deck (the hero on it: nothing under his feet may hole) and the lookout zipline's sagging cable
// (the hero under it: the cable is a kit piece, so it dithers only where it crosses him)
if (want("spots")) {
  const p = await open("seed=4242");
  await freeze(p);
  await p.addStyleTag({ content: QUIET });
  vis.spots = [];
  for (const [name, x, z] of [
    ["keeper_deck", 42.9, 58.7],
    ["keeper_deck_edge", 41.2, 60.4],
    ["zip_cable_yard", 20.6, 40],
    ["zip_cable_beach", 20.2, 86],
  ]) {
    const at = await tpNear(p, x, z);
    await p.mouse.move(W * 0.6, H * 0.45);
    await p.waitForTimeout(2400);
    await settle(p);
    const v = await visible(p, ["hero"]);
    vis.spots.push({ name, at, ...v });
    console.log("spot", name, JSON.stringify(at), JSON.stringify(v));
    await shot(p, `spot_${name}`, 200);
  }
  await p.ctx.close();
}

// ========================================================= notice: a telegraph under Track B's compact in-fight notice
// A boar straight up-screen of the hero (so its windup cue lands near the top centre), a completion fired mid-fight
// (the HUD turns it into the compact notice in the toast slot), and the two screen rectangles compared
if (want("notice")) {
  const p = await open("seed=4242");
  await freeze(p);
  await p.addStyleTag({ content: QUIET });
  const boars = await ev(p, () =>
    window.__g.G.enemies.filter((e) => e.fauna === "boar" && !e.down).map((e) => ({ id: e.id, x: e.p.x, z: e.p.z })),
  );
  vis.notice = [];
  for (const [n, boar] of boars.slice(0, 3).entries()) {
    // the compact completion notice itself (what a banner becomes in a fight), up before the windup starts, so the
    // check never depends on the fight state or the queue
    await ev(
      p,
      (n) =>
        window.__ui.hud.toast(
          `<b class="ck">✓</b><b>Step done: Read the Fine Print ${n}</b><small>Next: Self-Defence</small>`,
          "done",
        ),
      n,
    );
    const up = await p
      .waitForFunction(() => !!document.querySelector(".h3-toast.on.compact"), null, { timeout: 8000 })
      .then(
        () => true,
        () => false,
      );
    // stand off down-screen of it, out of its notice range, let the camera settle, then walk up at it (W is up-screen)
    const at = await ev(
      p,
      ([x, z]) => {
        const g = window.__g;
        for (let d = 7.6; d > 6.2; d -= 0.2) {
          const px = x - 0.5 * d,
            pz = z + 0.866 * d;
          if (g.walkable(px, pz)) {
            g.tp(px, pz);
            return [px, pz];
          }
        }
        return null;
      },
      [boar.x, boar.z],
    );
    if (!at || !up) {
      console.log("notice", n, "skipped", { at, up });
      continue;
    }
    await settle(p);
    const [hx, hy] = await scr(p, ...(await hero(p)));
    await p.mouse.move(hx, hy - 40);
    const t0 = Date.now();
    let st = "";
    await p.keyboard.down("w");
    while (Date.now() - t0 < 6000 && !/wind/.test(st)) {
      st = await ev(p, (id) => window.__g.G.enemies.find((e) => e.id === id).state, boar.id);
      await p.waitForTimeout(30);
    }
    await p.keyboard.up("w");
    if (!/wind/.test(st)) {
      console.log("notice", n, "no windup");
      continue;
    }
    await p.waitForTimeout(80);
    const r = await ev(
      p,
      (id) => {
        // the cue sprite as drawn: its world anchor, its scale and centre (ai/telegraph.ts), projected
        const G = window.__g.G,
          e = G.enemies.find((q) => q.id === id),
          cam = G.stage.camera;
        let sp = null;
        e.rig.root.traverse((o) => {
          if (o.isSprite && o.visible && o.material.sizeAttenuation === false) sp = o;
        });
        if (!sp) return { state: e.state, cue: null };
        const w = sp.getWorldPosition(sp.position.clone()).project(cam),
          px =
            ((sp.scale.y * cam.projectionMatrix.elements[5] * innerHeight) / 2) *
            sp.parent.getWorldScale(sp.scale.clone()).y;
        const cx = (w.x * 0.5 + 0.5) * innerWidth + (0.5 - sp.center.x) * px,
          cy = (-w.y * 0.5 + 0.5) * innerHeight - (0.5 - sp.center.y) * px,
          h = (px * 0.875) / 2;
        const t = document.querySelector(".h3-toast.on")?.getBoundingClientRect(),
          b = document.querySelector(".h3-banner.on")?.getBoundingClientRect();
        const box = (q) =>
          q ? [Math.round(q.left), Math.round(q.top), Math.round(q.right), Math.round(q.bottom)] : null;
        const cue = [Math.round(cx - h), Math.round(cy - h), Math.round(cx + h), Math.round(cy + h)];
        const hit = (q) => !!q && cue[0] < q.right && cue[2] > q.left && cue[1] < q.bottom && cue[3] > q.top;
        return {
          state: e.state,
          cue,
          toast: box(t),
          compact: !!document.querySelector(".h3-toast.on.compact"),
          banner: box(b),
          overlapToast: hit(t),
          overlapBanner: hit(b),
        };
      },
      boar.id,
    );
    vis.notice.push(r);
    console.log("notice", n, JSON.stringify(r));
    await shot(p, `notice_boar_${n}`);
  }
  await p.ctx.close();
}

// ================================================================ boss (c05b)
if (want("boss")) {
  const p = await open("seed=4242&ts=0.5");
  await freeze(p, ["plantation-boss"]);
  await p.addStyleTag({ content: QUIET });
  const boss = await ev(p, () => {
    const e = window.__g.G.enemies.find((q) => q.tag === "plantation-foreman");
    return { id: e.id, x: e.p.x, z: e.p.z };
  });
  await standOff(p, boss.x, boss.z, 11);
  await settle(p);
  await ev(p, () => {
    const G = window.__g.G;
    window.__ui.rounds("ammo45", 160);
    for (const e of G.enemies) if (e.group === "plantation-boss") e.lastSeen = G.pp.clone();
  });
  vis.boss = [];
  for (let i = 0; i < 10; i++) {
    const bs = await ev(
      p,
      (id) => {
        const e = window.__g.G.enemies.find((q) => q.id === id);
        return { st: e.state, x: e.p.x, z: e.p.z };
      },
      boss.id,
    );
    await aimAt(p, bs.x, 1.2, bs.z);
    await p.mouse.down();
    await p.waitForTimeout(260);
    await p.mouse.up();
    const v = await visible(p, ["hero"]);
    vis.boss.push({ st: bs.st, ...v });
    await shot(p, `c05_boss_${i}_${bs.st}`);
    if (await ev(p, () => window.__g.G.mag < 3)) await p.keyboard.press("r");
    await p.waitForTimeout(500);
  }
  await p.ctx.close();
}

// ================================================================ vault (v03, v03c)
if (want("vault")) {
  const ctx = await b.newContext({ viewport: { width: W, height: H } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(String(e)));
  const at = async (x, z) => {
    await ev(p, ([x, z]) => window.__g.home.pos.set(x, 0, z), [x, z]);
    await p.waitForTimeout(1400);
  };
  await p.goto(`${BASE}/game.html?dev&fresh&notutorial${EXTRA ? "&" + EXTRA : ""}`);
  await p.waitForFunction(() => window.__G?.save, null, { timeout: 120000 });
  await ev(p, () => {
    const s = window.__G.save;
    localStorage.setItem(
      "bv_g1",
      JSON.stringify({
        ...s,
        lookDone: true,
        money: 5000,
        salMovedIn: true,
        upgrades: { mag: 1, pack: 1, heart: 1 },
        quests: {
          ...s.quests,
          intro: true,
          done: ["sal_roadmap", "sal_office", "sal_supplies", "radio_static"],
          unlocks: ["dest:plantation", "flag:salMovedIn", "fac:radio", "stock:firstaid", "fac:ripen"],
        },
      }),
    );
  });
  await p.goto(`${BASE}/game.html?dev&notutorial${EXTRA ? "&" + EXTRA : ""}`);
  await p.waitForFunction(() => window.__G?.scene === "bunker" && window.__g?.home, null, { timeout: 120000 });
  await p.waitForTimeout(1800);
  if (await p.locator(".panel.review").count()) {
    await p.keyboard.press("Escape");
    await p.waitForTimeout(400);
  }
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
  await ev(
    p,
    (L) => {
      const B = window.__g.home.build;
      B.open();
      for (const [id, x, z, r] of L) {
        B.choose(id);
        B.confirmAt(x, z, r);
      }
      B.close();
    },
    LAYOUT,
  );
  await p.waitForTimeout(1200);
  await at(0, -8.2);
  await shot(p, "v03_vault_built");
  await at(-10, -8);
  await shot(p, "v03b_vault_fence_desk");
  await at(7, -6.4);
  await shot(p, "v03c_vault_bench");
  await ctx.close();
}

fs.writeFileSync(
  `${OUT}/visibility${only.length ? "_" + only.join("_") : ""}.json`,
  JSON.stringify({ vis, errs: [...new Set(errs)] }, null, 1),
);
console.log(JSON.stringify({ errs: [...new Set(errs)].slice(0, 10) }));
await b.close();
