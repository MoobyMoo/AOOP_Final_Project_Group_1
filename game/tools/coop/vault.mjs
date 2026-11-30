// The vault side of the co-op test (tools/coop/cooptest.mjs): a fresh player in the vault, and the walk to the
// Banana Express. BASE and the ?netsim flag come from the caller.
import { enterFreshVault } from "../test-helpers.mjs";

export const until = async (p, fn, arg, ms = 10000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (await p.evaluate(fn, arg)) return true;
    await p.waitForTimeout(60);
  }
  return false;
};

export async function newPlayer(p, base, extra, url = `${base}/game.html?dev&notutorial${extra}`) {
  await enterFreshVault(p, base, url);
  await until(p, () => window.__g.home.arriving(), null, 6000); // Sal's arrival plays on a save past the tutorial
  await until(p, () => !window.__g.home.arriving(), null, 25000);
  await p.waitForTimeout(600);
}
/** walk into the Banana Express's reach and open its plate */
export async function openExpress(p) {
  await p.evaluate(() => window.__g.home.pos.set(0, 0, -8.2));
  await p.waitForTimeout(250);
  await p.keyboard.down("w");
  const near = () =>
    document.getElementById("hp")?.classList.contains("on") &&
    /Banana Express|Departures/.test(document.getElementById("hp").textContent);
  await until(p, near, null, 6000);
  await p.keyboard.up("w");
  await p.waitForTimeout(150);
  await p.keyboard.press("e");
  try {
    await p.waitForSelector(".panel.dest .dcard", { timeout: 15000 });
  } catch (e) {
    await p.screenshot({ path: "/tmp/bv-coop-fail-express.png" });
    console.log("prompt:", await p.evaluate(() => document.getElementById("hp")?.textContent));
    throw e;
  }
}

export const tp = (p, x, z) =>
  p.label === "guest"
    ? p.evaluate(([a, b]) => window.__coop.debug().teleport(a, b), [x, z])
    : p.evaluate(([a, b]) => window.__g.tp(a, b), [x, z]);
export const pos = (p) => p.evaluate(() => ({ x: window.__G.pp.x, z: window.__G.pp.z }));
