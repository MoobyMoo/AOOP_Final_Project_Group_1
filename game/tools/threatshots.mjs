// The see-through's fairness check (lead, 2026-11-28, from research/look/boss/FOREMAN_V2.md: at the 45 degree camera
// the yard's tree crowns cover the Foreman for whole wind-ups, and a telegraph you can't see is an unfair hit). The
// Foreman is stood behind a crown in his yard with the hero 9 u to the side, aiming away from him, and the frame is
// compared with the same frame without plants: the share of his box that differs is how much of him a plant covers.
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/threatshots.mjs <outdir>
// Checks (exit 1 on a failure or a page error): the Foreman is in view between strikes and winding up, a bandit is in
// view while it chases within 12 u, and a bandit that is calm keeps its cover.
// Known limit of the fixture: the Foreman is moved by setting his position with his AI off, and his body is not always
// drawn there (it stays where his own code last put it). The clearing follows his position, so the checks hold either
// way, but the saved frames may show an empty spot; his cover reads 16% without the body behind the crown, 40% with.
import { mkdirSync } from "node:fs";
import { openPeaceRaid, screenOf } from "./test-helpers.mjs";
import { changed, keep } from "./pagepixels.mjs";

const out = process.argv[2] ?? "/tmp/bv-threat";
const base = process.env.BASE ?? "http://127.0.0.1:5356";
mkdirSync(out, { recursive: true });
/** the two yard spots where a crown covers a body most (found by scanning every tall plant within 30 u of his home):
 *  where the enemy stands and where the hero stands. The Foreman takes the first and the bandit the second, so
 *  neither is in the other's frame */
const SPOTS = {
  boss: { enemy: [-6.7, 59.1], hero: [1.1, 63.6] },
  bandit: { enemy: [29.3, 43.7], hero: [37.1, 48.2] },
};
/** the most of an enemy's box a plant may still cover when the see-through should show it, and the least that must
 *  stay covered when it should not. Measured before threats had a clearing: 16 to 40% of the Foreman's box between
 *  strikes and 43% of a chasing bandit's; with it, 0% of both; a bandit on patrol keeps 43 to 45% */
const SHOWN_MAX = 0.1;
const HIDDEN_MIN = 0.25;

const { browser, page, errors } = await openPeaceRaid({ base, peace: false });
// the hero can't be hurt, every enemy stands where it is put (a `still` enemy runs no AI; a "knock" one keeps its
// body on its position, ai/enemies.ts), and plants can be hidden from the colour pass alone, so their shadows stay
// and only what they cover changes
await page.evaluate(() => {
  const G = window.__g.G;
  const hold = () => {
    G.hp = G.maxHp;
    G.alive = true;
    requestAnimationFrame(hold);
  };
  hold();
  for (const e of G.enemies) e.still = "knock";
  window.__plants = (on) =>
    G.stage.scene.traverse((o) => {
      if (!o.isMesh || !o.geometry.attributes.aObj) return;
      o.material.colorWrite = on;
      if (o.name !== "plant-ghost") o.material.depthWrite = on;
    });
});
/** let the game draw n frames (a fixed wait is too short on a loaded machine: the clearing eases in game time) */
const frames = (n) =>
  page.evaluate(
    (n) =>
      new Promise((done) => {
        const tick = () => (--n > 0 ? requestAnimationFrame(tick) : done());
        requestAnimationFrame(tick);
      }),
    n,
  );
const pct = (v) => (v * 100).toFixed(1) + "%";
const failed = [];
function check(name, ok, detail) {
  console.log(`${ok ? "ok  " : "FAIL"} ${name} ${detail}`);
  if (!ok) failed.push(name);
}
/** stand one enemy (the Foreman, or the first bandit) at the spot in a state, park the rest far away, and return the
 *  share of its box that plants cover */
async function covered(name, who, state) {
  const [ex, ez] = SPOTS[who].enemy;
  const [hx, hz] = SPOTS[who].hero;
  const tall = await page.evaluate(
    ([who, state, ex, ez, hx, hz]) => {
      const g = window.__g;
      const G = g.G;
      const boss = G.enemies.find((e) => e.tag === "plantation-foreman");
      const one = who === "boss" ? boss : G.enemies.find((e) => e.kind === "bandit" && e !== boss);
      for (const e of G.enemies) {
        e.vel.set(0, 0, 0);
        if (e !== one && e !== boss) e.p.set(e.home.x + 400, e.p.y, e.home.z);
      }
      g.tp(hx, hz);
      one.p.set(ex, g.level.groundHeight(ex, ez), ez);
      one.down = false;
      one.state = state;
      return one.rig.bounds.height;
    },
    [who, state, ex, ez, hx, hz],
  );
  await frames(90);
  const [ax, ay] = await screenOf(page, hx + 1.5, hz + 1.5);
  await page.mouse.move(ax, ay);
  await frames(90);
  const [cx, cy] = await screenOf(page, ex, ez);
  const high = Math.round(tall * 38);
  const clip = { x: Math.round(cx - 60), y: Math.round(cy - high), width: 120, height: high + 40 };
  await page.screenshot({ path: `${out}/${name}.jpg`, type: "jpeg", quality: 90 });
  // the game's own hit-stop holds the world still while the two frames are taken, so only the plants differ
  await page.evaluate(() => (window.__g.G.hitStop = 30));
  await frames(3);
  await keep(page, "with", clip);
  await page.evaluate(() => window.__plants(false));
  await frames(3);
  await keep(page, "bare", clip);
  await keep(page, "bareAgain", clip);
  await page.evaluate(() => {
    window.__plants(true);
    window.__g.G.hitStop = 0;
  });
  const drift = await changed(page, "bare", "bareAgain");
  if (drift > 0.01)
    throw new Error(`${name}: the world moved between two captures (${pct(drift)}), so cover can't be read`);
  return changed(page, "with", "bare");
}
// "recover" is his gap after a strike: one of his own states (ai/bossrules.ts BossState) that is not an attack
const recover = await covered("foreman_recover", "boss", "recover");
check(
  "the Foreman under a crown, between strikes: in view",
  recover <= SHOWN_MAX,
  `${pct(recover)} of his box covered`,
);
const windup = await covered("foreman_windup", "boss", "windup");
check("the Foreman under a crown, winding up: in view", windup <= SHOWN_MAX, `${pct(windup)} of his box covered`);
const chase = await covered("bandit_chasing", "bandit", "chase");
check("a bandit chasing 9 u from the hero: in view", chase <= SHOWN_MAX, `${pct(chase)} of its box covered`);
const calm = await covered("bandit_patrolling", "bandit", "patrol");
check("a bandit on patrol keeps its cover", calm >= HIDDEN_MIN, `${pct(calm)} of its box covered`);

console.log(errors.length ? "errors:\n" + errors.slice(0, 8).join("\n") : "no page errors", "->", out);
if (failed.length) console.log("failed checks:", failed.join("; "));
await browser.close();
process.exit(errors.length || failed.length ? 1 : 0);
