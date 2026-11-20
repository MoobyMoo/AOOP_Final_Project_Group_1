export async function checkStoryReplay(page) {
  const failures = [];
  const measurements = [];
  const quests = await page.evaluate(() => window.__ux.QUESTS.map((quest) => quest.id));
  for (const id of quests) {
    for (const phase of ["active", "done"]) {
      const expected = await page.evaluate(
        ({ id, phase }) => {
          const quest = window.__ux.QUESTS.find((candidate) => candidate.id === id);
          const save = structuredClone(window.__G.save);
          save.quests.active = phase === "active" ? [id] : [];
          save.quests.done = phase === "done" ? [id] : [];
          save.quests.tracked = phase === "active" ? id : null;
          save.quests.tutorial = "skipped";
          const before = JSON.stringify(save);
          const panel = document.querySelector(".panel.npc");
          panel.innerHTML = window.__ux.jobLogHtml(save, { ctx: { scene: "home", pack: [], sellable: 1 } });
          window.__ux.mountDialogue(panel, true);
          window.__storySave = save;
          const lines = phase === "done" ? [...quest.offer, ...(quest.almost ?? []), ...quest.done] : quest.offer;
          return {
            text: lines.join(" ").replace(/\s+/gu, " ").trim(),
            before,
            initiallyClosed: !document.querySelector(".q3-story").open,
          };
        },
        { id, phase },
      );
      await page.locator(".q3-story > summary").click();
      const observed = await page.evaluate(() => {
        const story = document.querySelector(".q3-story");
        const paragraph = story.querySelector(".npc3-page:not([hidden])");
        const bounds = paragraph.getBoundingClientRect();
        return {
          open: story.open,
          visible: bounds.width > 0 && bounds.height > 0,
          text: Array.from(story.querySelectorAll(".npc3-page"), (entry) => entry.dataset.text)
            .join(" ")
            .replace(/\s+/gu, " ")
            .trim(),
        };
      });
      if (!expected.initiallyClosed || !observed.open || !observed.visible || observed.text !== expected.text) {
        failures.push({ id: `story/${id}/${phase}`, rule: "story-replay", detail: JSON.stringify(observed) });
      }
      const skip = page.locator(".q3-story .npc3-skip");
      if (await skip.isVisible()) await skip.click();
      await page.locator(".q3-story .npc3-replay").click();
      const replay = await page.evaluate(() => ({
        page: document.querySelector(".q3-story .npc3-lines").dataset.page,
        save: JSON.stringify(window.__storySave),
      }));
      if (Number(replay.page) !== 1 || replay.save !== expected.before) {
        failures.push({ id: `story/${id}/${phase}`, rule: "replay-mutation", detail: JSON.stringify(replay) });
      }
      measurements.push({ id, phase, ...observed, replayPage: replay.page });
    }
  }
  return { failures, measurements };
}
