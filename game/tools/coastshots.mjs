// Coast and map captures (organic coast pass): the M map at its fitted zoom and zoomed into the plantation, the
// corner minimap, the beach coast, the cove, the north border, the area borders and the anchored ship from the
// gameplay camera.
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/coastshots.mjs <outdir>
// Or against a server: BASE=http://127.0.0.1:5356 node tools/coastshots.mjs <outdir> (never 5318 or 5340).
// Exit 1 on any page error.
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
const out = process.argv[2] ?? "/tmp/bv-coast/shots";
const base = process.env.BASE ?? "http://127.0.0.1:5356";
if (["5318", "5340"].includes(new URL(base).port)) throw new Error("ports 5318 and 5340 are not ours");
mkdirSync(out, { recursive: true });

/** gameplay camera views (the minimap is in the corner of each): name -> where the hero stands */
const VIEWS = {
  beach_coast: [-4, 104],
  beach_east: [30, 106],
  beach_spit: [-16, 112],
  cove: [-86, 100],
  cove_wide: [-92, 104],
  headland: [-102, 110],
  north_border_west: [-88, 18],
  north_border_camp: [-62, 16],
  north_border_ridge: [-24, 4],
  west_edge: [-92, 40],
  west_inlet: [-90, 60],
  ship_cove: [-88, 106.5],
  ship_beach: [-72, 113.5],
  border_palm_yard: [-12, 58],
  border_camp_edge: [-43, 30],
  border_beach_grass: [-20, 88],
  border_plantation_west: [-20, 18],
};
const GPU = ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"];
const b = await chromium.launch({ executablePath: "/usr/bin/chromium", args: GPU });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
const errs = [];
p.on("pageerror", (e) => errs.push(String(e)));
p.on("console", (m) => {
  if (m.type() === "error" && !m.text().includes("404")) errs.push(m.text());
});
await p.goto(`${base}/game.html?fresh=1&raid=1&peace=1&dev=1&seed=4242`);
await p.waitForFunction(() => window.__g?.world?.() && window.__map, null, { timeout: 120000 });
await p.waitForTimeout(2500);

async function tp(x, z, settle = 1800) {
  await p.evaluate(([x, z]) => window.__g.tp(x, z), [x, z]);
  await p.waitForTimeout(settle);
}
const shot = (n) => p.screenshot({ path: `${out}/${n}.jpg`, type: "jpeg", quality: 88 });
/** the plantation's label on screen, if it is shown (runs in the page) */
function plantationLabel() {
  const shown = (e) => /Plantation/.test(e.textContent) && e.style.display !== "none";
  const l = [...document.querySelectorAll(".mv3 .lab")].find(shown);
  if (!l) return null;
  const r = l.getBoundingClientRect();
  return [r.x + r.width / 2, r.y + r.height / 2];
}
/** drag a point on the map to the middle of the screen */
async function dragToMiddle([x, y]) {
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move((x + 960) / 2, (y + 560) / 2, { steps: 6 });
  await p.mouse.move(960, 560, { steps: 6 });
  await p.mouse.up();
}

for (const [n, [x, z]] of Object.entries(VIEWS)) {
  await tp(x, z);
  await shot(n);
}
// the minimap alone (clip round its circle), standing on the beach
await tp(-6, 99);
const mm = await p.$(".mm3");
if (mm) await mm.screenshot({ path: `${out}/minimap.png` });
// the M map: fitted, then zoomed toward the plantation
await p.keyboard.press("KeyM");
await p.waitForTimeout(1200);
await shot("map_default");
// wheel zoom keeps the view centre: zoom in, then drag the plantation's label to the middle of the screen
await p.mouse.move(960, 540);
for (let i = 0; i < 7; i++) {
  await p.mouse.wheel(0, -120);
  await p.waitForTimeout(90);
}
await p.waitForTimeout(400);
const lab = await p.evaluate(plantationLabel);
if (lab) await dragToMiddle(lab);
await p.waitForTimeout(600);
await shot("map_plantation");
await p.keyboard.press("KeyM");
console.log(errs.length ? "errors:\n" + errs.slice(0, 8).join("\n") : "no page errors", "->", out);
await b.close();
process.exit(errs.length ? 1 : 0);
