// Jobs with conditions in the running game (core/quests-side.ts; Moo, 2026-11-28: "using what weapon on what enemies
// sometimes"). Setup goes through ?dev (the jobs taken, every enemy asleep, the target still beside the hero at 1 HP);
// every KO is real input:
//   tags     the tracker draws the tracked job's conditions as tags beside the task (Briefcase)
//   case     V on a Peel Gang bandit: Briefcase Diplomacy counts it, and Gang Frequencies counts it once (the scan)
//   kingpin  a click with the Kingpin on a Hired Gun at the office: Undercut (any pistol) counts it, Clean Signal not
//   head     the cursor on the other one's head: Clean Signal (headshot, a gunner, at the plantation) counts it
//   croc     V on the mangrove croc: The Old Snapper (no headshot, in the mangrove) counts it
//   tags     tracking Clean Signal draws its headshot rule and its area (Headshot, Old Plantation)
// node tools/jobtags.mjs [--shots DIR]   BASE=http://127.0.0.1:5358 (never 5318 or 5340). Exit 1 on failure.
import { chromium } from "playwright-core";
import { createChecks } from "./test-helpers.mjs";
const BASE = process.env.BASE ?? "http://127.0.0.1:5358";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(String(e)));
const checks = createChecks();
const log = checks.log;
const inPage = (fn, arg) => page.evaluate(fn, arg);
/** true once fn holds in the page, false after ms */
const holds = (fn, arg, ms) =>
  page.waitForFunction(fn, arg, { timeout: ms, polling: 50 }).then(
    () => true,
    () => false,
  );
const JOBS = ["sal_briefcase", "radio_gang", "sal_undercut", "keeper_snapper", "radio_clean"];
const DONE = ["sal_roadmap", "sal_office", "sal_supplies", "radio_static", "keeper_lanterns"];

// ---- a played save on the side jobs, straight into a raid
await page.goto(`${BASE}/game.html?dev&fresh`);
await page.waitForFunction(() => window.__G?.save, null, { timeout: 120000 });
await inPage(
  ([jobs, done]) => {
    const s = window.__G.save;
    delete s.activeRaid;
    delete s.deployReceipt;
    const quests = { ...s.quests, intro: true, tutorial: "skipped", active: jobs, tracked: jobs[0], done };
    localStorage.setItem("bv_g1", JSON.stringify({ ...s, lookDone: true, salMovedIn: true, quests }));
  },
  [JOBS, DONE],
);
await page.goto(`${BASE}/game.html?dev&raid&seed=3`);
await page.waitForFunction(() => window.__G?.scene === "raid" && window.__ui, null, { timeout: 120000 });
await inPage(() => {
  for (const e of window.__g.G.enemies) e.wakeAt = 1e9; // asleep: nothing fights back while the KOs are lined up
});
await page.waitForTimeout(2500);
const progress = () => inPage(() => ({ ...window.__G.save.quests.progress }));

/** the tracker shows these tags ("<kind>:<text>"); a clipped still of it when --shots */
async function trackerTags(want, still) {
  const ok = await holds(
    (want) => {
      const have = [...document.querySelectorAll("#ui .q3-track.raid .q3-tag")].map(
        (t) => `${t.className.replace("q3-tag ", "")}:${t.textContent}`,
      );
      return want.every((w) => have.includes(w));
    },
    want,
    8000,
  );
  if (SHOTS) {
    const box = await page.locator("#ui .q3-track.raid").boundingBox();
    await page.screenshot({ path: `${SHOTS}/${still}.png`, clip: { ...box, x: box.x - 40, width: box.width + 80 } });
  }
  return ok;
}
log(await trackerTags(["weapon:Briefcase"], "tracker-tags"), "the tracker tags Briefcase Diplomacy with Briefcase");

/** stand beside one enemy (picked in the page by `pick`), its HP at 1, kept still and awake for the aim magnet as a
 *  live enemy in front of you would be; `at` stands the hero there and brings the enemy. Resolves to its id or -1 */
async function lineUp(pick, at, gap = 1.1) {
  const id = await inPage(
    ([src, at, gap]) => {
      const { G, tp } = window.__g;
      const want = new Function("e", `return (${src})(e)`);
      const e = G.enemies.find((q) => !q.down && want(q));
      if (!e) return -1;
      const me = G.players[0];
      if (at) {
        tp(at[0], at[1]);
        e.p.set(me.pp.x + gap, e.p.y, me.pp.z);
      } else tp(e.p.x - gap, e.p.z);
      Object.assign(e, { hp: 1, still: true, active: true });
      e.vel.set(0, 0, 0);
      me.hp = me.maxHp;
      return e.id;
    },
    [pick.toString(), at, gap],
  );
  await page.waitForTimeout(1500); // the camera eases after the jump: let it settle before the cursor goes on it
  return id;
}
/** aim at the enemy's torso or, with `head`, on its head target (combat/headshot.ts),
 *  and land `blow` until it is down, a few tries */
async function knockOut(id, blow, head = false) {
  for (let k = 0; k < 6; k++) {
    const sp = await inPage(
      ([id, head]) => {
        const { G } = window.__g;
        const e = G.enemies.find((q) => q.id === id);
        // a body shot aims mid-torso: the feet miss at the 45-degree camera (Sol's Playtest A run)
        const at = head ? window.__g.head(e) : e.p.clone().setY(e.p.y + (e.rig?.bounds?.height ?? 1.6) * 0.45);
        const v = e.p.clone().set(at.x, at.y, at.z).project(G.stage.camera);
        return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
      },
      [id, head],
    );
    await page.mouse.move(sp.x, sp.y);
    await page.waitForTimeout(150);
    await blow();
    if (await holds((id) => window.__g.G.enemies.find((q) => q.id === id)?.down, id, 1500)) return true;
  }
  return false;
}
const swing = () => page.keyboard.press("KeyV");
const fire = async () => {
  await page.mouse.down();
  await page.waitForTimeout(60);
  await page.mouse.up();
};
/** one KO step: line the enemy up, knock it out with `blow`, and return the job progress after it */
async function koStep(what, pick, blow, at, gap, head) {
  const id = await lineUp(pick, at, gap);
  log(id >= 0, `${what}: one to line up`);
  log(id >= 0 && (await knockOut(id, blow, head)), `${what}: knocked out`);
  return progress();
}

// ---- the briefcase on a Peel Gang bandit
{
  const before = await progress();
  const now = await koStep("a Peel Gang bandit", (e) => e.kind === "bandit" && !e.armed && !e.fauna, swing);
  log(now["sal_briefcase/0"] === 1, "Briefcase Diplomacy counts the briefcase KO", JSON.stringify(now));
  log(now["radio_gang/0"] === (before["radio_gang/0"] ?? 0) + 1, "Gang Frequencies counts it once");
}
// ---- the Kingpin on a Hired Gun
{
  const now = await koStep("a Hired Gun", (e) => e.armed?.faction === "hired", fire, null, 3);
  log(now["sal_undercut/0"] === 1, "Undercut counts a pistol KO on a Hired Gun", JSON.stringify(now));
  log(now["sal_briefcase/0"] === 1, "and Briefcase Diplomacy does not");
  log(!now["radio_clean/0"], "a body shot is not a headshot: Clean Signal waits");
}
// ---- a headshot with the Kingpin on the other office Hired Gun (an armed monkey at the plantation, indoors)
{
  const now = await koStep(
    "the other Hired Gun, in the head",
    (e) => e.armed?.faction === "hired",
    fire,
    null,
    3,
    true,
  );
  log(
    now["radio_clean/0"] === 1,
    "Clean Signal counts a headshot KO on a gunner at the plantation",
    JSON.stringify(now),
  );
  log(now["sal_undercut/0"] === 2, "and Undercut counts it too (any pistol on a Hired Gun)");
}
// ---- the briefcase on the croc, on the mangrove boardwalk
{
  const spot = await inPage(() => {
    const { areaAt, walkable } = window.__g;
    for (let x = 40; x < 90; x += 1)
      for (let z = 40; z < 76; z += 1)
        if (areaAt(x, z) === "mangrove" && walkable(x, z) && walkable(x + 1.1, z)) return [x, z];
    return null;
  });
  log(!!spot, "a spot on the boardwalk", JSON.stringify(spot));
  const now = await koStep("the mangrove croc", (e) => e.fauna === "croc", swing, spot);
  log(now["keeper_snapper/0"] === 1, "The Old Snapper counts a body KO in the mangrove", JSON.stringify(now));
}
// ---- a job with two conditions, tracked
await inPage(() => {
  window.__G.save.quests.tracked = "radio_clean";
});
log(
  await trackerTags(["head:Headshot", "area:Old Plantation"], "tracker-tags-2"),
  "the tracker tags Clean Signal with Headshot and Old Plantation",
);
log(pageErrors.length === 0, "no page errors", pageErrors.slice(0, 3).join(" | "));
await browser.close();
console.log(checks.failed ? `jobtags: ${checks.failed} failed` : "jobtags: all passed");
process.exit(checks.failed ? 1 : 0);
