// Hit-feedback stills for a before/after pair (STATUS item 38, "cleaner like Duckov"): a body-shot number, a headshot
// number, the kill and crit-kill markers, a briefcase hit and a sleeper's zero-damage glance, at 1280x720 and
// 1920x1080. Each scene calls the game's own damage() on a still dummy in quarter-speed time, then saves a crop while
// the marker is up (_a, 0.06 s of game time in), a crop with the number at rest (_b, 0.3 s in) and the whole frame
// (_full). The frames wait on the raid clock, not the wall clock, so a busy machine still catches the same moment.
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/hitshots.mjs <outdir>
import fs from "node:fs";
import { launch, openRaid } from "./raidpage.mjs";
const OUT = process.argv[2];
if (!OUT) throw new Error("usage: hitshots.mjs <outdir>");
fs.mkdirSync(OUT, { recursive: true });
const SIZES = [
  [1280, 720, "720"],
  [1920, 1080, "1080"],
];
/** scene -> what the dummy has left, and the hit it takes */
const SCENES = {
  body: { hp: 400, n: 23, by: "pistol", crit: false },
  head: { hp: 400, n: 41, by: "pistol", crit: true },
  kill: { hp: 10, n: 23, by: "pistol", crit: false },
  critkill: { hp: 10, n: 41, by: "pistol", crit: true },
  briefcase: { hp: 400, n: 18, by: "briefcase", crit: false },
  glance: { hp: 400, n: 23, by: "pistol", crit: false, sleeper: true },
};
/** the crop at 720p; it grows with the frame */
const CROP = { w: 560, h: 380 };
/** game seconds after the hit for the two crops */
const AT = { marker: 0.06, rest: 0.3 };
const b = await launch();
const errs = [];

/** a still dummy 6 u ahead; returns where its chest is on screen */
const STAGE = (sc) => {
  const g = window.__G,
    f = g.aimYaw;
  const id = window.__ui.dummy(g.pp.x + Math.sin(f) * 6, g.pp.z + Math.cos(f) * 6, sc.hp, true);
  const e = g.enemies.find((k) => k.id === id);
  if (sc.sleeper) {
    e.kind = "sleeper";
    e.state = "aim";
  }
  window.__hitDummy = e.id;
  const chest = e.p
    .clone()
    .setY(e.p.y + 1)
    .project(g.stage.camera);
  return { x: (chest.x * 0.5 + 0.5) * innerWidth, y: (-chest.y * 0.5 + 0.5) * innerHeight };
};
const HIT = (sc) => {
  const g = window.__G,
    e = g.enemies.find((k) => k.id === window.__hitDummy);
  const at = e.p.clone().setY(e.p.y + (sc.crit ? 1.7 : 1));
  const dir = e.p.clone().sub(g.pp).setY(0).normalize();
  window.__combat.damage(e, sc.n, sc.by, dir, sc.crit, at, sc.crit);
  window.__hitT = g.raidT;
};
const reached = (p, t) => p.waitForFunction((t) => window.__G.raidT >= window.__hitT + t, t, { polling: "raf" });

for (const [w, h, tag] of SIZES) {
  for (const [name, sc] of Object.entries(SCENES)) {
    const p = await openRaid(b, errs, { query: "at=-20,100&ts=0.25", w, h });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(2500); // the area banner has gone
    const c = await p.evaluate(STAGE, sc);
    await p.mouse.move(c.x, c.y);
    await p.waitForTimeout(600);
    const cw = (CROP.w * h) / 720,
      ch = (CROP.h * h) / 720;
    const clip = {
      x: Math.max(0, Math.min(w - cw, c.x - cw / 2)),
      y: Math.max(0, Math.min(h - ch, c.y - ch * 0.62)),
      width: cw,
      height: ch,
    };
    await p.evaluate(HIT, sc);
    await reached(p, AT.marker);
    await p.screenshot({ path: `${OUT}/${tag}_${name}_a.png`, clip });
    await p.screenshot({ path: `${OUT}/${tag}_${name}_full.png` });
    await reached(p, AT.rest);
    await p.screenshot({ path: `${OUT}/${tag}_${name}_b.png`, clip });
    await p.close();
  }
}
await b.close();
console.log(`${Object.keys(SCENES).length * SIZES.length} scenes -> ${OUT}`);
if (errs.length) {
  console.log("page errors:", errs.slice(0, 5));
  process.exit(1);
}
