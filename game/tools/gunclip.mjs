// Does a held gun pass through the monkey holding it? Every gun, in every held state, on the built game.
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/gunclip.mjs [--out DIR]
//   [--only id,id] [--shots] [--state name] [--json FILE] [--first-hold]
// Moo 2026-11-21: "we gotta make sure when the player models hold the guns they dont phase thru the player".
// For each of the 16 guns the player is given it the real way (ui/devhooks.ts gun2), then held in each state below
// through the real render pass, and the posed gun is measured against the posed body (dev/holdclip.ts: points
// sampled over the gun, tested against the skinned rig and what it wears; the gripping hands are left out).
// A state FAILS when the gun is more than TOLERANCE under the surface of a part. The arm whose hand is on the grip
// is reported but does not fail (GUN_ARM): a gun's tail lies along the wrist and forearm that hold it, and a sleeve is
// only 0.16 wide, so that contact is the hold itself. Exits 1 on any failure.
// --shots saves front, side and top close-ups of each gun's worst state into DIR (--state: of that state instead).
// --first-hold measures the hold as it was before this check existed (the butt in the shoulder, the pistol beside the
// cheek), for a before and after.
// States: the game has no crouch, aiming down sights moves the camera and not the rig, and a swimming monkey puts
// the gun away, so those have no state here. Enemies pose through the same rig and hold (ai/enemy-pose.ts).
import fs from "node:fs";
import { holdGun, launch, openRaid } from "./raidpage.mjs";
const arg = (k) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : null);
const OUT = arg("--out") ?? "/tmp/bv-gunclip";
const ONLY = arg("--only")?.split(",") ?? null;
const SHOTS = process.argv.includes("--shots");
const STATE = arg("--state");
fs.mkdirSync(OUT, { recursive: true });
/** world units under the surface that still count as contact, not as passing through. The monkey is 2.0 units tall
 *  and about 190 px on screen at the game camera, so 0.04 is under 4 px; it also covers the skin's own give where a
 *  stock sits in the shoulder and a palm wraps a fore-end. */
const TOLERANCE = 0.04;
/** the gun arm: the right forearm and upper arm (every monkey is right-handed) */
const GUN_ARM = /^(forearm|upperarm)_R$/;
const PI = Math.PI;
const STATES = {
  idle: {},
  walk: { speed: 2.3 },
  run: { speed: 4.6 },
  strafe_left: { speed: 3.5, moveVsAim: PI / 2 },
  strafe_right: { speed: 3.5, moveVsAim: -PI / 2 },
  backpedal: { speed: 3.5, moveVsAim: PI },
  fire_kick: { fire: 0.12 },
  fire_recover: { fire: 0.4 },
  fire_running: { fire: 0.12, speed: 4.6 },
  reload_start: { reload: 0.15 },
  reload_mid: { reload: 0.45 },
  reload_late: { reload: 0.75 },
  reload_running: { reload: 0.45, speed: 4.6 },
  hurt: { hurt: 0.3 },
  dash_start: { roll: 0.2, speed: 8 },
  dash_mid: { roll: 0.55, speed: 8 },
};
const b = await launch();
const errs = [];
const p = await openRaid(b, errs, { w: 1280, h: 800, hide: [".toast3", ".h3"] });
if (process.argv.includes("--first-hold"))
  await p.evaluate(() => {
    Object.assign(window.__ui.LONG_HOLD, { butt: 0.02, inward: 0.05, elbowOut: 0.6 });
    Object.assign(window.__ui.PISTOL_HOLD, { fwd: 0, drop: 0, out: 0 });
  });
const ids = (await p.evaluate(() => Object.keys(window.__arsenal.defs()))).filter((i) => !ONLY || ONLY.includes(i));
const report = {};
let failed = 0;
for (const id of ids) {
  await holdGun(p, id);
  await p.waitForTimeout(350);
  const rows = await p.evaluate(
    (states) => Object.fromEntries(Object.entries(states).map(([name, s]) => [name, window.__ui.holdClip(s)])),
    STATES,
  );
  report[id] = rows;
  // per state: the deepest part that counts, and the gun arm's own contact beside it
  const body = (r) =>
    Object.entries(r.parts)
      .filter(([k]) => !GUN_ARM.test(k))
      .sort((x, y) => y[1][1] - x[1][1])[0] ?? ["-", [0, 0]];
  const arm = (r) =>
    Math.max(
      0,
      ...Object.entries(r.parts)
        .filter(([k]) => GUN_ARM.test(k))
        .map(([, v]) => v[1]),
    );
  const worst = Object.entries(rows).sort((a, c) => body(c[1])[1][1] - body(a[1])[1][1])[0];
  const shown = STATE ?? worst[0];
  const bad = Object.entries(rows).filter(([, r]) => body(r)[1][1] > TOLERANCE);
  failed += bad.length;
  const [part, [count, depth]] = body(worst[1]);
  const armMax = Math.max(...Object.values(rows).map(arm));
  const line = `${bad.length ? "FAIL" : "PASS"}  ${id.padEnd(20)} worst ${worst[0].padEnd(15)} `;
  console.log(`${line}${depth.toFixed(3)} in ${part} (${count} points); gun arm ${armMax.toFixed(3)}`);
  for (const [name, r] of bad) {
    const parts = Object.entries(r.parts)
      .filter(([k, v]) => v[1] > TOLERANCE && !GUN_ARM.test(k))
      .map(([k, v]) => `${k} ${v[1].toFixed(3)} x${v[0]}`);
    console.log(`        ${name.padEnd(15)} ${parts.join(", ")}`);
  }
  if (SHOTS) {
    // that state again, held still, from three sides. The aim follows the cursor on screen, so the cursor is put
    // where the gun should point in the picture: at the camera (front), across it (side), up the screen (top).
    const views = { front: [8, 640, 760], side: [8, 1100, 400], top: [80, 640, 60] };
    for (const [view, [pitch, mx, my]] of Object.entries(views)) {
      const cam = { pitch, yaw: 0, dist: 9, lead: 0, follow: 30 };
      await p.evaluate((c) => Object.assign(window.__cam.CAMERA, c), cam);
      await p.mouse.move(mx, my);
      await p.waitForTimeout(250);
      await p.evaluate((s) => {
        for (let i = 0; i < 4; i++) window.__ui.holdClip(s); // the camera eases to its place over these passes
      }, STATES[shown]);
      await p.screenshot({
        path: `${OUT}/${id}_${shown}_${view}.png`,
        clip: { x: 340, y: 0, width: 600, height: 600 },
      });
    }
  }
}
if (arg("--json")) fs.writeFileSync(arg("--json"), JSON.stringify({ tolerance: TOLERANCE, report }, null, 1));
await b.close();
console.log(
  `gunclip: ${ids.length} guns x ${Object.keys(STATES).length} states, ${failed} over ${TOLERANCE} u; ${errs.length} page errors`,
);
if (errs.length) console.log(errs.slice(0, 5).join("\n"));
process.exit(failed || errs.length ? 1 : 0);
