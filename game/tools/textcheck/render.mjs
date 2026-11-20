import { chromium } from "playwright-core";
import { rolldown } from "rolldown";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { ignoreCss, loadModule } from "../ux-bundle.mjs";
import { checkStoryReplay } from "./story.mjs";
import { checkTypewriter } from "./interaction.mjs";

export async function renderCheck(manifest) {
  const dist = process.env.DIST;
  const base = process.env.BASE;
  if (!dist || !base) throw new Error("--render requires DIST, BASE and tools/routed.mjs");
  const output = process.env.UX_OUT ?? "/tmp/bv-astra-ux-checks";
  await mkdir(resolve(dist, "__ux"), { recursive: true });
  const build = await rolldown({ input: "tools/ux-runtime.ts", platform: "browser", plugins: [ignoreCss] });
  await build.write({ file: resolve(dist, "__ux/text.mjs"), format: "esm" });
  await build.close();
  const { guidanceFixtures } = await loadModule("src/game/story/guidance-fixtures.ts", "guidance-fixtures");
  const fixture = guidanceFixtures().find((item) => item.id === "sal_roadmap/0/home");
  const browser = await chromium.launch({
    executablePath: "/usr/bin/chromium",
    headless: true,
    args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
  });
  const page = await browser.newPage({ reducedMotion: "reduce" });
  const failures = [];
  const measurements = [];
  page.on("pageerror", (error) => failures.push({ id: "render", rule: "pageerror", detail: String(error) }));
  try {
    await page.goto(`${base}/blank`);
    await page.evaluate((save) => localStorage.setItem("bv_g1", JSON.stringify(save)), fixture.save);
    await page.goto(`${base}/game.html?dev&peace`);
    await page.waitForFunction(() => window.__g?.home && window.__G.scene === "bunker", null, { timeout: 120000 });
    await page.waitForFunction(() => !window.__g.home.arriving());
    await page.evaluate(() => window.__g.home.open("sal"));
    await page.waitForSelector(".npc3-lines");
    await page.evaluate(async () => {
      window.__ux = await import("/__ux/text.mjs");
      window.__ux.initTypewriter();
      window.__textExposure = [];
      const record = (kind) => {
        const card = document.querySelector(".npc3-lines");
        const bounds = card?.getBoundingClientRect();
        window.__textExposure.push({
          timestamp: performance.now(),
          kind,
          id: card?.dataset.key,
          text: card?.innerText,
          state: card?.dataset.state,
          opacity: card ? getComputedStyle(card).opacity : null,
          controlCaptured: !!document.querySelector("#ui > .panel"),
          visible: !!bounds?.width && !!bounds?.height,
        });
      };
      new MutationObserver(() => record("mutation")).observe(document.getElementById("ui"), {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["class", "style", "hidden", "data-state", "data-page"],
      });
      document.addEventListener("transitionend", () => record("transition-complete"));
      await document.fonts.ready;
    });
    const dialogue = manifest.filter((entry) => entry.kind === "dialogue");
    for (const [width, height] of [
      [1280, 720],
      [1600, 900],
      [1920, 1080],
    ]) {
      await page.setViewportSize({ width, height });
      for (const entry of dialogue) {
        const measurement = await page.evaluate(async (item) => {
          const speaker = ["sal", "fence", "radio", "keeper", "barney"].includes(item.speaker) ? item.speaker : "radio";
          document.querySelector(".npc3-lines").outerHTML = window.__ux.linesHtml(speaker, [item.text], {
            key: item.id,
          });
          window.__ux.mountDialogue(document.querySelector(".panel.npc"), true);
          await new Promise((done) => requestAnimationFrame(done));
          const paragraph = document.querySelector(".npc3-page:not([hidden])");
          const range = document.createRange();
          range.selectNodeContents(paragraph);
          const boxes = Array.from(range.getClientRects()).filter((box) => box.width > 0 && box.height > 0);
          const lines = new Set(boxes.map((box) => Math.round(box.top)));
          const panel = document.querySelector(".panel.npc");
          const bounds = paragraph.getBoundingClientRect();
          return {
            id: item.id,
            lines: lines.size,
            text: paragraph.textContent,
            overflow: paragraph.scrollWidth > paragraph.clientWidth + 1,
            visible: bounds.width > 0 && bounds.height > 0 && bounds.top >= 0 && bounds.bottom <= innerHeight,
            panelOverflow: panel.scrollWidth > panel.clientWidth + 1,
          };
        }, entry);
        measurements.push({ ...measurement, width, height });
        if (measurement.lines > 2 || measurement.overflow || !measurement.visible || measurement.panelOverflow) {
          failures.push({ ...entry, rule: "render", detail: `${width}x${height}: ${JSON.stringify(measurement)}` });
        }
        if (measurement.text !== entry.text) {
          failures.push({ ...entry, rule: "preservation", detail: measurement.text });
        }
      }
    }
    const interaction = await checkTypewriter(page);
    failures.push(...interaction.failures);
    await writeFile(`${output}/text-interaction.json`, JSON.stringify(interaction, null, 2));
    const story = await checkStoryReplay(page);
    failures.push(...story.failures);
    await writeFile(`${output}/story-replay.json`, JSON.stringify(story, null, 2));
    const events = await page.evaluate(() => window.__textExposure);
    await writeFile(`${output}/text-exposure.json`, JSON.stringify(events, null, 2));
  } catch (error) {
    failures.push({
      id: "render",
      source: "tools/textcheck/render.mjs",
      rule: "render-execution",
      detail: String(error),
    });
  } finally {
    await writeFile(`${output}/text-render.json`, JSON.stringify({ measurements, failures }, null, 2));
    await browser.close();
  }
  return failures;
}
