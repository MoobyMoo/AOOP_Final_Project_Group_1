/* eslint-disable max-lines -- standalone UI v6 screenshot capture script */
// UI v6 phase 2 screens on the real game: the Tab screen, the loot screen, the Jobs log, NPC dialogue and the payout
// slip (.lavish/ui-v6/BUILD_PLAN.md). Each scene is set up through ?dev, then checked and captured:
//   words     the visible words on each screen (the owner's "way too verbose", 2026-11-20), printed per screen
//   layout    at 1920x1080, 1280x720 and the Deck's 1280x800: every panel on screen, no panel overlapping another
//   contrast  every text element composited over what is behind it: 4.5:1 or more (1080p)
//   bands     every item's short label (loot/shortnames.ts) fits a cell's name band and a quick slot's, no ellipsis
//   captures  with --shots DIR: <size>-<scene>.jpg for .lavish/ui-v6/build-shots/index.html
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/screens6.mjs [--shots DIR]
//   [--only pack,loot] [--sizes 1080]
import { chromium } from "playwright-core";
import { FULL_VAULT, JOBS } from "./vaultfixture.mjs";
const BASE = process.env.BASE ?? "http://bv.localhost";
const arg = (k) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : null);
const SHOTS = arg("--shots");
const ONLY = arg("--only")?.split(",") ?? null;
const SIZES = [
  [1920, 1080, "1080"],
  [1280, 720, "720"],
  [1280, 800, "deck"],
].filter(([, , t]) => !arg("--sizes") || arg("--sizes").split(",").includes(t));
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
const G = (p, fn, a) => p.evaluate(fn, a);
const until = async (p, fn, a, ms = 8000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (await G(p, fn, a)) return true;
    await p.waitForTimeout(60);
  }
  return false;
};

/** a save patched in before the game boots (storyshots' boot) */
async function boot(p, patch, query) {
  await p.goto(`${BASE}/blank`);
  await G(
    p,
    ([patch]) => {
      const quests = {
        intro: true,
        tutorial: "skipped",
        done: [],
        active: [],
        tracked: null,
        unlocks: [],
        notes: [],
        seen: [],
        progress: {},
        ...(patch.quests ?? {}),
      };
      localStorage.clear();
      localStorage.setItem("bv_g1", JSON.stringify({ ...patch, quests }));
    },
    [patch],
  );
  p.errs.length = 0; // the /blank page is a 404 by design: errors count from the game page on
  await p.goto(`${BASE}/game.html?dev&nofauna&peace${query}`);
  const raid = query.includes("raid");
  await p.waitForFunction(
    (raid) => window.__G?.scene === (raid ? "raid" : "bunker") && (raid || window.__g?.home),
    raid,
    { timeout: 120000 },
  );
  await G(p, () => document.fonts.ready);
  await p.waitForTimeout(raid ? 3500 : 1500);
}
const MID = {
  lookDone: true,
  money: 1240,
  salMovedIn: true,
  reserved: ["banana", "coconut"],
  base: {
    v: 1,
    next: 5,
    tokens: {},
    items: [
      { uid: 1, def: "fence", x: -13, z: -12, r: 0 },
      { uid: 2, def: "bench", x: 6, z: -12, r: 0 },
      { uid: 3, def: "sal", x: 10, z: -12, r: 0 },
      { uid: 4, def: "radio", x: -9, z: -6, r: 1 },
    ],
  },
};
const ON_JOBS = JOBS;

/** the raid's pack: gear on, a mixed pack, a heal on the hotbar */
async function fillPack(p) {
  await G(p, () => {
    const u = window.__ui,
      g = window.__G;
    u.clearPack();
    u.gun2("contraband_carbine");
    for (const id of [
      "banana~8",
      "brass_compass",
      "plank~2",
      "honey_pot",
      "smoothie",
      "premium_bunch",
      "bandage~2",
      "sunset_mango",
      "firstaid",
    ])
      g.pack.push(u.own(id));
    u.hud.pack();
  });
}
const SCENES = {
  async pack(p) {
    await boot(p, { lookDone: true, money: 1240 }, "&raid&at=-20,100");
    await fillPack(p);
    await p.keyboard.press("Tab");
    await p.waitForSelector(".lv");
    await p.waitForTimeout(500);
    await hoverCell(p, ".lv-me", "Brass Compass");
  },
  async loot(p) {
    await boot(p, { lookDone: true, money: 1240 }, "&raid&at=60,60");
    await fillPack(p);
    await G(p, () => window.__ui.crate("weapon", ["vine_rope", "plank~3", "ammo45"]));
    await until(p, () => window.__ui.lootDebug().them.filter((t) => t !== "?").length >= 3, null, 12000);
    await p.waitForTimeout(200);
    const name = await G(p, () =>
      document
        .querySelector(".lv-them [data-src] [aria-label], .lv-them button[aria-label]")
        ?.getAttribute("aria-label"),
    );
    if (name) await hoverCell(p, ".lv-them", name);
  },
  async jobs(p) {
    await boot(p, { ...MID, quests: ON_JOBS }, "&raid&at=-20,100");
    await p.keyboard.press("Tab");
    await p.waitForSelector(".lv");
    await p.click('.mb3 button[data-tab="jobs"]');
    await p.waitForTimeout(600);
  },
  async vaultjobs(p) {
    await boot(p, { ...MID, quests: ON_JOBS }, "");
    await p.keyboard.press("Tab");
    await p.waitForTimeout(700);
  },
  async talk(p) {
    const q = { ...ON_JOBS, active: ["radio_picnic"], tracked: "radio_picnic" };
    await boot(p, { ...MID, quests: q }, "");
    const st = await G(p, () => window.__g.home.stations());
    const s = st.find((k) => k.id === "sal");
    await G(p, ([x, z]) => window.__g.home.pos.set(x, 0, z), [s.x, s.z + 1.6]);
    await p.waitForTimeout(400);
    await p.keyboard.press("e");
    await p.waitForSelector(".panel.npc");
    await p.waitForTimeout(2500);
  },
  async slip(p) {
    await boot(p, { lookDone: true, money: 1240 }, "");
    await G(p, () => window.__ui.slip(false));
    await p.waitForTimeout(1200);
  },
  // UI v6 phase 3: the vault's stations, build mode, the Banana Express and the creator
  async vault(p) {
    await boot(p, FULL_VAULT, "");
  },
  async fence(p) {
    await station(p, "sell");
  },
  async bench(p) {
    await station(p, "bench");
  },
  async craft(p) {
    await station(p, "med");
  },
  async trophy(p) {
    await station(p, "trophies");
  },
  async supplies(p) {
    await boot(p, FULL_VAULT, "");
    await p.click("[data-supplies]");
    await p.waitForSelector("#ui > .panel");
    await p.waitForTimeout(500);
  },
  async express(p) {
    await station(p, "deploy");
  },
  async confirm(p) {
    await boot(p, FULL_VAULT, "");
    await G(p, () => window.__g.home.act("dest:beach"));
    await p.waitForSelector("#ui > .panel");
    await p.waitForTimeout(500);
  },
  async build(p) {
    await boot(p, FULL_VAULT, "");
    await G(p, () => window.__g.home.build.open());
    await p.waitForTimeout(900);
  },
  async face(p) {
    await creator(p, "face");
  },
  async suit(p) {
    await creator(p, "outfit");
  },
};
async function station(p, id) {
  await boot(p, FULL_VAULT, "");
  await G(p, (id) => window.__g.home.open(id), id);
  await p.waitForSelector("#ui > .panel");
  await p.waitForTimeout(500);
}
async function creator(p, tab) {
  await boot(p, FULL_VAULT, "");
  await G(p, () => window.__g.home.act("look"));
  await until(p, () => window.__G.scene === "creator");
  await p.click(`.creator [data-tab="${tab}"]`);
  await p.waitForTimeout(1500);
}
async function hoverCell(p, panel, name) {
  const el = p.locator(`${panel} [aria-label="${name}"]`).first();
  if (!(await el.count())) return;
  const bb = await el.boundingBox();
  await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await p.waitForTimeout(400);
}
/** the screen's root and what counts as its words */
const ROOTS = {
  pack: ".lv, .mb3",
  loot: ".lv, .mb3",
  jobs: ".mb3-page, .mb3, .lv",
  vaultjobs: "#ui > .panel, .mb3",
  talk: "#ui > .panel",
  slip: "#ui > .panel",
  vault: "#ui",
  fence: "#ui > .panel",
  bench: "#ui > .panel",
  craft: "#ui > .panel",
  trophy: "#ui > .panel",
  supplies: "#ui > .panel",
  express: "#ui > .panel",
  confirm: "#ui > .panel",
  build: "#ui",
  face: "#ui",
  suit: "#ui",
};
const WORDS = (sel) => {
  const seen = new Set(),
    out = [];
  for (const root of document.querySelectorAll(sel)) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const el = n.parentElement;
      if (!el || seen.has(n) || !n.textContent.trim()) continue;
      seen.add(n);
      const r = el.getBoundingClientRect(),
        cs = getComputedStyle(el);
      if (!r.width || cs.visibility === "hidden" || el.closest("[hidden],details:not([open]) > :not(summary)"))
        continue;
      let e = el,
        gone = false;
      while (e && e !== document.body) {
        const c = getComputedStyle(e);
        if (c.display === "none" || Number(c.opacity) < 0.05) {
          gone = true;
          break;
        }
        e = e.parentElement;
      }
      if (!gone) out.push(n.textContent.trim());
    }
  }
  const words = out
    .join(" ")
    .split(/\s+/)
    .filter((t) => /[A-Za-z]/.test(t));
  return { n: words.length, text: out.join(" | ") };
};

/** the screen's parts that must be on screen and must not overlap each other */
const PARTS = {
  pack: [".lv-me", ".lv-tagwrap .lv-card", ".lv-hot", ".mb3-row", ".lv-money"],
  loot: [".lv-me", ".lv-them .lv-box", ".lv-title", ".lv-tagwrap .lv-card", ".lv-hot", ".mb3-row"],
  jobs: [".jlog6 .jl", ".jlog6 .jd", ".mb3-row"],
  vaultjobs: [".jlog6 .jl", ".jlog6 .jd", ".mb3-row"],
  talk: [".talk-sub", ".talk-side", ".home-chips"],
  slip: [".slip6"],
  vault: [".home-top .place", ".home-chips", ".mkt3", ".home-supplies", ".q3-track.home", ".home-hint"],
  fence: [".talk-sub", ".talk-side", ".home-chips"],
  bench: [".st6"],
  craft: [".st6"],
  trophy: [".st6"],
  supplies: [".st6"],
  express: [".st6"],
  confirm: [".st6"],
  build: [".bld3-cat", ".bld3-hud", ".bld3-keys", ".home-chips"],
  face: [".creator .cats", ".creator .cbody", ".creator .go", ".creator .c-stage"],
  suit: [".creator .cats", ".creator .cbody", ".creator .go", ".creator .c-stage"],
};
const LAYOUT = (sels) => {
  const rs = sels.map((s) => [s, document.querySelector(s)?.getBoundingClientRect()]).filter(([, r]) => r && r.width);
  const missing = sels.filter((s) => !rs.some(([k]) => k === s));
  const off = rs
    .filter(([, r]) => r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5)
    .map(([k]) => k);
  const hits = [];
  for (let i = 0; i < rs.length; i++)
    for (let j = i + 1; j < rs.length; j++) {
      const [a, ra] = rs[i],
        [c, rc] = rs[j];
      if (ra.left < rc.right - 1 && rc.left < ra.right - 1 && ra.top < rc.bottom - 1 && rc.top < ra.bottom - 1)
        hits.push(`${a}/${c}`);
    }
  return { missing, off, hits };
};
/** every item's short label in a real cell band and a real quick-slot band: the ones that would overflow */
const BANDS = () => {
  const u = window.__ui,
    host = document.querySelector(".lv .ui-ref"),
    out = [];
  const box = document.createElement("div");
  box.style.cssText = "position:absolute;left:0;top:0;visibility:hidden";
  box.innerHTML = `<div class="c6"><span class="band"></span></div><div class="h3 v6"><div class="h3-q"><span class="band"></span></div></div>`;
  host.appendChild(box);
  const [cell, quick] = box.querySelectorAll(".band");
  for (const id of Object.keys(u.ITEMS)) {
    const t = u.shortName(id);
    // only heals and food bind to the quick slots (ui/hudbar.ts bindQuick)
    for (const [name, el] of id in u.HEALS
      ? [
          ["cell", cell],
          ["quick", quick],
        ]
      : [["cell", cell]]) {
      el.textContent = t;
      if (el.scrollWidth > el.clientWidth + 0.5) out.push(`${name}:${t}`);
    }
  }
  box.remove();
  return out;
};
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
  for (const el of document.querySelectorAll(
    ".lv *, .mb3 *, .mb3-page *, #ui > .panel *, .home6 *, .bld3 *, .creator *",
  )) {
    if (el.closest("svg,[aria-hidden=true],[hidden],.padonly,.q3-paper,.paper,.ui-ref.h3,.q3-dia")) continue;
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
    const scroller = el.closest(".jscroll, .talk-side, .lv-grid, .rows, .slip6, .st6-body, .bld3-cat");
    if (scroller) {
      const sr = scroller.getBoundingClientRect();
      if (r.top > sr.bottom || r.bottom < sr.top) continue;
    }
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
    // the cell squares and the scrim paint behind via pseudo-elements and siblings: count them as layers
    const cellSq = el.closest(".c6") ? parse(getComputedStyle(el.closest(".c6"), "::before").backgroundColor) : null;
    const opaque = layers.length && layers[layers.length - 1][3] >= 0.999;
    let base = opaque ? layers.pop().slice(0, 3) : p90(r);
    const scrim = el.closest(".lv, .mb3-page, .panel")?.querySelector(":scope > .scrim");
    // a vault HUD part behind an open plate is faded out (opacity 0 on a parent is caught above)
    if (scrim && !opaque) base = over(parse(getComputedStyle(scrim).backgroundColor), base);
    if (cellSq && cellSq[3] > 0 && !opaque) base = over(cellSq, base);
    for (let i = layers.length - 1; i >= 0; i--) base = over(layers[i], base);
    const fg = over(parse(getComputedStyle(el).color), base);
    out.push({
      text: [...el.childNodes]
        .filter((n) => n.nodeType === 3)
        .map((n) => n.textContent.trim())
        .join(" ")
        .slice(0, 32),
      cr: +ratio(fg, base).toFixed(2),
    });
  }
  return out;
};
/** the lead's phase-2 review: Sal's side panel was cut off mid-line with no cue. Either it all fits, or the cue shows
 *  at the top and goes once scrolled to the end */
const SIDE_CUE = async () => {
  const s = document.querySelector(".talk-side");
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const shown = () => s.classList.contains("cue") && Number(getComputedStyle(s, "::after").opacity) > 0.5;
  const fits = s.scrollHeight <= s.clientHeight + 1;
  const top = shown();
  s.scrollTop = s.scrollHeight;
  await frame();
  const end = shown();
  s.scrollTop = 0;
  await frame();
  return { fits, top, end, over: s.scrollHeight - s.clientHeight };
};
async function worldShot(p) {
  const card = await G(p, () => !!document.querySelector(".lv-tagwrap .lv-card"));
  await G(p, () => {
    const s = document.createElement("style");
    s.id = "bv-noui";
    s.textContent = "#ui,.lv,.mb3,.mb3-page,.floater,.dmgnum,.hitmark,.mm3,.tip3{visibility:hidden!important}";
    document.head.appendChild(s);
  });
  await p.waitForTimeout(80);
  const png = await p.screenshot({ type: "png" });
  await G(p, () => document.getElementById("bv-noui")?.remove());
  await p.waitForTimeout(80);
  // hiding the UI under the cursor drops a hovered item's card until the browser hit-tests again: wait for it, or the
  // layout check that follows misses the card (seen at 1080 loot under load)
  if (card) await until(p, () => !!document.querySelector(".lv-tagwrap .lv-card"), null, 3000);
  return "data:image/png;base64," + png.toString("base64");
}

for (const [w, h, tag] of SIZES) {
  for (const [name, setup] of Object.entries(SCENES)) {
    if (ONLY && !ONLY.includes(name)) continue;
    const p = await b.newPage({ viewport: { width: w, height: h } });
    const errs = [];
    p.errs = errs;
    p.on("pageerror", (e) => errs.push(String(e)));
    p.on("console", (m) => {
      if (m.type() === "error") errs.push(m.text());
    });
    try {
      await setup(p);
      if (tag === "1080") {
        const wc = await G(p, WORDS, ROOTS[name]);
        console.log(`WORDS ${name}: ${wc.n}`);
        if (process.argv.includes("--text")) console.log("      " + wc.text);
        const res = await G(p, AUDIT, await worldShot(p));
        const bad = res.filter((r) => r.cr < MIN),
          min = Math.min(...res.map((r) => r.cr));
        log(
          res.length > 3 && !bad.length,
          `contrast ${name}: ${res.length} labels, lowest ${min.toFixed(1)}:1`,
          bad
            .slice(0, 6)
            .map((r) => `"${r.text}" ${r.cr}`)
            .join(", "),
        );
        if (name === "pack") {
          const over = await G(p, BANDS);
          log(!over.length, "every item's short label fits a cell band and a quick-slot band", over.join(", "));
        }
      }
      const lay = await G(p, LAYOUT, PARTS[name] ?? []);
      log(
        !lay.missing.length && !lay.off.length && !lay.hits.length,
        `${tag} ${name}: on screen, nothing overlapping`,
        JSON.stringify(lay),
      );
      if (SHOTS) await p.screenshot({ path: `${SHOTS}/${tag}-${name}.jpg`, type: "jpeg", quality: 86 });
      if (name === "talk") {
        const cue = await G(p, SIDE_CUE);
        log(
          cue.fits || (cue.top && !cue.end),
          `${tag} talk: Sal's panel fits, or shows it scrolls until its end`,
          JSON.stringify(cue),
        );
      }
      log(!errs.length, `${tag} ${name}: no console errors`, errs.join(" | "));
    } catch (e) {
      log(false, `${tag} ${name}: scene ran`, String(e).split("\n")[0]);
      if (SHOTS) await p.screenshot({ path: `${SHOTS}/${tag}-${name}-fail.jpg`, type: "jpeg", quality: 70 });
    }
    await p.close();
  }
}
await b.close();
console.log(`\n${failed ? `${failed} failed` : "all passed"} (${passed} passed)`);
process.exit(failed ? 1 : 0);
