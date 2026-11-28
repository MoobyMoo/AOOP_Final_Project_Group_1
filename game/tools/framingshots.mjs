// Camera framing captures (research/look/seethrough/v2): the same four scenes (beach, jungle, the farm's houses, the
// boss yard) at each camera given on the command line, with the numbers a lower pitch can break printed beside them:
// the hero's share of the screen height, how far the fog has come in at the top of the frame, and whether the sun's
// shadow box still covers the corners of the view.
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/framingshots.mjs <outdir>
//   [--cams 55/40/24,45/40/24]   pitch/distance/FOV, optionally /lead/leadMax    [--gfx high]   [--size 1600x900]
// With no --cams it captures the game's own camera and checks it is the one render/stage.ts names (GAME_CAMERA): the
// raid once kept its own copy of the pitch and ignored a change to the other. Exit 1 on a page error or a failed check.
import { mkdirSync, writeFileSync } from "node:fs";
import { aimAt, openPeaceRaid } from "./test-helpers.mjs";

const out = process.argv[2] ?? "/tmp/bv-framing";
const arg = (k) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : null);
const cams = (arg("--cams") ?? "game").split(",");
const gfx = arg("--gfx");
const [width, height] = (arg("--size") ?? "1600x900").split("x").map(Number);
const base = process.env.BASE ?? "http://127.0.0.1:5356";
mkdirSync(out, { recursive: true });
/** where the hero stands and what he aims at: [x, z, aim x, aim z] */
const SCENES = {
  beach: [-24, 100.4, -20, 96],
  jungle: [13, -17, 17, -20],
  houses: [2.5, 20.5, -2, 16],
  bossyard: [3, 44, 1, 48.5],
};
const { browser, page, errors } = await openPeaceRaid({ base, width, height, extra: gfx ? "&gfx=" + gfx : "" });

/** set the raid camera (the ?tune "camera" object) */
function setCamera(spec) {
  if (spec === "game") return;
  const [pitch, dist, fov, lead, leadMax] = spec.split("/").map(Number);
  return page.evaluate(
    (c) => {
      const tune = globalThis.__cam.CAMERA;
      for (const [k, v] of Object.entries(c)) if (Number.isFinite(v)) tune[k] = v;
    },
    { pitch, dist, fov, lead, leadMax },
  );
}
/** the numbers behind a frame: the camera as it really is, the hero's size, the fog and the shadow box */
function measure() {
  return page.evaluate(() => {
    const g = window.__g.G;
    const stage = g.stage;
    const cam = stage.camera;
    const dir = cam.getWorldDirection(cam.position.clone());
    const ndcOf = (x, y, z) => cam.position.clone().set(x, y, z).project(cam);
    const p = g.pp;
    const tall = g.players?.[0]?.rig?.bounds?.height ?? 2;
    const heroShare = (ndcOf(p.x, p.y + tall, p.z).y - ndcOf(p.x, p.y, p.z).y) / 2;
    // the ground under a screen point, and how much fog lies on it
    const fog = stage.scene.fog;
    const groundAt = (nx, ny) => {
      const far = cam.position.clone().set(nx, ny, 0.5).unproject(cam).sub(cam.position);
      const t = (p.y - cam.position.y) / far.y;
      return t > 0 ? cam.position.clone().addScaledVector(far, t) : null;
    };
    const fogAt = (nx, ny) => {
      const hit = groundAt(nx, ny);
      if (!hit) return 1;
      const d = hit.distanceTo(cam.position);
      return Math.max(0, Math.min(1, (d - fog.near) / (fog.far - fog.near)));
    };
    // the shadow box in light space, and how far outside it the view's top corners fall (u; 0 = covered)
    const sc = stage.sun.shadow.camera;
    sc.updateMatrixWorld();
    const inverse = sc.matrixWorldInverse;
    let spill = 0;
    for (const nx of [-1, 1]) {
      for (const ny of [-1, 1]) {
        const hit = groundAt(nx, ny);
        if (!hit) continue;
        const l = hit.applyMatrix4(inverse);
        spill = Math.max(spill, Math.abs(l.x) - sc.right, Math.abs(l.y) - sc.top);
      }
    }
    const far = groundAt(0, 1);
    return {
      pitch: +((Math.asin(-dir.y) * 180) / Math.PI).toFixed(2),
      fov: cam.fov,
      dist: stage.cam.dist,
      heroShare: +(heroShare * 100).toFixed(2),
      fogTopCentre: +fogAt(0, 1).toFixed(3),
      fogTopCorner: +fogAt(1, 1).toFixed(3),
      groundAhead: far ? +Math.hypot(far.x - p.x, far.z - p.z).toFixed(1) : null,
      shadowBox: [sc.right, +sc.top.toFixed(1)],
      shadowSpill: +Math.max(0, spill).toFixed(1),
    };
  });
}
const rows = [];
for (const [scene, [x, z, ax, az]] of Object.entries(SCENES)) {
  for (const spec of cams) {
    await setCamera(spec);
    await page.evaluate(([x, z]) => window.__g.tp(x, z), [x, z]);
    await page.waitForTimeout(1500);
    await aimAt(page, ax, az, 1400);
    const name = `${scene}_${spec.replaceAll("/", "-")}`;
    await page.screenshot({ path: `${out}/${name}.png`, type: "png" });
    const m = await measure();
    rows.push({ scene, cam: spec, ...m });
    console.log(name, JSON.stringify(m));
  }
}
writeFileSync(`${out}/framing.json`, JSON.stringify(rows, null, 1));

const failed = [];
if (cams.length === 1 && cams[0] === "game") {
  const want = await page.evaluate(() => globalThis.__cam.GAME_CAMERA);
  for (const r of rows) {
    const ok = Math.abs(r.pitch - want.pitch) < 0.6 && r.dist === want.dist && r.fov === want.fov;
    console.log(
      `${ok ? "ok  " : "FAIL"} ${r.scene}: the raid camera is GAME_CAMERA (pitch ${r.pitch} of ${want.pitch})`,
    );
    if (!ok) failed.push(r.scene);
  }
}
console.log(errors.length ? "errors:\n" + errors.slice(0, 8).join("\n") : "no page errors", "->", out);
await browser.close();
process.exit(errors.length || failed.length ? 1 : 0);
