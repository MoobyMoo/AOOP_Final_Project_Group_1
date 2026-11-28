// Nobody runs in place while they talk (Moo, 2026-11-28: "sometimes when characters are talking they get stuck in a
// running in place animation which looks super weird"; again at the Fence's window, 2026-11-28). Every station in the
// vault, from the table homeApi.stations() lists (the Fence's window, Sal, Barney, Dial, the Express, the lockers,
// the bench, the shelves, every build...): the hero walks by it with a movement key held, E is pressed without letting
// go (the real input path), and a second later the rig must stand (its locomotion blend near zero, its feet still),
// facing what he opened, with the vault's NPCs idle too. Then the job log (Tab) and build mode (B) mid-stride, and the
// Keeper in a raid at a sprint.
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/talkpose.mjs
import { chromium } from "playwright-core";
import { FULL_VAULT, openOnSave } from "./vaultfixture.mjs";
import { createChecks, launchGame, finishSuite, quietRaid } from "./test-helpers.mjs";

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

// ---------------------------------------------------------------- the vault: every station, with the real E
/** what a screen left open: a panel, the locker, build mode (the mirror leaves the vault: not a talk) */
const opened = (p) =>
  G(
    p,
    () =>
      !!document.querySelector("#ui > .panel, .lv.v6") ||
      window.__g.home.build.state().mode !== "off" ||
      window.__G.scene === "creator",
  );
/** stand beside station st where its E prompt shows and no other station is closer (each side in turn); the
 *  prompt's words, or null */
async function besides(p, st, all) {
  for (const [dx, dz] of [
    [0, 1.6],
    [1.6, 0],
    [-1.6, 0],
    [0, -1.6],
    [0, 2.3],
    [2.3, 0],
    [-2.3, 0],
  ]) {
    const x = st.x + dx,
      z = st.z + dz;
    const d = (q) => Math.hypot(q.x - x, q.z - z);
    if (all.some((q) => q !== st && d(q) < d(st))) continue; // its prompt would be another station's
    await G(p, ([x, z]) => window.__g.home.pos.set(x, 0, z), [x, z]);
    await p.waitForTimeout(250);
    const t = await G(p, () => document.querySelector("#hp.on:has([data-cap=use])")?.textContent ?? "");
    if (t) return t;
  }
  return null;
}
const Escape = async (p) => {
  for (let k = 0; k < 3 && (await opened(p)); k++) {
    await p.keyboard.press("Escape");
    await p.waitForTimeout(200);
  }
};
/** walk (some key that keeps its E prompt up: a radio bark in the prompt slot doesn't count), press E without letting
 *  go, then stop: the hero must stand, facing what he opened */
async function walkUpAndTalk(p, st, all) {
  const at = await besides(p, st, all);
  if (!at) return { setup: `no E prompt beside ${st.id}` };
  const home = await G(p, () => window.__g.home.pos.toArray());
  for (const k of ["KeyW", "KeyA", "KeyS", "KeyD"]) {
    await G(p, (v) => window.__g.home.pos.set(...v), home);
    await p.waitForTimeout(120);
    await p.keyboard.down(k);
    await p.waitForTimeout(220);
    const moving = (await hero(p)).move;
    const prompt = await G(p, () => document.querySelector("#hp.on:has([data-cap=use])")?.textContent ?? "");
    if (moving < 0.3 || !prompt) {
      await p.keyboard.up(k);
      continue;
    }
    await p.keyboard.press("KeyE");
    await p.waitForTimeout(250);
    await p.keyboard.up(k);
    // the press can land a step after he walked out of range: then try another way past it
    let shown = await opened(p);
    for (let t = 0; t < 10 && !shown; t++) {
      await p.waitForTimeout(100);
      shown = await opened(p);
    }
    if (!shown) {
      await Escape(p);
      continue;
    }
    // he must face what he opened: the station whose prompt was up when E landed (homeApi.near keeps it; master
    // lacks it, then st)
    const target = (await G(p, () => window.__g.home.near?.())) ?? st.id;
    await p.waitForTimeout(1000);
    const a = await hero(p);
    await p.waitForTimeout(500);
    const c = await hero(p);
    // a talk turns him to the person, not the station's point (home/vault-walk.ts talkStance): facing the station
    // or an NPC standing within 3 u of it both count
    const face = await G(
      p,
      (s) => {
        const r = window.__G.rig.root;
        const off = (x, z) => {
          const want = Math.atan2(x - r.position.x, z - r.position.z);
          return Math.abs(Math.atan2(Math.sin(want - r.rotation.y), Math.cos(want - r.rotation.y)));
        };
        const npcs = (window.__g.npcAt?.() ?? []).filter((n) => Math.hypot(n.x - s.x, n.z - s.z) < 3);
        return Math.min(off(s.x, s.z), ...npcs.map((n) => off(n.x, n.z)));
      },
      target === st.id ? st : (all.find((q) => q.id === target) ?? st),
    );
    return { moving, open: c.move, still: Math.hypot(c.x - a.x, c.z - a.z) < 0.02, face, prompt };
  }
  return { setup: `no way to walk by ${st.id} and open it with E (${at})` };
}
{
  const reopen = async () => {
    const { p, errs: e } = await openOnSave(b, BASE, FULL_VAULT, { query: "dev&notutorial" });
    e.length = 0;
    p.on("pageerror", (x) => errs.push(String(x)));
    await p.waitForFunction(() => window.__G?.scene === "bunker" && window.__g?.home, null, { timeout: 120000 });
    await p.waitForTimeout(1200);
    return p;
  };
  let p = await reopen();
  const stations = (await G(p, () => window.__g.home.stations())).filter((s) => !["look", "mirror"].includes(s.id));
  for (const st of stations) {
    const r = await walkUpAndTalk(p, st, stations);
    const name = `vault, E at ${st.id}${st.uid ? ` (${st.uid})` : ""} mid-stride`;
    if (r.setup) log(false, `${name}: setup`, r.setup);
    else {
      log(
        r.moving > 0.3 && r.still && r.open < 0.1,
        `${name}: he stands while it is open`,
        `blend walking ${r.moving.toFixed(2)}, open ${r.open.toFixed(2)}, still ${r.still}; "${r.prompt}"`,
      );
      log(r.face < 0.8, `${name}: he faces it`, `${r.face.toFixed(2)} rad off`);
      const moves = await npcs(p);
      log(
        moves.every((m) => m < 0.1),
        `${name}: the vault's NPCs stand too`,
        moves.map((m) => m.toFixed(2)).join(" "),
      );
    }
    await p.close();
    p = await reopen();
  }
  // the job log and build mode by their keys
  for (const [name, key] of [
    ["vault, the job log (Tab) mid-stride", "Tab"],
    ["vault, build mode (B) mid-stride", "b"],
  ]) {
    await G(p, () => window.__g.home.pos.set(0, 0, -4));
    await walkThenOpen(p, name, () => p.keyboard.press(key));
    await p.close();
    p = await reopen();
  }
  await p.close();
}
// ---------------------------------------------------------------- a raid: the Keeper at a sprint
{
  const p = await quietRaid(b, BASE, errs);
  await walkThenOpen(
    p,
    "raid, the Keeper at a sprint",
    async () => {
      if (!(await G(p, () => window.__ui.keeper()))) throw new Error("no Keeper on this map");
    },
    ["KeyW", "ShiftLeft"],
  );
  log(await G(p, () => !!document.querySelector(".panel.npc.raid")), "raid: the Keeper's panel is still open");
  await p.close();
}
await finishSuite(checks, b, errs);
