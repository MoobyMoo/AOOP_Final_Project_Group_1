// Pause > Settings > Controls (UI v6 phase 1; mockup scene "Pause: Controls"), with real mouse and keys and a shimmed
// pad: rebind a key and see the HUD keycap follow, Q on Reload raises the conflict (Swap and Cancel), Esc cancels
// listening, Reset to defaults, the binding survives a reload of the page and works in play, a controller rebind by
// button press, the dead zone and aim sensitivity saved, and the new key actually reloads.
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/controlstest.mjs
import { chromium } from "playwright-core";
const BASE = process.env.BASE ?? "http://bv.localhost";
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
let failed = 0,
  passed = 0;
const log = (ok, what, extra = "") => {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${extra ? "  " + extra : ""}`);
};
const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 } });
await ctx.addInitScript(() => {
  const button = () => ({ pressed: false, touched: false, value: 0 });
  window.__pad = {
    id: "DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)",
    index: 0,
    connected: true,
    mapping: "standard",
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, button),
    timestamp: 0,
  };
  navigator.getGamepads = () => [window.__pad, null, null, null];
});
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(String(e)));
p.on("console", (m) => {
  if (m.type() === "error") errs.push(m.text());
});
const G = (fn, arg) => p.evaluate(fn, arg);
const until = async (fn, arg, ms = 3000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (await G(fn, arg)) return true;
    await p.waitForTimeout(40);
  }
  return false;
};
const load = async (fresh) => {
  await p.goto(`${BASE}/game.html?raid&dev&notutorial&peace&nofauna${fresh ? "&fresh" : ""}`);
  await p.waitForFunction(() => window.__ui && window.__G?.scene === "raid", null, { timeout: 90000 });
  await p.waitForTimeout(1200);
};
const msg = () => G(() => document.querySelector(".pause6 .sfoot .msg")?.textContent ?? "");
const reloadCap = () => G(() => document.querySelector('.h3-ammo [data-cap="reload"]')?.textContent ?? null);

await load(true);
await G(() => localStorage.removeItem("bv_settings"));
await p.keyboard.press("Escape");
log(await until(() => !!document.querySelector(".pause6 .krow")), "Esc opens the pause screen on Settings > Controls");
log(
  await G(() => document.querySelector('.pause6 [data-ctab="keys"]')?.classList.contains("on")),
  "the Keyboard tab is first after keyboard play",
);
log(await G(() => !document.querySelector(".h3-help")), "no key list on the HUD");
// rebind Reload to G
await p.click('[data-rebind="reload"][data-slot="key"]');
log(await G(() => !!document.querySelector(".kb.listen")), "a click starts listening", await msg());
await p.keyboard.press("g");
log(/Reload is now G/.test(await msg()), "Reload is now G", await msg());
log(
  await G(() => document.querySelector('[data-rebind="reload"][data-slot="key"]')?.classList.contains("chg")),
  "the changed key carries the dot",
);
// Esc while listening cancels, and does not close the pause screen
await p.click('[data-rebind="heal"][data-slot="key"]');
await p.keyboard.press("Escape");
log(
  /No change/.test(await msg()) && (await G(() => !!document.querySelector(".pause6"))),
  "Esc cancels listening, the screen stays",
  await msg(),
);
// the conflict: Q on Reload, then Cancel; then again and Swap
await p.click('[data-rebind="reload"][data-slot="key"]');
await p.keyboard.press("q");
log(
  await G(() => /Q is already Heal/.test(document.querySelector(".conf")?.textContent ?? "")),
  "Q on Reload: the conflict warning names Heal",
);
await p.click("[data-cancel]");
log((await G(() => !document.querySelector(".conf"))) && /No change/.test(await msg()), "Cancel keeps both keys");
await p.click('[data-rebind="reload"][data-slot="key"]');
await p.keyboard.press("q");
await p.click("[data-swap]");
const swapped = await G(() => ({
  reload: document.querySelector('[data-rebind="reload"][data-slot="key"]')?.textContent,
  heal: document.querySelector('[data-rebind="heal"][data-slot="key"]')?.textContent,
}));
log(
  swapped.reload === "Q" && swapped.heal === "G",
  "Swap keys: Reload takes Q, Heal takes G",
  `${JSON.stringify(swapped)} ${await msg()}`,
);
// a mouse button binds too
await p.click('[data-rebind="melee"][data-slot="alt"]');
await p.mouse.click(400, 900, { button: "middle" });
log(/Melee is now Middle click/.test(await msg()), "a mouse button binds", await msg());
await p.keyboard.press("Escape");
await p.waitForTimeout(200);
log(await G(() => !document.querySelector(".pause6")), "Esc closes the pause screen");
log((await reloadCap()) === "Q", "the HUD's ammo pill shows Reload's new key", await reloadCap());
// the new key works in play
await G(() => {
  window.__G.mag = 2;
  window.__ui.hud.ammo();
});
await p.keyboard.press("q");
log(await until(() => window.__G.reloadT >= 0, null, 1000), "Q now reloads");
await until(() => window.__G.reloadT < 0, null, 5000);
// it survives a reload of the page
await load(false);
log((await reloadCap()) === "Q", "the binding is saved with the settings", await reloadCap());
const saved = await G(() => JSON.parse(localStorage.getItem("bv_settings") ?? "{}"));
log(
  saved.keys?.reload?.[0] === "KeyQ" && saved.keys?.heal?.[0] === "KeyG" && !saved.keys?.dash,
  "only the changed actions are saved",
  JSON.stringify(saved.keys),
);
// Reset to defaults
await p.keyboard.press("Escape");
await until(() => !!document.querySelector(".pause6 [data-reset]"));
// Reset is destructive, so it takes two clicks (research/ux/AFFORDANCE_AUDIT.md 5.1): the first only arms it
await p.click(".pause6 [data-reset]");
log(
  (await G(() => document.querySelector(".pause6 [data-reset]")?.classList.contains("armed"))) &&
    (await G(() => document.querySelector('[data-rebind="reload"][data-slot="key"]')?.textContent !== "R")),
  "the first click on Reset only arms it",
  await msg(),
);
await p.click(".pause6 [data-reset]");
log(
  /back to its default/.test(await msg()) &&
    (await G(() => document.querySelector('[data-rebind="reload"][data-slot="key"]')?.textContent === "R")),
  "Reset to defaults",
  await msg(),
);
// the controller tab: rebind Reload to the pad's triangle by pressing it
await p.click('.pause6 [data-ctab="pad"]');
await p.click('[data-rebind="reload"][data-slot="pad"]');
log(/Press a button/.test(await msg()), "the Controller tab listens for a button", await msg());
await G(() => {
  const q = window.__pad.buttons[3];
  q.pressed = true;
  q.value = 1;
});
await p.waitForTimeout(150);
await G(() => {
  const q = window.__pad.buttons[3];
  q.pressed = false;
  q.value = 0;
});
await p.waitForTimeout(100);
log(
  await G(() => /Triangle is already Switch gun/.test(document.querySelector(".conf")?.textContent ?? "")),
  "Triangle on Reload: a conflict with Switch gun (PlayStation names)",
  await G(() => document.querySelector(".conf")?.textContent),
);
await p.click("[data-swap]");
log(
  await G(() => !!document.querySelector('[data-rebind="reload"][data-slot="pad"] svg')),
  "Reload shows the triangle glyph",
  await msg(),
);
// the sticks
const dz = p.locator('.pause6 input[data-stick="deadL"]');
await dz.focus();
for (let i = 0; i < 5; i++) await dz.press("ArrowRight");
const sens = p.locator('.pause6 input[data-stick="aimSens"]');
await sens.focus();
for (let i = 0; i < 4; i++) await sens.press("ArrowLeft");
await p.click(".pause6 [data-assist]");
const stick = await G(() => JSON.parse(localStorage.getItem("bv_settings") ?? "{}").stick);
log(
  Math.abs(stick?.deadL - 0.2) < 0.001 && Math.abs(stick?.aimSens - 0.8) < 0.001 && stick?.assist === false,
  "dead zone, sensitivity and aim assist are saved",
  JSON.stringify(stick),
);
await p.click(".pause6 [data-stick-reset]");
await p.click(".pause6 [data-reset]");
await p.click(".pause6 [data-reset]");
log(
  await G(() => {
    const s = JSON.parse(localStorage.getItem("bv_settings") ?? "{}");
    return s.stick?.deadL === 0.15 && s.stick?.assist === true && !Object.keys(s.pad ?? {}).length;
  }),
  "Reset sticks and Reset buttons",
);
await p.keyboard.press("Escape");
log(!errs.length, "no console errors", errs.join(" | "));
await b.close();
console.log(`\n${failed ? `${failed} failed` : "all passed"} (${passed} passed)`);
process.exit(failed ? 1 : 0);
