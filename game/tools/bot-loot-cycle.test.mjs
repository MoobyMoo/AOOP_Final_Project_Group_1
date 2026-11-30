import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { openCampaign } from "./botclock.mjs";

const base = new URL(process.env.BASE ?? "http://127.0.0.1:5352");
assert.ok(Number(base.port) >= 5352 && Number(base.port) <= 5359, "run against a local Vite dev server");
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium" });
let watchdog;
try {
  const page = await browser.newPage();
  await openCampaign(page, new URL("/game.html?raid&fresh&bot&post=0&dpr=1", base).href);
  const result = await Promise.race([
    page.evaluate(async () => {
      const { beginSearch, currentSearch, setBotPlanNeeds, updateLoot } = await import("/src/game/loot/raidloot.ts");
      const { G } = window.__g;
      const hero = G.players[0]; // the one (local) player: raid loot acts on the player it is handed
      const packItem = "plank~2@pack";
      const crateItem = "old_gear~2@crate";
      G.pack = [packItem];
      G.packSlots = 1;
      setBotPlanNeeds({ plank: 1, old_gear: 1 });
      const crate = G.crates[0];
      crate.x = G.pp.x;
      crate.z = G.pp.z;
      crate.items = [crateItem];
      crate.session = {
        elapsed: 0,
        duration: 1,
        slots: [{ item: crateItem, revealAt: 1, revealed: false, taken: false }],
      };
      beginSearch(hero, crate);
      updateLoot(hero, 1);
      return {
        opened: crate.opened,
        searching: !!currentSearch(),
        pack: G.pack,
        left: crate.session.slots.filter((slot) => !slot.taken).map((slot) => slot.item),
        items: crate.items,
      };
    }),
    new Promise((_, reject) => {
      watchdog = setTimeout(() => reject(new Error("Bot loot update did not return")), 10_000);
    }),
  ]);
  assert.equal(result.opened, true);
  assert.equal(result.searching, false);
  assert.equal(result.pack.length, 1);
  assert.equal(result.left.length, 1);
  assert.deepEqual(result.items, result.left);
  assert.deepEqual([...result.pack, ...result.left].sort(), ["old_gear~2@crate", "plank~2@pack"]);
  console.log("PASS bot search finishes with each stack in exactly one place");
} finally {
  clearTimeout(watchdog);
  await browser.close();
}
