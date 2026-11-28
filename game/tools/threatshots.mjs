// The see-through's fairness check (lead, 2026-11-28, from research/look/boss/FOREMAN_V2.md: at the 45 degree camera
// the yard's tree crowns cover the Foreman for whole wind-ups, and a telegraph you can't see is an unfair hit). The
// Foreman fights with his own AI on, held under the yard crown that covers him most, the hero 9 u to the side and
// aiming away. The frame is frozen while he chases and again 0.3 s into the first wind-up he chooses, and compared
// with the same frame without plants: the share of his box that differs is how much of him a plant covers. A bandit
// gets the same test at a second crown, set chasing and then on patrol.
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/threatshots.mjs <outdir>
// Checks (exit 1 on a failure or a page error): the Foreman is in view chasing and winding up, a bandit is in view
// while it chases within 12 u, and a bandit that is calm keeps its cover.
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
 *  stay covered when it should not. The numbers before threats had a clearing are in
 *  research/look/seethrough/v2/FINDINGS.md */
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
/** the frame as it is against the same frame without plants, in a box round a ground point: the world is held still
 *  by the game's own hit-stop while the two are taken, so only the plants differ */
async function coverAt(name, x, z, tall) {
  const [cx, cy] = await screenOf(page, x, z);
  const high = Math.round(tall * 38);
  const clip = { x: Math.round(cx - 60), y: Math.round(cy - high), width: 120, height: high + 40 };
  await page.evaluate(() => (window.__g.G.hitStop = 30));
  await frames(3);
  await page.screenshot({ path: `${out}/${name}.jpg`, type: "jpeg", quality: 90 });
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
  if (drift > 0.01) throw new Error(`${name}: the world moved between two captures (${pct(drift)})`);
  return changed(page, "with", "bare");
}
/** the Foreman with his AI on, held on the crown spot until he has been in `state` (one of his BossStates) for 0.3 s */
async function coveredLive(name, state) {
  const [ex, ez] = SPOTS.boss.enemy;
  const [hx, hz] = SPOTS.boss.hero;
  const seen = await page.evaluate(
    ([ex, ez, hx, hz, state]) =>
      new Promise((done) => {
        const g = window.__g;
        const G = g.G;
        const boss = G.enemies.find((e) => e.tag === "plantation-foreman");
        for (const e of G.enemies) if (e !== boss) e.p.set(e.home.x + 400, e.p.y, e.home.z);
        boss.still = false;
        g.tp(hx, hz);
        let since = -1;
        const t0 = G.raidT;
        const hold = () => {
          boss.p.x = ex;
          boss.p.z = ez;
          boss.vel.set(0, 0, 0);
          const b = g.boss();
          if (b?.state === state) {
            if (since < 0) since = G.raidT;
            if (G.raidT - since >= 0.3) {
              G.hitStop = 30;
              return done({ attack: b.attack, tall: boss.rig.bounds.height });
            }
          } else since = -1;
          if (G.raidT - t0 > 60) return done(null);
          requestAnimationFrame(hold);
        };
        hold();
      }),
    [ex, ez, hx, hz, state],
  );
  if (!seen) throw new Error(`the Foreman was never in "${state}" in 60 s of the fight`);
  return { attack: seen.attack, cover: await coverAt(name, ex, ez, seen.tall) };
}
const pct = (v) => (v * 100).toFixed(1) + "%";
const failed = [];
function check(name, ok, detail) {
  console.log(`${ok ? "ok  " : "FAIL"} ${name} ${detail}`);
  if (!ok) failed.push(name);
}
/** stand the first bandit at its spot in a state, park the rest far away, and return the share of its box that plants
 *  cover */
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
  return coverAt(name, ex, ez, tall);
}
const chasing = await coveredLive("foreman_live_chase", "chase");
check("the live Foreman chasing under a crown: in view", chasing.cover <= SHOWN_MAX, `${pct(chasing.cover)} covered`);
const live = await coveredLive("foreman_live_windup", "windup");
check(
  "the live Foreman's wind-up under a crown: in view",
  live.cover <= SHOWN_MAX,
  `${pct(live.cover)} (${live.attack})`,
);
const chase = await covered("bandit_chasing", "bandit", "chase");
check("a bandit chasing 9 u from the hero: in view", chase <= SHOWN_MAX, `${pct(chase)} of its box covered`);
const calm = await covered("bandit_patrolling", "bandit", "patrol");
check("a bandit on patrol keeps its cover", calm >= HIDDEN_MIN, `${pct(calm)} of its box covered`);

console.log(errors.length ? "errors:\n" + errors.slice(0, 8).join("\n") : "no page errors", "->", out);
if (failed.length) console.log("failed checks:", failed.join("; "));
await browser.close();
process.exit(errors.length || failed.length ? 1 : 0);
