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
/** the end of a browser suite: page errors are a failure, then the summary line and the exit code */
export async function finishSuite(name, checks, errs, browser) {
  checks.log(errs.length === 0, "no page errors", errs.slice(0, 3).join(" | "));
  await browser.close();
  console.log(checks.failed ? `${name}: ${checks.failed} failed` : `${name}: all passed`);
  process.exit(checks.failed ? 1 : 0);
}
