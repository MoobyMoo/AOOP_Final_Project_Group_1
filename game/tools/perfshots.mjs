// Graphics-preset captures (research/perf/PERF_PLAN.md): the same raid frame at Low, Medium and High, a pixel diff of
// High against a build from before the presets (BEFORE_DIST: the look must not move), and the Esc settings plate with
// its Graphics section. The frame is held still with ?ts=0 (no sim steps, G.time stays 0, the camera sits on ?at=).
//   DIST=/tmp/after BEFORE_DIST=/tmp/before BASE=http://bv.localhost OUT=research/perf/shots \
//     node --import ./tools/routed.mjs tools/perfshots.mjs
import { chromium } from "playwright-core";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, extname, normalize } from "node:path";
const BASE = process.env.BASE ?? "http://bv.localhost", OUT = process.env.OUT ?? "/tmp/bv-perfshots";
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"] });
const VIEWS = [["yard", "4,19"], ["mangrove", "44,63"], ["grotto", "170,27"]];
const BEFORE = BASE.replace("://", "://before."), MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".glb": "model/gltf-binary", ".woff2": "font/woff2", ".woff": "font/woff", ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav" };
/** the before build answers on its own origin, straight from BEFORE_DIST (tools/routed.mjs serves DIST on BASE) */
async function serveBefore(route) {
  const u = new URL(route.request().url()), rel = normalize(decodeURIComponent(u.pathname)).replace(/^(\.\.[/\\])+/, ""), file = join(process.env.BEFORE_DIST, rel);
  try { await route.fulfill({ body: await readFile(file), contentType: MIME[extname(file)] ?? "application/octet-stream" }); } catch { await route.fulfill({ status: 404, body: "" }); }
}
async function frame(q, file, base = BASE) {
  const p = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  if (base === BEFORE) await p.route(BEFORE + "/**", serveBefore);
  await p.goto(`${base}/game.html?fresh=1&raid=1&dev&seed=4242&ts=0&fixdpr&notutorial${q}`);
  await p.waitForFunction(() => window.__g?.G?.scene === "raid", null, { timeout: 120000 });
  await p.evaluate(() => { document.querySelectorAll(".h3-banner, .h3-toast").forEach((e) => e.remove()); });
  await p.waitForTimeout(1500);
  const buf = await p.screenshot({ path: file }); await p.close(); return buf;
}
/** mean absolute difference per channel (0-255) and the share of pixels off by more than 8 on any channel */
async function diff(a, b) {
  const p = await browser.newPage();
  const r = await p.evaluate(async ([a, b]) => {
    const load = (s) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = "data:image/png;base64," + s; });
    const [ia, ib] = await Promise.all([load(a), load(b)]); const c = new OffscreenCanvas(ia.width, ia.height), x = c.getContext("2d");
    x.drawImage(ia, 0, 0); const da = x.getImageData(0, 0, ia.width, ia.height).data; x.drawImage(ib, 0, 0); const db = x.getImageData(0, 0, ia.width, ia.height).data;
    let sum = 0, off = 0; for (let i = 0; i < da.length; i += 4) { const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2])); sum += Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]); if (d > 8) off++; }
    return { mean: +(sum / (da.length / 4 * 3)).toFixed(3), offShare: +(off / (da.length / 4)).toFixed(5) };
  }, [a.toString("base64"), b.toString("base64")]);
  await p.close(); return r;
}
const report = { presets: [], highVsBefore: [] };
for (const [name, at] of VIEWS) {
  for (const t of ["low", "medium", "high"]) { await frame(`&gfx=${t}&at=${at}`, join(OUT, `${name}_${t}.png`)); report.presets.push(`${name}_${t}.png`); }
  if (process.env.BEFORE_DIST) {
    // the routed server reads DIST; the before build is served from its own origin by a second route
    const before = await frame(`&at=${at}`, join(OUT, `${name}_before.png`), BEFORE);
    const after = await readFile(join(OUT, `${name}_high.png`));
    const again = await frame(`&gfx=high&at=${at}`, join(OUT, `${name}_high_again.png`));
    report.highVsBefore.push({ view: name, vsBefore: await diff(before, after), runToRun: await diff(after, again) });
  }
}
// the settings plate: Graphics at the preset, then Custom settings open
{
  const p = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await p.goto(`${BASE}/game.html?fresh=1&raid=1&dev&seed=4242&notutorial&at=4,19`);
  await p.waitForFunction(() => window.__g?.G?.scene === "raid", null, { timeout: 120000 }); await p.waitForTimeout(1500);
  await p.keyboard.press("Escape"); await p.waitForSelector(".set3"); await p.waitForTimeout(300);
  await p.locator(".set3").screenshot({ path: join(OUT, "settings_graphics.png") });
  await p.click('.set3 button[data-preset="medium"]'); await p.waitForTimeout(300);
  await p.locator(".set3 details.gfxmore summary").click(); await p.waitForTimeout(200);
  await p.locator(".set3 details.gfxmore").scrollIntoViewIfNeeded();
  await p.screenshot({ path: join(OUT, "settings_custom.png") });
  report.settings = await p.evaluate(() => ({ preset: window.__perf?.gfxState?.preset ?? JSON.parse(localStorage.getItem("bv_gfx") ?? "{}").preset, rows: [...document.querySelectorAll(".set3 .gfx .srow b")].map((b) => b.textContent) }));
  await p.close();
}
await writeFile(join(OUT, "report.json"), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
await browser.close();
