// Stills of three conversations, stage by stage, for the before | after | Duckov sheets of the dialogue pass
// (research/ux/AFFORDANCE_AUDIT.md 6.3): Barney's first words to a new player, a job offer from Sal, and the Fence.
// The same script runs on any build: a build without the stages just shows the same screen at each step.
//   DIST=<build> BASE=http://bv.localhost node --import ./tools/routed.mjs tools/talkshots.mjs --out DIR [--size WxH]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { FULL_VAULT, JOBS, openOnSave } from "./vaultfixture.mjs";

const BASE = process.env.BASE ?? "http://bv.localhost";
const argAt = (flag) => (process.argv.includes(flag) ? process.argv[process.argv.indexOf(flag) + 1] : null);
const OUT = argAt("--out") ?? "/tmp/bv-talkshots";
const [W, H] = (argAt("--size") ?? "1280x720").split("x").map(Number);
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const errs = [];
const shot = async (p, name, ms = 700) => {
  await p.waitForTimeout(ms);
  await p.screenshot({ path: `${OUT}/${name}.jpg`, type: "jpeg", quality: 82 });
  console.log("shot", name);
};
const state = (p) => p.evaluate(() => document.querySelector(".talk-sub .npc3-lines")?.dataset.state ?? "none");
/** let the line on screen finish typing */
const lineDone = async (p) => {
  for (let k = 0; k < 80 && (await state(p)) === "typing"; k++) await p.waitForTimeout(100);
};
/** read on to the last line (Enter turns the page, never-lost's contract) */
const toEnd = async (p) => {
  for (let k = 0; k < 12 && !["end", "none"].includes(await state(p)); k++) {
    await p.keyboard.press("Enter");
    await p.waitForTimeout(250);
    await lineDone(p);
  }
};
/** the last line read: on to what waits behind it (the offer, the counter), on a build that stages the talk */
const onward = async (p) => {
  const waits = await p.evaluate(() => {
    const r = document.querySelector("#ui > .panel .talk6");
    return !!r && r.dataset.talk !== "end" && (r.dataset.offer === "1" || r.dataset.side === "1");
  });
  if (!waits) return false;
  await p.keyboard.press("Enter");
  await p.waitForTimeout(300);
  return true;
};
/** one conversation: the first line, the last line, what follows it, "Not now", then taking the job */
async function talk(p, name, again) {
  await p.waitForSelector("#ui > .panel.npc", { timeout: 20000 });
  await lineDone(p);
  await shot(p, `${name}-1-first-line`, 900);
  await toEnd(p);
  await shot(p, `${name}-2-last-line`, 900);
  if (await onward(p)) await shot(p, `${name}-3-offer`, 800);
  const later = p.locator("[data-talk-later]:visible").first();
  if (await later.count()) {
    await later.click();
    await shot(p, `${name}-4-not-now`, 700);
  }
  if (!again) return;
  // walk up again: the offer comes back
  await p.keyboard.press("Escape");
  await p.waitForTimeout(900);
  await again();
  await p.waitForSelector("#ui > .panel.npc", { timeout: 20000 });
  await toEnd(p);
  await onward(p);
  const take = p.locator('[data-a^="q:accept:"]:visible').first();
  if (!(await take.count())) return;
  await take.click();
  await p.waitForTimeout(400);
  await lineDone(p);
  await shot(p, `${name}-5-taken`, 900);
  if (await onward(p)) await shot(p, `${name}-6-after`, 800);
}
const openAt = (p, id) => p.evaluate((i) => window.__g.home.open(i), id);
const vault = async (save) => {
  const { p } = await openOnSave(b, BASE, save, { w: W, h: H, query: "dev&notutorial" });
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.waitForFunction(() => window.__G?.scene === "bunker" && window.__g?.home, null, { timeout: 180000 });
  await p.waitForFunction(() => !window.__g.home.arriving(), null, { timeout: 30000 });
  await p.waitForTimeout(1500);
  return p;
};

// ---- 1. Barney's first words: a new player, straight after the arrival
{
  const p = await b.newPage({ viewport: { width: W, height: H } });
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto(`${BASE}/game.html?dev&fresh`);
  await p.waitForFunction(
    () => window.__G?.scene === "creator" && !!document.querySelector(".creator [data-go]"),
    null,
    {
      timeout: 180000,
    },
  );
  await p.waitForTimeout(800);
  await p.click("[data-go]");
  await p.waitForTimeout(1800);
  await p.keyboard.press("Escape");
  await p.waitForFunction(() => window.__G.scene === "bunker", null, { timeout: 30000 });
  await talk(p, "barney", null);
  await p.close();
}
// ---- 2. a job offer from Sal (he has a shop and a book too), 3. the Fence (a job, and a stash to sell)
const OFFERS = {
  ...FULL_VAULT,
  reserved: ["banana", "coconut", "brass_compass", "honey_pot"],
  quests: { ...FULL_VAULT.quests, ...JOBS, active: [], tracked: null, done: ["barney_welcome"] },
};
for (const [name, id] of [
  ["sal", "sal"],
  ["fence", "sell"],
]) {
  const p = await vault(OFFERS);
  await openAt(p, id);
  await talk(p, name, () => openAt(p, id));
  await p.close();
}
if (errs.length) console.log("page errors:", errs.slice(0, 5));
await b.close();
process.exit(errs.length ? 1 : 0);
