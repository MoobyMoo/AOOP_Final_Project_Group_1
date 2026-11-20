export async function checkTypewriter(page) {
  const failures = [];
  const measurements = [];
  await page.emulateMedia({ reducedMotion: "no-preference" });
  try {
    for (const giver of ["barney", "sal", "fence", "radio", "keeper"]) {
      const observation = await page.evaluate((giver) => {
        const quest = window.__ux.QUESTS.find((entry) => entry.giver === giver && entry.offer.length > 1);
        const panel = document.querySelector(".panel.npc");
        window.__ux.REVEAL.cps = 30;
        panel.innerHTML = window.__ux.linesHtml(giver, quest.offer, { key: `interaction:${giver}` });
        window.__ux.mountDialogue(panel, true);
        const card = panel.querySelector(".npc3-lines");
        const initial = card.dataset.state;
        card.click();
        const completed = { page: card.dataset.page, state: card.dataset.state };
        card.click();
        const repeatedClick = card.dataset.page;
        card.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", repeat: true, bubbles: true }));
        return {
          initial,
          completed,
          repeatedClick,
          repeatedKey: card.dataset.page,
          pages: Number(card.dataset.pages),
          voice: card.dataset.voice,
        };
      }, giver);
      if (
        observation.initial !== "typing" ||
        observation.completed.state !== "done" ||
        observation.completed.page !== "1" ||
        observation.repeatedClick !== "1" ||
        observation.repeatedKey !== "1"
      ) {
        failures.push({ id: `interaction/${giver}`, rule: "reveal-input", detail: JSON.stringify(observation) });
      }
      await page.waitForTimeout(150);
      await page.locator(".npc3-lines").focus();
      await page.keyboard.press("Enter");
      const advanced = await page.locator(".npc3-lines").getAttribute("data-page");
      await page.locator(".npc3-skip").click();
      const skipped = await page.locator(".npc3-lines").getAttribute("data-page");
      if (advanced !== "2" || Number(skipped) !== observation.pages) {
        failures.push({ id: `interaction/${giver}`, rule: "advance-skip", detail: `${advanced} -> ${skipped}` });
      }
      const instant = await page.evaluate(() => {
        window.__ux.REVEAL.cps = 0;
        window.__ux.mountDialogue(document.querySelector(".panel.npc"), true);
        const card = document.querySelector(".npc3-lines");
        const paragraph = card.querySelector(".npc3-page:not([hidden])");
        return {
          state: card.dataset.state,
          shown: paragraph.querySelector(".tw-on").textContent,
          expected: paragraph.dataset.text,
        };
      });
      if (instant.state === "typing" || instant.shown !== instant.expected) {
        failures.push({ id: `interaction/${giver}`, rule: "instant", detail: JSON.stringify(instant) });
      }
      measurements.push({ giver, ...observation, advanced, skipped, instant });
    }
  } finally {
    await page.evaluate(() => {
      window.__ux.REVEAL.cps = 30;
    });
    await page.emulateMedia({ reducedMotion: "reduce" });
  }
  return { failures, measurements };
}
