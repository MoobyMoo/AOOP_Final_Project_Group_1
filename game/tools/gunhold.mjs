// How does the monkey hold each gun? Pictures and numbers of every held state at the game camera, on the built game.
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/gunhold.mjs --out DIR
//   [--only id,id] [--all] [--states name,name] [--zoom 1.5]
// Moo 2026-11-28: "the way he holds all kinds of guns requires improvement u should check how duckov does it".
// For one gun of each class (--all: every gun) the player is given it the real way and held in each state below through
// the real render pass (dev/holdshot.ts), aiming four ways against the camera: at it, away from it and across it,
// because a level gun aimed at the camera reads as pointing at the ground. Each picture is the game's own frame at the
// game camera on a 2560 x 1600 screen (the monkey about 150 px tall), cut out around the monkey; DIR/facts.json has
// the numbers beside it (the barrel against the aim, the off hand's distance from the gun, the muzzle's place).
// tools/gunhold_sheet.py lays two runs side by side (before and after) with a reference column.
// It is also a check (npm run check:gunhold, exit 1): ready, the gun is level on the aim with both hands on a long
// gun; carried, the muzzle is up; and a round fired out of a carry starts where it would from the aimed gun.
import fs from "node:fs";
import { holdGun, launch, openRaid } from "./raidpage.mjs";
import { BUSY_STATES, READY_STATES } from "./gunstates.mjs";
const arg = (k) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : null);
const OUT = arg("--out") ?? "/tmp/bv-gunhold";
const ONLY = arg("--only")?.split(",") ?? null;
const ONLY_STATES = arg("--states")?.split(",") ?? null;
const ZOOM = Number(arg("--zoom") ?? 1.5);
/** the cut-out around the monkey, canvas pixels before the zoom */
const BOX = 300;
/** the furthest an off hand's palm may be from the fore-end's centre line and count as on it (the palm cradles the
 *  fore-end from 0.035 u below and 0.035 to the side, 0.05 from the line, and a run moves it as much again), and the
 *  furthest a shot fired out of a carry may start from the aimed muzzle (the run's own bob moves the muzzle about
 *  half of this), world units */
const OFF_HAND = 0.1;
/** the states that are a way between two holds: looked at and clip-checked, but neither ready nor carried */
const WAYS = /_(start|stop)$|^dash_to/;
const ORIGIN = 0.12;
fs.mkdirSync(OUT, { recursive: true });
const PI = Math.PI;
/** one gun per class, the picture set a reviewer can take in at once */
const CLASS_PICK = ["kingpin45", "peel_sprayer", "bootleg_rifle", "pipe_dream", "bean_counter", "hostile_takeover"];
const STATES = { ...READY_STATES, ...BUSY_STATES };
/** the aim against the camera: 0 = at the camera (down the screen), then a quarter turn each */
const AIMS = { toward: 0, right: PI / 2, away: PI, left: -PI / 2 };

const b = await launch();
const errs = [];
const p = await openRaid(b, errs, { w: 2560, h: 1600, hide: [".toast3", ".h3"] });
const defs = await p.evaluate(() =>
  Object.fromEntries(Object.entries(window.__arsenal.defs()).map(([id, d]) => [id, d.cls])),
);
const ids = Object.keys(defs).filter((i) =>
  ONLY ? ONLY.includes(i) : process.argv.includes("--all") || CLASS_PICK.includes(i),
);
const states = Object.entries(STATES).filter(([name]) => !ONLY_STATES || ONLY_STATES.includes(name));
const facts = {};
for (const id of ids) {
  await holdGun(p, id);
  await p.waitForTimeout(350);
  facts[id] = { cls: defs[id], states: {} };
  for (const [name, state] of states) {
    facts[id].states[name] = {};
    for (const [aimName, turn] of Object.entries(AIMS)) {
      const shot = await p.evaluate(
        ({ state, turn, box, zoom }) => {
          const G = window.__g.G,
            me = G.players[0],
            cam = G.stage.camera.position,
            aim = Math.atan2(cam.x - me.pp.x, cam.z - me.pp.z) + turn;
          const f = window.__ui.holdShot({ ...state, aim });
          // the frame is still on the canvas in this task: copy the monkey's patch of it
          const src = G.stage.renderer.domElement,
            cut = document.createElement("canvas");
          cut.width = cut.height = box * zoom;
          const k = src.width / src.clientWidth;
          const half = (box * k) / 2;
          const ctx = cut.getContext("2d");
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(src, f.at[0] - half, f.at[1] - half * 1.1, half * 2, half * 2, 0, 0, cut.width, cut.height);
          return { f, png: cut.toDataURL("image/png") };
        },
        { state, turn, box: BOX, zoom: ZOOM },
      );
      fs.writeFileSync(`${OUT}/${id}_${name}_${aimName}.png`, Buffer.from(shot.png.split(",")[1], "base64"));
      const { at: _at, ...kept } = shot.f;
      facts[id].states[name][aimName] = kept;
    }
    const f = facts[id].states[name].toward;
    const hand = f.offHand < 0 ? "one hand" : `off hand ${f.offHand.toFixed(2)} u from its place`;
    const line = `barrel ${f.yawOff.toFixed(0).padStart(4)} deg off the aim, pitch ${f.pitch.toFixed(0).padStart(4)}`;
    console.log(`${id.padEnd(18)} ${name.padEnd(15)} ${line}; ${hand}`);
  }
}
fs.writeFileSync(`${OUT}/facts.json`, JSON.stringify(facts, null, 1));
await b.close();
// what a hold has to do, whatever it looks like (Moo 2026-11-28, and the sim: a hold may not move where rounds start)
const bad = [];
const READY = Object.keys(READY_STATES).filter((n) => !/^(reload|dash)/.test(n));
const far = (a, c) => Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]);
for (const [id, { states: got }] of Object.entries(facts)) {
  for (const [name, aims] of Object.entries(got)) {
    const f = aims.toward,
      long = f.offHand >= 0;
    const say = (why) => bad.push(`${id} ${name}: ${why}`);
    if (READY.includes(name)) {
      // ready: the gun is on the aim, level, and a long gun has both hands on it
      if (Math.abs(f.yawOff) > 1 || Math.abs(f.pitch) > 1)
        say(`barrel ${f.yawOff.toFixed(1)} deg off the aim, pitch ${f.pitch.toFixed(1)}`);
      if (long && f.offHand > OFF_HAND) say(`off hand ${f.offHand.toFixed(2)} u off the gun`);
    } else if (name in BUSY_STATES && !WAYS.test(name)) {
      // carried: the muzzle is up, never at the ground, and a long gun still has both hands on it
      if (f.pitch < 10) say(`carried with the muzzle at pitch ${f.pitch.toFixed(0)}`);
      if (long && f.offHand > OFF_HAND) say(`off hand ${f.offHand.toFixed(2)} u off the carried gun`);
    }
    // a round fired out of a carry starts where it would from the aimed gun (not asked of a dash: it throws the
    // whole body forward, and a round's start has always gone with the body)
    const rest = got[/sprint$|sprint_start/.test(name) ? "run" : "idle"]?.toward;
    if (name in BUSY_STATES && !/dash/.test(name) && rest?.origin && far(f.origin, rest.origin) > ORIGIN)
      say(`a shot would start ${far(f.origin, rest.origin).toFixed(2)} u from the aimed muzzle`);
  }
}
console.log(
  `gunhold: ${ids.length} guns x ${states.length} states x 4 aims -> ${OUT}; ${bad.length} failed; ${errs.length} page errors`,
);
for (const line of bad) console.log(`FAIL  ${line}`);
if (errs.length) console.log(errs.slice(0, 5).join("\n"));
process.exit(bad.length || errs.length ? 1 : 0);
