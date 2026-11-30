import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const base = process.env.BASE ?? "http://bv.localhost";
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on("pageerror", (error) => errors.push(String(error)));
const state = () => page.evaluate(() => structuredClone(window.__G.save.survival));
const count = (type) =>
  page.evaluate(
    (type) =>
      window.__G.pack.reduce((sum, inst) => {
        return sum + (window.__ui.itemType(inst) === type ? Number(inst.match(/~(\d+)/)?.[1] ?? 1) : 0);
      }, 0),
    type,
  );
try {
  await page.goto(`${base}/game.html?raid&dev&fresh&peace&nofauna&notutorial&post=0`);
  await page.waitForFunction(() => window.__ui && window.__G?.scene === "raid", null, { timeout: 90000 });
  await page.waitForTimeout(1000);
  assert.equal(await page.locator(".survival-meter").count(), 2, "two enabled-by-default meters");
  assert.match(await page.locator('[data-meter="energy"] b').textContent(), /\d+\/100/);
  const boxes = await page.locator(".survival-meter svg").evaluateAll((elements) =>
    elements.map((element) => ({
      width: element.getBoundingClientRect().width,
      height: element.getBoundingClientRect().height,
    })),
  );
  // UI v6: the rings are 75 reference px (HANDOFF section 9) and scale with the HUD (ui/scale.ts: 0.75 at 720p)
  const scale = await page.evaluate(() => Number(getComputedStyle(document.documentElement).getPropertyValue("--s")));
  assert.ok(
    boxes.every((box) => Math.abs(box.width - 75 * scale) < 0.6 && Math.abs(box.height - 75 * scale) < 0.6),
    `rings are 75 reference px at UI scale ${scale}: ${JSON.stringify(boxes)}`,
  );
  await page.evaluate(() => {
    window.__G.save.survival.energy = 90; // a banana is +20: 10 of it would go unused, and the card says so
    window.__G.save.survival.water = 95;
    window.__G.hp = window.__G.maxHp;
    assertGive();
    function assertGive() {
      if (!window.__ui.give("banana~3")) throw new Error("food pickup fixture rejected");
    }
  });
  const before = await count("banana");
  assert.equal(before, 3);
  await page.keyboard.press("Tab");
  const banana = page.locator('.lv-me [data-src^="pack:"][aria-label="Banana Bunch"]').first();
  await banana.click();
  await page.waitForTimeout(100);
  // UI v6 phase 2 cut the card's "Eat it or sell it. Bananas are power." line (its buttons say it); the rows stay
  assert.match(await page.locator(".lv-card").textContent(), /unused/);
  assert.match(await page.locator(".lv-card").textContent(), /Energy/);
  await banana.dblclick();
  await page.waitForFunction(() => window.__G.useItem !== null);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Space");
  await page.waitForTimeout(2100);
  assert.equal(await count("banana"), before, "interrupting leaves every food unit intact");
  await page.keyboard.press("Tab");
  await page.locator('.lv-me [data-src^="pack:"][aria-label="Banana Bunch"]').first().dblclick();
  await page.waitForFunction(() => window.__G.useItem !== null);
  await page.waitForFunction(() => window.__G.useItem === null);
  assert.equal(await count("banana"), before - 1, "completed use consumes exactly one unit");
  assert.ok((await state()).energy > 98, "food restores energy at full health");
  await page.keyboard.press("Escape");
  await page.screenshot({ path: "/tmp/bv-survival-raid.png" });
  await page.keyboard.press("Escape");
  await page.click('.set3 [data-tab="interface"]');
  await page.click('.set3 [data-a="survivalNumbers"]');
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  assert.equal(await page.locator('[data-meter="energy"] b').textContent(), "", "numbers setting hides text only");
  assert.ok((await state()).energy > 97, "hiding numbers does not disable the system");

  await page.evaluate(() => {
    window.__G.save.survival.energy = 12;
    window.__G.save.survival.water = 68;
    window.__G.save.salMovedIn = true;
    window.__G.save.money = 200;
    window.__ui.home();
  });
  const home = await state();
  assert.equal(home.energy, 100, "home fills energy (Moo, 2026-11-28)");
  assert.equal(home.water, 100, "home fills water (Moo, 2026-11-28)");
  // the vault's food use still has to work for a meter below full (a save from before this rule, a co-op guest)
  await page.evaluate(() => {
    window.__G.save.survival.energy = 50;
    window.__G.save.survival.water = 68;
  });
  const owned = await page.evaluate(() => {
    const inst = window.__ui.own("coconut~2");
    window.__G.save.reserved.push(inst);
    return inst;
  });
  await page.getByRole("button", { name: "Prepare supplies", exact: true }).click();
  await page.locator('[data-a="food:use:coconut"]').click();
  await page.waitForFunction(() => window.__G.useItem !== null);
  await page.evaluate(() => window.__g.home.act("launch:beach"));
  assert.equal(
    await page.evaluate(() => window.__g.home.launching()),
    false,
    "the real launch route refuses while food is in use",
  );
  await page.locator('[data-a="food:cancel"]').click();
  await page.waitForTimeout(2200);
  assert.ok(
    await page.evaluate((inst) => window.__G.save.reserved.includes(inst), owned),
    "vault cancel preserves food",
  );
  await page.locator('[data-a="food:use:coconut"]').click();
  await page.waitForFunction(() => window.__G.useItem === null);
  const drank = await state();
  assert.equal(drank.energy, 55);
  assert.equal(drank.water, 93, "vault use restores the capped amount without a free refill");
  await page.evaluate(() => window.__g.home.act("food:buy:coconut"));
  const bought = await page.evaluate(() => ({
    money: window.__G.save.money,
    units: window.__G.save.reserved
      .filter((inst) => window.__ui.itemType(inst) === "coconut")
      .reduce((sum, inst) => sum + Number(inst.match(/~(\d+)/)?.[1] ?? 1), 0),
  }));
  assert.equal(bought.money, 180, "Sal charges the displayed 20 bananas");
  assert.equal(bought.units, 2, "Sal delivers a real owned coconut into the partial stack");
  await page.evaluate(() => {
    window.__G.save.money = 0;
    window.__g.home.act("food:buy:banana");
  });
  assert.equal(await page.evaluate(() => window.__G.save.money), 0, "unaffordable food cannot overdraw");
  const sale = await page.evaluate(() => {
    const save = window.__G.save;
    save.reserved = [window.__ui.own("plank~5")];
    save.quests.active = [];
    save.quests.unlocks.push("npc:fence");
    save.base.pin = "bench";
    window.__g.home.act("sellAll");
    return {
      kept: save.reserved.reduce((sum, inst) => sum + Number(inst.match(/~(\d+)/)?.[1] ?? 1), 0),
      sold: save.econ.ledger
        .filter((row) => row.k === "sale")
        .at(-1)
        .in.reduce((sum, inst) => sum + Number(inst.match(/~(\d+)/)?.[1] ?? 1), 0),
    };
  });
  assert.deepEqual(sale, { kept: 2, sold: 3 }, "Fence sells only surplus units above the pinned material bill");
  await page.screenshot({ path: "/tmp/bv-survival-home.png" });
  assert.equal(errors.length, 0, errors.join("\n"));
  console.log(
    "PASS survival UI: rings, preview, interruption, partial stack use, settings, home refill and vault prep",
  );
} finally {
  await browser.close();
}
