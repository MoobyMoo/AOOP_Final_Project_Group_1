// Shared helpers for Playwright browser suites (tools/questtest.mjs, tools/coop/).

/** pass/fail check logger with a running failure count */
export function createChecks() {
  let failed = 0;
  const log = (ok, name, note = "") => {
    if (!ok) failed++;
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${note ? "  " + note : ""}`);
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
