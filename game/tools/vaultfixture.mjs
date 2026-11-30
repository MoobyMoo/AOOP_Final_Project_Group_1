// The vault the UI v6 phase 3 tools share (tools/screens6.mjs captures, tools/padtest.mjs pad-only checks): the vault
// at the demo's end (tools/progressionshots.mjs demoEnd, trimmed), every station built, Sal's first jobs done and a
// coconut in the stash for a Potted Palm. And one way to open the game on a save written before it boots.
const ITEMS = [
  ["fence", -13, -12],
  ["sal", 10, -12],
  ["radio", -9, -6],
  ["bench", -6, -6],
  ["med", -11, -7],
  ["shelf", -15, -6],
  ["stash", -15, -3],
  ["generator", 6, -6],
  ["press", 9, -6],
  ["trophy", 13, -8],
  ["market", 4, -7],
  ["mirror", -9, -9],
  ["ripen", 6, 0],
];
export const JOBS = {
  intro: true,
  tutorial: "skipped",
  done: ["barney_welcome", "sal_roadmap", "sal_office", "sal_supplies", "radio_static"],
  active: ["sal_payroll", "radio_picnic"],
  tracked: "sal_payroll",
  unlocks: ["dest:plantation", "flag:salMovedIn", "fac:radio"],
  notes: ["note_guard_log"],
  seen: ["line:sal-counts"],
  progress: {},
};
export const FULL_VAULT = {
  lookDone: true,
  money: 1240,
  salMovedIn: true,
  raids: 8,
  trophies: ["golden_banana"],
  stats: { extracts: 7, bonkOuts: 1, best: 380 },
  reserved: ["banana", "coconut", "brass_compass", "honey_pot"],
  base: {
    v: 2,
    next: ITEMS.length + 1,
    tokens: {},
    levels: { bench: 2, shelf: 2 },
    items: ITEMS.map(([def, x, z], i) => ({ uid: i + 1, def, x, z, r: 0 })),
  },
  quests: {
    ...JOBS,
    unlocks: [...JOBS.unlocks, "npc:fence", "npc:sal", "fac:market", "fac:trophy", "fac:press", "fac:ripen"],
    seen: [...JOBS.seen, "arrive:fence", "arrive:sal", "arrive:radio"],
  },
};
/** a new page on the game with `save` in localStorage before boot; errs collects the game page's errors (the /blank
 *  page that writes the save is a 404 by design). init runs before every page script (the pad shim) */
export async function openOnSave(
  browser,
  base,
  save,
  { w = 1280, h = 800, init = null, query = "dev", video = null } = {},
) {
  const viewport = { width: w, height: h };
  const p = await browser.newPage(video ? { viewport, recordVideo: { dir: video, size: viewport } } : { viewport });
  const errs = [];
  if (init) await p.addInitScript(init);
  await p.goto(`${base}/blank`);
  await p.evaluate((sv) => {
    localStorage.clear();
    localStorage.setItem("bv_g1", JSON.stringify(sv));
  }, save);
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("console", (m) => {
    if (m.type() === "error") errs.push(m.text());
  });
  await p.goto(`${base}/game.html?${query}`);
  return { p, errs };
}
/** the vault is up and nobody is moving in */
export const vaultReady = (p) =>
  p.waitForFunction(() => window.__G?.scene === "bunker" && window.__g?.home && !window.__g.home.arriving(), null, {
    timeout: 120000,
  });
/** a new 1280 x 720 page whose errors go into errs */
export async function errPage(browser, errs) {
  const p = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  p.on("pageerror", (e) => errs.push(String(e)));
  return p;
}
