// The built game opened in a quiet raid for the capture and check tools (arsenalshots.mjs, gunclip.mjs): no enemies,
// no fauna, the dev hooks on, the banners out of the way. Run through tools/routed.mjs (DIST + BASE).
import { chromium } from "playwright-core";

export const BASE = process.env.BASE ?? "http://127.0.0.1:5359";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");

export const launch = () =>
  chromium.launch({
    executablePath: "/usr/bin/chromium",
    args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
  });

/** a page in a fresh peaceful raid; page errors are pushed to errs; hide: more selectors to take off the screen */
export async function openRaid(browser, errs, { query = "", w = 1920, h = 1080, hide = [] } = {}) {
  const p = await browser.newPage({ viewport: { width: w, height: h } });
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto(`${BASE}/game.html?fresh=1&raid=1&dev&peace=1&nofauna=1&${query}`);
  await p.waitForFunction(() => window.__g?.G?.scene === "raid" && window.__ui, null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  await p.evaluate(
    (sel) => {
      for (const c of sel) {
        const el = document.querySelector(c);
        if (el) el.style.display = "none";
      }
    },
    [".h3-banner", ".h3-help", ...hide],
  );
  return p;
}

/** put a gun in the player's hand the real way: the Kingpin is gun 1, any other goes to gun 2 and is drawn */
export const holdGun = (p, id) =>
  p.evaluate((gun) => {
    if (gun !== "kingpin45") window.__ui.gun2(gun);
    window.__arsenal.switchTo(gun === "kingpin45" ? 0 : 1);
    window.__g.G.drawT = 1;
  }, id);
