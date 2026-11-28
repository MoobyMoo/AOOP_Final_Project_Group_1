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

/** the end of a browser suite: page errors are a failure, then the summary line and the exit code */
export async function finishSuite(name, checks, errs, browser) {
  checks.log(errs.length === 0, "no page errors", errs.slice(0, 3).join(" | "));
  await browser.close();
  console.log(checks.failed ? `${name}: ${checks.failed} failed` : `${name}: all passed`);
  process.exit(checks.failed ? 1 : 0);
}
