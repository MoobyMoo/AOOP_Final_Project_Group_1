// Shared helpers for the Playwright gun tools (tools/gunfeel.mjs, tools/arsenalshots.mjs): the page's dev handles
// (window.__ui, window.__arsenal, window.__g) driven the same way everywhere.
/** the gun in hand for a test: drawn (past any draw time), healed, with `rounds` of its caliber through the real
 *  pickup path (ui/devhooks.ts) */
export const equip = (p, id, cal, rounds) =>
  p.evaluate(
    ({ id, cal, rounds }) => {
      const ui = window.__ui,
        G = window.__g.G;
      if (id === "kingpin45") window.__arsenal.switchTo(0);
      else {
        ui.gun2(id);
        window.__arsenal.switchTo(1);
      }
      ui.rounds(cal, rounds);
      G.drawT = 9;
      G.hp = G.maxHp;
    },
    { id, cal, rounds },
  );
/** wait `s` seconds of sim time (G.raidT) */
export const simWait = (p, s) =>
  p.evaluate(
    (s) =>
      new Promise((r) => {
        const G = window.__g.G,
          t0 = G.raidT;
        const f = () => (G.raidT - t0 >= s ? r() : requestAnimationFrame(f));
        f();
      }),
    s,
  );
/** hero on screen (CSS px): the chest point, 1 u above the feet */
export const hero = (p) =>
  p.evaluate(() => {
    const G = window.__g.G,
      v = G.pp.clone();
    v.y += 1;
    v.project(G.stage.camera);
    return [(v.x + 1) * 0.5 * innerWidth, (1 - v.y) * 0.5 * innerHeight];
  });
/** every gun row the page knows, and the ids to run (all, or `only`) */
export async function gunList(p, only) {
  const defs = await p.evaluate(() => JSON.parse(JSON.stringify(window.__arsenal.defs())));
  return { defs, ids: Object.keys(defs).filter((id) => !only.length || only.includes(id)) };
}
