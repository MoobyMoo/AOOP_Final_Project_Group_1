// Every accepted job with a place shows its "!" on the M map and the minimap (Moo, 2026-11-28: "maybe quest stuff will
// appear on the map as exclamation marks like duckov the mod too so players actually know where to go"). Two jobs are
// accepted, one tracked, one more left un-taken. On the M map each accepted job has a "!" named after it (the tracked
// one bright, the other quiet) and the un-taken one has none; hovering says the job and its next step; the minimap has
// both, and one past its edge sits on the rim with an arrow. Every miss throws. Captures at 1080p and 720p go to
// --shots DIR.
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/jobmarks.mjs [--shots DIR]
import { chromium } from "playwright-core";
import { createChecks, finishSuite, launchGame, quietRaid } from "./test-helpers.mjs";

const BASE = process.env.BASE ?? "http://bv.localhost";
const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const b = await launchGame(chromium);
const checks = createChecks();
const errs = [];

async function step(name, f) {
  try {
    await f();
    checks.log(true, name);
  } catch (e) {
    checks.log(false, name, String(e.message ?? e));
  }
}

for (const [w, h] of [
  [1920, 1080],
  [1280, 720],
]) {
  const p = await quietRaid(b, BASE, errs, { w, h });
  const G = (fn, arg) => p.evaluate(fn, arg);
  // three jobs whose first task has an authored place: two accepted (the first tracked), one left on offer
  const jobs = await G(() => {
    const Q = window.__story.quests;
    const placed = Q.QUESTS.filter((q) => !q.tutorial && q.tasks[0]?.at && q.tasks[0].t !== "fetch").slice(0, 3);
    const s = window.__G.save.quests;
    s.active = placed.slice(0, 2).map((q) => q.id);
    s.done = s.done.filter((id) => !placed.some((q) => q.id === id));
    s.tracked = placed[0].id;
    return placed.map((q) => ({ id: q.id, title: q.title }));
  });
  const [tracked, other, untaken] = jobs;
  /** the "!" marks on the M map: name, quiet, and the hover tag */
  const bigMarks = () =>
    G(() =>
      [...document.querySelectorAll(".mv3 .mk.job")].map((e) => ({
        name: e.querySelector("span")?.textContent ?? "",
        quiet: e.classList.contains("quiet"),
      })),
    );
  await step(`${w}x${h}: setup, three placed jobs`, async () => {
    if (jobs.length < 3) throw new Error(`only ${jobs.length} jobs with an authored place`);
  });
  await p.keyboard.press("m");
  await p.waitForSelector(".mv3");
  await p.waitForTimeout(700);
  await step(`${w}x${h}: the tracked job has a bright "!" on the M map`, async () => {
    const m = (await bigMarks()).find((k) => k.name === tracked.title);
    if (!m) throw new Error(`no "!" named ${tracked.title}: ${JSON.stringify(await bigMarks())}`);
    if (m.quiet) throw new Error("the tracked job is drawn quiet");
  });
  await step(`${w}x${h}: the other accepted job has a quieter "!"`, async () => {
    const m = (await bigMarks()).find((k) => k.name === other.title);
    if (!m) throw new Error(`no "!" named ${other.title}: ${JSON.stringify(await bigMarks())}`);
    if (!m.quiet) throw new Error("an untracked job is drawn as bright as the tracked one");
  });
  await step(`${w}x${h}: no "!" for a job you haven't taken`, async () => {
    if ((await bigMarks()).some((k) => k.name === untaken.title)) throw new Error(`${untaken.title} is on the map`);
  });
  await step(`${w}x${h}: hovering a "!" names the job and its next step`, async () => {
    const box = await p.locator(".mv3 .mk.job:not(.quiet) svg").first().boundingBox();
    if (!box) throw new Error("the tracked mark is not on screen");
    await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await p.waitForTimeout(250);
    const tag = await G(() => document.querySelector(".mv3-tip.on, .mv3 .tip.on")?.textContent ?? "");
    const words = tag.split(":").slice(1).join(":").trim().split(/\s+/).length;
    if (!tag.includes(tracked.title)) throw new Error(`the tag reads "${tag}"`);
    if (words < 2) throw new Error(`no next step in "${tag}"`);
  });
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/jobmarks-map-${h}p.png` });
  await p.keyboard.press("m");
  await p.waitForTimeout(800);
  await step(`${w}x${h}: both accepted jobs on the minimap; one off its edge points the way`, async () => {
    const mini = await G(() =>
      [...document.querySelectorAll(".mm3 .mk.job")].map((e) => ({
        rim: e.classList.contains("rim"),
        arrow: e.style.getPropertyValue("--a"),
        shown: e.style.display !== "none",
      })),
    );
    if (mini.length !== 2 || !mini.every((k) => k.shown)) throw new Error(`minimap jobs ${JSON.stringify(mini)}`);
    const rim = mini.filter((k) => k.rim);
    if (rim.some((k) => !k.arrow)) throw new Error(`a rim "!" has no arrow ${JSON.stringify(mini)}`);
  });
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/jobmarks-hud-${h}p.png` });
  await p.close();
}
await finishSuite(checks, b, errs);
