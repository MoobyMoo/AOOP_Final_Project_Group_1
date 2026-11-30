// Graphics presets end to end with real mouse and keys (G1.5 row 56; DUCKOV_PLAYER_PAIN.md F10: presets persist across
// sessions and reloads). The Esc plate's preset buttons, Custom settings, the render-scale slider and Detect, then a
// reload after each to see the choice come back applied (shadow map, grass, pixel ratio, the reduced-transparency
// class), and a ?gfx override that must not overwrite it.
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/gfxtest.mjs
import { chromium } from "playwright-core";

const BASE = process.env.BASE ?? "http://127.0.0.1:5352";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
const args = ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"];
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", args });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
let failed = 0;
const log = (ok, name, note = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${note ? "  " + note : ""}`);
};
const G = (fn, arg) => page.evaluate(fn, arg);
const QUERY = "dev&perf&notutorial&seed=4242";

async function open(extra = "") {
  await page.goto(`${BASE}/game.html?raid=1&${QUERY}${extra}`);
  const inRaid = () => window.__g?.G?.scene === "raid" && window.__perf?.gfxState;
  await page.waitForFunction(inRaid, null, { timeout: 120000 });
  await page.waitForTimeout(800);
}
/** what the page is running with right now */
function state() {
  return G(() => {
    const G = window.__G;
    const r = G.stage.renderer;
    let grass = 0;
    G.stage.scene.traverse((o) => {
      if (o.name === "grass" && o.isInstancedMesh) grass += o.count;
    });
    const stored = JSON.parse(localStorage.getItem("bv_gfx") ?? "null");
    return {
      preset: window.__perf.gfxState.preset,
      bloom: window.__perf.gfx.bloom,
      renderScale: window.__perf.gfx.renderScale,
      shadowMap: G.stage.sun.shadow.mapSize.x,
      grass,
      width: r.domElement.width,
      reduced: document.documentElement.classList.contains("reduced-transparency"),
      stored,
    };
  });
}
async function plate() {
  await page.keyboard.press("Escape");
  await page.click('.set3 [data-tab="graphics"]'); // UI v6: the pause screen's Settings are in tabs
  await page.waitForSelector(".set3 .rows.gfx");
}
async function closePlate() {
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
}

// ---- a first launch under automation keeps High (the capture baseline)
await page.goto(`${BASE}/game.html?fresh=1&raid=1&${QUERY}`);
await page.waitForFunction(() => window.__g?.G?.scene === "raid" && window.__perf?.gfxState, null, { timeout: 120000 });
const high = await state();
const isHigh = high.preset === "high" && high.shadowMap === 4096 && !high.reduced;
log(isHigh, "a first launch runs High", JSON.stringify(high));

// ---- Low from the Esc plate, then a reload
await plate();
await page.click('.set3 button[data-preset="low"]');
await page.waitForTimeout(300);
const low = await state();
log(low.preset === "low" && low.shadowMap === 2048 && !low.bloom, "Low applies at once", JSON.stringify(low));
log(low.reduced, "Low turns on reduced transparency (html.reduced-transparency)");
log(low.grass < high.grass * 0.6, "Low draws about half the grass", `${high.grass} -> ${low.grass}`);
const pressed = await page.getAttribute('.set3 button[data-preset="low"]', "aria-pressed");
log(pressed === "true", "the plate shows Low pressed");
await closePlate();
await open();
const lowAgain = await state();
log(lowAgain.preset === "low" && lowAgain.shadowMap === 2048 && lowAgain.grass === low.grass, "Low survives a reload");
log(lowAgain.stored?.preset === "low", "bv_gfx holds the choice", JSON.stringify(lowAgain.stored));

// ---- one Custom setting, a slider with the keyboard, then a reload
await plate();
await page.click(".set3 details.gfxmore summary");
await page.click('.set3 button[data-g="bloom"]');
await page.waitForTimeout(200);
const custom = await state();
log(custom.preset === "custom" && custom.bloom, "turning Bloom on makes the choice Custom");
log((await page.locator('.set3 button[role="radio"][disabled]').count()) === 1, "the plate shows Custom");
await page.focus('.set3 input[data-g="renderScale"]');
await page.keyboard.press("ArrowLeft");
await page.locator('.set3 input[data-g="renderScale"]').dispatchEvent("change");
await page.waitForTimeout(300);
const scaled = await state();
log(
  Math.abs(scaled.renderScale - 0.95) < 1e-9 && scaled.width < custom.width,
  "render scale 95% shrinks the 3D view",
  `${custom.width} -> ${scaled.width} px`,
);
await closePlate();
await open();
const customAgain = await state();
const kept = customAgain.preset === "custom" && customAgain.bloom && Math.abs(customAgain.renderScale - 0.95) < 1e-9;
log(kept, "Custom settings survive a reload", JSON.stringify(customAgain));

// ---- a URL override runs for one load and is not saved
await open("&gfx=medium");
const medium = await state();
log(medium.preset === "medium" && medium.shadowMap === 2048 && medium.bloom, "?gfx=medium runs Medium");
await open();
log((await state()).preset === "custom", "and the saved Custom choice is still there after it");

// ---- Detect picks a preset and remembers what it found
await plate();
await page.click('.set3 button[data-a="detect"]');
const detected = () => !!JSON.parse(localStorage.getItem("bv_gfx") ?? "{}").detected;
await page.waitForFunction(detected, null, { timeout: 10000 });
const det = await state();
log(det.stored.detected?.tier === det.preset, "Detect adopts what it found", JSON.stringify(det.stored.detected));
const note = await page.locator(".set3 .srow.presets small").innerText();
log(/Auto-detected/.test(note), "the plate says what was detected", note);
await closePlate();

log(errors.length === 0, "no page errors", errors.join(" | "));
await browser.close();
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
