// Esc always does something (Moo, 2026-11-28: "i dont know how to go to menu in game... how to get out? sometimes esc
// dont work"). The rule: Esc, the pad's B and the pad's Start take one step back on the topmost thing on screen; with
// nothing open, Esc and Start open the pause menu, in the vault and in a raid (B is the dodge in play, so it opens
// nothing). Each case opens one screen the way a player does (or through the dev hooks where walking there is not the
// point), presses Esc, B or Start once with real keys or the shimmed pad, and checks what is left. Between cases the
// page is reset without Esc (a reload when something is still open). It also walks a new player's first minutes (the
// creator, the arrival, Barney) and the moments after a raid ends. Every open screen must also say how to leave it: the
// "Close" chip with its key (the pause menu: its Resume button).
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/esctest.mjs [--only TEXT]
import { chromium } from "playwright-core";
import { FULL_VAULT, openOnSave } from "./vaultfixture.mjs";
import { PAD_SHIM, createChecks, launchGame, padTap, pollPage, finishSuite, quietRaid } from "./test-helpers.mjs";

const BASE = process.env.BASE ?? "http://bv.localhost";
const ONLY = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1] : null;
const b = await launchGame(chromium);
const checks = createChecks();
const log = checks.log;
const G = (p, fn, arg) => p.evaluate(fn, arg);
const PAD = { b: 1, start: 9 };
const PRESS = { esc: "Esc", b: "B", start: "Start" };
const errs = [];
const want = (name) => !ONLY || name.includes(ONLY);

/** what is on screen, topmost first */
const onScreen = (p) =>
  G(p, () => {
    const q = (s) => !!document.querySelector(s);
    const out = [];
    if (q(".pause6")) out.push("pause");
    if (q("#ui > .ov3")) out.push("overlay");
    if (q(".lv.v6")) out.push("loot");
    if (q(".mv3")) out.push("map");
    if (q(".mb3-page")) out.push("page");
    if (q(".panel.npc.raid")) out.push("keeper");
    else if (q("#ui > .panel")) out.push("panel");
    const bm = window.__g?.home?.build?.state?.();
    if (window.__G?.scene === "bunker" && bm && bm.mode !== "off") out.push(`build:${bm.mode}`);
    if (window.__G?.scene === "creator") out.push("creator");
    return out;
  });

function track(p) {
  p.on("pageerror", (e) => errs.push(String(e)));
  return p;
}
async function vault(save = FULL_VAULT) {
  const out = await openOnSave(b, BASE, save, { init: PAD_SHIM, query: "dev&notutorial" });
  track(out.p);
  await out.p.waitForFunction(() => window.__G?.scene === "bunker" && window.__g?.home, null, { timeout: 120000 });
  await out.p.waitForTimeout(1500);
  return out.p;
}
const raidPage = () => quietRaid(b, BASE, errs, { init: PAD_SHIM });
/** press one of Esc / B / Start */
async function press(p, how) {
  if (how === "esc") await p.keyboard.press("Escape");
  else await padTap(p, PAD[how]);
  await p.waitForTimeout(300);
}
/** a clean screen without pressing Esc: reload the page if anything is still open */
async function reset(st) {
  if (st.p && !(await onScreen(st.p)).length) return st.p;
  await st.p?.close();
  st.p = await st.reopen();
  return st.p;
}

/** one case: reset, open it, press, compare what is left with `after` (a list, topmost first) */
async function check(st, name, openIt, how, after) {
  if (!want(name)) return;
  const p = await reset(st);
  try {
    await openIt(p);
  } catch (e) {
    log(false, `${name}: setup`, String(e.message ?? e));
    return;
  }
  const before = await onScreen(p);
  // the never-lost audit: an open screen says how to leave it (the Close chip with its key; the pause menu its Resume)
  const way = await G(p, () => {
    const c = document.querySelector(".back-chip.on");
    if (c && getComputedStyle(c).display !== "none") return `chip:${c.textContent.trim()}`;
    return document.querySelector(".pause6 [data-a='resume']") ? "resume" : null;
  });
  const shown = !before.length || (before[0] === "pause" ? way === "resume" : /^chip:Close/.test(way ?? ""));
  await press(p, how);
  const left = await onScreen(p);
  const ok = (before.length > 0 || after.join() === "pause") && left.join() === after.join() && shown;
  log(
    ok,
    `${name}: ${PRESS[how]} -> ${after.length ? after.join(", ") : "closed"}`,
    `before [${before}] after [${left}] way out ${way}`,
  );
}
const nothing = async () => {};
const key = (k) => async (p) => {
  await p.keyboard.press(k);
  await p.waitForTimeout(400);
};
const stationOpen = (id) => async (p) => {
  await G(p, (id) => window.__g.home.open(id), id);
  await p.waitForTimeout(500);
};
/** the pause menu, opened with Start (Esc is what the case presses next) */
const pauseOpen = async (p) => {
  await padTap(p, PAD.start);
  await p.waitForTimeout(200);
  if (!(await onScreen(p)).includes("pause")) throw new Error("Start did not open the pause menu");
};
const ALL = ["esc", "b", "start"];

// ---------------------------------------------------------------- the vault (the demo's end: every station built)
{
  const st = { reopen: () => vault() };
  for (const how of ["esc", "start"]) await check(st, "vault, nothing open", nothing, how, ["pause"]);
  for (const how of ALL) await check(st, "vault, the pause menu", pauseOpen, how, []);
  await check(
    st,
    "vault, the pause menu with a slider focused",
    async (p) => {
      await pauseOpen(p);
      await p.click('.pause6 [data-tab="audio"]');
      await p.focus(".pause6 input[type=range]");
    },
    "esc",
    [],
  );
  // the job log is J in the vault (Tab is the pack everywhere, as in Duckov: lead, 2026-11-28)
  for (const how of ALL) await check(st, "vault, the job log (J)", key("j"), how, []);
  await check(
    st,
    "vault, the Notes tab",
    async (p) => {
      await key("Tab")(p);
      await p.click('.mb3 [data-tab="notes"]');
      await p.waitForTimeout(300);
    },
    "esc",
    [],
  );
  for (const how of ALL) await check(st, "vault, the workbench plate", stationOpen("bench"), how, []);
  // a card still talking takes its first Esc to jump to the end (story/typewriter.ts): read to the end, then check
  const talkDone = async (p) => {
    await p.evaluate(() => document.querySelector(".talk-sub .npc3-skip")?.click());
    await p.waitForTimeout(150);
  };
  const salRead = async (p) => {
    await stationOpen("sal")(p);
    await talkDone(p);
  };
  for (const how of ["esc", "b"]) await check(st, "vault, Sal's dialogue (read)", salRead, how, []);
  // (a card still talking: tools/keytest.mjs's dialogue rows check its Esc)
  for (const how of ALL) await check(st, "vault, the lockers", stationOpen("locker"), how, []);
  for (const how of ALL) await check(st, "vault, build mode (B)", key("b"), how, []);
  for (const how of ["esc", "b"])
    await check(
      st,
      "vault, build mode placing a piece",
      async (p) => {
        await key("b")(p);
        await G(p, () => window.__g.home.build.choose("plant"));
        await p.waitForTimeout(200);
      },
      how,
      ["build:browse"],
    );
  for (const how of ["esc", "b"])
    await check(
      st,
      "vault, the payout slip",
      async (p) => {
        await G(p, () => window.__ui.slip());
        await p.waitForTimeout(600);
      },
      how,
      [],
    );
  // the Banana Express's crew code box: a text field has the focus, so the game's keys stand aside, but Esc still backs
  // out
  await check(
    st,
    "vault, the crew code field focused",
    async (p) => {
      await stationOpen("deploy")(p);
      await p.click('[data-a="coop:joinform"]');
      await p.waitForTimeout(200);
      await p.focus(".crew6-code");
      if (!(await G(p, () => document.activeElement?.classList.contains("crew6-code"))))
        throw new Error("the crew code field did not take the focus");
    },
    "esc",
    [],
  );
  // the mirror: one step back focuses Done, the next leaves (keyboard and pad alike)
  for (const how of ["esc", "b"]) {
    const name = `vault, the mirror: ${PRESS[how]} twice leaves`;
    if (!want(name)) continue;
    // a fresh page: the dev slip above re-enters the vault with a no-op mirror callback (ui/devhooks.ts slip)
    await st.p?.close();
    const p = (st.p = await st.reopen());
    await stationOpen("mirror")(p);
    const ready = () => window.__G.scene === "creator" && !!document.querySelector(".creator .cats");
    const open = (await pollPage(p, ready, null, 8000)) && (await onScreen(p)).join() === "creator";
    await press(p, how);
    const done = await G(p, () => document.activeElement?.matches("[data-go]") ?? false);
    await press(p, how);
    const left = await pollPage(p, () => window.__G.scene === "bunker", null, 3000);
    log(open && done && left, name, `opened ${open}, Done focused ${done}, back in the vault ${left}`);
  }
  await st.p?.close();
}

// ---------------------------------------------------------------- a raid
{
  const st = { reopen: () => raidPage() };
  for (const how of ["esc", "start"]) await check(st, "raid, nothing open", nothing, how, ["pause"]);
  for (const how of ALL) await check(st, "raid, the pause menu", pauseOpen, how, []);
  for (const how of ALL) await check(st, "raid, the pack (Tab)", key("Tab"), how, []);
  for (const how of ALL) await check(st, "raid, the map (M)", key("m"), how, []);
  const crate = async (p) => {
    await G(p, () => window.__ui.crate("medical"));
    await p.waitForTimeout(300);
  };
  for (const how of ALL) await check(st, "raid, a crate", crate, how, []);
  const jobs = async (p) => {
    await key("Tab")(p);
    await p.click('.mb3 [data-tab="jobs"]');
    await p.waitForTimeout(300);
  };
  for (const how of ALL) await check(st, "raid, the Jobs page", jobs, how, []);
  const keeper = async (p) => {
    if (!(await G(p, () => window.__ui.keeper()))) throw new Error("no Keeper on this map");
    await p.waitForTimeout(400);
    await p.evaluate(() => document.querySelector(".talk-sub .npc3-skip")?.click());
    await p.waitForTimeout(150);
  };
  for (const how of ALL) await check(st, "raid, the Keeper's dialogue", keeper, how, []);
  await check(st, "raid, a hit-stop", (p) => G(p, () => (window.__g.G.hitStop = 0.4)), "esc", ["pause"]);
  // a bonk-out with the pack open: once home, the first Esc closes the receipt, the next opens the pause menu
  const name = "raid, after a bonk-out with the pack open";
  if (want(name)) {
    const p = await reset(st);
    await key("Tab")(p);
    await G(p, () => {
      window.__G.hp = 0;
      window.__G.alive = false;
      window.__ui.hud.bonkOut();
    });
    const home = await pollPage(
      p,
      () => window.__G.scene === "bunker" && !!document.querySelector("#ui > .panel"),
      null,
      30000,
    );
    await press(p, "esc");
    const slipGone = (await onScreen(p)).length === 0;
    await press(p, "esc");
    const then = await onScreen(p);
    log(home && slipGone && then.join() === "pause", name, `home ${home}, slip closed ${slipGone}, then [${then}]`);
  }
  await st.p?.close();
}

// ---------------------------------------------------------------- a new player: the creator, the arrival, Barney
if (want("new player")) {
  const p = track(await b.newPage({ viewport: { width: 1280, height: 800 } }));
  await p.addInitScript(PAD_SHIM);
  await p.goto(`${BASE}/game.html?dev&fresh`);
  await p.waitForFunction(() => window.__G?.scene === "creator" && !!document.querySelector(".creator .cats"), null, {
    timeout: 120000,
  });
  await p.waitForTimeout(600);
  // first launch: Esc can only move to Done (there is nothing to go back to); it never skips the creator
  await press(p, "esc");
  const done = await G(p, () => document.activeElement?.matches("[data-go]") ?? false);
  await press(p, "esc");
  const stays = await G(p, () => window.__G.scene === "creator");
  log(done && stays, "new player, the creator: Esc focuses Done and stays", `Done focused ${done}, stays ${stays}`);
  await p.click("[data-go]");
  // the arrival cutscene: Esc skips it (story/intro.ts)
  await p.waitForTimeout(1500);
  await press(p, "esc");
  const home = await pollPage(p, () => window.__G.scene === "bunker", null, 15000);
  log(home, "new player, the arrival: Esc skips to the vault");
  // Barney speaks first: Esc jumps to the end of what he says, the next closes his panel, the next opens the pause
  const barney = await pollPage(p, () => !!document.querySelector("#ui > .panel"), null, 15000);
  const talking = await G(p, () => document.querySelector(".talk-sub .npc3-lines")?.dataset.state !== "end");
  if (talking) await press(p, "esc");
  await press(p, "esc");
  const closed = (await onScreen(p)).length === 0;
  await press(p, "esc");
  const paused = (await onScreen(p)).join() === "pause";
  log(
    barney && closed && paused,
    "new player, Barney's panel: Esc closes it, then Esc pauses",
    `barney ${barney}, closed ${closed}, paused ${paused}`,
  );
  await p.close();
}

await finishSuite(checks, b, errs);
