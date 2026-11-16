// Level-design captures (DEMO_LEVEL_DESIGN.md): the raw surface map bake with its world frame (the base layer the
// plan image is drawn over), the M map at its fitted zoom, and the lint's blockout SVG.
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/levelshots.mjs <outdir>
// Writes <outdir>/bake_surface.png, bake_surface.json (minX, maxX, minZ, maxZ, w, h, ppu), map_default.jpg and
// blockout.svg. Exit 1 on any page error.
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync } from "node:fs";

const out = process.argv[2] ?? "/tmp/bv-level/shots";
const base = process.env.BASE ?? "http://127.0.0.1:5356";
if (["5318", "5340"].includes(new URL(base).port)) throw new Error("ports 5318 and 5340 are not ours");
mkdirSync(out, { recursive: true });

const GPU = ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"];
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", args: GPU });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => {
  if (m.type() === "error" && !m.text().includes("404")) errors.push(m.text());
});
await page.goto(`${base}/game.html?fresh=1&raid=1&peace=1&dev=1&seed=4242`);
await page.waitForFunction(() => window.__g?.world?.() && window.__map, null, { timeout: 120000 });
await page.waitForTimeout(2500);

// the M map once, so the bake exists
await page.keyboard.press("KeyM");
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/map_default.jpg`, type: "jpeg", quality: 90 });
const bake = await page.evaluate(() => {
  const img = window.__map.imgs?.surface ?? window.__map.imgs?.[0];
  if (!img) return null;
  return {
    png: img.canvas.toDataURL("image/png"),
    frame: { minX: img.minX, maxX: img.maxX, minZ: img.minZ, maxZ: img.maxZ, w: img.w, h: img.h, ppu: img.ppu },
  };
});
await page.keyboard.press("KeyM");
if (bake) {
  writeFileSync(`${out}/bake_surface.png`, Buffer.from(bake.png.split(",")[1], "base64"));
  writeFileSync(`${out}/bake_surface.json`, JSON.stringify(bake.frame, null, 1));
} else {
  errors.push("no surface bake on window.__map.imgs");
}
const svg = await page.evaluate(() => window.__g.svg?.());
if (svg) writeFileSync(`${out}/blockout.svg`, svg);
console.log(errors.length ? "errors:\n" + errors.slice(0, 8).join("\n") : "no page errors", "->", out);
await browser.close();
process.exit(errors.length ? 1 : 0);
