// See-through captures (research/look/seethrough): the hero in the situations the Duckov footage was studied in, at
// the gameplay camera: inside dense forest, behind one tree, behind a wall and a watchtower, behind / inside / aiming
// at a building, aiming across the forest, an animal behind cover. Plus four moving clips with the game clock burnt
// in, because the timing is part of the feel: walking through forest, sweeping the aim along a tree line, walking
// behind the farmhouse, walking into it.
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/seethroughshots.mjs <outdir>
//   [--no-clips] [--no-checks] [--query "&nocap"] [--scale 2]
//   --no-checks: capturing an older build for a before sheet. --scale 2: a Retina screen (the stills come out as PNG).
// It is also the see-through's check. Exit 1 on any page error or failed check:
//   - the hidden hero's silhouette shows behind the watchtower and not in the open
//   - the roof stays on from outside (behind it, or aiming into it) and goes only inside (Moo, 2026-11-28); no part of
//     a building carries the clearing, and moving the aim onto the farmhouse changes none of its pixels
//   - nothing pops: sweeping the aim across a tree line and walking through forest, in small steps under a still
//     camera, no step changes far more of the frame than the usual step does
//   - the fading layer of the plants never writes depth (it would hide the water or a ground marker behind a crown)
import { aimAt as aimPage, openPeaceRaid, screenOf } from "./test-helpers.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import { changed, keep, sweep } from "./pagepixels.mjs";
import { glide, record } from "./pageclip.mjs";

const out = process.argv[2] ?? "/tmp/bv-seethrough/shots";
const noClips = process.argv.includes("--no-clips");
const noChecks = process.argv.includes("--no-checks");
const queryAt = process.argv.indexOf("--query");
const extra = queryAt < 0 ? "" : process.argv[queryAt + 1];
const scaleAt = process.argv.indexOf("--scale");
const scale = scaleAt < 0 ? 1 : Number(process.argv[scaleAt + 1]);
const base = process.env.BASE ?? "http://127.0.0.1:5356";
mkdirSync(out, { recursive: true });
/** the densest walkable forest on the demo map, and the farmhouse (building space centre) */
const FOREST = [13, -17];
const FARM = [-6.5, 12.5];
/** clip speed (u/s): the hero's walk */
const WALK = 4.6;

const { browser, ctx, page, errors } = await openPeaceRaid({ base, extra, scale });
const rig = { ctx, page, out };
/** the part of the page the sweeps compare: the play area clear of the clock, the minimap and the bar (CSS px) */
const PLAY = { x: 240, y: 110, width: 1060, height: 640 };
/** a step of a sweep "pops" when it changes this many times the usual step's share of the play area, plus a floor.
 *  Measured 2026-11-28: a usual step changes 0.2-0.7% (wind, the hero, the fade moving on); switching the whole cutout
 *  off in the middle of a sweep was a 4.1% step */
const POP = { times: 3, floor: 0.004 };

const failed = [];
function check(name, ok, detail) {
  if (noChecks) return;
  console.log(`${ok ? "ok  " : "FAIL"} ${name} ${detail ?? ""}`);
  if (!ok) failed.push(name);
}
/** how many silhouette-coloured pixels lie in the 240 px box round the hero on the page */
async function silhouettePixels() {
  const [hx, hy] = await page.evaluate(() => {
    const g = window.__g;
    const v = g.G.pp
      .clone()
      .setY(g.G.pp.y + 1)
      .project(g.G.stage.camera);
    return [(v.x * 0.5 + 0.5) * innerWidth, (0.5 - v.y * 0.5) * innerHeight];
  });
  await keep(page, "hero", { x: Math.max(0, hx - 120), y: Math.max(0, hy - 120), width: 240, height: 240 });
  return page.evaluate(() => {
    const d = window.__st.hero.data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 2] > 190 && d[i + 1] > 160 && d[i + 2] - d[i] > 80) n++;
    return n;
  });
}
/** the farmhouse's fades: [roof, camera-side walls], 0 = solid, 1 = gone */
const farmFades = () =>
  page.evaluate(() => {
    const h = window.__g.houses.find((q) => q.id === "farmhouse");
    return [h.roof?.value, h.near?.value];
  });
const shot = (n) =>
  scale > 1
    ? page.screenshot({ path: `${out}/${n}.png`, type: "png" })
    : page.screenshot({ path: `${out}/${n}.jpg`, type: "jpeg", quality: 90 });
/** the raid camera's tune object (?tune "camera"): set some of its values, get the old ones back */
function camera(values) {
  return page.evaluate((values) => {
    const tune = globalThis.__cam.CAMERA;
    const old = {};
    for (const [k, v] of Object.entries(values)) {
      old[k] = tune[k];
      tune[k] = v;
    }
    return old;
  }, values);
}
/** did any step of a sweep pop (see POP) */
function popCheck(name, shares) {
  const sorted = [...shares].sort((p, q) => p - q);
  const median = sorted[sorted.length >> 1];
  const worst = sorted[sorted.length - 1];
  const limit = median * POP.times + POP.floor;
  const pct = (v) => (v * 100).toFixed(2) + "%";
  check(name, worst <= limit, `worst step ${pct(worst)}, usual ${pct(median)}, limit ${pct(limit)}`);
  return { name, median, worst };
}
/** put the hero somewhere and let the camera and the fades settle */
async function tp(x, z, settle = 1600) {
  await page.evaluate(([x, z]) => window.__g.tp(x, z), [x, z]);
  await page.waitForTimeout(settle);
}
/** aim the mouse at a ground point */
const aimAt = (x, z) => aimPage(page, x, z);
/** the walkable spot behind the nearest object of a kind, seen from the camera: [x, z] or null */
function behind(kind, from, gap) {
  return page.evaluate(
    ([kind, from, gap]) => {
      const g = window.__g;
      const cam = g.G.stage.camera.position;
      const focus = g.G.pp;
      const dx = focus.x - cam.x;
      const dz = focus.z - cam.z;
      const l = Math.hypot(dx, dz);
      const list = g.level.objects().filter((o) => o[2] === kind);
      list.sort((a, b) => Math.hypot(a[0] - from[0], a[1] - from[1]) - Math.hypot(b[0] - from[0], b[1] - from[1]));
      for (const [ox, oz] of list) {
        const x = ox + (dx / l) * gap;
        const z = oz + (dz / l) * gap;
        if (g.walkable(x, z)) return [x, z, ox, oz];
      }
      return null;
    },
    [kind, from, gap],
  );
}
async function still(name, x, z, aim) {
  await tp(x, z);
  if (aim) await aimAt(aim[0], aim[1]);
  else await aimAt(x + 2, z + 2);
  await shot(name);
  console.log(name, x.toFixed(1), z.toFixed(1));
}

async function stills() {
  await tp(FOREST[0], FOREST[1], 2500);
  await still("01_forest_inside", FOREST[0], FOREST[1]);
  await still("02_forest_aim_across", FOREST[0], FOREST[1], [FOREST[0] + 7, FOREST[1] + 3]);
  const tree = await behind("tree", FOREST, 1.5);
  if (tree) await still("03_behind_tree", tree[0], tree[1]);
  const palm = await behind("palm", [-24, 100], 1.3);
  if (palm) await still("04_behind_palm", palm[0], palm[1]);
  await still("04b_open_beach", -24, 100.4);
  const open = await silhouettePixels();
  check("no silhouette in the open", open < 20, `${open} px`);
  const wall = await behind("wall:stone", [0, 0], 1.2);
  if (wall) await still("05_behind_wall", wall[0], wall[1]);
  const tower = await behind("watchtower", [0, 0], 1.6);
  if (tower) {
    await still("06_behind_tower", tower[0], tower[1]);
    const n = await silhouettePixels();
    check("silhouette behind the watchtower", n > 150, `${n} px`);
  }
  const crate = await behind("crate_stack", [0, 0], 1.1);
  if (crate) await still("07_behind_crates", crate[0], crate[1]);
  // the farmhouse: standing behind it, standing in front and aiming into it, inside it
  await tp(FARM[0], FARM[1] - 12, 1200);
  const back = await page.evaluate(([fx, fz]) => {
    const g = window.__g;
    const cam = g.G.stage.camera.position;
    const dx = g.G.pp.x - cam.x;
    const dz = g.G.pp.z - cam.z;
    const l = Math.hypot(dx, dz);
    for (let d = 4; d < 12; d += 0.5) {
      const x = fx + (dx / l) * d;
      const z = fz + (dz / l) * d;
      const inside = g.houses.some((h) => Math.abs(x - h.p.x) < h.hx + 0.6 && Math.abs(z - h.p.z - 1) < h.hz + 0.6);
      if (!inside && g.walkable(x, z)) return [x, z];
    }
    return null;
  }, FARM);
  if (back) {
    await still("08_behind_house", back[0], back[1]);
    const [roof, walls] = await farmFades();
    check(
      "behind the house: roof stays (Moo: only inside opens it)",
      roof === 0 && walls === 0,
      `roof ${roof} walls ${walls}`,
    );
    await still("09_house_aim_in", 2 * FARM[0] - back[0], 2 * FARM[1] - back[1] + 2, FARM);
    const [roofAim, wallsAim] = await farmFades();
    const aimOk = roofAim === 0 && wallsAim === 0;
    check("aiming into the house from outside: roof stays", aimOk, `roof ${roofAim} walls ${wallsAim}`);
    await aimAt(2 * FARM[0] - back[0] + 6, 2 * FARM[1] - back[1] + 8);
    const [roofAway] = await farmFades();
    check("aiming away from the house: roof still on", roofAway === 0, `roof ${roofAway}`);
  }
  await still("10_inside_house", FARM[0], FARM[1]);
  const [roofIn, wallsIn] = await farmFades();
  const insideOk = roofIn === 1 && wallsIn === 1;
  check("inside the house: roof and camera-side walls gone", insideOk, `roof ${roofIn} walls ${wallsIn}`);
  // an animal behind a tree, the hero off to the side aiming at it
  if (tree) {
    await tp(tree[2] - 6, tree[3] + 1.5, 1500);
    const home = await page.evaluate(
      ([x, z]) => {
        const e = window.__g.G.enemies.find((q) => !q.down);
        if (!e) return null;
        const from = [e.p.x, e.p.z];
        e.p.set(x, e.p.y, z);
        return from;
      },
      [tree[0], tree[1]],
    );
    await aimAt(tree[0], tree[1]);
    await shot("11_animal_behind_tree_aimed");
    // send it home and mend the hero: it must not hunt him through the clips
    await page.evaluate((home) => {
      const g = window.__g.G;
      const e = g.enemies.find((q) => !q.down);
      if (e && home) e.p.set(home[0], e.p.y, home[1]);
      g.hp = Math.max(g.hp, 100);
    }, home);
  }
}

/** Moo's rule, in pixels and in structure: no part of a building carries the clearing, and moving the aim from the
 *  open ground onto the farmhouse changes nothing on it */
async function buildingChecks() {
  const tagged = await page.evaluate(() => {
    let n = 0;
    for (const h of window.__g.houses) h.root.traverse((o) => (n += o.isMesh && o.geometry.attributes.aObj ? 1 : 0));
    return n;
  });
  check("no part of a building carries the clearing", tagged === 0, `${tagged} meshes`);
  const old = await camera({ lead: 0 });
  await tp(FARM[0] + 1, FARM[1] + 9);
  const [hx, hy] = await screenOf(page, FARM[0], FARM[1]);
  const clip = { x: Math.round(hx - 230), y: Math.round(hy - 190), width: 460, height: 300 };
  await aimAt(FARM[0] + 9, FARM[1] + 11);
  await keep(page, "houseAway", clip);
  await aimAt(FARM[0], FARM[1]);
  await keep(page, "houseAimed", clip);
  // the crosshair itself is on the house now: leave its box out
  const cross = [230 - 44, 190 - 44, 230 + 44, 190 + 44].map((v) => v * scale);
  const share = await changed(page, "houseAway", "houseAimed", cross);
  // cloud shadows drift over the roof and the porch plants sway between the two captures (0.5% measured); the
  // clearing over a roof would change most of the box
  check("aiming at the farmhouse changes none of it", share < 0.03, `${(share * 100).toFixed(2)}% of its pixels`);
  await shot("09b_house_hovered");
  await camera(old);
}
/** show or hide everything on the page but the game's canvas (a zone banner sliding in is not a pop) */
const hud = (show) =>
  page.evaluate((show) => {
    for (const el of document.body.children) if (el.tagName !== "CANVAS") el.style.visibility = show ? "" : "hidden";
  }, show);
/** nothing pops: the aim swept across the forest and the hero walked through it, in small steps, the camera still */
async function popChecks() {
  const [fx, fz] = FOREST;
  const old = await camera({ lead: 0, follow: 0, followFiring: 0, heightFollow: 0 });
  await hud(false);
  await tp(fx, fz, 1800);
  const [sx, sy] = await screenOf(page, fx, fz);
  await page.mouse.move(sx - 420, sy - 60);
  await page.waitForTimeout(600);
  const aim = await sweep(page, PLAY, 70, (i) => page.mouse.move(sx - 420 + i * 12, sy - 60 + Math.sin(i / 9) * 80));
  await tp(fx - 3, fz, 900);
  const walk = await sweep(page, PLAY, 70, (i) =>
    page.evaluate(([x, z]) => window.__g.tp(x, z), [fx - 3 + i * 0.09, fz + i * 0.03]),
  );
  await camera(old);
  await hud(true);
  return [
    popCheck("the aim swept across the forest: nothing pops", aim),
    popCheck("a walk in forest: nothing pops", walk),
  ];
}
/** the plants' fading layer blends without writing depth, and there is one beside every batch of tall plants */
async function layerChecks() {
  const layer = await page.evaluate(() => {
    const r = { ghosts: 0, writing: 0, solid: 0 };
    window.__g.G.stage.scene.traverse((o) => {
      if (!o.isMesh || !o.geometry.attributes.aObj) return;
      if (o.name === "plant-ghost") {
        r.ghosts++;
        if (o.material.depthWrite || !o.material.transparent) r.writing++;
      } else r.solid++;
    });
    return r;
  });
  const ok = layer.ghosts > 0 && layer.ghosts === layer.solid && layer.writing === 0;
  check("every plant batch has a fading layer that writes no depth", ok, JSON.stringify(layer));
}

/** a walking clip: the hero starts at the line's first point */
async function walkClip(name, line) {
  await tp(line[0][0], line[0][1], 1500);
  await record(rig, name, () => glide(page, line, WALK));
}
/** the aim swept along ground points (each [x, z]), `seconds` from one to the next, the hero standing */
async function aimClip(name, at, points, seconds) {
  await tp(at[0], at[1], 1500);
  await aimAt(points[0][0], points[0][1]);
  await record(rig, name, async () => {
    for (let k = 1; k < points.length; k++) {
      const [ax, ay] = await screenOf(page, points[k - 1][0], points[k - 1][1]);
      const [bx, by] = await screenOf(page, points[k][0], points[k][1]);
      const steps = Math.round(seconds * 30);
      for (let i = 1; i <= steps; i++) {
        await page.mouse.move(ax + ((bx - ax) * i) / steps, ay + ((by - ay) * i) / steps);
        await page.waitForTimeout(1000 / 30);
      }
    }
  });
}

await stills();
if (!noChecks) {
  await buildingChecks();
  await layerChecks();
  const pops = await popChecks();
  writeFileSync(`${out}/pops.json`, JSON.stringify(pops, null, 1));
}
if (!noClips) {
  await page.mouse.move(900, 380);
  const [fx, fz] = FOREST;
  await walkClip("forest_walk", [
    [fx - 9, fz + 6],
    [fx + 3, fz - 1],
    [fx + 12, fz + 4],
  ]);
  await aimClip(
    "aim_tree_line",
    [fx - 7, fz + 5],
    [
      [fx - 5, fz + 8],
      [fx + 1, fz + 1],
      [fx + 4, fz - 5],
      [fx - 3, fz + 3],
    ],
    1.6,
  );
  const [hx, hz] = FARM;
  await page.mouse.move(900, 380);
  await walkClip("behind_house", [
    [hx - 10, hz - 4],
    [hx - 3, hz - 7.5],
    [hx + 6, hz - 7.5],
    [hx + 11, hz - 2],
  ]);
  await page.evaluate(() => {
    for (const g of window.__g.gates) window.__g.setGate(g.id, true);
  });
  await walkClip("into_house", [
    [hx + 1, hz + 12],
    [hx + 1, hz + 5.5],
    [hx, hz],
    [hx - 3, hz],
  ]);
}
console.log(errors.length ? "errors:\n" + errors.slice(0, 8).join("\n") : "no page errors", "->", out);
if (failed.length) console.log("failed checks:", failed.join("; "));
await browser.close();
process.exit(errors.length || failed.length ? 1 : 0);
