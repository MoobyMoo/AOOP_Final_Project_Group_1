// Shared helpers for Playwright browser suites (tools/uitest.mjs, tools/questtest.mjs, tools/coop/).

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

/** start a fresh save with lookDone and intro finished, then navigate to url in the vault */
export async function enterFreshVault(p, base, url = `${base}/game.html?dev&notutorial`) {
  await p.goto(`${base}/game.html?dev&fresh`);
  await p.waitForFunction(() => window.__G?.save, null, { timeout: 120000 });
  await p.evaluate(() => {
    const s = window.__G.save;
    s.quests.intro = true;
    localStorage.setItem("bv_g1", JSON.stringify({ ...s, lookDone: true }));
  });
  await p.goto(url);
  await p.waitForFunction(() => window.__G?.scene === "bunker" && window.__g?.home, null, { timeout: 120000 });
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
