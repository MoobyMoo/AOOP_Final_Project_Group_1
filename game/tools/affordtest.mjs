// The affordance fixes that are behaviour, not look (research/ux/AFFORDANCE_AUDIT.md section 9): the vault's Jobs and
// Build chips are buttons that do what their key does, and the mirror's "Discard changes" puts back the look he walked
// up with while Done keeps the new one. Real clicks and a shimmed pad on the built game.
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/affordtest.mjs
import { chromium } from "playwright-core";
import { FULL_VAULT, openOnSave } from "./vaultfixture.mjs";
import { PAD_SHIM, createChecks, padTap } from "./test-helpers.mjs";

const BASE = process.env.BASE ?? "http://bv.localhost";
const checks = createChecks();
const log = checks.log;
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const { p, errs } = await openOnSave(b, BASE, FULL_VAULT, { w: 1280, h: 720, query: "dev&notutorial", init: PAD_SHIM });
await p.waitForFunction(() => window.__G?.scene === "bunker" && window.__g?.home, null, { timeout: 180000 });
await p.waitForFunction(() => !window.__g.home.arriving(), null, { timeout: 30000 });
await p.waitForTimeout(1500);
const G = (fn, arg) => p.evaluate(fn, arg);
/** press and release one pad button, held long enough to be read on a busy machine */
const tap = async (i) => {
  await padTap(p, i, 400);
  await p.waitForTimeout(500);
};
const inScene = (scene, sel) =>
  p
    .waitForFunction(([s, q]) => window.__G.scene === s && (!q || !!document.querySelector(q)), [scene, sel], {
      timeout: 20000,
    })
    .then(
      () => true,
      () => false,
    );

// ---- the vault's chips
await p.click('[data-vkey="jobs"]');
await p.waitForTimeout(700);
log(await G(() => !!document.querySelector("#ui > .panel.qlog")), "a click on the Jobs chip opens the job log");
log(await G(() => !document.activeElement?.matches("[data-vkey]")), "the chip does not keep the focus");
await p.keyboard.press("Escape");
await p.waitForTimeout(600);
await p.click('[data-vkey="build"]');
await p.waitForTimeout(900);
log(await G(() => window.__g.home.build.state().mode !== "off"), "a click on the Build chip opens build mode");
await p.keyboard.press("Escape");
await p.waitForTimeout(700);
log(await G(() => window.__g.home.build.state().mode === "off"), "Esc leaves build mode");

// ---- the mirror: Discard changes, Done
const look = () => G(() => JSON.stringify(window.__G.save.look));
const before = await look();
const toMirror = async () => {
  await G(() => window.__g.home.open("mirror"));
  const open = await inScene("creator", ".creator [data-discard]");
  await p.waitForTimeout(800);
  return open;
};
log(await toMirror(), "the mirror offers Discard changes beside Done");
await p.click('.creator [data-preset="1"]');
await p.waitForTimeout(500);
await p.click(".creator [data-discard]");
log((await inScene("bunker")) && (await look()) === before, "Discard changes leaves the saved look as it was");
await toMirror();
await p.click('.creator [data-preset="1"]');
await p.waitForTimeout(500);
await p.click(".creator [data-go]");
log((await inScene("bunker")) && (await look()) !== before, "Done keeps the change");
// the pad: B from the categories still goes to Done, not to the new button beside it (the next B would leave)
await toMirror();
await tap(12);
await tap(1);
log(await G(() => document.activeElement?.matches("[data-go]") ?? false), "pad: B puts the focus on Done");
await tap(0);
log(await inScene("bunker"), "pad: A on Done goes back to the vault");

log(!errs.length, "no page errors", errs.slice(0, 3).join(" | "));
console.log(`\n${checks.failed ? "FAILED" : "ok"}: ${checks.failed} failed`);
await b.close();
process.exit(checks.failed ? 1 : 0);
