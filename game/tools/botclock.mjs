// Fixed browser frames drive the existing 1/60 simulation, camera poses and deployment callbacks.
// The save's creation time also seeds its market. Pause before any game module creates the save.
export const campaignClock = { start: "2026-01-01T00:00:01.000Z", frameMs: 100 };

export async function openCampaign(page, url) {
  await page.clock.install({ time: new Date("2025-12-31T00:00:00Z") });
  await page.clock.pauseAt(new Date(campaignClock.start));
  await page.goto(url);
  await page.waitForFunction(() => !!window.__g, null, { polling: 100, timeout: 120_000 });
}

export const frameDeadlineError = "Game clock stopped responding for 60 seconds";

export async function campaignBatch(run) {
  let timer;
  try {
    return await Promise.race([
      run(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(frameDeadlineError)), 60_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
