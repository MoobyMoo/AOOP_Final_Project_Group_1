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
    return { rounds, errors: errs };
  } finally {
    await p.close();
  }
}
