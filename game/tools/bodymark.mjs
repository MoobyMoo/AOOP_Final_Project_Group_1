// A looted body reads as looted (Moo, 2026-11-29: "once we loot the body it should show something else... otherwise
// we wouldnt know which bodies we looted"). Setup via ?dev (a played save, every enemy asleep, a bandit at 1 HP beside
// the hero); the KO (V) and the looting (E, Take all) are real input. Before looting the body wears the warm-white
// chevron (loot/raidloot.ts dropLoot) and its KO stars; after, both are gone (ai/enemies.ts).
// node tools/bodymark.mjs [--shots DIR]   BASE=http://127.0.0.1:5358 (never 5318 or 5340). Exit 1 on failure.
import { chromium } from "playwright-core";
const BASE = process.env.BASE ?? "http://127.0.0.1:5358";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
const OUT = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errs = [];
page.on("pageerror", (e) => errs.push(String(e)));
const ev = (fn, arg) => page.evaluate(fn, arg);
await page.goto(`${BASE}/game.html?dev&fresh`);
await page.waitForFunction(() => window.__G?.save, null, { timeout: 120000 });
await ev(() => {
  const s = window.__G.save;
  delete s.activeRaid;
  const quests = { ...s.quests, intro: true, tutorial: "skipped" };
  localStorage.setItem("bv_g1", JSON.stringify({ ...s, lookDone: true, salMovedIn: true, quests }));
});
await page.goto(`${BASE}/game.html?dev&raid&seed=3`);
await page.waitForFunction(() => window.__G?.scene === "raid" && window.__ui, null, { timeout: 120000 });
await ev(() => {
  for (const e of window.__g.G.enemies) e.wakeAt = 1e9;
});
await page.waitForTimeout(2500);
const id = await ev(() => {
  const { G, tp } = window.__g;
  const e = G.enemies.find((q) => !q.down && !q.fauna && q.kind === "bandit") ?? G.enemies.find((q) => !q.down);
  tp(e.p.x - 1.1, e.p.z);
  Object.assign(e, { hp: 1, still: true, active: true });
  e.vel.set(0, 0, 0);
  return e.id;
});
await page.waitForTimeout(1500);
for (let k = 0; k < 6; k++) {
  const sp = await ev((id) => {
    const { G } = window.__g;
    const e = G.enemies.find((q) => q.id === id);
    const v = e.p
      .clone()
      .setY(e.p.y + 0.7)
      .project(G.stage.camera);
    return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
  }, id);
  await page.mouse.move(sp.x, sp.y);
  await page.waitForTimeout(150);
  await page.keyboard.press("KeyV");
  await page.waitForTimeout(900);
  if (await ev((id) => window.__g.G.enemies.find((q) => q.id === id)?.down, id)) break;
}
const state = () =>
  ev((id) => {
    const { G } = window.__g;
    const e = G.enemies.find((q) => q.id === id);
    const c = G.crates.find((q) => q.enemy === e);
    const stars = e.rig.root.getObjectByName("body-stars");
    let chevron = null;
    G.stage.scene.traverse((o) => {
      if (
        o.isMesh &&
        o.material?.color?.getHexString?.() === "fff1d6" &&
        Math.hypot(o.position.x - c.x, o.position.z - c.z) < 0.01
      )
        chevron = o.visible;
    });
    return { down: e.down, opened: c?.opened, items: c?.session?.slots?.length, stars: stars?.visible, chevron };
  }, id);
await page.waitForTimeout(1200);
const before = await state();
console.log("before", JSON.stringify(before));
if (OUT) await page.screenshot({ path: `${OUT}/1-before-loot.png` });
await page.keyboard.press("KeyE");
await page.waitForTimeout(1500);
for (let k = 0; k < 12; k++) {
  const btn = page.locator("text=Take all").first();
  if (await btn.isVisible().catch(() => false)) await btn.click().catch(() => {});
  await page.waitForTimeout(700);
  if ((await state()).opened) break;
}
await page.keyboard.press("Escape");
await page.waitForTimeout(1200);
const after = await state();
console.log("after", JSON.stringify(after));
if (OUT) await page.screenshot({ path: `${OUT}/2-after-loot.png` });
const ok =
  before.down &&
  before.chevron === true &&
  before.stars === true &&
  after.opened &&
  after.chevron === false &&
  after.stars === false;
console.log(ok ? "PASS" : "FAIL", "errors:", errs.length, errs.slice(0, 3).join(" | "));
await browser.close();
process.exit(ok && !errs.length ? 0 : 1);
