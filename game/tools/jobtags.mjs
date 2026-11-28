// Jobs with conditions in the running game (core/quests-side.ts; Moo, 2026-11-28: "using what weapon on what enemies
// sometimes"). Setup goes through ?dev (the jobs taken, the hero stood beside the enemy, its HP at 1); every KO is
// real input:
//   tags     the tracker draws the tracked job's conditions as tags beside the task (Briefcase)
//   case     V on a Peel Gang bandit: Briefcase Diplomacy counts it, and Gang Frequencies counts it once (the scan)
//   kingpin  a click with the Kingpin on a Hired Gun at the office: Undercut (any pistol) counts it
//   croc     V on the mangrove croc: The Old Snapper (no headshot, in the mangrove) counts it
//   tags     tracking Clean Signal draws its headshot rule and its area (Headshot, Old Plantation)
// node tools/jobtags.mjs [--shots DIR]   BASE=http://127.0.0.1:5358 (never 5318 or 5340). Exit 1 on failure.
import { chromium } from "playwright-core";
const BASE = process.env.BASE ?? "http://127.0.0.1:5358";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
const errs = [];
p.on("pageerror", (e) => errs.push(String(e)));
let failed = 0;
const log = (ok, name, note = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${note ? "  " + note : ""}`);
};
const G = (fn, arg) => p.evaluate(fn, arg);
const until = async (fn, arg, ms = 8000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (await G(fn, arg)) return true;
    await p.waitForTimeout(50);
  }
  return false;
};
const JOBS = ["sal_briefcase", "radio_gang", "sal_undercut", "keeper_snapper", "radio_clean"];
const DONE = ["sal_roadmap", "sal_office", "sal_supplies", "radio_static", "keeper_lanterns"];

// ---- a played save on the side jobs, straight into a raid
await p.goto(`${BASE}/game.html?dev&fresh`);
await p.waitForFunction(() => window.__G?.save, null, { timeout: 120000 });
await G(
  ([jobs, done]) => {
    const s = window.__G.save;
    delete s.activeRaid;
    delete s.deployReceipt;
    const quests = { ...s.quests, intro: true, tutorial: "skipped", active: jobs, tracked: jobs[0], done };
    localStorage.setItem("bv_g1", JSON.stringify({ ...s, lookDone: true, salMovedIn: true, quests }));
  },
  [JOBS, DONE],
);
await p.goto(`${BASE}/game.html?dev&raid&seed=3`);
await p.waitForFunction(() => window.__G?.scene === "raid" && window.__ui, null, { timeout: 120000 });
await G(() => {
  for (const e of window.__g.G.enemies) e.wakeAt = 1e9; // asleep: nothing fights back while the KOs are lined up
});
await p.waitForTimeout(2500);
const progress = () => G(() => ({ ...window.__G.save.quests.progress }));

// ---- the tracker's tags
const tags = await G(() =>
  [...document.querySelectorAll("#ui .q3-track.raid .q3-tag")].map((t) => `${t.className}:${t.textContent}`),
);
log(tags.includes("q3-tag weapon:Briefcase"), "the tracker tags Briefcase Diplomacy with Briefcase", tags.join(", "));
if (SHOTS) {
  const box = await p.locator("#ui .q3-track.raid").boundingBox();
  await p.screenshot({ path: `${SHOTS}/tracker-tags.png`, clip: { ...box, x: box.x - 40, width: box.width + 80 } });
  await p.screenshot({ path: `${SHOTS}/tracker-tags-hud.png` });
}

/** stand beside one enemy (picked in the page by `pick`), its HP at 1 (everyone is asleep: wakeAt above), the cursor
 *  on it; the caller lands the blow. Resolves to the enemy's id, or -1 when none fits */
async function lineUp(pick, at, gap = 1.1) {
  const id = await G(
    ([src, at, gap]) => {
      const { G } = window.__g;
      const want = new Function("e", `return (${src})(e)`);
      const e = G.enemies.find((q) => !q.down && want(q));
      if (!e) return -1;
      const me = G.players[0];
      // the hero on the spot (or beside the enemy where it stands), the enemy `gap` u east of the hero
      if (at) {
        window.__g.tp(at[0], at[1]);
        e.p.set(me.pp.x + gap, e.p.y, me.pp.z);
      } else window.__g.tp(e.p.x - gap, e.p.z);
      e.hp = 1;
      e.vel.set(0, 0, 0);
      e.still = true; // a test target: no AI, never moves (state.ts Enemy.still); the KO itself is the real path
      e.active = true; // awake for the aim magnet, as a live enemy in front of you would be
      me.hp = me.maxHp;
      return e.id;
    },
    [pick.toString(), at, gap],
  );
  if (id < 0) return id;
  await p.waitForTimeout(1500); // the camera eases after the jump: let it settle before the cursor is placed
  await aimAt(id);
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/lineup-${id}.png` });
  return id;
}
/** the cursor on the enemy's feet (the aim point is on the ground), from where the camera is now */
async function aimAt(id) {
  const sp = await G((id) => {
    const { G } = window.__g;
    const v = G.enemies
      .find((q) => q.id === id)
      .p.clone()
      .project(G.stage.camera);
    return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
  }, id);
  await p.mouse.move(sp.x, sp.y);
  await p.waitForTimeout(150);
}
const downed = (id) => until((id) => window.__g.G.enemies.find((q) => q.id === id)?.down, id, 4000);

// ---- the briefcase on a Peel Gang bandit
{
  const before = await progress();
  const id = await lineUp((e) => e.kind === "bandit" && e.armed?.faction !== "hired" && !e.fauna);
  log(id >= 0, "a Peel Gang bandit to bonk");
  for (let k = 0; k < 4 && !(await downed(id)); k++) {
    await aimAt(id);
    await p.keyboard.press("KeyV");
  }
  const now = await progress();
  log(await downed(id), "V knocks the bandit out");
  log((now["sal_briefcase/0"] ?? 0) === 1, "Briefcase Diplomacy counts the briefcase KO", JSON.stringify(now));
  log((now["radio_gang/0"] ?? 0) === (before["radio_gang/0"] ?? 0) + 1, "Gang Frequencies counts it once");
}
// ---- the Kingpin on a Hired Gun
{
  const id = await lineUp((e) => e.armed?.faction === "hired", null, 3);
  log(id >= 0, "a Hired Gun at the office");
  for (let k = 0; k < 6 && !(await downed(id)); k++) {
    await aimAt(id);
    await p.mouse.down();
    await p.waitForTimeout(60);
    await p.mouse.up();
    await p.waitForTimeout(300);
  }
  const now = await progress();
  const shots = await G(() => {
    const me = window.__g.G.players[0];
    return { shots: me.log.shots, hits: me.log.hits, slot: me.slot, mag: me.mag, yaw: me.aimYaw };
  });
  log(await downed(id), "the Kingpin knocks the Hired Gun out", JSON.stringify(shots));
  log((now["sal_undercut/0"] ?? 0) === 1, "Undercut counts a pistol KO on a Hired Gun", JSON.stringify(now));
  log((now["sal_briefcase/0"] ?? 0) === 1, "and Briefcase Diplomacy does not");
}
// ---- the briefcase on the croc, on the mangrove boardwalk
{
  const spot = await G(() => {
    for (let x = 40; x < 90; x += 1)
      for (let z = 40; z < 76; z += 1)
        if (window.__g.areaAt(x, z) === "mangrove" && window.__g.walkable(x, z) && window.__g.walkable(x + 1.1, z))
          return [x, z];
    return null;
  });
  const id = await lineUp((e) => e.fauna === "croc", spot);
  log(id >= 0 && !!spot, "the croc on the boardwalk", JSON.stringify(spot));
  for (let k = 0; k < 4 && !(await downed(id)); k++) {
    await aimAt(id);
    await p.keyboard.press("KeyV");
  }
  const now = await progress();
  const dbg = await G((id) => {
    const e = window.__g.G.enemies.find((q) => q.id === id),
      me = window.__g.G.players[0];
    return {
      e: [e.p.x, e.p.z, e.hp, e.state, e.down],
      me: [me.pp.x, me.pp.z, me.aimYaw, me.alive, me.hp],
      scene: window.__g.G.scene,
    };
  }, id);
  log(await downed(id), "V knocks the croc out", JSON.stringify(dbg));
  log((now["keeper_snapper/0"] ?? 0) === 1, "The Old Snapper counts a body KO in the mangrove", JSON.stringify(now));
}
// ---- a job with two conditions, tracked
{
  await G(() => {
    window.__G.save.quests.tracked = "radio_clean";
  });
  const want = ["q3-tag head:Headshot", "q3-tag area:Old Plantation"];
  const ok = await until(
    (want) =>
      want.every((w) =>
        [...document.querySelectorAll("#ui .q3-track.raid .q3-tag")].some(
          (t) => `${t.className}:${t.textContent}` === w,
        ),
      ),
    want,
  );
  log(ok, "the tracker tags Clean Signal with Headshot and Old Plantation");
  if (SHOTS) {
    const box = await p.locator("#ui .q3-track.raid").boundingBox();
    await p.screenshot({ path: `${SHOTS}/tracker-tags-2.png`, clip: { ...box, x: box.x - 40, width: box.width + 80 } });
  }
}
log(errs.length === 0, "no page errors", errs.slice(0, 3).join(" | "));
await b.close();
console.log(failed ? `jobtags: ${failed} failed` : "jobtags: all passed");
process.exit(failed ? 1 : 0);
