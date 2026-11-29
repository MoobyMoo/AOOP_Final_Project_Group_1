// The keyboard contract (research/ux/KEYBOARD_CONTRACT.md; Moo, 2026-11-28: "pressing enter esc or whatever closes
// stuff and stuff is ez too right", "pressing left click or enter should go next too in dialogue"). One row per screen
// in the vault and the raid. Each row opens its screen fresh and checks, with real keys and the real mouse:
//   focus     the keyboard focus lands on a control in the screen, with a visible ring
//   default   a highlighted default exists, and it is never the destructive choice (sell all, leave the raid)
//   prompt    the default shows "Enter" and the corner shows "Close [Esc]" (the pause menu: its Resume)
//   enter     Enter presses that default
//   esc       Esc closes the screen, one layer: nothing behind it opens
//   toggle    the screen's own key shuts it (Tab, J, M, B, E)
//   leak      W held, R and a click on the world while it is open move nothing, reload nothing, fire nothing
// The dialogue rows check the advance: a click anywhere, Enter, Space and E finish a line, then turn the page; the
// hint "Click / Enter" is on the card; Esc skips to the end, the next Esc closes; on the last page Enter takes the job;
// the Take-the-job button is pinned outside the scrolling panel, whole and uncovered (1280x720 and 1920x1080). A
// conversation with nothing to press (Barney's first greeting) closes on Enter, Space or a click at its last line.
// Every check fails by throwing (test-helpers.mjs runTask).
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/keytest.mjs [--only TEXT]
import { chromium } from "playwright-core";
import { FULL_VAULT, openOnSave } from "./vaultfixture.mjs";
import { finishSuite, pollPage, quietRaid, startSuite, readOn } from "./test-helpers.mjs";

const { BASE, b, checks, errs, step } = await startSuite(chromium);
const ONLY = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1] : null;
const G = (p, fn, arg) => p.evaluate(fn, arg);
const failedRows = new Set();
const fail = (msg) => {
  throw new Error(msg);
};

async function vaultPage(w = 1280, h = 720) {
  const out = await openOnSave(b, BASE, FULL_VAULT, { w, h, query: "dev&notutorial" });
  out.p.on("pageerror", (e) => errs.push(String(e)));
  await out.p.waitForFunction(() => window.__G?.scene === "bunker" && window.__g?.home, null, { timeout: 120000 });
  await out.p.waitForTimeout(1200);
  return out.p;
}
const raidPage = (w = 1280, h = 720) => quietRaid(b, BASE, errs, { w, h });
/** the world state a leaked key would change: where the hero stands, his rounds, a dodge under way */
const hero = (p) =>
  G(p, () => {
    const g = window.__G;
    const at = g.scene === "raid" ? g.pp : window.__g.home.pos;
    return { x: +at.x.toFixed(3), z: +at.z.toFixed(3), mag: g.mag, roll: g.rollT ?? -1 };
  });
/** the screen's root, if it is on screen */
const rootOf = (p, sel) =>
  G(
    p,
    (sel) => {
      const r = document.querySelector(sel);
      return !!r && r.getBoundingClientRect().width > 0;
    },
    sel,
  );
/** the default control: the focused one inside the screen, else its highlighted primary */
const defaultOf = (p, sel) =>
  G(
    p,
    (sel) => {
      const root = document.querySelector(sel);
      if (!root) return null;
      const a = document.activeElement;
      const el =
        a && a !== document.body && root.contains(a) && a.matches("button, [tabindex]")
          ? a
          : root.querySelector(".pri");
      if (!el) return null;
      const cs = getComputedStyle(el);
      const after = getComputedStyle(el, "::after").content;
      el.dataset.keytestDefault = "1";
      // every control spends (a banana price, a launch): the screen focuses its panel instead (ui/menunav.ts)
      const spends = (b) => /🍌/.test(b.textContent) || /^(launch:|deploy:)/.test(b.dataset.a ?? "");
      const controls = [...root.querySelectorAll("button:not([disabled]), summary, [tabindex='0'], input, select")];
      const plate = el === a && el === root && controls.every(spends);
      return {
        plate,
        text: (el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 40),
        focused: el === a,
        ring: (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2) || cs.boxShadow !== "none",
        // the "Enter" cap beside the focused control (ui/menunav.ts placeTip), or a cap of its own
        enter: (() => {
          const t = document.querySelector(".enter-tip.on");
          if (!t || el !== a) return /Enter/.test(after) || /Enter/.test(el.textContent);
          const r = el.getBoundingClientRect(),
            q = t.getBoundingClientRect();
          return q.right > r.left && q.left < r.right + 30 && q.bottom > r.top - 30 && q.top < r.bottom;
        })(),
        a: el.dataset.a ?? "",
      };
    },
    sel,
  );
const clickSpy = (p) =>
  G(p, () => {
    window.__keytestClicked = null;
    if (window.__keytestSpy) return;
    window.__keytestSpy = true;
    addEventListener(
      "click",
      (e) => {
        const t = e.target.closest?.("[data-keytest-default]");
        if (t) window.__keytestClicked = t.textContent.trim().slice(0, 40);
      },
      true,
    );
  });

/** one screen's row of checks */
async function row(r) {
  if (ONLY && !r.name.includes(ONLY)) return;
  const fresh = async () => {
    await page?.close();
    page = await (r.scene === "raid" ? raidPage() : vaultPage());
    await r.open(page);
    await page.waitForTimeout(500);
    if (!(await rootOf(page, r.root))) fail(`${r.name} did not open`);
    // a screen that opens talking (the Fence) reads to its end first: the dialogue rows below check the talking.
    // Through its Skip button by script, which leaves the focus where the screen put it
    await G(page, () => document.querySelector(".talk-sub .npc3-skip")?.click());
    await page.waitForTimeout(150);
    if (!(await rootOf(page, r.root))) fail(`${r.name} did not open`);
    return page;
  };
  let page = null;
  /** open it again for the next check; false (the row ends, logged) if it no longer opens */
  const reopen = async () => {
    const before = checks.failed;
    await run("opens again", async () => {
      await fresh();
    });
    return checks.failed === before;
  };
  const run = async (what, f) => {
    const before = checks.failed;
    await step(`${r.name}: ${what}`, f);
    if (checks.failed > before) failedRows.add(r.name);
  };
  await run("opens", async () => {
    await fresh();
  });
  if (!page) return;
  if (!r.noActions) {
    await run("focus lands on a control, ring showing", async () => {
      const d = await defaultOf(page, r.root);
      if (!d?.focused) fail(`nothing focused (default ${JSON.stringify(d)})`);
      if (!d.ring && !d.plate) fail(`no focus ring on "${d.text}"`);
    });
    await run("a highlighted default exists, and it is safe", async () => {
      const d = await defaultOf(page, r.root);
      if (!d) fail("no default action");
      if (r.unsafe && r.unsafe.test(d.text + " " + d.a)) fail(`the default is "${d.text}"`);
    });
    await run("the default shows Enter; the corner shows the way out", async () => {
      const d = await defaultOf(page, r.root);
      if (!d?.enter && !d?.plate) fail(`"${d?.text}" shows no Enter`);
      const way = await G(page, () => {
        const c = document.querySelector(".back-chip.on");
        return c ? c.textContent.trim() : document.querySelector(".pause6 [data-a='resume']") ? "Resume" : "";
      });
      if (!/Close|Resume/.test(way)) fail(`no Close [Esc] (corner: "${way}")`);
    });
    await run("Enter presses the default (where every control spends: Enter spends nothing)", async () => {
      const d = await defaultOf(page, r.root);
      if (d?.plate) {
        const m0 = await G(page, () => window.__G.save.money);
        await page.keyboard.press("Enter");
        await page.waitForTimeout(300);
        if ((await G(page, () => window.__G.save.money)) !== m0) fail("Enter spent money");
        return;
      }
      await clickSpy(page);
      // a conversation's default is to read on: Enter turns the line, then the stage (the one-box dialogue)
      const state = () =>
        G(page, () => {
          const lines = document.querySelector("#ui > .panel .talk-sub .npc3-lines");
          const talk = [lines?.dataset.page, lines?.dataset.state, lines?.closest(".talk6")?.dataset.talk];
          return JSON.stringify([window.__G.save, window.__G.pack, document.activeElement?.dataset?.src, talk]);
        });
      const s0 = await state();
      await page.keyboard.press("Enter");
      await page.waitForTimeout(300);
      // a press is a click on the default, or (the loot screen acts without a click) what it changed
      const hit = (await G(page, () => window.__keytestClicked)) || (await state()) !== s0;
      if (!hit) fail("Enter pressed nothing");
    });
    if (!(await reopen())) return;
  }
  await run("Esc closes it, one layer", async () => {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    if (await rootOf(page, r.root)) fail("still open");
    if (r.root !== ".pause6" && (await rootOf(page, ".pause6"))) fail("the pause menu opened behind it");
  });
  if (r.toggle) {
    if (!(await reopen())) return;
    await run(`its key (${r.toggle}) shuts it`, async () => {
      await page.keyboard.press(r.toggle);
      await page.waitForTimeout(400);
      if (await rootOf(page, r.root)) fail("still open");
    });
  }
  if (!(await reopen())) return;
  await run("no key leaks while it is open (W held, R, a click on the world)", async () => {
    const a = await hero(page);
    await page.keyboard.down("KeyW");
    await page.waitForTimeout(350);
    await page.keyboard.up("KeyW");
    await page.keyboard.press("r");
    const vp = page.viewportSize();
    await page.mouse.click(vp.width * 0.5, vp.height * 0.62);
    await page.waitForTimeout(400);
    const c = await hero(page);
    if (a.x !== c.x || a.z !== c.z) fail(`he moved ${JSON.stringify(a)} -> ${JSON.stringify(c)}`);
    if (c.mag !== a.mag) fail(`a shot went off (${a.mag} -> ${c.mag})`);
    if (c.roll > 0 && a.roll <= 0) fail("he dodged");
  });
  await page?.close();
}

const station = (id) => (p) => G(p, (id) => window.__g.home.open(id), id);
const key = (k) => async (p) => {
  await p.keyboard.press(k);
  await p.waitForTimeout(400);
};
const ROWS = [
  { name: "vault: pause menu", scene: "vault", open: key("Escape"), root: ".pause6", unsafe: /Leave/ },
  { name: "vault: job log", scene: "vault", open: key("j"), root: "#ui > .panel", toggle: "j" },
  { name: "vault: workbench", scene: "vault", open: station("bench"), root: "#ui > .panel", toggle: "e" },
  { name: "vault: Banana Express", scene: "vault", open: station("deploy"), root: "#ui > .panel", toggle: "e" },
  {
    name: "vault: lockers",
    scene: "vault",
    // a stored helmet: the locker opens on it, and Enter wears it
    open: async (p) => {
      await G(p, () => window.__G.save.locker.push(window.__ui.own("guard_helmet")));
      await station("locker")(p);
    },
    root: ".lv",
    toggle: "e",
  },
  { name: "vault: supply shelves", scene: "vault", open: station("shelf"), root: "#ui > .panel", toggle: "e" },
  { name: "vault: market board", scene: "vault", open: station("market"), root: "#ui > .panel", toggle: "e" },
  { name: "vault: the Fence", scene: "vault", open: station("sell"), root: "#ui > .panel", unsafe: /Sell for|sellAll/ },
  { name: "vault: build mode", scene: "vault", open: key("b"), root: ".bld3", toggle: "b" },
  { name: "vault: payout slip", scene: "vault", open: (p) => G(p, () => window.__ui.slip()), root: "#ui > .panel" },
  { name: "raid: pause menu", scene: "raid", open: key("Escape"), root: ".pause6", unsafe: /Leave/ },
  { name: "raid: pack (Tab)", scene: "raid", open: key("Tab"), root: ".lv", toggle: "Tab" },
  { name: "raid: map (M)", scene: "raid", open: key("m"), root: ".mv3", toggle: "m", noActions: true },
  {
    name: "raid: a crate",
    scene: "raid",
    // its first find revealed (the focus moves to it then)
    open: async (p) => {
      await G(p, () => window.__ui.crate("medical"));
      await pollPage(p, () => !!document.querySelector(".lv-them [data-src]"), null, 6000);
      await p.waitForTimeout(200);
    },
    root: ".lv",
    toggle: "e",
  },
];
for (const r of ROWS) await row(r);

// ---------------------------------------------------------------- dialogue: advance, skip, take the job
/** the talk card: its page, its state, the hint, and the lead job's primary button */
const talk = (p) =>
  G(p, () => {
    const c = document.querySelector(".talk-sub .npc3-lines[data-pages]");
    if (!c) return null;
    const pages = [...c.querySelectorAll(".npc3-page")];
    const page = pages.findIndex((x) => !x.hidden);
    const foot = c.parentElement.textContent;
    return { page, pages: pages.length, state: c.dataset.state, hint: /Click/.test(foot) && /Enter/.test(foot) };
  });
/** a giver with a job on offer and more than one page to say: the first station that has one */
async function talker(w, h) {
  for (const id of ["barney", "sal", "radio", "sell"]) {
    const p = await vaultPage(w, h);
    await station(id)(p);
    await p.waitForTimeout(700);
    const t = await talk(p);
    const offer = await G(p, () => !!document.querySelector(".panel [data-a^='q:accept:']"));
    if (t && t.pages > 1 && offer) return { p, id };
    await p.close();
  }
  return { p: null, id: null };
}
if (!ONLY || "dialogue".includes(ONLY)) {
  const { p, id } = await talker(1280, 720);
  const name = `dialogue (${id ?? "none found"})`;
  const run = async (what, f) => {
    const before = checks.failed;
    await step(`${name}: ${what}`, f);
    if (checks.failed > before) failedRows.add(name);
  };
  await run("a giver with a job and more than one page (setup)", () => (p ? true : fail("none in the fixture")));
  if (p) {
    await run('the card says "Click / Enter"', async () => {
      if (!(await talk(p)).hint) fail("no hint on the card");
    });
    // each input on a fresh conversation: the first press finishes a typing line, so press until the page turns
    // (at most twice)
    for (const [what, act] of [
      ["a left click on the world", (q) => q.mouse.click(300, 300)],
      ["Enter", (q) => q.keyboard.press("Enter")],
      ["Space", (q) => q.keyboard.press("Space")],
      ["E", (q) => q.keyboard.press("e")],
    ]) {
      const { p: t } = await talker(1280, 720);
      await run(`${what} turns the page, and nothing else moves`, async () => {
        if (!t) fail("no talker");
        const t0 = await talk(t);
        const a = await hero(t);
        const jobs = await G(t, () => window.__G.save.quests.active.length);
        for (let k = 0; k < 2 && (await talk(t))?.page === t0.page; k++) {
          await act(t);
          await t.waitForTimeout(200);
        }
        const t1 = await talk(t);
        if (!t1) fail("the card closed");
        if (t1.page === t0.page) fail(`still on page ${t0.page + 1} of ${t0.pages}`);
        const c = await hero(t);
        if (a.x !== c.x || a.z !== c.z) fail("he walked");
        if ((await G(t, () => window.__G.save.quests.active.length)) !== jobs) fail("it also took the job");
      });
      await t?.close();
    }
    await p.close();
    const { p: q } = await talker(1280, 720);
    await run("Esc skips to the end, the card stays; E does not close it; the next Esc closes", async () => {
      await q.keyboard.press("Escape");
      await q.waitForTimeout(250);
      const t = await talk(q);
      if (!t) fail("Esc closed the whole card");
      if (t.state !== "end") fail(`on page ${t.page + 1} of ${t.pages} (${t.state})`);
      await q.keyboard.press("e");
      await q.waitForTimeout(250);
      if (!(await talk(q))) fail("E closed the conversation (only Esc may)");
      await q.keyboard.press("Escape");
      await q.waitForTimeout(250);
      if (await talk(q)) fail("the second Esc left it open");
    });
    await q.close();
    for (const [w, h] of [
      [1280, 720],
      [1920, 1080],
    ]) {
      const { p: r } = await talker(w, h);
      await run(`${w}x${h}: "Take the job" is pinned, whole and uncovered`, async () => {
        await readOn(r); // the offer follows the lines (the one-box dialogue): read them, then look at its button
        const v = await G(r, () => {
          const btn = document.querySelector(".panel [data-a^='q:accept:']");
          if (!btn) return null;
          const b = btn.getBoundingClientRect();
          // on screen whole, and the topmost thing at its centre and its corners (nothing over it, no fade on it)
          const pts = [
            [b.left + b.width / 2, b.top + b.height / 2],
            // 5 px in: inside the button's 10 px rounded corner at every UI scale (3 px in fell outside the curve at
            // 1080p, where it hit the row behind the button, not something over it)
            [b.left + 5, b.top + 5],
            [b.right - 5, b.bottom - 5],
          ];
          const clear = pts.every(([x, y]) => btn.contains(document.elementFromPoint(x, y)));
          const inView = b.top >= 0 && b.left >= 0 && b.bottom <= innerHeight && b.right <= innerWidth;
          const scroller = btn.closest(".talk-side, .talk-card");
          return { clear, inView, inScroll: !!scroller };
        });
        if (!v) fail("no Take the job button");
        if (!v.inView || !v.clear) fail(`not fully in view and uncovered (${JSON.stringify(v)})`);
        if (v.inScroll) fail("it is inside the scrolling panel (it must be pinned outside it)");
      });
      await run(`${w}x${h}: on the last page, Enter takes the job`, async () => {
        const job = await G(r, () =>
          document.querySelector(".panel [data-a^='q:accept:']")?.dataset.a.slice("q:accept:".length),
        );
        await readOn(r); // Enter turns each page, then brings the offer up with Take the job focused
        await r.keyboard.press("Enter");
        await r.waitForTimeout(400);
        const active = await G(r, () => window.__G.save.quests.active);
        if (!active.includes(job)) fail(`${job} not taken (active: ${active.join(", ")})`);
      });
      await r.close();
    }
  }
}
// ---------------------------------------------------------------- a conversation with nothing to take
/** a conversation with nothing in it to press: Uncle Barney's first greeting on a new profile (no job to take, no
 *  replies; his tutorial card only). Through the creator and the arrival the way a new player comes */
async function quietTalker() {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto(`${BASE}/game.html?dev&fresh`);
  await p.waitForFunction(() => window.__G?.scene === "creator" && !!document.querySelector("[data-go]"), null, {
    timeout: 120000,
  });
  await p.click("[data-go]");
  await p.waitForTimeout(1500);
  await p.keyboard.press("Escape"); // skips the arrival
  const ok = await pollPage(
    p,
    () => window.__G.scene === "bunker" && !!document.querySelector("#ui > .panel .talk-sub"),
    null,
    20000,
  );
  const bare = await G(p, () => !document.querySelector("#ui > .panel .pri, #ui > .panel .talk-side button"));
  if (ok && bare) return { p, id: "barney" };
  await p.close();
  return { p: null, id: null };
}
if (!ONLY || "nothing to take".includes(ONLY)) {
  for (const [what, act] of [
    ["Enter", (q) => q.keyboard.press("Enter")],
    ["Space", (q) => q.keyboard.press("Space")],
    ["a click on the world", (q) => q.mouse.click(300, 300)],
  ]) {
    const { p, id } = await quietTalker();
    const name = `nothing to take (${id ?? "none found"})`;
    const before = checks.failed;
    await step(`${name}: on the last line, ${what} closes the conversation`, async () => {
      if (!p) fail("no giver without an offer in the fixture");
      await G(p, () => document.querySelector(".talk-sub .npc3-skip")?.click());
      await p.waitForTimeout(150);
      await act(p);
      await p.waitForTimeout(300);
      if (await G(p, () => !!document.querySelector("#ui > .panel"))) fail("still open");
      if (await G(p, () => !!document.querySelector(".pause6"))) fail("the pause menu opened");
    });
    if (checks.failed > before) failedRows.add(name);
    await p?.close();
  }
}
console.log(`\nscreens that failed: ${[...failedRows].join("; ") || "none"}`);
await finishSuite(checks, b, errs);
