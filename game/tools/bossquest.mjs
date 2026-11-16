// The foreman's bounty jobs still complete (G1.5 boss pass; tools/questtest.mjs does not reach the boss): for "The
// Foreman's Payroll" and "Hostile Takeover", take the job, KO Knucklebark through the real fight (the scripted skilled
// player from tools/bosskit.mjs finishes him from 30 HP), then check the job's KO task ticked and his body holds the
// progression seal and the official ledger.
//   BASE=http://127.0.0.1:535x node tools/bossquest.mjs     Exit 1 on failure.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { CONTROLLER_PATH, setup } from "./bosskit.mjs";

const base = process.env.BASE ?? "http://127.0.0.1:5355";
assert.ok(!["5318", "5340"].includes(new URL(base).port), "that port belongs to another server");
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
let failed = 0;
try {
  for (const [job, done] of [
    ["sal_payroll", ["sal_roadmap"]],
    ["sal_takeover", ["sal_roadmap", "sal_payroll"]],
  ]) {
    const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(`${base}/game.html?fresh=1&raid=1&bot=1&dev&ts=4&post=0&dpr=1&fixdpr=1&seed=2&notutorial`);
    await setup(page, { gun: "cash_flow", kind: "skilled" });
    await page.addScriptTag({ path: CONTROLLER_PATH });
    await page.evaluate(
      ({ job, done }) => {
        const { G } = window.__g,
          s = G.save.quests;
        s.done.push(...done);
        s.active = [job];
        s.tracked = job;
        const ctl = window.__makeBossCtl("skilled");
        window.__g.setBot({
          events: [],
          tick: (v, dt) => {
            const i = ctl.tick(v, dt);
            if (window.__swap) {
              i.swap = 2;
              window.__swap = false;
            }
            return i;
          },
        });
        const [e, f] = window.__g.bossBrain();
        e.hp = 30;
        f.brain.phase = 3;
        f.brain.rage = 0;
      },
      { job, done },
    );
    const ko = await page
      .waitForFunction(() => window.__g.boss()?.state === "down" || !window.__g.G.alive, null, {
        timeout: 120000,
        polling: 250,
      })
      .then(
        () => true,
        () => false,
      );
    await page.waitForTimeout(1500);
    const r = await page.evaluate((job) => {
      const { G } = window.__g,
        s = G.save.quests;
      const boss = G.enemies.find((e) => e.tag === "plantation-foreman");
      const body = G.crates.find((c) => c.kind === "body" && c.enemy === boss);
      const items = body
        ? body.session
          ? body.session.slots.map((x) => x.item)
          : (body.items ?? [])
        : [...(boss?.carry ?? [])];
      return {
        down: !!boss?.down,
        progress: Object.entries(s.progress)
          .filter(([k]) => k.startsWith(job))
          .map(([k, v]) => `${k}=${v}`),
        items: items.map((i) => String(i).split("@")[0]),
      };
    }, job);
    const ok =
      ko &&
      r.down &&
      r.progress.some((p) => p.endsWith("=1")) &&
      r.items.includes("plantation_seal") &&
      r.items.includes("note_foreman_tally") &&
      errors.length === 0;
    console.log(
      `${ok ? "PASS" : "FAIL"}  ${job}: foreman down ${r.down}, KO task ${r.progress.join(", ") || "none"}, ` +
        `his pockets ${r.items.join(", ")}${errors.length ? `, errors ${errors.join(" | ")}` : ""}`,
    );
    if (!ok) failed++;
    await page.context().close();
  }
} finally {
  await browser.close();
}
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
