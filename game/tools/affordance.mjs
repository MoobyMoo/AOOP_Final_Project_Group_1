/* eslint-disable max-lines -- standalone Playwright audit script: one scene table plus the census */
// The affordance audit (research/ux/AFFORDANCE_AUDIT.md; Moo, 2026-11-28: "what to click where to click what is
// clickable"). It opens every screen the way the other suites do, captures it, and takes a census of every control:
// where it is, how big, its cursor, whether anything listens for a click on it, and what changes on hover, press and
// keyboard focus (forced through the DevTools protocol, so nothing is really clicked). It also lists things that look
// like controls but have no listener, and what each screen does on a click outside it and on Esc.
// This tool records; it asserts nothing yet (phase 2 turns the standard's rules into checks in tools/uitest.mjs).
//   DIST=<build> BASE=http://bv.localhost node --import ./tools/routed.mjs tools/affordance.mjs \
//     --out DIR [--size 1280x720] [--only TEXT] [--no-census]
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync } from "node:fs";
import { FULL_VAULT, openOnSave } from "./vaultfixture.mjs";
import { hintCapsules, judge, primaries } from "./affordrules.mjs";

const BASE = process.env.BASE ?? "http://bv.localhost";
const argAt = (flag) => (process.argv.includes(flag) ? process.argv[process.argv.indexOf(flag) + 1] : null);
const OUT = argAt("--out") ?? "/tmp/bv-affordance";
const [W, H] = (argAt("--size") ?? "1280x720").split("x").map(Number);
const ONLY = argAt("--only");
const CENSUS = !process.argv.includes("--no-census");
const ASSERT = process.argv.includes("--assert");
const SHOTS = `${OUT}/${W}x${H}`;
mkdirSync(SHOTS, { recursive: true });

const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const errs = [];
const missing = new Set();
const rows = [];
const looks = [];
const hints = {};
const prims = {};
const screens = [];
const failures = [];
const wait = (p, ms) => p.waitForTimeout(ms);
const G = (p, fn, arg) => p.evaluate(fn, arg);
const until = async (p, fn, arg, ms = 8000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (await G(p, fn, arg)) return true;
    await wait(p, 80);
  }
  return false;
};
function track(p) {
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("response", (r) => {
    if (r.status() === 404 && !r.url().endsWith("/blank")) missing.add(new URL(r.url()).pathname);
  });
  return p;
}

// ------------------------------------------------------------------------------------------------ the census
/** every candidate control on screen, tagged data-aff="n", and every thing that only looks like one (data-afl) */
const collect = () => {
  const CONTROL =
    "button, a[href], input, select, textarea, summary, label, [role=button], [role=tab], [tabindex], [draggable=true]," +
    "[data-a], [data-act], [data-tab], [data-ctab], [data-pause], [data-go], [data-b], [data-pin], [data-src]," +
    "[data-drop], [data-econ], [data-k], [data-preset], [data-rebind], [data-pages]";
  const LAYERS = [
    [".pause6", "pause"],
    [".ov3", "overlay"],
    [".lv", "loot"],
    [".mv3", "map"],
    [".mb3-page", "page"],
    [".mb3", "tabs"],
    [".back-chip", "back-chip"],
    [".creator", "creator"],
    [".bld3", "build"],
    ["#ui > .panel", "panel"],
    [".home6", "vault-hud"],
  ];
  document.querySelectorAll("[data-aff],[data-afl]").forEach((e) => {
    e.removeAttribute("data-aff");
    e.removeAttribute("data-afl");
  });
  const vw = innerWidth,
    vh = innerHeight;
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.right < 0 || r.bottom < 0 || r.left > vw || r.top > vh) return null;
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true }))
      return null;
    return r;
  };
  const box = (r) => ({ x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) });
  const layerOf = (el) => LAYERS.find(([sel]) => el.closest(sel))?.[1] ?? "hud";
  const text = (el) =>
    (el.getAttribute("aria-label") || el.getAttribute("title") || el.innerText || el.value || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 48);
  const sel = (el) => {
    const cls =
      typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\s+/).join(".") : "";
    const data = ["data-a", "data-act", "data-tab", "data-src", "data-drop", "data-k", "data-go", "data-b"]
      .filter((a) => el.hasAttribute(a))
      .map((a) => `[${a}=${el.getAttribute(a)}]`)
      .join("");
    return `${el.tagName.toLowerCase()}${cls}${data}`.slice(0, 90);
  };
  /** the part of el the pointer can actually reach: is its centre on top? */
  const reach = (el, r) => {
    const cx = Math.min(vw - 1, Math.max(0, r.left + r.width / 2));
    const cy = Math.min(vh - 1, Math.max(0, r.top + r.height / 2));
    const top = document.elementFromPoint(cx, cy);
    return !!top && (top === el || el.contains(top) || top.contains(el));
  };
  const caps = (el) =>
    [...el.querySelectorAll("kbd")].filter((k) => shown(k)).map((k) => text(k) || k.textContent.trim());
  const seen = new Set();
  const out = [];
  const add = (el, why) => {
    if (seen.has(el)) return;
    const r = shown(el);
    if (!r) return;
    seen.add(el);
    const cs = getComputedStyle(el);
    if (cs.pointerEvents === "none" && why !== "semantic") return;
    const n = out.length;
    el.setAttribute("data-aff", String(n));
    const lab = el.closest("label");
    out.push({
      n,
      why,
      layer: layerOf(el),
      sel: sel(el),
      text: text(el),
      tag: el.tagName.toLowerCase(),
      native: /^(BUTTON|A|INPUT|SELECT|TEXTAREA|SUMMARY|LABEL)$/.test(el.tagName),
      ...box(r),
      cursor: cs.cursor,
      disabled: !!el.disabled || el.getAttribute("aria-disabled") === "true",
      pressed: el.getAttribute("aria-pressed") ?? el.getAttribute("aria-selected") ?? "",
      focusable: el.tabIndex >= 0,
      pointerEvents: cs.pointerEvents,
      reachable: reach(el, r),
      keys: caps(el).concat(lab && lab !== el ? caps(lab) : []),
      focused: document.activeElement === el,
      // really under the pointer now: forcing :hover on it shows no change, so the hover rule skips it
      underPointer: el.matches(":hover"),
    });
  };
  for (const el of document.querySelectorAll(CONTROL)) add(el, "semantic");
  // anything else the cursor turns into a hand or a grabber over (the topmost such element only)
  for (const el of document.querySelectorAll("body *")) {
    if (seen.has(el)) continue;
    const c = getComputedStyle(el).cursor;
    if (!/pointer|grab|move/.test(c)) continue;
    if (el.parentElement && getComputedStyle(el.parentElement).cursor === c) continue;
    add(el, "cursor");
  }
  // lookalikes: a keycap, chip, pill, tab, card or slot nothing above claimed
  const LOOK = /(^|[\s_-])(kc|pc|cap|key|chip|pill|btn|tab|badge|tag|slot|card|cell|sw|opt|row)([\s_-]|\d|$)/;
  const like = [];
  for (const el of document.querySelectorAll("body *")) {
    if (seen.has(el) || el.closest("[data-aff]")) continue;
    const cls = typeof el.className === "string" ? el.className : "";
    if (el.tagName !== "KBD" && !LOOK.test(cls)) continue;
    const r = shown(el);
    if (!r) continue;
    const cs = getComputedStyle(el);
    const boxed =
      cs.backgroundColor !== "rgba(0, 0, 0, 0)" || parseFloat(cs.borderTopWidth) > 0 || cs.boxShadow !== "none";
    if (!boxed) continue;
    if (like.some((q) => q.el.contains(el))) continue;
    const n = like.length;
    el.setAttribute("data-afl", String(n));
    like.push({
      el,
      n,
      layer: layerOf(el),
      sel: sel(el),
      text: text(el),
      ...box(r),
      cursor: cs.cursor,
      pointerEvents: cs.pointerEvents,
    });
  }
  return {
    controls: out,
    lookalikes: like.map(({ el: _el, ...q }) => q),
    focus: document.activeElement ? sel(document.activeElement) : "",
  };
};
/** the look of every tagged control right now */
const looksNow = () => {
  const PROPS = [
    "backgroundColor",
    "backgroundImage",
    "color",
    "borderTopColor",
    "borderTopWidth",
    "borderRadius",
    "boxShadow",
    "outlineStyle",
    "outlineColor",
    "outlineWidth",
    "transform",
    "filter",
    "opacity",
    "textDecorationLine",
    "fontSize",
    "fontWeight",
    "fontFamily",
    "paddingLeft",
    "translate",
    "scale",
  ];
  const PSEUDO = ["boxShadow", "borderTopColor", "outlineStyle", "outlineColor", "backgroundColor", "opacity"];
  const out = {};
  for (const el of document.querySelectorAll("[data-aff]")) {
    const cs = getComputedStyle(el);
    const o = {};
    for (const k of PROPS) o[k] = cs[k];
    for (const ps of ["::before", "::after"]) {
      const pc = getComputedStyle(el, ps);
      if (pc.content === "none") continue;
      for (const k of PSEUDO) o[`${ps}.${k}`] = pc[k];
    }
    out[el.getAttribute("data-aff")] = o;
  }
  return out;
};
const diff = (a, z) =>
  Object.keys(a)
    .filter((k) => a[k] !== z[k])
    .map((k) => k);

/** census of the page as it stands: controls with their states and click listeners, plus the lookalikes */
async function census(p, scene) {
  const cdp = await p.context().newCDPSession(p);
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  const off = await p.addStyleTag({ content: "*,*::before,*::after{transition:none!important}" });
  hints[scene] = await G(p, hintCapsules);
  prims[scene] = await G(p, primaries);
  const found = await G(p, collect);
  const { root } = await cdp.send("DOM.getDocument", { depth: 0 });
  const ids = new Map();
  for (const c of found.controls) {
    const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: `[data-aff="${c.n}"]` });
    if (nodeId) ids.set(c.n, nodeId);
  }
  const base = await G(p, looksNow);
  const forced = {};
  for (const state of ["hover", "active", "focus-visible"]) {
    const classes =
      state === "active" ? ["hover", "active"] : state === "focus-visible" ? ["focus", "focus-visible"] : [state];
    for (const nodeId of ids.values()) await cdp.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: classes });
    forced[state] = await G(p, looksNow);
    for (const nodeId of ids.values()) await cdp.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: [] });
  }
  /** who listens for a click on this element: itself, the nearest ancestor below <body>, or only the page */
  const CLICKS = new Set([
    "click",
    "mousedown",
    "pointerdown",
    "dblclick",
    "mouseup",
    "pointerup",
    "contextmenu",
    "change",
  ]);
  const listenersOf = async (expr) => {
    const { result } = await cdp.send("Runtime.evaluate", { expression: expr });
    if (!result.objectId) return null;
    const { listeners } = await cdp.send("DOMDebugger.getEventListeners", { objectId: result.objectId, depth: 0 });
    return [...new Set(listeners.map((l) => l.type).filter((t) => CLICKS.has(t)))];
  };
  const listen = async (attr, n) => {
    for (let up = 0; up < 12; up++) {
      const types = await listenersOf(
        `(()=>{let e=document.querySelector('[${attr}="${n}"]');for(let i=0;i<${up}&&e;i++)e=e.parentElement;` +
          `return e&&e!==document.body&&e!==document.documentElement?e:null})()`,
      );
      if (types === null) break;
      if (types.length) return `${up ? "ancestor" + up : "self"}:${types.join("+")}`;
    }
    return "page-only";
  };
  for (const c of found.controls) {
    const b0 = base[c.n];
    if (!b0 || !forced.hover[c.n] || !forced.active[c.n] || !forced["focus-visible"][c.n]) continue; // redrawn mid-census
    rows.push({
      scene,
      ...c,
      keys: c.keys.join(" "),
      listens: await listen("data-aff", c.n),
      bg: b0.backgroundImage !== "none" ? "image" : b0.backgroundColor,
      fg: b0.color,
      border: parseFloat(b0.borderTopWidth) > 0 ? `${b0.borderTopWidth} ${b0.borderTopColor}` : "none",
      radius: b0.borderRadius,
      font: `${b0.fontWeight} ${b0.fontSize}`,
      hover: diff(b0, forced.hover[c.n]).join(" "),
      active: diff(forced.hover[c.n], forced.active[c.n]).join(" "),
      focus: diff(b0, forced["focus-visible"][c.n]).join(" "),
    });
  }
  for (const l of found.lookalikes) looks.push({ scene, ...l, listens: await listen("data-afl", l.n) });
  await G(p, () =>
    document.querySelectorAll("[data-aff],[data-afl]").forEach((e) => {
      e.removeAttribute("data-aff");
      e.removeAttribute("data-afl");
    }),
  );
  await off.evaluate((e) => e.remove());
  await cdp.detach();
  return found;
}

// ------------------------------------------------------------------------------------------------ the scenes
/** what is open, topmost first (tools/esctest.mjs onScreen, plus the creator and the build screen by their roots) */
const onScreen = (p) =>
  G(p, () => {
    const q = (s) => !!document.querySelector(s);
    const out = [];
    if (q(".pause6")) out.push("pause");
    if (q("#ui > .ov3")) out.push("overlay");
    if (q(".lv.v6")) out.push("loot");
    if (q(".mv3")) out.push("map");
    if (q(".mb3-page")) out.push("page");
    if (q("#ui > .panel")) out.push("panel");
    const bm = window.__g?.home?.build?.state?.();
    if (window.__G?.scene === "bunker" && bm && bm.mode !== "off") out.push(`build:${bm.mode}`);
    if (window.__G?.scene === "creator") out.push("creator");
    return out;
  });
/** capture and census one screen, then try a click outside it and Esc (unless the scene says to leave it alone) */
/** what a key press could change: what is open, the money, the jobs taken, the dialogue's page, the loot selection */
const stateNow = (p) =>
  G(p, () => {
    const line = document.querySelector(".npc3-lines");
    const q = window.__G?.save?.quests;
    return JSON.stringify({
      panels: document.querySelectorAll("#ui > .panel, .lv, .mv3, .mb3-page, .pause6").length,
      money: window.__G?.save?.money,
      jobs: q?.active?.length,
      line: line ? `${line.dataset.state ?? ""}|${line.innerText.length}` : "",
      sel: window.__ui?.lootDebug?.().sel ?? null,
      focus: document.activeElement?.tagName,
    });
  });
async function record(p, name, { leave = false, outside = [8, H - 8], enter = false } = {}) {
  await wait(p, 500);
  await p.screenshot({ path: `${SHOTS}/${name}.jpg`, type: "jpeg", quality: 74 });
  const open = await onScreen(p);
  const found = CENSUS ? await census(p, name) : { controls: [], focus: "" };
  const closeWords = /^(close|back|done|resume|cancel|leave|not now|skip|x|✕|×)/i;
  const closers = found.controls
    .filter((c) => c.reachable && (closeWords.test(c.text) || /back-chip|menu-chip/.test(c.sel)))
    .map((c) => `${c.text} @${c.x},${c.y} ${c.w}x${c.h}`);
  const s = {
    scene: name,
    size: `${W}x${H}`,
    open: open.join(","),
    focusOnOpen: found.focus,
    closers: closers.join(" | "),
  };
  if (enter) {
    // Enter on a screen nobody has touched yet (only on screens where it cannot spend or launch)
    await wait(p, 4000); // any dialogue line has finished typing
    const before = await stateNow(p);
    await p.keyboard.press("Enter");
    await wait(p, 600);
    const after = await stateNow(p);
    s.enter = before === after ? "nothing" : `${before} -> ${after}`;
  }
  if (!leave && open.length) {
    // the keyboard on a screen nobody has touched yet: where does the first arrow key put the focus?
    await p.keyboard.press("ArrowDown");
    await wait(p, 200);
    s.firstArrow = await G(p, () => {
      const el = document.activeElement;
      if (!el || el === document.body) return "nothing";
      return (el.getAttribute("aria-label") || el.innerText || el.tagName).replace(/\s+/g, " ").trim().slice(0, 40);
    });
    await p.mouse.click(outside[0], outside[1]);
    await wait(p, 350);
    const afterClick = await onScreen(p);
    s.outsideClick = afterClick.join() === open.join() ? "stays" : `-> ${afterClick.join() || "closed"}`;
    if (afterClick.length) {
      await p.keyboard.press("Escape");
      await wait(p, 400);
      const afterEsc = await onScreen(p);
      s.esc = afterEsc.join() === afterClick.join() ? "stays" : `-> ${afterEsc.join() || "closed"}`;
    }
  }
  screens.push(s);
  console.log(`shot ${name}  [${s.open}] focus=${s.focusOnOpen} click=${s.outsideClick ?? "-"} esc=${s.esc ?? "-"}`);
}
/** back to nothing open without relying on Esc doing the right thing */
async function clear(p) {
  for (let k = 0; k < 5 && (await onScreen(p)).filter((s) => s !== "creator").length; k++) {
    await p.keyboard.press("Escape");
    await wait(p, 350);
  }
  await p.mouse.move(W / 2, H / 2);
}
const want = (name) => !ONLY || ONLY.split(",").some((t) => name.includes(t));
async function scene(p, name, open, opts) {
  if (!want(name)) return;
  try {
    await clear(p);
    if ((await open(p)) === false) {
      failures.push(`${name}: not reachable on this build`);
      return;
    }
    await record(p, name, opts);
  } catch (e) {
    failures.push(`${name}: ${String(e.message ?? e).split("\n")[0]}`);
    console.log("scene failed:", failures.at(-1));
    await p.screenshot({ path: `${SHOTS}/FAIL-${name}.jpg`, type: "jpeg", quality: 60 }).catch(() => {});
  }
}
const station = (id) => async (p) => {
  if (!(await G(p, (i) => window.__g.home.stations().some((s) => s.id === i), id))) return false;
  await G(p, (i) => window.__g.home.open(i), id);
  await wait(p, 700);
  return (await onScreen(p)).length > 0;
};
const key =
  (k, ms = 500) =>
  async (p) => {
    await p.keyboard.press(k);
    await wait(p, ms);
  };
const clickIf = async (p, sel) => {
  const el = p.locator(sel).first();
  if (!(await el.count())) return false;
  await el.click();
  await wait(p, 450);
  return true;
};

// every facility in the catalog on the floor, so every station plate can be opened
const EXTRA = [
  ["bottler", 0, 4],
  ["coupon", 4, 4],
  ["scrappress", 8, 4],
  ["desk", -4, 4],
  ["plant", -8, 4],
];
const base = FULL_VAULT.base;
const ALL_BUILT = {
  ...FULL_VAULT,
  base: {
    ...base,
    next: base.items.length + EXTRA.length + 1,
    items: [...base.items, ...EXTRA.map(([def, x, z], i) => ({ uid: base.items.length + i + 1, def, x, z, r: 0 }))],
  },
};
async function vault(save, query = "dev&notutorial") {
  const { p } = await openOnSave(b, BASE, save, { w: W, h: H, query });
  track(p);
  await p.waitForFunction(() => window.__G?.scene === "bunker" && window.__g?.home, null, { timeout: 180000 });
  await until(p, () => !window.__g.home.arriving(), null, 20000);
  await wait(p, 1500);
  return p;
}

// ---- 1. a new player: the creator, the arrival, Barney
if (want("new-") || want("creator")) {
  const p = track(await b.newPage({ viewport: { width: W, height: H } }));
  await p.goto(`${BASE}/game.html?dev&fresh`);
  await p.waitForFunction(() => window.__G?.scene === "creator" && !!document.querySelector(".creator .cats"), null, {
    timeout: 180000,
  });
  await wait(p, 1200);
  await scene(p, "new-creator-first", async () => {}, { leave: true });
  const tabs = await G(p, () => [...document.querySelectorAll(".creator [data-tab]")].map((e) => e.dataset.tab));
  for (const t of tabs.slice(1)) {
    await scene(p, `new-creator-tab-${t}`, async () => void (await clickIf(p, `.creator [data-tab="${t}"]`)), {
      leave: true,
    });
  }
  await p.click("[data-go]");
  await wait(p, 1800);
  await scene(p, "new-arrival-cutscene", async () => {}, { leave: true });
  await p.keyboard.press("Escape");
  await until(p, () => window.__G.scene === "bunker", null, 20000);
  await until(p, () => !!document.querySelector("#ui > .panel"), null, 20000);
  await scene(p, "new-barney-dialogue", async () => {}, { leave: true });
  await G(p, () => document.querySelector("#ui > .panel .npc3-lines[data-pages]")?.click());
  await wait(p, 200);
  await G(p, () => document.querySelector("#ui > .panel .npc3-lines[data-pages]")?.click());
  await scene(p, "new-barney-dialogue-page2", async () => {});
  await scene(p, "new-vault-tutorial-hud", async () => {});
  await p.close();
}

// ---- 2. the vault with everything built
if (!ONLY || /vault|station|build|pause|slip|jobs|express/.test(ONLY)) {
  let p = await vault(ALL_BUILT);
  await scene(p, "vault-hud", async () => {});
  const ids = await G(p, () => [...new Set(window.__g.home.stations().map((s) => s.id))]);
  console.log("stations:", ids.join(" "));
  for (const id of ids) {
    if (id === "mirror") continue;
    const safe = ["barney", "sell", "sal", "radio", "stash", "generator", "trophies", "market"].includes(id);
    await scene(p, `station-${id}`, station(id), { enter: safe });
  }
  await scene(p, "station-sal-job-offer", async () => {
    await station("sal")(p);
    return (await clickIf(p, "details.q3-more > summary")) || true;
  });
  await scene(p, "express-confirm", async () => {
    await station("deploy")(p);
    return clickIf(p, '[data-a^="dest:"]:not([disabled])');
  });
  await scene(p, "express-crew-join", async () => {
    await station("deploy")(p);
    return clickIf(p, '[data-a="coop:joinform"]');
  });
  await scene(
    p,
    "station-barney-settled",
    async () => {
      await station("barney")(p);
      await wait(p, 6000); // the lines have finished typing: is the panel's main button still under the fade?
    },
    { leave: true },
  );
  await scene(
    p,
    "station-sell-scrolled",
    async () => {
      await station("sell")(p);
      await p.mouse.move(W * 0.82, H * 0.35);
      await p.mouse.wheel(0, 600);
      await wait(p, 500);
    },
    { leave: true },
  );
  await scene(
    p,
    "station-sal-scrolled",
    async () => {
      await station("sal")(p);
      await p.mouse.move(W * 0.82, H * 0.35);
      await p.mouse.wheel(0, 900);
      await wait(p, 500);
    },
    { leave: true },
  );
  await scene(p, "supplies", async () => {
    await clickIf(p, "[data-supplies]");
    return (await onScreen(p)).length > 0;
  });
  await scene(p, "vault-pack", key("Tab", 800), { enter: true });
  await scene(p, "jobs-log", key("j"), { enter: true });
  await scene(p, "jobs-notes", async () => {
    await key("j")(p);
    return clickIf(p, '.mb3 [data-tab="notes"]');
  });
  await scene(p, "build-browse", key("b", 900));
  await scene(p, "build-all-blueprints", async () => {
    await key("b", 900)(p);
    return clickIf(p, ".bld3 summary");
  });
  await scene(
    p,
    "build-placing",
    async () => {
      await key("b", 900)(p);
      await G(p, () => window.__g.home.build.choose("plant"));
      await p.mouse.move(W / 2, H / 2);
      await wait(p, 300);
    },
    { leave: true },
  );
  await scene(p, "build-selected", async () => {
    await key("b", 900)(p);
    const c = await G(p, () => {
      const it = window.__G.save.base.items.find((q) => q.def === "bench");
      return window.__g.home.build.cellToScreen(it.x, it.z);
    });
    await p.mouse.click(c.x, c.y);
    await wait(p, 400);
  });
  await scene(p, "pause-vault", key("Escape"), { leave: true });
  const ptabs = await G(p, () => [...document.querySelectorAll(".pause6 [data-tab]")].map((e) => e.dataset.tab));
  console.log("pause tabs:", ptabs.join(" "));
  for (const t of ptabs) {
    await scene(
      p,
      `pause-tab-${t}`,
      async () => {
        if (!(await onScreen(p)).includes("pause")) await key("Escape")(p);
        return clickIf(p, `.pause6 [data-tab="${t}"]`);
      },
      { leave: true },
    );
  }
  await scene(
    p,
    "pause-controls-rebinding",
    async () => {
      if (!(await onScreen(p)).includes("pause")) await key("Escape")(p);
      await clickIf(p, '.pause6 [data-tab="controls"]');
      return clickIf(p, ".pause6 [data-rebind]");
    },
    { leave: true },
  );
  await clear(p);
  await scene(
    p,
    "slip-extracted",
    async () => {
      await G(p, () => window.__ui.slip());
      await wait(p, 900);
    },
    { enter: true },
  );
  await p.close();
  p = await vault(ALL_BUILT);
  await scene(
    p,
    "slip-bonked",
    async () => {
      await G(p, () => window.__ui.slip(true));
      await wait(p, 900);
    },
    { enter: true },
  );
  await p.close();
  p = await vault(ALL_BUILT);
  await scene(
    p,
    "mirror-creator",
    async () => {
      await G(p, () => window.__g.home.open("mirror"));
      return until(p, () => window.__G.scene === "creator" && !!document.querySelector(".creator .cats"), null, 10000);
    },
    { leave: true },
  );
  await p.close();
}

// ---- 3. a raid
if (!ONLY || /raid|loot|map|pack|bonk/.test(ONLY)) {
  const p = track(await b.newPage({ viewport: { width: W, height: H } }));
  await p.goto(`${BASE}/game.html?fresh&raid&dev&notutorial&peace&nofauna`);
  await p.waitForFunction(() => window.__ui && window.__G?.scene === "raid", null, { timeout: 180000 });
  await wait(p, 2500);
  await G(p, () => {
    for (const id of ["bandage", "brass_compass", "leaf_vest", "banana", "ammo45", "att_sight_2x"])
      window.__ui.give(id);
    window.__ui.hud.pack();
  });
  await scene(p, "raid-hud", async () => {});
  await scene(p, "raid-pack", key("Tab", 700), { enter: true });
  await scene(
    p,
    "raid-pack-item-selected",
    async () => {
      await key("Tab", 700)(p);
      return clickIf(p, '.lv [data-src^="pack"]');
    },
    { leave: true },
  );
  await scene(
    p,
    "raid-pack-hover-tooltip",
    async () => {
      await key("Tab", 700)(p);
      await p.locator('.lv [data-src^="pack"]').first().hover();
      await wait(p, 700);
    },
    { leave: true },
  );
  await scene(
    p,
    "raid-pack-right-click",
    async () => {
      await key("Tab", 700)(p);
      await p.locator('.lv [data-src^="pack"]').first().click({ button: "right" });
      await wait(p, 500);
    },
    { leave: true },
  );
  await scene(
    p,
    "raid-loot-searching",
    async () => {
      await G(p, () => window.__ui.crate("weapon", ["golden_banana"]));
      await wait(p, 500);
    },
    { leave: true },
  );
  await scene(
    p,
    "raid-loot-crate",
    async () => {
      if (!(await onScreen(p)).includes("loot")) await G(p, () => window.__ui.crate("medical", ["bandage"]));
      await until(p, () => !window.__ui.lootDebug().them.includes("?"), null, 20000);
    },
    { enter: true },
  );
  await scene(p, "raid-loot-body", async () => {
    await G(p, () => window.__ui.body());
    await until(p, () => !window.__ui.lootDebug().them.includes("?"), null, 20000);
  });
  await scene(p, "raid-map", key("m", 900), { enter: true });
  await scene(p, "raid-jobs-page", async () => {
    await key("Tab", 700)(p);
    return clickIf(p, '.mb3 [data-tab="jobs"]');
  });
  await scene(p, "raid-notes-page", async () => {
    await key("Tab", 700)(p);
    return clickIf(p, '.mb3 [data-tab="notes"]');
  });
  await scene(
    p,
    "raid-keeper-dialogue",
    async () => {
      if (!(await G(p, () => typeof window.__ui.keeper === "function" && window.__ui.keeper()))) return false;
      await wait(p, 600);
    },
    { enter: true },
  );
  await scene(
    p,
    "raid-timed-action",
    async () => {
      await G(p, () => {
        window.__G.hp = 30;
        window.__ui.hud.health();
      });
      await p.keyboard.press("3");
      await wait(p, 350);
    },
    { leave: true },
  );
  await wait(p, 3000);
  await scene(p, "pause-raid", key("Escape"), { leave: true });
  await scene(
    p,
    "pause-raid-quit-armed",
    async () => {
      if (!(await onScreen(p)).includes("pause")) await key("Escape")(p);
      return clickIf(p, '.pause6 [data-a="quit"]');
    },
    { leave: true },
  );
  await clear(p);
  await scene(
    p,
    "raid-bonk",
    async () => {
      await G(p, () => {
        window.__G.hp = 0;
        window.__G.alive = false;
        window.__ui.hud.bonkOut();
      });
      await wait(p, 900);
    },
    { leave: true },
  );
  await until(p, () => window.__G.scene === "bunker" && !!document.querySelector("#ui > .panel"), null, 40000);
  await scene(p, "raid-bonk-receipt-home", async () => {}, { leave: true });
  await p.close();
}

// ------------------------------------------------------------------------------------------------ the output
const csv = (list) => {
  if (!list.length) return "";
  const cols = [...new Set(list.flatMap((r) => Object.keys(r)))];
  const cell = (v) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  return [cols.join(","), ...list.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\n") + "\n";
};
const tag = `${W}x${H}`;
if (CENSUS) {
  writeFileSync(`${OUT}/census-${tag}.csv`, csv(rows));
  writeFileSync(`${OUT}/lookalikes-${tag}.csv`, csv(looks));
}
writeFileSync(`${OUT}/screens-${tag}.csv`, csv(screens));
writeFileSync(
  `${OUT}/run-${tag}.json`,
  JSON.stringify(
    { base: BASE, dist: process.env.DIST, failures, errs: errs.slice(0, 20), missing: [...missing] },
    null,
    2,
  ),
);
console.log(`\n${rows.length} controls, ${looks.length} lookalikes, ${screens.length} screens`);
if (failures.length) console.log("not reached:\n  " + failures.join("\n  "));
if (errs.length) console.log("page errors:", errs.slice(0, 5));
if (missing.size) console.log("404s:", [...missing].slice(0, 10));
await b.close();
if (ASSERT) {
  // tools/affordrules.mjs: the standard's checkable rules over what this run saw
  const live = (v) => v === true || v === "true";
  const facts = rows.map((r) => ({ ...r, reachable: live(r.reachable), disabled: live(r.disabled) }));
  const findings = judge({ rows: facts, hints, prims, height: H });
  for (const f of findings) console.log(`FAIL  ${f}`);
  const unreached = failures.filter((f) => !f.startsWith("station-look"));
  for (const f of unreached) console.log(`FAIL  screen not reached: ${f}`);
  const bad = findings.length + unreached.length + errs.length;
  console.log(bad ? `\nFAILED: ${bad} failed` : `\nok: the standard holds on ${screens.length} screens`);
  process.exit(bad ? 1 : 0);
}
