// Scripted capture: node tools/shot.mjs <url> <out.png> [waitMs] [evalJS]
// Prints the actual renderer so hardware and software captures can be distinguished.
import { chromium } from "playwright-core";
import { launchBrowser } from "./browser-options.mjs";
const [url, out, wait = "2500", js] = process.argv.slice(2);
const usage = "Usage: node tools/shot.mjs <url> <out.png> [waitMs] [evalJS]";
if (process.argv.length === 3 && url === "--help") {
  console.log(usage);
  process.exit(0);
}
const waitMs = Number(wait);
if (!url || !out || !Number.isFinite(waitMs) || waitMs < 0 || process.argv.length > 6) throw new Error(usage);
const b = await launchBrowser(chromium, { softwareFallback: true });
try {
  const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("console", (m) => {
    if (m.type() === "error") errs.push(m.text());
  });
  await p.goto(url);
  await p.waitForTimeout(waitMs);
  if (js) console.log(JSON.stringify(await p.evaluate(js)));
  await p.screenshot({ path: out });
  console.log(
    "renderer:",
    await p.evaluate(() => {
      const g = document.createElement("canvas").getContext("webgl2");
      if (!g) return "unavailable";
      const d = g.getExtension("WEBGL_debug_renderer_info");
      return d ? g.getParameter(d.UNMASKED_RENDERER_WEBGL) : "?";
    }),
  );
  if (errs.length) console.log("ERRORS:", errs.join("\n"));
} finally {
  await b.close();
}
