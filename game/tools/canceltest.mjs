// Every timed action says how to stop it (Moo, 2026-11-28: "duckov is able to cancel using something like the health
// packs the food and stuff mid using right"). Duckov puts "[X] Cancel" under the action bar (research/duckov-footage
// frames/reload, NloRvSN2O0I 18:00-18:05): a keycap and the word. Here a heal and a reload are started in a raid; the
// prompt must be on screen with the word Cancel and the key the player has bound (read from the prompt itself, as a
// player would), and pressing that key must stop the action without using the item. The pad shows its own glyph, and
// that button cancels too. Duckov's other rule holds as well (CODE_FINDINGS 2.4: a dash outranks item use; walking
// doesn't stop it).
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/canceltest.mjs
import { chromium } from "playwright-core";
import { PAD_SHIM, createChecks, launchGame, padTap, pollPage } from "./test-helpers.mjs";

const BASE = process.env.BASE ?? "http://bv.localhost";
const b = await launchGame(chromium);
const checks = createChecks();
const log = checks.log;
const errs = [];
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on("pageerror", (e) => errs.push(String(e)));
await p.addInitScript(PAD_SHIM);
await p.goto(`${BASE}/game.html?fresh&raid&dev&notutorial&peace&nofauna`);
await p.waitForFunction(() => window.__ui && window.__G?.scene === "raid", null, { timeout: 90000 });
await p.waitForTimeout(1500);
const G = (fn, arg) => p.evaluate(fn, arg);

/** the cancel prompt as the player sees it: shown, its words, its key's text, the pad button it names */
const prompt = () =>
  G(() => {
    const act = document.querySelector(".h3-act");
    if (!act || getComputedStyle(act).display === "none") return null;
    // the cancel line (its own row under the bar), else wherever the cancel key sits on the action bar
    const el = act.querySelector(".h3-cancel") ?? act.querySelector('[data-cap="cancel"]')?.parentElement ?? act;
    const k = el.querySelector('[data-cap="cancel"]');
    const kr = k?.getBoundingClientRect();
    // the words' rendered height (the HUD is scaled to the window, so computed font sizes don't tell)
    const range = document.createRange();
    range.selectNodeContents(el);
    const words = [...range.getClientRects()].map((r) => r.height).filter((h) => h > 0);
    return {
      shown: getComputedStyle(act).visibility !== "hidden" && !!kr && kr.width > 0,
      text: el.textContent.replace(/\s+/g, " ").trim(),
      key: k?.hidden ? "" : (k?.textContent ?? "").trim(),
      pad: k?.getAttribute("aria-label") ?? "",
      px: words.length ? Math.max(...words) : 0,
    };
  });
const healing = () => G(() => !!window.__G.useItem);
const smoothies = () => G(() => window.__G.pack.filter((i) => window.__ui.itemType(i) === "smoothie").length);
async function startHeal() {
  await G(() => {
    window.__ui.give("smoothie");
    window.__G.hp = 40;
  });
  await p.keyboard.press("q");
  return pollPage(p, () => !!window.__G.useItem, null, 1000);
}
/** a key name from the prompt's keycap ("X", "Space", "Mouse 4") to what keyboard.press wants */
const KEYS = { Space: "Space", Esc: "Escape", Tab: "Tab", Shift: "Shift", Ctrl: "Control", Alt: "Alt" };
const keyOf = (t) => KEYS[t] ?? (t.length === 1 ? t.toLowerCase() : t);

// ---- a heal: the prompt says Cancel with its key; that key stops it, the smoothie stays in the pack
{
  const started = await startHeal();
  const have = await smoothies();
  const pr = await prompt();
  log(started, "Q starts drinking a smoothie");
  log(!!pr?.shown && /\bCancel\b/.test(pr.text), "the action bar shows a Cancel prompt", JSON.stringify(pr));
  // Duckov's "Cancel" is about 1.7% of the screen's height (frames/reload): 12 px at 720p
  log(!!pr && pr.px >= 12, "the prompt is legible at 720p (12 px or more)", `${pr?.px} px`);
  log(!!pr?.key, "the prompt names the key", pr?.key);
  if (pr?.key) await p.keyboard.press(keyOf(pr.key));
  await p.waitForTimeout(200);
  log(
    !(await healing()) && (await smoothies()) === have && (await G(() => window.__G.hp)) === 40,
    "the prompt's key cancels: no heal, the smoothie kept",
  );
}
// ---- walking doesn't stop a heal; a dodge does (Duckov: dash outranks item use)
{
  await startHeal();
  await p.keyboard.down("KeyD");
  await p.waitForTimeout(400);
  await p.keyboard.up("KeyD");
  log(await healing(), "walking keeps the heal going");
  await p.keyboard.press("Space");
  await p.waitForTimeout(150);
  log(!(await healing()), "a dodge cancels the heal");
  await p.waitForTimeout(800);
}
// ---- a reload shows the same prompt
{
  await G(() => {
    window.__G.mag = 1;
    window.__ui.hud.ammo();
  });
  await p.keyboard.press("r");
  await pollPage(p, () => window.__G.reloadT >= 0, null, 1000);
  const pr = await prompt();
  log(!!pr?.shown && /\bCancel\b/.test(pr.text), "a reload shows the Cancel prompt too", JSON.stringify(pr));
  if (pr?.key) await p.keyboard.press(keyOf(pr.key));
  await p.waitForTimeout(150);
  log((await G(() => window.__G.reloadT)) < 0, "its key cancels the reload");
}
// ---- the pad: its glyph on the prompt, and that button cancels
{
  await G(() => {
    window.__pad.axes = [0.3, 0, 0, 0];
    window.__pad.timestamp++;
  });
  await p.waitForTimeout(200);
  await G(() => {
    window.__pad.axes = [0, 0, 0, 0];
    window.__pad.timestamp++;
  });
  await p.waitForTimeout(300);
  await G(() => {
    window.__ui.give("smoothie");
    window.__G.hp = 40;
  });
  await padTap(p, 4); // LB: Heal on the pad (core/bindings-data.ts)
  const started = await pollPage(p, () => !!window.__G.useItem, null, 1000);
  const pr = await prompt();
  log(
    started && !!pr?.shown && /\bCancel\b/.test(pr.text) && /pad|D-pad|down/i.test(pr.pad),
    "with the pad, the prompt shows the pad's Cancel button",
    JSON.stringify(pr),
  );
  await padTap(p, 13);
  log(!(await healing()), "the pad's Cancel button stops the heal");
}
log(!errs.length, "no page errors", errs.slice(0, 3).join(" | "));
console.log(`\n${checks.failed ? "FAILED" : "ok"}: ${checks.failed} failed`);
await b.close();
process.exit(checks.failed ? 1 : 0);
