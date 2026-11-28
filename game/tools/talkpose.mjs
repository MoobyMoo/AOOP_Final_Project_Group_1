// Nobody runs in place while they talk (Moo, 2026-11-28: "sometimes when characters are talking they get stuck in a
// running in place animation which looks super weird"). For every way a screen takes the step from the walk (talking
// at a desk mid-stride, the job log, the lockers, build mode, the Keeper in a raid at a sprint), the hero walks, the
// screen opens while the key is still held, the key is let go, and a second later the rig must be standing: its
// locomotion blend near zero while its feet stay put. The NPCs in the vault are checked the same way.
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/talkpose.mjs
import { chromium } from "playwright-core";
import { FULL_VAULT, openOnSave } from "./vaultfixture.mjs";
import { createChecks, launchGame } from "./test-helpers.mjs";

const BASE = process.env.BASE ?? "http://bv.localhost";
const b = await launchGame(chromium);
const checks = createChecks();
const log = checks.log;
const G = (p, fn, arg) => p.evaluate(fn, arg);
const errs = [];
/** the hero as the player sees him: where he stands and how much of the walk/run blend his legs play */
const hero = (p) =>
  G(p, () => {
    const r = window.__G.rig;
    return { x: r.root.position.x, z: r.root.position.z, move: r.gait.wMove };
  });
/** every vault NPC's walk blend (0 = standing) */
const npcs = (p) => G(p, () => window.__g.npcMoves?.() ?? []);

async function walkThenOpen(p, name, open, keys = ["KeyW"]) {
  for (const k of keys) await p.keyboard.down(k);
  await p.waitForTimeout(700);
  const moving = (await hero(p)).move;
  await open(p);
  await p.waitForTimeout(250);
  for (const k of keys) await p.keyboard.up(k);
  await p.waitForTimeout(1000);
  const a = await hero(p);
  await p.waitForTimeout(500);
  const c = await hero(p);
  const still = Math.hypot(c.x - a.x, c.z - a.z) < 0.02;
  log(
    moving > 0.3 && still && c.move < 0.1,
    `${name}: he stands while it is open`,
    `blend walking ${moving.toFixed(2)}, open ${c.move.toFixed(2)}, still ${still}`,
  );
}

// ---------------------------------------------------------------- the vault
{
  const { p, errs: e } = await openOnSave(b, BASE, FULL_VAULT, { query: "dev&notutorial" });
  await p.waitForFunction(() => window.__G?.scene === "bunker" && window.__g?.home, null, { timeout: 120000 });
  await p.waitForTimeout(1500);
  const reset = async () => {
    await p.evaluate(() => window.__g.home.pos.set(0, 0, -4));
    await p.waitForTimeout(200);
  };
  const cases = [
    ["vault, talking to Sal mid-stride", () => G(p, () => window.__g.home.open("sal"))],
    ["vault, the job log mid-stride", () => p.keyboard.press("Tab")],
    ["vault, the lockers mid-stride", () => G(p, () => window.__g.home.open("locker"))],
    ["vault, build mode mid-stride", () => p.keyboard.press("b")],
  ];
  for (const [name, open] of cases) {
    await reset();
    await walkThenOpen(p, name, open);
    const moves = await npcs(p);
    log(
      moves.every((m) => m < 0.1),
      `${name}: the vault's NPCs stand too`,
      moves.map((m) => m.toFixed(2)).join(" "),
    );
    await p.reload();
    await p.waitForFunction(() => window.__G?.scene === "bunker" && window.__g?.home, null, { timeout: 120000 });
    await p.waitForTimeout(1200);
  }
  errs.push(...e);
  await p.close();
}
// ---------------------------------------------------------------- a raid: the Keeper at a sprint
{
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto(`${BASE}/game.html?fresh&raid&dev&notutorial&peace&nofauna`);
  await p.waitForFunction(() => window.__ui && window.__G?.scene === "raid", null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  await walkThenOpen(p, "raid, the Keeper at a sprint", () => G(p, () => window.__ui.keeper()), ["KeyW", "ShiftLeft"]);
  await p.close();
}
log(!errs.length, "no page errors", errs.slice(0, 3).join(" | "));
console.log(`\n${checks.failed ? "FAILED" : "ok"}: ${checks.failed} failed`);
await b.close();
process.exit(checks.failed ? 1 : 0);
