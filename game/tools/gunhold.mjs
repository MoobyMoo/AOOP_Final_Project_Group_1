// How does the monkey hold each gun? Pictures and numbers of every held state at the game camera, on the built game.
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/gunhold.mjs --out DIR
//   [--only id,id] [--all] [--states name,name] [--zoom 3]
// Moo 2026-11-28: "the way he holds all kinds of guns requires improvement u should check how duckov does it".
// For one gun of each class (--all: every gun) the player is given it the real way and held in each state below through
// the real render pass (dev/holdshot.ts), aiming four ways against the camera: at it, away from it and across it,
// because a level gun aimed at the camera reads as pointing at the ground. Each picture is the game's own frame at the
// game camera, cut out around the monkey; DIR/facts.json has the numbers beside it (the barrel against the aim, the
// off hand's distance from its place on the gun, the muzzle's place). tools/gunhold_sheet.py lays two runs side by
// side (before and after) with a reference column.
import fs from "node:fs";
import { holdGun, launch, openRaid } from "./raidpage.mjs";
import { BUSY_STATES, READY_STATES } from "./gunstates.mjs";
const arg = (k) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : null);
const OUT = arg("--out") ?? "/tmp/bv-gunhold";
const ONLY = arg("--only")?.split(",") ?? null;
const ONLY_STATES = arg("--states")?.split(",") ?? null;
const ZOOM = Number(arg("--zoom") ?? 3);
/** the cut-out around the monkey, canvas pixels before the zoom */
const BOX = 150;
fs.mkdirSync(OUT, { recursive: true });
const PI = Math.PI;
/** one gun per class, the picture set a reviewer can take in at once */
const CLASS_PICK = ["kingpin45", "peel_sprayer", "bootleg_rifle", "pipe_dream", "bean_counter", "hostile_takeover"];
const STATES = { ...READY_STATES, ...BUSY_STATES };
/** the aim against the camera: 0 = at the camera (down the screen), then a quarter turn each */
const AIMS = { toward: 0, right: PI / 2, away: PI, left: -PI / 2 };

const b = await launch();
const errs = [];
const p = await openRaid(b, errs, { w: 1280, h: 800, hide: [".toast3", ".h3"] });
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
  for (const [name, { frames, ...state }] of states) {
    facts[id].states[name] = {};
    for (const [aimName, turn] of Object.entries(AIMS)) {
      const shot = await p.evaluate(
        ({ state, frames, turn, box, zoom }) => {
          const G = window.__g.G,
            me = G.players[0],
            cam = G.stage.camera.position,
            aim = Math.atan2(cam.x - me.pp.x, cam.z - me.pp.z) + turn;
          const f = window.__ui.holdShot({ ...state, aim }, frames);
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
        { state, frames, turn, box: BOX, zoom: ZOOM },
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
console.log(`gunhold: ${ids.length} guns x ${states.length} states x 4 aims -> ${OUT}; ${errs.length} page errors`);
if (errs.length) console.log(errs.slice(0, 5).join("\n"));
process.exit(errs.length ? 1 : 0);
