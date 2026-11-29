// Exercise the prepared bot's Express launch with the stock it buys for the Foreman.
import { FULL_VAULT, openOnSave } from "./vaultfixture.mjs";

export async function preparedBotLoadout(browser, base) {
  const { p, errs } = await openOnSave(
    browser,
    base,
    {
      ...FULL_VAULT,
      reserved: ["firstaid", "smoothie", "bandage~3"],
      ammo: { ammo45: 168 },
    },
    { query: "dev&bot&botroute=prepared&greed=0.8&seed=3&notutorial&peace&nofauna&post=0&dpr=1" },
  );
  try {
    await p.waitForFunction(() => window.__G?.scene === "raid", null, { timeout: 90000 });
    const rounds = await p.evaluate(() => window.__G.ammo + window.__G.mag);
    // A full pack of usable ammo and a revealed sale item exercise the bot's actual loot swap.
    const packedBefore = await p.evaluate(() => {
      const { G } = window.__g;
      const hero = G.players[0];
      if (!window.__ui.rounds("ammo45", 200 - hero.reserve.ammo45)) throw new Error("Could not fill ammo stacks");
      hero.packSlots = hero.pack.length;
      const crate = G.crates[0];
      crate.x = hero.pp.x;
      crate.z = hero.pp.z;
      crate.opened = false;
      crate.started = true;
      const item = "brass_compass@sale-loot";
      (crate.items ??= []).push(item);
      crate.session = {
        elapsed: 1,
        duration: 1,
        slots: [{ item, revealAt: 1, revealed: true, taken: false }],
      };
      hero.searching = crate;
      return hero.pack.filter((item) => item.startsWith("ammo45"));
    });
    await p.waitForFunction(() => !window.__G.players[0].searching);
    const packedAfter = await p.evaluate(() => window.__G.pack.filter((item) => item.startsWith("ammo45")));
    const count = (packed) => packed.reduce((n, item) => n + Number(/^ammo45~(\d+)@/.exec(item)?.[1] ?? 8), 0);
    const opened = await p.evaluate(() => window.__G.crates[0].opened);
    return { rounds, packedBefore: count(packedBefore), packedAfter: count(packedAfter), opened, errors: errs };
  } finally {
    await p.close();
  }
}
