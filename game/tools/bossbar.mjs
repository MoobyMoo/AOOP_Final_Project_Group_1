// The boss bar at a viewport size, mid-fight with the damage ghost trailing (research/look/boss/v2/bar-*.png: the
// before and after of Moo's "clean sleek" bar, 2026-11-28).
//   DIST=<build> BASE=http://127.0.0.1:535x node --import ./tools/routed.mjs tools/bossbar.mjs <out.png> <w> <h>
import { launch, standingFight } from "./bosskit.mjs";

const [out, w = "1280", h = "720"] = process.argv.slice(2);
const browser = await launch();
const base = process.env.BASE ?? "http://127.0.0.1:5355";
const { page } = await standingFight(browser, base, { width: Number(w), height: Number(h) });
await page.waitForFunction(() => window.__g.boss()?.fightT > 6, null, { timeout: 90000, polling: 100 });
// two drops a moment apart: the fill is at the second, the ghost still at the first
for (const share of [0.82, 0.78]) {
  await page.evaluate((s) => {
    const [e] = window.__g.bossBrain();
    e.hp = e.max * s;
  }, share);
  await page.waitForTimeout(300);
}
await page.screenshot({ path: out });
await browser.close();
