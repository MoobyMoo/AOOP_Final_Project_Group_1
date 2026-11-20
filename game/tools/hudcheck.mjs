/* eslint-disable max-lines -- standalone Playwright HUD layout check script */
// The UI v6 raid HUD on the real game (phase 1 proof): captures, contrast, layout and cost.
//   1 contrast  every visible text element in the HUD, Barney's tip and the pause screen, composited over the world
//               pixels behind it (the 90th-percentile brightest under its box, from a capture with the HUD hidden), on
//               sand (Exile Beach) and in the jungle (the mangroves): WCAG 4.5:1 or more. The mockup's live audit
//               (.lavish/ui-v6/index.html "Contrast, measured"), pointed at game captures instead of stills.
//   2 layout    at 1920x1080, 1280x720 and the Deck's 1280x800: the section 9 anchors (slot sizes x UI scale), every
//               bottom-bar piece on screen, nothing overlapping, a keycap under every slot
//   3 cost      a still raid for one second: no DOM writes in the HUD's reference layer (a MutationObserver)
//   4 captures  raid calm, fight, Barney's tip and the Controls panel at the three sizes (with --shots DIR)
//   5 labels    a floater and damage numbers born at one point stack clear of each other (phase 1 review: "WHOOPS!"
//               printed over "23"); the reload shows one indicator, the tag over the ammo pill
//   6 vault     the vault HUD at the three sizes with a job tracked: the tracker, the rings and Prepare supplies, the
//               chips and the market board never overlap (the owner's master capture had the tracker over the rings)
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/hudcheck.mjs [--shots DIR]
import { chromium } from "playwright-core";
const BASE = process.env.BASE ?? "http://bv.localhost";
const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const SIZES = [
  [1920, 1080, "1080"],
  [1280, 720, "720"],
  [1280, 800, "deck"],
];
const PLACES = { sand: "-20,100", jungle: "60,60" };
const MIN = 4.5;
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

async function open(w, h, at, extra = "") {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("console", (m) => {
    if (m.type() === "error") errs.push(m.text());
  });
  await p.goto(`${BASE}/game.html?raid&dev&fresh&nofauna&peace&at=${at}${extra}`);
  await p.waitForFunction(() => window.__ui && window.__G?.scene === "raid", null, { timeout: 90000 });
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(3500); // the area banner has gone
  return { p, errs };
}
const G = (p, fn, arg) => p.evaluate(fn, arg);

/** the world without any UI, as a data URL, for the contrast audit */
async function worldShot(p) {
  await G(p, () => {
    document.body.classList.add("bv-noui");
    const s = document.createElement("style");
    s.id = "bv-noui";
    s.textContent = "#ui,.floater,.dmgnum,.hitmark,.mm3{visibility:hidden!important}";
    document.head.appendChild(s);
  });
  await p.waitForTimeout(80);
  const png = await p.screenshot({ type: "png" });
  await G(p, () => document.getElementById("bv-noui")?.remove());
  await p.waitForTimeout(80);
  return "data:image/png;base64," + png.toString("base64");
}
/** every visible text element in #ui: [text, ratio] (in the page) */
const AUDIT = async (world) => {
  const img = new Image();
  img.src = world;
  await img.decode();
  const c = document.createElement("canvas");
  c.width = innerWidth;
  c.height = innerHeight;
  const x = c.getContext("2d", { willReadFrequently: true });
  x.drawImage(img, 0, 0, innerWidth, innerHeight);
  const px = x.getImageData(0, 0, c.width, c.height).data;
  const lin = (v) => {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const ratio = (a, b) => {
    const p = lum(...a),
      q = lum(...b);
    return (Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05);
  };
  const parse = (s) => {
    const m = s.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const v = m[1]
      .split(/[\s,/]+/)
      .filter(Boolean)
      .map(Number);
    return [v[0], v[1], v[2], v[3] ?? 1];
  };
  const over = (top, under) => under.map((u, i) => top[i] * top[3] + u * (1 - top[3]));
  const p90 = (r) => {
    const ls = [];
    for (let y = Math.max(0, Math.floor(r.top)); y < Math.min(c.height, Math.ceil(r.bottom)); y += 2)
      for (let xx = Math.max(0, Math.floor(r.left)); xx < Math.min(c.width, Math.ceil(r.right)); xx += 2) {
        const i = (y * c.width + xx) * 4;
        ls.push([lum(px[i], px[i + 1], px[i + 2]), i]);
      }
    if (!ls.length) return [240, 220, 180];
    ls.sort((a, b) => a[0] - b[0]);
    const i = ls[Math.floor((ls.length - 1) * 0.9)][1];
    return [px[i], px[i + 1], px[i + 2]];
  };
  const out = [];
  for (const el of document.querySelectorAll("#ui *")) {
    if (el.closest("svg,[aria-hidden=true],.ghost,[hidden]")) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight) continue;
    let e = el,
      hidden = false;
    while (e && e !== document.body) {
      const cs = getComputedStyle(e);
      if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) < 0.05) {
        hidden = true;
        break;
      }
      e = e.parentElement;
    }
    if (hidden) continue;
    const cs0 = getComputedStyle(el); // a glyph drawn as a shape (font-size 0, no ink) has no text to read
    if (parseFloat(cs0.fontSize) === 0 || parse(cs0.color)?.[3] === 0) continue;
    const layers = [];
    e = el;
    while (e && e !== document.body) {
      const bg = parse(getComputedStyle(e).backgroundColor);
      if (bg && bg[3] > 0) {
        layers.push(bg);
        if (bg[3] >= 0.999) break;
      }
      e = e.parentElement;
    }
    const opaque = layers.length && layers[layers.length - 1][3] >= 0.999;
    let base = opaque ? layers.pop().slice(0, 3) : p90(r);
    // the pause screen's scrim sits between the world and its text, as in the mockup's audit
    const scrim = el.closest(".pause6")?.querySelector(".scrim");
    if (scrim && !opaque) base = over(parse(getComputedStyle(scrim).backgroundColor), base);
    for (let i = layers.length - 1; i >= 0; i--) base = over(layers[i], base);
    const fg = over(parse(getComputedStyle(el).color), base);
    out.push({
      text: [...el.childNodes]
        .filter((n) => n.nodeType === 3)
        .map((n) => n.textContent.trim())
        .join(" ")
        .slice(0, 32),
      cls: el.className?.baseVal ?? el.className,
      cr: +ratio(fg, base).toFixed(2),
    });
  }
  return out;
};
async function audit(p, scene, place) {
  const world = await worldShot(p);
  const res = await G(p, AUDIT, world);
  const bad = res.filter((r) => r.cr < MIN),
    min = Math.min(...res.map((r) => r.cr));
  log(
    res.length > 5 && !bad.length,
    `contrast ${scene} on ${place}: ${res.length} labels, lowest ${min.toFixed(1)}:1`,
    bad.map((r) => `"${r.text}" (${r.cls}) ${r.cr}`).join(", "),
  );
}
async function shot(p, name) {
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.jpg`, type: "jpeg", quality: 86 });
}

// ---------------------------------------------------------------- scenes
async function calm(p) {
  await G(p, () => {
    window.__ui.give("bandage");
    window.__ui.give("bandage");
    window.__ui.give("firstaid");
    window.__ui.give("smoothie");
    window.__ui.hud.pack();
  });
  await p.mouse.move(innerWidthOf(p) * 0.62, 300);
  await p.waitForTimeout(400);
}
const innerWidthOf = (p) => p.viewportSize().width;
async function fight(p) {
  await G(p, () => {
    const g = window.__G;
    window.__ui.gun2("contraband_carbine");
    window.__ui.rounds("ammo_rifle", 60);
    g.save.survival.water = 42;
    g.save.survival.energy = 22;
    g.hp = 46;
    window.__ui.hud.health();
    window.__ui.hud.pack();
    const f = g.aimYaw;
    window.__fightDummy = window.__ui.dummy(g.pp.x + Math.sin(f) * 6, g.pp.z + Math.cos(f) * 6, 40, true);
  });
  await p.keyboard.press("2");
  await p.waitForTimeout(300);
  const t = await G(p, () => {
    const g = window.__G,
      e = g.enemies.find((k) => k.id === window.__fightDummy);
    const v = e.p
      .clone()
      .setY(e.p.y + 1)
      .project(g.stage.camera);
    return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
  });
  await p.mouse.move(t.x, t.y);
  await p.waitForTimeout(150);
  for (
    let i = 0;
    i < 40 && !(await G(p, () => window.__G.enemies.find((k) => k.id === window.__fightDummy)?.down));
    i++
  ) {
    await p.mouse.down();
    await p.waitForTimeout(90);
    await p.mouse.up();
    await p.waitForTimeout(60);
  }
  await p.waitForFunction(() => !!document.querySelector(".floater"), null, { timeout: 2000 }).catch(() => {});
  await p.keyboard.press("r");
  await p.waitForTimeout(160); // the KO floater is up, the reload ring has started
}
/** back to a calm raid between scenes */
async function calmAgain(p) {
  await G(p, () => {
    const g = window.__G;
    g.hp = g.maxHp;
    g.save.survival.water = 100;
    g.save.survival.energy = 100;
    window.__ui.hud.health();
  });
  await p.keyboard.press("1");
  await p.waitForTimeout(2600);
}
async function tip(p) {
  await G(p, () => {
    const Q = window.__story.quests,
      s = window.__G.save,
      st = Q.qs(s);
    st.tutorial = "new";
    st.done = st.done.filter((id) => !id.startsWith("barney_"));
    st.active = [];
    Q.startTutorial(s);
    for (const id of ["barney_legs", "barney_pod"]) {
      st.done.push(id);
      st.active = st.active.filter((a) => a !== id);
    }
    Q.advanceTutorial(s);
  });
  await p.waitForFunction(() => !!document.querySelector(".tut3.on"), null, { timeout: 8000 }).catch(() => {});
  await p.waitForTimeout(500);
}
async function controls(p) {
  await p.keyboard.press("Escape");
  await p.waitForSelector(".pause6 .krow");
  await p.waitForTimeout(400);
}

/** floating labels: three born at one point in one frame; their drawn boxes, a moment later */
const LABELS = async () => {
  const u = window.__ui,
    g = window.__G,
    at = g.pp.clone().setY(g.pp.y + 1.6);
  u.damageNumber(23, at, false);
  u.floatText("WHOOPS!", at, "#ffd84a", 26);
  u.damageNumber(41, at, true);
  await new Promise((r) => setTimeout(r, 450));
  const boxes = [...document.querySelectorAll(".floater i, .dmgnum")]
    .filter((e) => getComputedStyle(e.closest(".floater, .dmgnum")).display !== "none")
    .map((e) => {
      const r = e.getBoundingClientRect();
      return { t: e.textContent, l: r.left, r: r.right, t0: r.top, b: r.bottom };
    });
  const hits = [];
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i],
        c = boxes[j];
      if (a.l < c.r - 1 && c.l < a.r - 1 && a.t0 < c.b - 1 && c.t0 < a.b - 1) hits.push(`${a.t}/${c.t}`);
    }
  return { n: boxes.length, hits };
};
/** the reload's indicators on screen right now */
const RELOAD = () => {
  const vis = (sel) =>
    [...document.querySelectorAll(sel)].some((e) => {
      const cs = getComputedStyle(e),
        r = e.getBoundingClientRect();
      return cs.display !== "none" && cs.visibility !== "hidden" && Number(cs.opacity) > 0.05 && r.width > 0;
    });
  return {
    reloading: window.__G.reloadT >= 0,
    card: vis(".h3-act"),
    tag: vis(".h3-ammo.reloading .c .k"),
    cancel: vis(".h3-ammo.reloading .c .x"),
  };
};
/** the vault HUD's parts: on screen, none overlapping */
const VAULT = () => {
  const parts = {
    place: ".home-top .place",
    chips: ".home-chips",
    board: ".mkt3",
    supplies: ".home-supplies",
    tracker: ".q3-track.home",
    hint: ".home-hint",
  };
  const rs = Object.entries(parts)
    .map(([k, sel]) => [k, document.querySelector(sel)?.getBoundingClientRect()])
    .filter(([, r]) => r && r.width && r.height);
  const off = rs
    .filter(([, r]) => r.left < 0 || r.top < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5)
    .map(([k]) => k);
  const hits = [];
  for (let i = 0; i < rs.length; i++)
    for (let j = i + 1; j < rs.length; j++) {
      const [a, ra] = rs[i],
        [c, rc] = rs[j];
      if (
        ra.left < rc.right - 0.5 &&
        rc.left < ra.right - 0.5 &&
        ra.top < rc.bottom - 0.5 &&
        rc.top < ra.bottom - 0.5
      ) {
        hits.push(`${a}/${c}`);
      }
    }
  return { shown: rs.map(([k]) => k), off, hits };
};
async function vault(w, h, tag) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  const errs = [];
  await p.goto(`${BASE}/blank`);
  await G(p, () => {
    localStorage.clear();
    localStorage.setItem(
      "bv_g1",
      JSON.stringify({
        lookDone: true,
        money: 1240,
        survival: { water: 64, energy: 38 },
        quests: {
          intro: true,
          tutorial: "skipped",
          done: ["barney_welcome"],
          active: ["keeper_lanterns"],
          tracked: "keeper_lanterns",
          unlocks: [],
          notes: [],
          seen: [],
          progress: {},
        },
      }),
    );
  });
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("console", (m) => {
    if (m.type() === "error") errs.push(m.text());
  });
  await p.goto(`${BASE}/game.html?dev`);
  await p.waitForFunction(() => window.__G?.scene === "bunker" && window.__g?.home, null, { timeout: 120000 });
  await G(p, () => document.fonts.ready);
  await p.waitForTimeout(1500);
  const v = await G(p, VAULT);
  log(
    v.shown.includes("tracker") && v.shown.includes("supplies") && !v.hits.length && !v.off.length,
    `${tag} vault HUD: tracker, rings and supplies, chips and board on screen, none overlapping`,
    JSON.stringify(v),
  );
  await shot(p, `${tag}-vault`);
  log(!errs.length, `${tag} vault: no console errors`, errs.join(" | "));
  await p.close();
}

// ---------------------------------------------------------------- layout and cost
const LAYOUT = () => {
  const s = Number(getComputedStyle(document.documentElement).getPropertyValue("--s")),
    q = (sel) => document.querySelector(sel)?.getBoundingClientRect();
  const parts = {
    hp: q(".h3-hp"),
    water: q('.survival-meter[data-meter="water"]'),
    energy: q('.survival-meter[data-meter="energy"]'),
    weapons: q(".h3-weapons"),
    quick: q(".h3-quick"),
    wp: q(".h3-wp"),
    clock: q(".h3-clock"),
  };
  const gun = q(".h3-slot.gun"),
    melee = q(".h3-slot.case"),
    qs = q(".h3-q");
  const on = Object.entries(parts).every(
    ([, r]) => r && r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5,
  );
  const list = ["hp", "water", "energy", "weapons", "quick", "wp"].map((k) => [k, parts[k]]);
  const overlaps = [];
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const [a, ra] = list[i],
        [c, rc] = list[j];
      if (ra.left < rc.right - 0.5 && rc.left < ra.right - 0.5 && ra.top < rc.bottom - 0.5 && rc.top < ra.bottom - 0.5)
        overlaps.push(`${a}/${c}`);
    }
  const caps = [...document.querySelectorAll(".h3-slot, .h3-q")].every((slot) => {
    const k = slot.querySelector(".under")?.getBoundingClientRect(),
      r = slot.getBoundingClientRect();
    return k && k.top >= r.bottom && Math.abs((k.left + k.right) / 2 - (r.left + r.right) / 2) < 1;
  });
  const sizes = {
    gun: gun.width / s,
    melee: melee.width / s,
    quick: qs.width / s,
    ring: parts.water.width / s,
    hpH: parts.hp.height / s,
  };
  return {
    s,
    on,
    overlaps,
    caps,
    sizes,
    gunRight: (parts.weapons.right - innerWidth / 2) / s,
    quickLeft: (parts.quick.left - innerWidth / 2) / s,
  };
};
const IDLE = () =>
  new Promise((done) => {
    const layer = document.querySelector("#ui .ui-ref.h3"),
      seen = [];
    const mo = new MutationObserver((ms) => {
      for (const m of ms)
        seen.push(
          `${m.type}:${m.target.className?.baseVal ?? m.target.className ?? m.target.nodeName}:${m.attributeName ?? ""}`,
        );
    });
    mo.observe(layer, { subtree: true, childList: true, attributes: true, characterData: true });
    setTimeout(() => {
      mo.disconnect();
      done(seen);
    }, 1000);
  });

for (const [w, h, tag] of SIZES) {
  const { p, errs } = await open(w, h, PLACES.sand);
  await calm(p);
  const lay = await G(p, LAYOUT),
    z = lay.sizes;
  log(
    lay.on && !lay.overlaps.length && lay.caps,
    `${tag} layout: on screen, no overlaps, a keycap under every slot`,
    JSON.stringify({ overlaps: lay.overlaps, caps: lay.caps }),
  );
  log(
    Math.abs(z.gun - 96) < 0.6 &&
      Math.abs(z.melee - 60) < 0.6 &&
      Math.abs(z.quick - 75) < 0.6 &&
      Math.abs(z.ring - 75) < 0.6 &&
      Math.abs(z.hpH - 37.5) < 0.6 &&
      Math.abs(lay.gunRight - 42.75) < 0.6 &&
      Math.abs(lay.quickLeft - 56.25) < 0.6,
    `${tag} section 9 anchors at UI scale ${lay.s}`,
    JSON.stringify(lay),
  );
  if (tag === "1080") await audit(p, "raid", "sand");
  await shot(p, `${tag}-raid`);
  await fight(p);
  if (tag === "1080") {
    const r = await G(p, RELOAD);
    log(
      r.reloading && !r.card && r.tag && r.cancel,
      "a reload shows one indicator: the ammo tag fills, with Cancel's glyph",
      JSON.stringify(r),
    );
  }
  await shot(p, `${tag}-fight`);
  if (tag === "1080") await audit(p, "fight", "sand");
  await calmAgain(p);
  await tip(p);
  if (tag === "1080") await audit(p, "Barney's tip", "sand");
  await shot(p, `${tag}-tut`);
  await controls(p);
  if (tag === "1080") await audit(p, "Pause: Controls", "sand");
  await shot(p, `${tag}-pause`);
  log(!errs.length, `${tag}: no console errors`, errs.join(" | "));
  await p.close();
}
for (const [w, h, tag] of SIZES) await vault(w, h, tag);
{
  // floating labels born together stack clear of each other
  const { p, errs } = await open(1920, 1080, PLACES.sand);
  const r = await G(p, LABELS);
  log(r.n >= 3 && !r.hits.length, `floating labels born at one point never overlap (${r.n} drawn)`, r.hits.join(", "));
  log(!errs.length, "labels: no console errors", errs.join(" | "));
  await p.close();
}
{
  // cost: a raid held still (?ts=0: no sim steps) for a second; every HUD write sits behind a value compare
  const { p, errs } = await open(1920, 1080, PLACES.sand, "&ts=0");
  await p.mouse.move(1100, 500);
  await p.waitForTimeout(600);
  const writes = await G(p, IDLE);
  log(writes.length === 0, "a still raid writes nothing to the HUD for a second", writes.slice(0, 6).join(" | "));
  log(!errs.length, "still raid: no console errors", errs.join(" | "));
  await p.close();
}
{
  // the jungle: the same scenes for contrast
  const { p, errs } = await open(1920, 1080, PLACES.jungle);
  await calm(p);
  await audit(p, "raid", "jungle");
  await shot(p, "1080-raid-jungle");
  await fight(p);
  await audit(p, "fight", "jungle");
  await calmAgain(p);
  await tip(p);
  await audit(p, "Barney's tip", "jungle");
  await controls(p);
  await audit(p, "Pause: Controls", "jungle");
  log(!errs.length, "jungle: no console errors", errs.join(" | "));
  await p.close();
}
await b.close();
console.log(`\n${failed ? `${failed} failed` : "all passed"} (${passed} passed)`);
process.exit(failed ? 1 : 0);
