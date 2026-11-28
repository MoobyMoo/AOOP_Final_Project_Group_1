// Shared by tools/bossfight.mjs (win-rate fixtures) and tools/bossshots.mjs (captures): the scripted players and the
// isolated-yard setup. See bossfight.mjs for what each player does.
import { installFixtureLedger } from "./botfixture.mjs";

/** the in-page controllers; installed as a string so they run against the live game objects */
/** the scripted players' browser script (window.__makeBossCtl); pass to page.addScriptTag({ path }) */
export const CONTROLLER_PATH = new URL("./bossctl.browser.js", import.meta.url).pathname;

/** `alone`: his two monkeys are removed too (tools/bossmoves.mjs: one move, nothing else on screen) */
export async function setup(page, { gun, kind, alone = false }) {
  await page.waitForFunction(
    () =>
      window.__g?.G.scene === "raid" && window.__ui && window.__g.G.enemies.some((e) => e.tag === "plantation-foreman"),
    null,
    { timeout: 90000 },
  );
  await installFixtureLedger(page);
  await page.evaluate(
    ({ gun, kind, alone }) => {
      const { G, tp, walkable, los } = window.__g;
      const boss = G.enemies.find((e) => e.tag === "plantation-foreman");
      const keep = (e) => (alone ? e === boss : e.group === "plantation-boss");
      for (const e of G.enemies) if (!keep(e)) e.rig.root.removeFromParent();
      G.enemies = G.enemies.filter(keep);
      const start = Array.from({ length: 32 }, (_, i) => ({
        x: boss.home.x + Math.sin((i * Math.PI) / 16) * 13,
        z: boss.home.z + Math.cos((i * Math.PI) / 16) * 13,
      })).find((p) => walkable(p.x, p.z) && los(p.x, p.z, boss.p.x, boss.p.z));
      tp(start.x, start.z);
      G.hp = G.maxHp = 125;
      G.stamina = 100;
      // mid-tier armour (body 2, head 2)
      G.gear = { head: "guard_helmet", face: "shades", body: "guard_plate", back: "satchel", ears: null };
      G.pack = ["smoothie", "smoothie", "smoothie"];
      window.FixtureLedger.begin(G);
      if (gun !== "kingpin45") window.__ui.gun2(gun);
      window.__bossFixture = { start: G.raidT, kind, gun };
    },
    { gun, kind, alone },
  );
  if (gun !== "kingpin45") {
    await page.evaluate((gun) => {
      const { G } = window.__g;
      const ui = window.__ui;
      const cal =
        {
          cash_flow: "ammo45",
          peel_sprayer: "ammo45",
          bootleg_rifle: "ammo_rifle",
          contraband_carbine: "ammo_rifle",
          coconut_cracker: "ammo_shell",
          golden_parachute: "ammo45",
        }[gun] ?? "ammo45";
      ui.rounds(cal, 330); // eleven 30-round magazines
      window.__swap = true;
      void G; // the controller presses 2 on its first tick
    }, gun);
  } else
    await page.evaluate(() => {
      const { G } = window.__g;
      G.ammo = 120;
      G.mag = G.magSize;
    });
}
