import { chromium } from "playwright-core";
import { rolldown } from "rolldown";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { ignoreCss, loadModule } from "./ux-bundle.mjs";

const base = process.env.BASE;
const dist = process.env.DIST;
if (!base || !dist) throw new Error("Use DIST=<build> BASE=http://bv.localhost with tools/routed.mjs");
const output = process.env.UX_OUT ?? "/tmp/bv-astra-ux-checks";
const { guidanceFixtures } = await loadModule("src/game/story/guidance-fixtures.ts", "guidance-fixtures");
const { reachable } = await loadModule("src/game/story/guidance.test.ts", "guidance-test");
await mkdir(resolve(dist, "__ux"), { recursive: true });
const bundle = await rolldown({ input: "tools/ux-runtime.ts", platform: "browser", plugins: [ignoreCss] });
await bundle.write({ file: resolve(dist, "__ux/guidance.mjs"), format: "esm" });
await bundle.close();
const fixtures = guidanceFixtures().filter((fixture) => fixture.family !== "fetch");
const only = process.env.UX_CASE;
const pattern = process.env.UX_CASE_PATTERN ? new RegExp(process.env.UX_CASE_PATTERN, "u") : null;
const selected = fixtures.filter(
  (fixture) => (!only || fixture.id.includes(only)) && (!pattern || pattern.test(fixture.id)),
);
if (!selected.length) throw new Error(`No fixture matches ${only}`);
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const failures = [];
const results = [];
let current = "startup";
page.on("pageerror", (error) => failures.push({ id: current, rule: "pageerror", detail: String(error) }));
const check = (ok, rule, detail) => {
  if (!ok) {
    failures.push({ id: current, rule, detail });
    console.log(`FAIL ${current} ${rule}: ${JSON.stringify(detail)}`);
  }
};

async function boot(fixture) {
  await page.goto(`${base}/blank`);
  current = fixture.id;
  await page.evaluate((save) => localStorage.setItem("bv_g1", JSON.stringify(save)), fixture.save);
  const raid = fixture.context.scene === "raid";
  await page.goto(`${base}/game.html?dev&peace${raid ? "&raid" : ""}`);
  await page.waitForFunction((isRaid) => window.__G?.scene === (isRaid ? "raid" : "bunker"), raid, { timeout: 120000 });
  if (fixture.family === "transition") {
    await page.waitForFunction(() => window.__g?.home?.arriving(), null, { timeout: 10000 });
    await page.reload();
    await page.waitForFunction(() => window.__G?.scene === "bunker", null, { timeout: 120000 });
  }
  if (!raid)
    await page.waitForFunction(() => window.__g?.home && !window.__g.home.arriving(), null, { timeout: 30000 });
  if (raid)
    await page.evaluate((pack) => {
      for (const item of pack) if (!window.__G.pack.includes(item)) window.__G.pack.push(item);
    }, fixture.context.pack);
  await page.evaluate(async () => {
    window.__ux = await import("/__ux/guidance.mjs");
    await document.fonts.ready;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
  // One Esc per step back (ui/backout.ts): a card still talking takes its first Esc to jump to the end of its lines,
  // the next closes it. A press after the last panel is gone would open the pause menu, so look before each press.
  for (let attempt = 0; attempt < 8; attempt++) {
    const panel = await page.$("#ui > .panel, .lv, .set3");
    if (!panel) break;
    await page.keyboard.press("Escape");
    await panel.waitForElementState("hidden", { timeout: 1500 }).catch(() => undefined);
    await panel.dispose();
  }
}

async function evidence() {
  return page.evaluate(() => {
    const visible = (element) => {
      if (!element) return false;
      const bounds = element.getBoundingClientRect();
      if (
        !bounds.width ||
        !bounds.height ||
        bounds.right <= 0 ||
        bounds.bottom <= 0 ||
        bounds.left >= innerWidth ||
        bounds.top >= innerHeight
      )
        return false;
      for (let parent = element; parent; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
      }
      return true;
    };
    const game = window.__G;
    const scene = game.scene === "raid" ? "raid" : "home";
    const context = {
      scene,
      pack: scene === "raid" ? game.pack : [],
      sellable: scene === "raid" ? 0 : window.__ux.sellableCount(game.save),
    };
    const cue = window.__ux.guide(game.save, context);
    const trackers = Array.from(document.querySelectorAll(".q3-t[data-purpose]")).filter(visible);
    const cards = Array.from(document.querySelectorAll(".tut3.on[data-purpose]")).filter(visible);
    const marks = [];
    game.stage.scene.traverse((object) => {
      if (!object.name.startsWith("mark_") || !object.userData.primary) return;
      let shown = true;
      for (let ancestor = object; ancestor; ancestor = ancestor.parent) shown &&= ancestor.visible;
      const position = object.getWorldPosition(object.position.clone()).project(game.stage.camera);
      const inView = Math.abs(position.x) <= 1 && Math.abs(position.y) <= 1 && Math.abs(position.z) <= 1;
      if (shown && object.material?.opacity > 0) marks.push({ name: object.name, inView });
    });
    return {
      save: game.save,
      context,
      cue,
      trackers: trackers.map((element) => ({
        purpose: element.dataset.purpose,
        target: element.dataset.target,
        text: element.innerText,
      })),
      cards: cards.map((element) => ({ purpose: element.dataset.purpose, text: element.innerText })),
      marks,
      jobPins: Array.from(document.querySelectorAll('[data-kind="job"]')).filter(visible).length,
      panels: Array.from(document.querySelectorAll("#ui > .panel, .lv, .set3"))
        .filter(visible)
        .map((panel) => panel.className),
      visibleText: document.body.innerText,
    };
  });
}

try {
  for (const fixture of selected) {
    try {
      await boot(fixture);
      await page.waitForFunction(
        () => {
          // shown, not just laid out: the tutorial card fades in over 0.22 s after a panel closes (story.css .tut3)
          const shown = (element) => {
            if (!element.getBoundingClientRect().width) return false;
            for (let e = element; e; e = e.parentElement) if (Number(getComputedStyle(e).opacity) < 0.9) return false;
            return true;
          };
          return Array.from(document.querySelectorAll(".q3-t[data-purpose], .tut3.on[data-purpose]")).some(shown);
        },
        null,
        { timeout: 6000 },
      );
      await page
        .waitForFunction(
          () => {
            const game = window.__G;
            const cue = window.__ux.guide(game.save, {
              scene: game.scene === "raid" ? "raid" : "home",
              pack: game.pack,
              sellable: game.scene === "raid" ? 0 : window.__ux.sellableCount(game.save),
            });
            if (!cue.npc) return true;
            const mark = game.stage.scene.getObjectByName(`mark_${cue.npc}`);
            return mark?.userData.primary && mark.visible && mark.material.opacity > 0;
          },
          null,
          { timeout: 3000 },
        )
        .catch(() => undefined);
      const actual = await evidence();
      const purposes = new Set([...actual.trackers, ...actual.cards].map((element) => element.purpose));
      check(actual.panels.length === 0, "menu-free", actual.panels);
      check(purposes.size === 1 && purposes.has(actual.cue.purpose), "one-purpose", [...purposes]);
      check(
        actual.trackers.every(
          (tracker) => tracker.target === actual.cue.target && tracker.text.includes(actual.cue.action),
        ),
        "tracker",
        actual.trackers,
      );
      check(
        actual.cards.every((card) => card.text.includes(actual.cue.action)),
        "tutorial-card",
        actual.cards,
      );
      check(actual.marks.length <= 1, "primary-marks", actual.marks);
      if (actual.cue.npc) {
        check(
          actual.marks.some((mark) => mark.name === `mark_${actual.cue.npc}`),
          "npc-mark",
          actual.marks,
        );
      } else {
        check(actual.marks.length === 0, "unrelated-primary", actual.marks);
      }
      const problem = reachable({ ...fixture, save: actual.save, context: actual.context }, actual.cue.target);
      check(!problem, "reachable", problem);
      check(!/\b(?:Next:|Next step|Objective:|what do I do next)/iu.test(actual.visibleText), "meta", actual.cue);
      if (actual.context.scene === "raid" && actual.cue.area && /^(?:quest:|ready:)/u.test(actual.cue.purpose)) {
        check(actual.jobPins === 1, "menu-free-job-pin", actual.jobPins);
      }
      results.push({
        id: current,
        cue: actual.cue,
        trackers: actual.trackers,
        cards: actual.cards,
        marks: actual.marks,
      });
      const checkpoint = { results, failures, selected: selected.length };
      await writeFile(`${output}/nextstep.json`, JSON.stringify(checkpoint, null, 2));
      console.log(`${failures.some((failure) => failure.id === current) ? "FAIL" : "PASS"} ${current}`);
    } catch (error) {
      failures.push({ id: current, rule: "fixture", detail: String(error) });
      console.log(`FAIL ${current}: ${error}`);
    }
  }
} finally {
  await browser.close();
  await writeFile(`${output}/nextstep.json`, JSON.stringify({ results, failures, selected: selected.length }, null, 2));
}
console.log(`nextstep: ${results.length}/${selected.length} observations, ${failures.length} failures`);
process.exitCode = failures.length ? 1 : 0;
