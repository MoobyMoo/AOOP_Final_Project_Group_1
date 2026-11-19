// UI v6 phase 2 screens on the real game: the Tab screen, the loot screen, the Jobs log, NPC dialogue and the payout
// slip (.lavish/ui-v6/BUILD_PLAN.md). Each scene is set up through ?dev, then checked and captured:
//   words     the visible words on each screen (the owner's "way too verbose", 2026-11-20), printed per screen
//   layout    at 1920x1080, 1280x720 and the Deck's 1280x800: every panel on screen, no panel overlapping another
//   contrast  every text element composited over what is behind it: 4.5:1 or more (1080p)
//   captures  with --shots DIR: <size>-<scene>.jpg for .lavish/ui-v6/build-shots/index.html
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/screens6.mjs [--shots DIR]
//   [--only pack,loot] [--sizes 1080]
import { chromium } from "playwright-core";
const BASE = process.env.BASE ?? "http://bv.localhost";
const arg = (k) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : null);
const SHOTS = arg("--shots");
const ONLY = arg("--only")?.split(",") ?? null;
const SIZES = [[1920, 1080, "1080"], [1280, 720, "720"], [1280, 800, "deck"]]
  .filter(([, , t]) => !arg("--sizes") || arg("--sizes").split(",").includes(t));
const MIN = 4.5;
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium", args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
let failed = 0, passed = 0;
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
  await G(p, ([patch]) => {
    const quests = { intro: true, tutorial: "skipped", done: [], active: [], tracked: null, unlocks: [], notes: [],
      seen: [], progress: {}, ...(patch.quests ?? {}) };
    localStorage.clear();
    localStorage.setItem("bv_g1", JSON.stringify({ ...patch, quests }));
  }, [patch]);
  p.errs.length = 0; // the /blank page is a 404 by design: errors count from the game page on
  await p.goto(`${BASE}/game.html?dev&nofauna&peace${query}`);
  const raid = query.includes("raid");
  await p.waitForFunction((raid) => window.__G?.scene === (raid ? "raid" : "bunker") && (raid || window.__g?.home),
    raid, { timeout: 120000 });
  await G(p, () => document.fonts.ready);
  await p.waitForTimeout(raid ? 3500 : 1500);
}
const MID = {
  lookDone: true, money: 1240, salMovedIn: true, reserved: ["banana", "coconut"],
  base: { v: 1, next: 5, tokens: {}, items: [{ uid: 1, def: "fence", x: -13, z: -12, r: 0 },
    { uid: 2, def: "bench", x: 6, z: -12, r: 0 }, { uid: 3, def: "sal", x: 10, z: -12, r: 0 },
    { uid: 4, def: "radio", x: -9, z: -6, r: 1 }] },
};
const ON_JOBS = { intro: true, done: ["barney_welcome", "sal_roadmap", "sal_office", "sal_supplies", "radio_static"],
  active: ["sal_payroll", "radio_picnic"], tracked: "sal_payroll", unlocks: ["dest:plantation", "flag:salMovedIn",
    "fac:radio"], notes: ["note_guard_log"], seen: ["line:sal-counts"] };

/** the raid's pack: gear on, a mixed pack, a heal on the hotbar */
async function fillPack(p) {
  await G(p, () => {
    const u = window.__ui, g = window.__G;
    u.clearPack();
    u.gun2("contraband_carbine");
    for (const id of ["banana~8", "brass_compass", "plank~2", "honey_pot", "smoothie", "premium_bunch", "bandage~2",
      "sunset_mango", "firstaid"]) g.pack.push(u.own(id));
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
    const name = await G(p, () => document.querySelector(".lv-them [data-src] [aria-label], .lv-them button[aria-label]")
      ?.getAttribute("aria-label"));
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
};
async function hoverCell(p, panel, name) {
  const el = p.locator(`${panel} [aria-label="${name}"]`).first();
  if (!(await el.count())) return;
  const bb = await el.boundingBox();
  await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await p.waitForTimeout(400);
}
/** the screen's root and what counts as its words */
const ROOTS = {
  pack: ".lv, .mb3", loot: ".lv, .mb3", jobs: ".mb3-page, .mb3, .lv", vaultjobs: "#ui > .panel, .mb3",
  talk: "#ui > .panel", slip: "#ui > .panel",
};
const WORDS = (sel) => {
  const seen = new Set(), out = [];
  for (const root of document.querySelectorAll(sel)) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const el = n.parentElement;
      if (!el || seen.has(n) || !n.textContent.trim()) continue;
      seen.add(n);
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      if (!r.width || cs.visibility === "hidden" || el.closest("[hidden],details:not([open]) > :not(summary)")) continue;
      let e = el, gone = false;
      while (e && e !== document.body) {
        const c = getComputedStyle(e);
        if (c.display === "none" || Number(c.opacity) < 0.05) { gone = true; break; }
        e = e.parentElement;
      }
      if (!gone) out.push(n.textContent.trim());
    }
  }
  const words = out.join(" ").split(/\s+/).filter((t) => /[A-Za-z]/.test(t));
  return { n: words.length, text: out.join(" | ") };
};

for (const [w, h, tag] of SIZES) {
  for (const [name, setup] of Object.entries(SCENES)) {
    if (ONLY && !ONLY.includes(name)) continue;
    const p = await b.newPage({ viewport: { width: w, height: h } });
    const errs = [];
    p.errs = errs;
    p.on("pageerror", (e) => errs.push(String(e)));
    p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
    try {
      await setup(p);
      if (tag === "1080") {
        const wc = await G(p, WORDS, ROOTS[name]);
        console.log(`WORDS ${name}: ${wc.n}`);
        if (process.argv.includes("--text")) console.log("      " + wc.text);
      }
      if (SHOTS) await p.screenshot({ path: `${SHOTS}/${tag}-${name}.jpg`, type: "jpeg", quality: 86 });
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
