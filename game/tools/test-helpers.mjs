// Shared helpers for Playwright browser suites (tools/uitest.mjs, tools/questtest.mjs, tools/coop/) and the capture
// tools.
import { chromium } from "playwright-core";

const PASS_NOTE = Symbol("passNote");

/** mark an informational pass note so bare returned strings are unambiguously failures */
export function pass(note = "") {
  return { [PASS_NOTE]: true, note: String(note) };
}

/** run one async task callback: true, undefined or pass(note) pass; false, throws, strings and other values fail */
export async function runTask(f) {
  try {
    const result = await f();
    if (result === true || result === undefined) return { ok: true, note: "" };
    if (result && typeof result === "object" && result[PASS_NOTE] === true) {
      return { ok: true, note: result.note };
    }
    if (result === false) return { ok: false, note: "" };
    if (typeof result === "string") return { ok: false, note: result };
    return { ok: false, note: `unexpected return value: ${String(result)}` };
  } catch (error) {
    return { ok: false, note: String(error?.message ?? error).split("\n")[0] };
  }
}

/** pass/fail check logger with a running failure count; only strict true passes */
export function createChecks() {
  let failed = 0;
  const log = (ok, name, note = "") => {
    const passed = ok === true;
    let extra = note;
    if (!passed && ok) {
      const detail = typeof ok === "string" ? `string ${JSON.stringify(ok)}` : typeof ok;
      extra = `${extra ? extra + " " : ""}(non-boolean ok: ${detail})`;
    }
    if (!passed) failed++;
    console.log(`${passed ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
  };
  return {
    log,
    get failed() {
      return failed;
    },
  };
}

/** start a fresh save with lookDone and intro finished (and any other quest state in `quests`, e.g. the tutorial on),
 *  then navigate to url in the vault */
export async function enterFreshVault(p, base, url = `${base}/game.html?dev&notutorial`, quests = {}) {
  await p.goto(`${base}/game.html?dev&fresh`);
  await p.waitForFunction(() => window.__G?.save, null, { timeout: 120000 });
  await p.evaluate((quests) => {
    const s = window.__G.save;
    Object.assign(s.quests, { intro: true }, quests);
    localStorage.setItem("bv_g1", JSON.stringify({ ...s, lookDone: true }));
  }, quests);
  await p.goto(url);
  await p.waitForFunction(() => window.__G?.scene === "bunker" && window.__g?.home, null, { timeout: 120000 });
}

/** a quiet raid for captures: a fresh save dropped straight into the island with the enemies at peace (?peace), the
 *  dev handles on and a fixed seed (scale = the screen's device pixel ratio: 2 is a Retina Mac; peace: false keeps
 *  the bandits and the Foreman, who are not spawned under ?peace). Returns the browser, its context, the page and the
 *  page errors seen so far */
export async function openPeaceRaid({ base, width = 1600, height = 900, extra = "", scale = 1, peace = true }) {
  if (["5318", "5340"].includes(new URL(base).port)) throw new Error("ports 5318 and 5340 are not ours");
  const browser = await chromium.launch({
    executablePath: "/usr/bin/chromium",
    args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
  });
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().includes("404")) errors.push(m.text());
  });
  const quiet = peace ? "&peace=1" : "";
  await page.goto(`${base}/game.html?fresh=1&raid=1${quiet}&dev=1&seed=4242&notutorial=1${extra}`);
  await page.waitForFunction(() => window.__g?.world?.() && window.__g.level, null, { timeout: 180000 });
  await page.waitForTimeout(2500);
  return { browser, ctx, page, errors };
}
/** where a ground point (at the hero's chest height) is on the page, in CSS px */
export function screenOf(page, x, z) {
  return page.evaluate(
    ([x, z]) => {
      const g = window.__g.G;
      const v = g.pp
        .clone()
        .set(x, g.pp.y + 1, z)
        .project(g.stage.camera);
      return [(v.x * 0.5 + 0.5) * innerWidth, (0.5 - v.y * 0.5) * innerHeight];
    },
    [x, z],
  );
}
/** move the mouse onto a ground point and let the aim and the camera's lead settle */
export async function aimAt(page, x, z, settle = 900) {
  const { width, height } = page.viewportSize();
  for (let pass = 0; pass < 2; pass++) {
    const [sx, sy] = await screenOf(page, x, z);
    await page.mouse.move(Math.max(4, Math.min(width - 4, sx)), Math.max(4, Math.min(height - 4, sy)));
    await page.waitForTimeout(settle / 2);
  }
}
/** a W3C standard-mapping Xbox pad in place of navigator.getGamepads, for p.addInitScript (the suite moves its
 *  buttons through window.__pad) */
export const PAD_SHIM = () => {
  const button = () => ({ pressed: false, touched: false, value: 0 });
  window.__pad = {
    id: "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)",
    index: 0,
    connected: true,
    mapping: "standard",
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, button),
    timestamp: 0,
  };
  navigator.getGamepads = () => [window.__pad, null, null, null];
};
/** set one pad button (standard mapping index) to v (0-1) on a page with PAD_SHIM */
export const padButtonTo = (p, i, v) =>
  p.evaluate(
    ([i, v]) => {
      const q = window.__pad.buttons[i];
      q.value = v;
      q.pressed = v > 0.5;
      window.__pad.timestamp++;
    },
    [i, v],
  );
/** press and release one pad button */
export async function padTap(p, i, ms = 150) {
  await padButtonTo(p, i, 1);
  await p.waitForTimeout(ms);
  await padButtonTo(p, i, 0);
  await p.waitForTimeout(80);
}
/** a page in a fresh, peaceful raid (no enemies, no fauna, no tutorial, dev hooks on); page errors go to errs */
export async function quietRaid(b, base, errs, { w = 1280, h = 800, init = null } = {}) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  p.on("pageerror", (e) => errs.push(String(e)));
  if (init) await p.addInitScript(init);
  await p.goto(`${base}/game.html?fresh&raid&dev&notutorial&peace&nofauna`);
  await p.waitForFunction(() => window.__ui && window.__G?.scene === "raid", null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  return p;
}
/** the suite's last lines: no page errors, the tally, the browser closed, the exit code */
export async function finishSuite(checks, b, errs) {
  checks.log(!errs.length, "no page errors", errs.slice(0, 3).join(" | "));
  console.log(`\n${checks.failed ? "FAILED" : "ok"}: ${checks.failed} failed`);
  await b.close();
  process.exit(checks.failed ? 1 : 0);
}
/** poll fn in the page until it returns something truthy, or ms run out */
export async function pollPage(p, fn, arg, ms = 3000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (await p.evaluate(fn, arg)) return true;
    await p.waitForTimeout(40);
  }
  return false;
}
/** the built game's Chromium (GPU on, as every browser suite runs it) */
export const launchGame = (chromium) =>
  chromium.launch({
    executablePath: "/usr/bin/chromium",
    args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
  });
/** one named check that fails by throwing (or by returning false or a string: runTask), logged on checks */
export async function checkStep(checks, name, f) {
  const r = await runTask(f);
  checks.log(r.ok, name, r.note);
}
/** a suite's opening lines: the origin (BASE), the --shots folder, the browser, the checks, the page-error list and
 *  a step(name, f) bound to the checks */
export async function startSuite(chromium) {
  const argv = process.argv;
  const checks = createChecks();
  return {
    BASE: process.env.BASE ?? "http://bv.localhost",
    SHOTS: argv.includes("--shots") ? argv[argv.indexOf("--shots") + 1] : null,
    b: await launchGame(chromium),
    checks,
    errs: [],
    step: (name, f) => checkStep(checks, name, f),
  };
}
/** Esc until the panel matching sel is gone: one step back per press, so a card still talking takes its first Esc to
 *  jump to the end of its lines (research/ux/KEYBOARD_CONTRACT.md). Looks before each press: Esc with nothing open
 *  opens the pause menu */
export async function escUntilGone(p, sel = "#ui > .panel", max = 3) {
  for (let k = 0; k < max && (await p.locator(sel).count()); k++) {
    await p.keyboard.press("Escape");
    await p.waitForTimeout(300);
  }
}

/** the mouse and polling helpers a page suite drives the game with (tools/uitest.mjs, tools/invtest.mjs): evaluate in
 *  the page, a selector's centre, click, double-click, hover, drag (Ctrl held for a split) and poll until true */
export function pageTools(p, { wait = 6000 } = {}) {
  const G = (fn, arg) => p.evaluate(fn, arg);
  const center = async (sel) => {
    // wait for it to be shown first: a screen opened by a key appears on the game's next step
    await p
      .locator(sel)
      .first()
      .waitFor({ state: "visible", timeout: 3000 })
      .catch(() => {});
    const box = await p.locator(sel).first().boundingBox();
    if (!box) throw new Error("not on screen: " + sel);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const at = (how) => async (sel, o) => {
    const c = await center(sel);
    await p.mouse[how](c.x, c.y, o);
  };
  const hover = async (sel) => {
    const c = await center(sel);
    await p.mouse.move(c.x, c.y, { steps: 4 });
  };
  const drag = async (from, to, ctrl = false) => {
    const a = await center(from),
      z = await center(to);
    if (ctrl) await p.keyboard.down("Control");
    await p.mouse.move(a.x, a.y);
    await p.mouse.down();
    await p.mouse.move(a.x + 12, a.y + 8, { steps: 3 });
    await p.mouse.move(z.x, z.y, { steps: 12 });
    await p.mouse.up();
    if (ctrl) await p.keyboard.up("Control");
  };
  const until = async (fn, arg, ms = wait) => {
    const t = Date.now();
    while (Date.now() - t < ms) {
      if (await G(fn, arg)) return true;
      await p.waitForTimeout(50);
    }
    return false;
  };
  return { G, center, click: at("click"), dbl: at("dblclick"), hover, drag, until };
}

/** walk into an exit this raid opened (the hatch or a return tube; world/exit-pick.ts draws them per raid): stand
 *  off it, then step on, so the exit sees you arrive. tp moves the page's player (a co-op guest has its own) */
export async function stepIntoOpenExit(p, tp = (x, z) => p.evaluate(([a, b]) => window.__g.tp(a, b), [x, z])) {
  const ex = await p.evaluate(() => window.__g.exits().find((e) => e.open && /hatch|tube/.test(e.kind)));
  await tp(ex.x + 10, ex.z - 4);
  await p.waitForTimeout(400);
  await tp(ex.x, ex.z);
}
/** Read a conversation through to what waits behind its lines (the job on offer, or the giver's counter). A talk
 *  shows one thing at a time (story/dialogue.ts): the offer and the shop are not on screen until the lines are read.
 *  Enter or the pad's A turns each page and then the stage, as a player would (story/typewriter.ts) */
export async function readOn(p, advance = () => p.keyboard.press("Enter")) {
  const where = () =>
    p.evaluate(() => {
      const root = document.querySelector("#ui > .panel .talk6");
      if (!root) return "none";
      const lines = root.querySelector(".talk-sub .npc3-lines");
      const behind = root.dataset.offer === "1" || root.dataset.side === "1";
      if (root.dataset.talk === "end" || (lines?.dataset.state === "end" && !behind)) return "there";
      return "reading";
    });
  for (let k = 0; k < 20 && (await where()) === "reading"; k++) {
    await advance();
    await p.waitForTimeout(220);
  }
}
/** Get to a giver's counter (their shop, book or stash) as a player does: read the lines through, and put an offer
 *  off with "Not now" if one is up */
export async function toCounter(p) {
  await readOn(p);
  const later = p.locator("#ui > .panel [data-talk-later]").first();
  if (await later.isVisible()) {
    await later.click();
    await p.waitForTimeout(200);
  }
}
/** Click a button inside a conversation as a player gets to it: read the lines through (readOn), and if the button
 *  is on the giver's counter behind an offer, put the offer off first */
export async function talkClick(p, sel) {
  const btn = p.locator(sel).first();
  await btn.waitFor({ state: "attached", timeout: 8000 }); // the panel is up (its button may still be behind the lines)
  await readOn(p);
  if (!(await btn.isVisible())) await toCounter(p);
  await btn.click();
}

/** what is open, topmost first; runs in the page: p.evaluate(screensOpen, keeper). keeper = name the Keeper's raid
 *  talk "keeper" instead of a plain "panel" (esctest; affordance.mjs counts it as a panel) */
export function screensOpen(keeper) {
  const q = (s) => !!document.querySelector(s);
  const out = [];
  if (q(".pause6")) out.push("pause");
  if (q("#ui > .ov3")) out.push("overlay");
  if (q(".lv.v6")) out.push("loot");
  if (q(".mv3")) out.push("map");
  if (q(".mb3-page")) out.push("page");
  if (keeper && q(".panel.npc.raid")) out.push("keeper");
  else if (q("#ui > .panel")) out.push("panel");
  const bm = window.__g?.home?.build?.state?.();
  if (window.__G?.scene === "bunker" && bm && bm.mode !== "off") out.push(`build:${bm.mode}`);
  if (window.__G?.scene === "creator") out.push("creator");
  return out;
}
