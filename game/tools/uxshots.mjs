/* eslint-disable max-lines -- standalone Playwright UX review capture script */
// Before and after captures for the next-step and text pass (research/ux/NEXT_STEP_AND_TEXT_AUDIT.md, gaps G1-G14).
// Each scene loads a save fixture through ?dev, closes what the fixture opens, and captures the screen a player would
// see, plus the visible guidance text (the tracker, the tutorial card, the open panel) into DIR/text.json. The same
// scenes run on any build, so a capture of master and one of the branch compare like for like.
//   node --import ./tools/routed.mjs tools/uxshots.mjs --shots DIR     DIST=<build> BASE=http://bv.localhost
// Exit 1 only if the page throws; this tool records, the suites assert.
import { chromium } from "playwright-core";
import { writeFileSync, mkdirSync } from "node:fs";

const BASE = process.env.BASE ?? "http://127.0.0.1:5358";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
const argAt = (flag) => (process.argv.includes(flag) ? process.argv[process.argv.indexOf(flag) + 1] : null);
const SHOTS = argAt("--shots") ?? "/tmp/bv-uxshots";
mkdirSync(SHOTS, { recursive: true });
const launch = {
  executablePath: "/usr/bin/chromium",
  headless: !process.argv.includes("--headed"),
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
};
const b = await chromium.launch(launch);
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
const errs = [];
p.on("pageerror", (e) => errs.push(String(e)));
const G = (fn, arg) => p.evaluate(fn, arg);
const wait = (ms) => p.waitForTimeout(ms);
const until = async (fn, arg, ms = 8000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (await G(fn, arg)) return true;
    await wait(60);
  }
  return false;
};
const texts = {};
/** what guidance a player can read right now: the tracker, the tutorial card, the open panel */
const visibleText = () =>
  G(() => {
    const vis = (el) => !!el && getComputedStyle(el).display !== "none" && getComputedStyle(el).opacity !== "0";
    const pick = (sel) =>
      [...document.querySelectorAll(sel)]
        .filter(vis)
        .map((el) => el.innerText.trim())
        .join(" | ");
    return {
      tracker: pick(".q3-track"),
      card: pick(".tut3.on"),
      panel: pick("#ui > .panel"),
      toast: pick(".h3-toast.on"),
    };
  });
const shot = async (name, ms = 400) => {
  await wait(ms);
  await p.screenshot({ path: `${SHOTS}/${name}.png` });
  texts[name] = await visibleText();
  console.log(`shot ${name}`, JSON.stringify(texts[name]).slice(0, 220));
};
const closePanels = async () => {
  for (let k = 0; k < 6 && (await p.locator("#ui > .panel").count()); k++) {
    await p.keyboard.press("Escape");
    await wait(250);
  }
};
const BARNEY = [
  "barney_legs",
  "barney_pod",
  "barney_crate",
  "barney_note",
  "barney_fight",
  "barney_home",
  "barney_window",
  "barney_sell",
  "barney_bench",
];
const upTo = (id) => BARNEY.slice(0, BARNEY.indexOf(id));
const VAULT_BASE = { v: 2, next: 3, tokens: {}, levels: {}, items: [{ uid: 1, def: "fence", x: -13, z: -12, r: 0 }] };
const WITH_SAL = {
  v: 2,
  next: 4,
  tokens: {},
  levels: {},
  items: [
    { uid: 1, def: "fence", x: -13, z: -12, r: 0 },
    { uid: 2, def: "bench", x: 6, z: -12, r: 0 },
    { uid: 3, def: "sal", x: 10, z: -12, r: 0 },
  ],
};
const SEEN_ALL = ["arrive:fence", "arrive:sal", "line:sal-counts"];
/** load a save fixture: the current save with these fields over it, then the vault or a raid. The fixture is written
 *  from a blank page on the same origin, so the game's own save on unload can't overwrite it */
let pristine = null;
const boot = async (patch, query = "") => {
  pristine ??= await G(() => {
    const s = structuredClone(window.__G.save);
    delete s.activeRaid;
    delete s.deployReceipt;
    return s;
  });
  const base = pristine;
  await p.goto(`${BASE}/blank`);
  await G(
    ([s, pt]) => {
      const quests = { ...s.quests, ...(pt.quests ?? {}) };
      localStorage.setItem("bv_g1", JSON.stringify({ ...s, lookDone: true, ...pt, quests }));
    },
    [base, patch],
  );
  await p.goto(`${BASE}/game.html?dev${query}`);
  const raid = query.includes("raid");
  await p.waitForFunction((r) => window.__G?.scene === (r ? "raid" : "bunker") && (r || window.__g?.home), raid, {
    timeout: 120000,
  });
  if (!raid) await until(() => !window.__g.home.arriving(), null, 20000);
  await wait(1500);
};
const standAt = async (station, dz = 1.6) => {
  const s = await G((id) => window.__g.home.stations().find((q) => q.id === id), station);
  if (!s) return false;
  await G(([x, z]) => window.__g.home.pos.set(x, 0, z), [s.x, s.z + dz]);
  await wait(350);
  return true;
};
/** click through a paged dialogue (the new card), one capture per page; a one-shot panel is one page */
const pages = async (name, max = 8) => {
  for (let k = 0; k < max; k++) {
    await shot(`${name}-p${k + 1}`, k ? 250 : 900);
    const line = p.locator("#ui > .panel .npc3-lines[data-pages]");
    if (!(await line.count())) return;
    const more = await G(() => {
      const el = document.querySelector("#ui > .panel .npc3-lines[data-pages]");
      return !!el && el.dataset.state !== "end";
    });
    if (!more) return;
    await line.click();
    await wait(80);
    await line.click();
  }
};

await p.goto(`${BASE}/game.html?dev&fresh`);
await p.waitForFunction(() => window.__G?.save, null, { timeout: 120000 });

/** one scene: a failure is logged and the next scene still runs */
const failures = [];
let sceneN = 0;
const ONLY = argAt("--only");
const scene = async (fn) => {
  sceneN++;
  if (ONLY && !ONLY.split(",").includes(String(sceneN))) return;
  try {
    await fn();
  } catch (e) {
    failures.push(`scene ${sceneN}: ${String(e).split("\n")[0]}`);
    console.log("scene failed:", failures.at(-1));
    await p.screenshot({ path: `${SHOTS}/fail-scene${sceneN}.png` }).catch(() => {});
  }
};

// ---- G12 and G9 and G1: the tutorial raid at the crate step, Dial's echo over the card, a bonk, the receipt, home
await scene(async () => {
  await boot(
    {
      money: 0,
      stats: { ...(await G(() => window.__G.save.stats)), extracts: 0 },
      quests: {
        intro: true,
        tutorial: "on",
        active: ["barney_crate"],
        tracked: "barney_crate",
        done: upTo("barney_crate"),
        unlocks: [],
        notes: [],
        seen: [],
        progress: {},
      },
    },
    "&raid",
  );
  await wait(2200);
  await shot("g12-raid-echo-and-card", 0);
  await G(() => {
    window.__G.hp = 0;
    window.__G.alive = false;
    window.__ui.hud.bonkOut();
  });
  await until(() => window.__G.scene === "bunker", null, 20000);
  await shot("g09-receipt-first-bonk", 1500);
  await closePanels();
  await shot("g01-home-after-bonk", 1200);
});

// ---- G13: the tutorial note lost (the note step, at home)
await scene(async () => {
  await boot({
    quests: {
      intro: true,
      tutorial: "on",
      active: ["barney_note"],
      tracked: "barney_note",
      done: upTo("barney_note"),
      unlocks: [],
      notes: [],
      seen: [],
      progress: {},
    },
  });
  await closePanels();
  await shot("g13-note-lost-home", 800);
});

// ---- G2: the Fence sale finishes "Cash Is King": Barney's thanks and the workbench pitch
await scene(async () => {
  await boot({
    money: 0,
    reserved: ["coconut", "banana"],
    base: VAULT_BASE,
    quests: {
      intro: true,
      tutorial: "on",
      active: ["barney_sell"],
      tracked: "barney_sell",
      done: upTo("barney_sell"),
      unlocks: ["npc:fence"],
      notes: [],
      seen: ["arrive:fence"],
      progress: {},
    },
  });
  await closePanels();
  await standAt("sell");
  await p.keyboard.press("e");
  await p.waitForSelector('button[data-a="sellAll"]');
  await shot("g13-fence-counter", 300);
  await p.click('button[data-a="sellAll"]');
  await until(
    () => /Make It Yours|vault, not a home/.test(document.querySelector(".panel.npc")?.textContent ?? ""),
    null,
    5000,
  );
  await pages("g02-sell-done");
  await closePanels();
  await shot("g02-after-dialogue", 800);
  // ---- the first build screen (the workbench step)
  await p.keyboard.press("b");
  await p.waitForSelector(".bld3-cat");
  await shot("build-first-screen", 600);
  await p.keyboard.press("Escape");
  await wait(400);
});

// ---- G13: nothing to sell at the Fence's step
await scene(async () => {
  await boot({
    money: 0,
    reserved: [],
    base: VAULT_BASE,
    quests: {
      intro: true,
      tutorial: "on",
      active: ["barney_sell"],
      tracked: "barney_sell",
      done: upTo("barney_sell"),
      unlocks: ["npc:fence"],
      notes: [],
      seen: ["arrive:fence"],
      progress: {},
    },
  });
  await closePanels();
  await shot("g13-nothing-to-sell", 800);
});

// ---- G3 and G4: the tutorial handed off, Sal and the Fence moved in, no job taken
await scene(async () => {
  await boot({
    money: 40,
    reserved: [],
    base: WITH_SAL,
    quests: {
      intro: true,
      tutorial: "done",
      active: [],
      tracked: null,
      done: [...BARNEY],
      unlocks: ["npc:fence", "npc:sal", "codex:barney"],
      notes: ["note_barney_welcome"],
      seen: SEEN_ALL,
      progress: {},
    },
  });
  await closePanels();
  await shot("g03-handoff-overview", 1500);
});

// ---- G10 and G11 and G14: Sal with a ready job and more on offer; hand it in; the job log after
await scene(async () => {
  await boot({
    money: 60,
    reserved: ["vine_rope", "vine_rope", "vine_rope", "old_gear"],
    base: WITH_SAL,
    quests: {
      intro: true,
      tutorial: "done",
      active: ["sal_supplies"],
      tracked: "sal_supplies",
      done: [...BARNEY, "sal_roadmap", "sal_office"],
      unlocks: ["npc:fence", "npc:sal", "codex:barney", "dest:plantation"],
      notes: [],
      seen: SEEN_ALL,
      progress: { "sal_office/0": 1 },
    },
  });
  await closePanels();
  await standAt("sal", 1.2);
  await p.keyboard.press("e");
  await p.waitForSelector(".panel.npc");
  await shot("g10-sal-ready-and-offers", 900);
  await p.click('button[data-a="q:turnin:sal_supplies"]');
  await wait(600);
  await pages("g10-sal-thanks");
  await closePanels();
  await until(() => !window.__g.home.arriving(), null, 20000);
  await closePanels();
  await shot("g11-after-payment", 1500);
  await p.keyboard.press("Tab"); // the job log moved off J (UI v6)
  await p.waitForSelector(".panel.qlog");
  await shot("g14-jobs-after-payment", 500);
  await closePanels();
});

// ---- G6: the payroll tracked, then the Fence's job taken
await scene(async () => {
  await boot({
    money: 60,
    base: WITH_SAL,
    quests: {
      intro: true,
      tutorial: "skipped",
      active: ["sal_payroll"],
      tracked: "sal_payroll",
      done: ["sal_roadmap"],
      unlocks: ["npc:fence", "npc:sal", "codex:barney", "dest:plantation"],
      notes: [],
      seen: SEEN_ALL,
      progress: {},
    },
  });
  await closePanels();
  await standAt("sell");
  await p.keyboard.press("e");
  await p.waitForSelector("#ui > .panel");
  const take = p.locator('button[data-a="q:accept:fence_quiet"]');
  if (await take.count()) await take.click();
  await wait(400);
  await closePanels();
  texts["g06-tracked"] = await G(() => window.__G.save.quests.tracked);
  await shot("g06-after-taking-a-side-job", 600);
});

// ---- G8: Sal's shelves with no materials; the build screen, then the vault
await scene(async () => {
  await boot({
    money: 30,
    reserved: [],
    base: WITH_SAL,
    quests: {
      intro: true,
      tutorial: "done",
      active: ["sal_office"],
      tracked: "sal_office",
      done: [...BARNEY, "sal_roadmap"],
      unlocks: ["npc:fence", "npc:sal", "codex:barney", "dest:plantation"],
      notes: [],
      seen: SEEN_ALL,
      progress: { "sal_office/0": 1 },
    },
  });
  await closePanels();
  await p.keyboard.press("b");
  await p.waitForSelector(".bld3-cat");
  await shot("g08-build-short", 600);
  await p.keyboard.press("Escape");
  await wait(400);
  await shot("g08-vault-after-closing-build", 800);
});

// ---- G5 and G7: the road map job tracked, in the raid; then the map
await scene(async () => {
  await boot(
    {
      money: 0,
      base: WITH_SAL,
      quests: {
        intro: true,
        tutorial: "done",
        active: ["sal_roadmap"],
        tracked: "sal_roadmap",
        done: [...BARNEY],
        unlocks: ["npc:fence", "npc:sal", "codex:barney"],
        notes: [],
        seen: SEEN_ALL,
        progress: {},
      },
    },
    "&raid&peace",
  );
  await shot("g05-raid-roadmap-tracker", 1500);
  await p.keyboard.press("m");
  await wait(800);
  await shot("g07-map-roadmap", 400);
  await p.keyboard.press("m");
  await wait(300);
  await G(() => window.__G.pack.push("road_map@ux1"));
  await shot("g05-raid-map-in-pack", 1200);
});

// ---- the dialogue pages: Sal's first pitch (the roadmap offer), paged
await scene(async () => {
  await boot({
    money: 40,
    base: WITH_SAL,
    quests: {
      intro: true,
      tutorial: "done",
      active: [],
      tracked: null,
      done: [...BARNEY],
      unlocks: ["npc:fence", "npc:sal", "codex:barney"],
      notes: [],
      seen: SEEN_ALL,
      progress: {},
    },
  });
  await closePanels();
  await standAt("sal", 1.2);
  await p.keyboard.press("e");
  await p.waitForSelector(".panel.npc");
  await pages("dialogue-sal-pitch");
});

writeFileSync(`${SHOTS}/text.json`, JSON.stringify(texts, null, 2));
if (errs.length) console.log("page errors:", errs.slice(0, 5));
if (failures.length) console.log("scenes failed:", failures);
await b.close();
process.exit(errs.length ? 1 : 0);
