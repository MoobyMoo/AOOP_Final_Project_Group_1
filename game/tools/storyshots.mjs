/* eslint-disable max-lines -- standalone Playwright story dialogue & job log test */
// Story captures and checks (G1.5 row 40) with real mouse and keys; save setup through ?dev:
//   intro    a brand-new save: the creator's "Let's get to business", then the arrival plays (four frames), Esc skips
//            the rest, the vault follows; a reload does not play it again
//   vault    a mid-game vault (the Fence's window, Sal's desk, the radio desk): each NPC's dialogue (E), a bark, the
//            job log (Tab), the Fence's counter, Sal's shop with job-unlocked stock
//   raid     the Grove Keeper's camp in the mangrove: their dialogue and trades (E), take their job, hand over two
//            honey pots (the payout from the live pack); a lore note read in the Tab screen; job log beside the pack
// node tools/storyshots.mjs --shots DIR [--headed]   BASE=http://127.0.0.1:5358 (never 5318 or 5340). Exit 1 on failure.
import { chromium } from "playwright-core";
import { dialogueText } from "./dialogue-test.mjs";
import { escUntilGone, readOn, talkClick } from "./test-helpers.mjs";
const closeTalk = () => escUntilGone(p);
const BASE = process.env.BASE ?? "http://127.0.0.1:5359";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  headless: !process.argv.includes("--headed"),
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
const shot = async (name, wait = 350) => {
  if (SHOTS) {
    await p.waitForTimeout(wait);
    await p.screenshot({ path: `${SHOTS}/${name}.png` });
  }
};
const boot = async (patch, query = "") => {
  const save = await G(() => structuredClone(window.__G.save));
  delete save.activeRaid;
  delete save.deployReceipt;
  await p.goto(`${BASE}/blank`);
  await G(
    ([current, patch]) => {
      const quests = { ...current.quests, tutorial: "skipped", progress: {}, ...(patch.quests ?? {}) };
      localStorage.setItem("bv_g1", JSON.stringify({ ...current, ...patch, quests }));
    },
    [save, patch],
  );
  await p.goto(`${BASE}/game.html?dev${query}`);
  await p.waitForFunction(
    (raid) => window.__G?.scene === (raid ? "raid" : "bunker") && (raid || window.__g?.home),
    query.includes("raid"),
    { timeout: 120000 },
  );
  await p.waitForTimeout(1500);
};

// ---------------------------------------------------------------- intro: once per save, after the creator
await p.goto(`${BASE}/game.html?dev&fresh`);
await p.waitForSelector('button[data-go="1"]', { timeout: 120000 });
await p.waitForTimeout(800);
await p.click('button[data-go="1"]');
log(
  await until(() => !!document.querySelector(".intro3"), null, 5000),
  "a new save: the arrival plays after the creator",
);
await p.waitForTimeout(1200);
await shot("s01-intro-ferry", 0);
await p.waitForTimeout(3600);
await shot("s02-intro-thrown", 0);
await p.waitForTimeout(3200);
await shot("s03-intro-beach", 0);
await p.waitForTimeout(2600);
await shot("s04-intro-hatch", 0);
await p.keyboard.press("Escape");
log(
  await until(() => window.__G.scene === "bunker" && !document.querySelector(".intro3"), null, 5000),
  "Esc skips to the empty vault",
);
log(!(await p.locator(".set3").count()), "the skipping Esc does not open the settings plate");
await p.goto(`${BASE}/game.html?dev`);
await p.waitForFunction(() => window.__G?.scene === "bunker", null, { timeout: 120000 });
await p.waitForTimeout(800);
log(
  !(await p.locator(".intro3").count()) && (await G(() => window.__G.save.quests.intro === true)),
  "a reload goes straight to the vault: it plays once per save",
);

// ---------------------------------------------------------------- a mid-game vault
await boot({
  lookDone: true,
  money: 320,
  salMovedIn: true,
  reserved: ["banana", "coconut", "vine_rope", "honey_pot", "note_gang_dues"],
  base: {
    v: 1,
    next: 5,
    tokens: {},
    items: [
      { uid: 1, def: "fence", x: -13, z: -12, r: 0 },
      { uid: 2, def: "bench", x: 6, z: -12, r: 0 },
      { uid: 3, def: "sal", x: 10, z: -12, r: 0 },
      { uid: 4, def: "radio", x: -9, z: -6, r: 1 },
    ],
  },
  quests: {
    intro: true,
    done: ["sal_roadmap", "sal_office", "sal_supplies", "radio_static"],
    active: ["sal_payroll"],
    tracked: "sal_payroll",
    unlocks: ["dest:plantation", "flag:salMovedIn", "fac:radio", "stock:firstaid"],
    notes: ["note_guard_log", "note_foreman_ledger"],
    seen: [],
  },
});
const st = await G(() => window.__g.home.stations());
const at = async (id) => {
  const s = st.find((q) => q.id === id);
  await G(([x, z]) => window.__g.home.pos.set(x, 0, z), [s.x, s.z + 1.6]);
  await p.waitForTimeout(350);
};
// an old layout's radio desk is Dial's arrival now, already seen (research/look/vault/PROGRESSION.md section 6)
{
  const seen = await G(() => window.__G.save.quests.seen.includes("arrive:radio") && !window.__g.home.arriving());
  log(st.some((s) => s.id === "radio") && seen, "the radio desk stands in Dial's alcove, no scene replayed");
}
// a bark on walking up to the radio desk
await at("radio");
await p.waitForTimeout(400);
log(await until(() => !!document.querySelector(".npc3-bark"), null, 2000), "the Radio Operator barks when you walk up");
await shot("s05-bark", 100);
await p.keyboard.press("e");
await p.waitForSelector(".panel.npc");
await readOn(p); // his lines first: the offer is not on screen until they are read (the one-box dialogue)
{
  const t = await p.locator(".panel.npc").innerText();
  log(
    /Dial/.test(t) && /Gang Frequencies|Signal Fire/.test(t),
    "the Radio Operator offers his next jobs",
    t.split("\n").slice(0, 4).join(" | "),
  );
}
await shot("s06-radio-dialogue");
await talkClick(p, 'button[data-a="npc:chatter"]');
await p.waitForTimeout(300);
await shot("s06b-radio-chatter");
log(
  /nobody's paid her a banana in twenty years/.test(await dialogueText(p)),
  "Dial's chatter leads with the story bible's first headline",
);
// the alien twist's one demo plant (LORE.md "Elonkey Muskey, the alien twist"): it's in the same cycled pool
{
  let heard = false;
  for (let index = 0; index < 20 && !heard; index++) {
    await talkClick(p, 'button[data-a="npc:chatter"]');
    const headline = "Elonkey Muskey's rocket has landed in the sea again. He calls it 'a water-based Moon'.";
    heard = (await dialogueText(p)).includes(headline);
  }
  log(heard, "Dial's chatter carries the Elonkey Muskey headline");
  if (heard) await shot("s06c-radio-elonkey");
}
await closeTalk();
await at("sal");
await p.keyboard.press("e");
await p.waitForSelector(".panel.npc");
{
  const t = await dialogueText(p);
  log(
    /Foreman's Payroll/.test(t) && /Sal's shop/.test(t) && /first-aid/i.test(t) && !/Hard hat/.test(t),
    "Sal: the boss job on, his shop with first-aid kits (job-unlocked), no hard hats yet",
  );
}
await shot("s07-sal-dialogue-shop");
await closeTalk();
await at("sell");
await p.keyboard.press("e");
await p.waitForSelector(".panel");
{
  const text = await dialogueText(p, ".panel");
  log(/The Fence/.test(text) && /Sell for/.test(text), "the Fence's window: his line over the counter");
}
await shot("s08-fence-dialogue");
await closeTalk();
await p.keyboard.press("j");
await p.waitForSelector(".panel.qlog");
{
  const t = await p.locator(".panel.qlog").innerText();
  log(
    /Foreman's Payroll/.test(t) && (await p.locator('.mb3 button[data-tab="jobs"].on').count()) === 1,
    "J: the job log, the menu bar's Jobs tab lit",
  );
}
// the menu bar (UI v4): the notes are the bar's Notes tab
await p.click('.mb3 button[data-tab="notes"]');
await p.waitForSelector('.panel.qlog[data-part="notes"]');
{
  const t = await p.locator(".panel.qlog").innerText();
  log(
    /Notes/.test(t) &&
      /Checkpoint Guard Log/.test(t) &&
      (await p.locator('.mb3 button[data-tab="notes"].on').count()) === 1,
    "the Notes tab: the notes read",
  );
}
await p.click(".jlog6 [data-pick] >> nth=1");
await shot("s09-job-log");
await p.keyboard.press("j");
await p.waitForTimeout(300);
log(!(await p.locator(".panel.qlog").count()), "J closes the job log");

// ---------------------------------------------------------------- the raid: the Grove Keeper, a note
await boot(
  {
    lookDone: true,
    money: 200,
    quests: { intro: true, done: [], active: [], tracked: null, unlocks: [], notes: [], seen: [] },
  },
  "&raid&peace",
);
const keeper = { x: 42.9, z: 58.7 };
const spot = await G(
  ([x, z]) => {
    const g = window.__g;
    for (let r = 1.3; r <= 2; r += 0.1)
      for (let a = 3.14; a < 9.4; a += 0.3) {
        const px = x + Math.sin(a) * r,
          pz = z + Math.cos(a) * r;
        if (g.walkable(px, pz)) return [px, pz];
      }
    return null;
  },
  [keeper.x, keeper.z],
);
await G(([x, z]) => window.__g.tp(x, z), spot);
await p.waitForTimeout(600);
await shot("s10-keeper-camp");
log(
  await until(() => /Grove Keeper/.test(document.querySelector(".h3-prompt")?.textContent ?? ""), null, 3000),
  "near the camp: E to talk to the Grove Keeper",
);
await p.keyboard.press("e");
await p.waitForSelector(".panel.npc.raid");
{
  const t = await dialogueText(p, ".panel.npc.raid");
  log(
    /Keeper Wren/.test(t) && /Seed Lanterns/.test(t) && /Trades/.test(t),
    "the Keeper's dialogue: their job and their trades",
  );
}
await shot("s11-keeper-dialogue");
await talkClick(p, 'button[data-a="q:accept:keeper_lanterns"]');
await p.waitForTimeout(300);
{
  const m0 = await G(() => window.__G.save.money);
  await talkClick(p, 'button[data-a="trade:bandage"]');
  await p.waitForTimeout(300);
  log(
    (await G(() => window.__G.save.money)) === m0 - 10 &&
      (await G(() => window.__G.pack.some((i) => i.startsWith("bandage")))),
    "a trade: 🍌 10 for leaf wraps, into the pack",
  );
}
// two honey pots arrive in the pack (setup: as if found), then hand them over
await G(() => {
  window.__G.pack.push("honey_pot@hp1", "honey_pot@hp2");
});
await closeTalk();
await p.keyboard.press("e");
await p.waitForSelector(".panel.npc.raid");
log(
  (await p.locator('button[data-a="q:turnin:keeper_lanterns"]').count()) === 1,
  "with two honey pots in the pack the Keeper's job is ready",
);
await talkClick(p, 'button[data-a="q:turnin:keeper_lanterns"]');
await p.waitForTimeout(500);
{
  const r = await G(() => ({
    pack: [...window.__G.pack],
    consumed: window.__G.save.activeRaid.consumed,
    unlocks: window.__G.save.quests.unlocks,
    ledger: window.__G.save.quests.ledger,
  }));
  log(
    !r.pack.some((i) => i.startsWith("honey_pot")) &&
      r.pack.some((i) => i.startsWith("keeper_carving")) &&
      r.consumed.includes("honey_pot@hp1") &&
      r.unlocks.includes("secret:root-cellar") &&
      r.ledger.length === 1,
    "handing over the honey: consumed in the raid ledger, a carving in the pack, the secret unlocked",
  );
}
await shot("s12-keeper-done");
await closeTalk();
// a lore note in the pack, read in the Tab screen
await G(() => {
  window.__G.pack.push("note_pirate_iou@n1");
});
await p.keyboard.press("Tab");
await p.waitForSelector(".lv");
// UI v6: Tab is your menu; the job log is its Jobs tab (no longer beside the pack)
await p.click('.mb3 button[data-tab="jobs"]');
log(
  await until(() => /Seed Lanterns/.test(document.querySelector(".mb3-page .jlog6")?.textContent ?? ""), null, 2000),
  "Tab, then the Jobs tab: the job log",
);
await shot("s13-tab-joblog");
await p.click('.mb3 button[data-tab="pack"]');
await p.waitForSelector(".lv");
{
  const bb = await p.locator('.lv-me button[aria-label="Rum Runner IOU"]').first().boundingBox();
  await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
}
log(
  await until(() => /Captain Saltbeard/.test(document.querySelector(".lv-tagwrap")?.textContent ?? ""), null, 2000),
  "clicking the note shows its text on the tag",
);
log(
  await until(() => window.__G.save.quests.notes.includes("note_pirate_iou"), null, 2000),
  "reading it is remembered (counts for jobs)",
);
await shot("s14-note-read");
await G(() => {
  window.__G.pack.push("note_courier_slip@c1");
});
await p.waitForTimeout(300);
{
  const bb = await p.locator('.lv-me button[aria-label="Mainland Courier Slip"]').first().boundingBox();
  await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
}
log(
  await until(
    () => /certain investor, V\.P\./.test(document.querySelector(".lv-tagwrap")?.textContent ?? ""),
    null,
    2000,
  ),
  "the mainland courier slip reads on the tag (a hint, no job)",
  await p.locator(".lv-tagwrap").innerText(),
);
log(
  await G(() => !window.__story.quests.QUESTS.some((q) => q.tasks.some((t) => t.note === "note_courier_slip"))),
  "no job asks for the courier slip",
);
await shot("s15-courier-slip");
await p.keyboard.press("Tab");
await p.waitForTimeout(300);
// the root cellar spawns next raid
// ---------------------------------------------------------------- the story bible's demo plants (section 8)
const closeAll = async () => {
  for (let k = 0; k < 4 && (await p.locator("#ui > .panel, .lv").count()); k++) {
    await p.keyboard.press("Escape");
    await p.waitForTimeout(250);
  }
};
const readTab = async (label, re, name) => {
  // a note in the pack: Tab, click it, read it, close
  await p.keyboard.press("Tab");
  await p.waitForSelector(".lv");
  const bb = await p.locator(`.lv-me button[aria-label="${label}"]`).first().boundingBox();
  await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
  const ok = await until((r) => new RegExp(r).test(document.querySelector(".lv-tagwrap")?.textContent ?? ""), re, 2500);
  await shot(name);
  await p.keyboard.press("Tab");
  await p.waitForTimeout(250);
  return ok;
};
// the new notes: each in the pack (as if found), read in the Tab screen
await boot(
  {
    lookDone: true,
    money: 50,
    quests: { intro: true, tutorial: "skipped", done: [], active: [], tracked: null, unlocks: [], notes: [], seen: [] },
  },
  "&raid&peace",
);
await G(() => {
  for (const id of [
    "note_timeshare_brochure",
    "note_lookout_second",
    "note_sal_receipt",
    "note_bottle_80",
    "note_alien_voucher",
  ])
    window.__G.pack.push(`${id}@b-${id}`);
});
log(
  await readTab("Soggy Timeshare Brochure", "Island not yet visited by vendor", "b01-note-brochure"),
  "the Soggy Timeshare Brochure reads",
);
log(
  await readTab("Lookout's Second Report", "They had luggage", "b02-note-lookout"),
  "the Lookout's Second Report reads",
);
log(await readTab("Receipt for a Warning", "Notarised by S", "b03-note-receipt"), "the Receipt for a Warning reads");
log(await readTab("Quarterly Return No. 80", "I give him a year", "b04-note-bottle80"), "Barney's first bottle reads");
log(await readTab("Laminated Voucher", "nine pages", "b05-note-voucher"), "the Laminated Voucher reads");
// the edited and new reads in the world (where they stand: world/map/grove.ts STORY_READS)
const reads = await G(() => window.__g.level.data().reads);
for (const [{ x, z }, re, name, what] of [
  [reads.brassPlate, "NO AUDITORS", "b06-brass-plate", "the brass plate by the hatch"],
]) {
  await G(([a, c]) => window.__g.tp(a, c), [x, z]);
  await p.waitForTimeout(400);
  await p.keyboard.press("e");
  log(
    await until((r) => new RegExp(r).test(document.querySelector(".h3-toast")?.textContent ?? ""), re, 2500),
    `${what} reads`,
  );
  await shot(name, 100);
}
{
  const pw = [-9.35, 10.4];
  await G(([a, c]) => window.__g.tp(a, c), pw);
  await p.waitForTimeout(400);
  await p.keyboard.press("e");
  log(
    await until(() => /eleven percent/.test(document.querySelector(".h3-toast")?.textContent ?? ""), null, 2500),
    "the Thrift & Trust paperweight reads",
  );
  await shot("b07-paperweight", 100);
}
// Bottle Post: Barney's job after the tutorial, three bottles and a rope; then a bottle washes up next raid
await boot({
  lookDone: true,
  money: 260,
  raids: 3,
  reserved: ["empty_bottle", "empty_bottle", "empty_bottle", "vine_rope", "banana", "banana"],
  base: {
    v: 1,
    next: 4,
    tokens: {},
    items: [
      { uid: 1, def: "fence", x: -13, z: -12, r: 0 },
      { uid: 2, def: "sal", x: 10, z: -12, r: 0 },
      { uid: 3, def: "radio", x: 6, z: -12, r: 0 },
    ],
  },
  quests: {
    intro: true,
    tutorial: "done",
    done: [
      "barney_legs",
      "barney_pod",
      "barney_crate",
      "barney_note",
      "barney_fight",
      "barney_home",
      "barney_window",
      "barney_sell",
      "sal_roadmap",
      "sal_office",
      "sal_supplies",
      "radio_static",
      "sal_payroll",
    ],
    active: [],
    tracked: null,
    unlocks: ["dest:plantation", "flag:salMovedIn", "fac:radio", "codex:barney"],
    notes: ["note_foreman_ledger"],
    seen: [],
  },
  salMovedIn: true,
});
const st2 = await G(() => window.__g.home.stations());
const go = async (id) => {
  await closeAll();
  const s = st2.find((q) => q.id === id);
  await G(([x, z]) => window.__g.home.pos.set(x, 0, z), [s.x, s.z + 1.7]);
  await p.waitForTimeout(350);
};
await go("barney");
await p.keyboard.press("e");
await p.waitForSelector(".panel.npc");
{
  const text = await dialogueText(p);
  log(/Bottle Post/.test(text) && /nowhere to post it/.test(text), "Barney offers Bottle Post");
}
await shot("b08-bottlepost-offer");
await talkClick(p, 'button[data-a="q:accept:barney_bottles"]');
await p.waitForTimeout(300);
log(
  (await p.locator('button[data-a="q:turnin:barney_bottles"]').count()) === 1,
  "with the bottles and the rope in the stash it's ready",
);
await shot("b09-bottlepost-ready");
{
  const m0 = await G(() => window.__G.save.money);
  await talkClick(p, 'button[data-a="q:turnin:barney_bottles"]');
  await p.waitForTimeout(400);
  log(
    (await G(() => window.__G.save.money)) === m0 + 20 && /I've a backlog/.test(await dialogueText(p)),
    "Bottle Post pays 20 and Barney thanks you",
  );
  await shot("b10-bottlepost-done");
}
await closeTalk();
log(
  await G(() => !!window.__G.stage.scene.getObjectByName("plant_bottle_rack")),
  "the bottle rack is in Barney's corner",
);
await G(() => window.__g.home.pos.set(-14.5, 0, -11.0));
await p.waitForTimeout(500);
await shot("b11-bottle-rack");
// the coat hooks and the off-colour panel are there from the first minute
await G(() => window.__g.home.pos.set(-2.0, 0, -10.9));
await p.waitForTimeout(500);
log(/lost his tag at cards/.test(await p.locator("#hp").innerText()), "the coat hooks' hover label");
await shot("b12-coat-hooks", 100);
log(
  await G(() => !!window.__G.stage.scene.getObjectByName("plant_wall_panel")),
  "the off-colour panel stands behind the armchair",
);
// the tick: a sale over 100 (never explained: nothing in the text)
await G(() => {
  const u = () => crypto.randomUUID();
  window.__G.save.reserved.push(...Array.from({ length: 14 }, () => `banana@${u()}`));
  window.__g.home.refresh();
});
await go("sell");
await p.keyboard.press("e");
await talkClick(p, 'button[data-a="sellAll"]');
log(
  await until(() => !!document.querySelector(".tick3"), null, 1500),
  "a sale over 100 ticks (a check mark by the bananas, a quarter of a second)",
);
log(!/tick/i.test(await G(() => document.getElementById("ui").innerText)), "and nothing explains it");
await p.waitForTimeout(800);
await closeAll();
// a bottle washes up on the next raid
await G(() => {
  const s = window.__G.save;
  localStorage.setItem("bv_g1", JSON.stringify(s));
});
await p.goto(`${BASE}/game.html?dev&raid&peace`);
await p.waitForFunction(() => window.__G?.scene === "raid", null, { timeout: 120000 });
await p.waitForTimeout(1500);
{
  const b80 = await G(() => window.__G.pickups.find((q) => q.item.startsWith("note_bottle_80")));
  log(
    !!b80 && b80.p.z > 100,
    "Barney's first bottle washed up on the tide line",
    b80 ? `${b80.p.x.toFixed(1)}, ${b80.p.z.toFixed(1)}` : "",
  );
  if (b80) {
    await G(([x, z]) => window.__g.tp(x, z - 1.2), [b80.p.x, b80.p.z]);
    await p.waitForTimeout(600);
    await shot("b13-bottle-tide", 0);
  }
}
// Follow the Crate: the crate on the dock once the foreman's down, heavy, its label read, home, Dial, the panel,
// Barney, the headline
await boot({
  lookDone: true,
  money: 120,
  raids: 6,
  reserved: ["note_sal_receipt"],
  // rounds are stash stacks now (loot/rounds-home.ts): a count here is stashed on load and packed for the raid
  ammo: { ammo45: 24 },
  base: {
    v: 1,
    next: 4,
    tokens: {},
    items: [
      { uid: 1, def: "fence", x: -13, z: -12, r: 0 },
      { uid: 2, def: "sal", x: 10, z: -12, r: 0 },
      { uid: 3, def: "radio", x: 6, z: -12, r: 0 },
    ],
  },
  quests: {
    intro: true,
    tutorial: "done",
    done: [
      "barney_legs",
      "barney_pod",
      "barney_crate",
      "barney_note",
      "barney_fight",
      "barney_home",
      "barney_window",
      "barney_sell",
      "sal_roadmap",
      "sal_office",
      "sal_supplies",
      "radio_static",
      "sal_payroll",
    ],
    active: [],
    tracked: null,
    unlocks: ["dest:plantation", "flag:salMovedIn", "fac:radio", "codex:barney"],
    notes: ["note_foreman_ledger"],
    seen: [],
  },
  salMovedIn: true,
});
const st3 = await G(() => window.__g.home.stations());
const go3 = async (id) => {
  await closeAll();
  const s = st3.find((q) => q.id === id);
  await G(([x, z]) => window.__g.home.pos.set(x, 0, z), [s.x, s.z + (id === "radio" ? 1.2 : 1.7)]);
  await p.waitForTimeout(350);
};
await go3("radio");
await p.keyboard.press("e");
await p.waitForSelector(".panel.npc");
{
  const text = await dialogueText(p);
  log(/Follow the Crate/.test(text) && /never had a crate/.test(text), "Dial offers Follow the Crate");
}
await shot("b14-crate-offer");
await talkClick(p, 'button[data-a="q:accept:dial_crate"]');
await p.waitForTimeout(300);
await closeAll();
await go3("sal");
await p.keyboard.press("e");
await p.waitForSelector(".panel.npc");
await readOn(p); // his pitch first: the offer follows the lines (the one-box dialogue)
log(
  /A Hedge Is Not a Betrayal/.test(await p.locator(".panel.npc").innerText()),
  "Sal offers A Hedge Is Not a Betrayal",
);
await shot("b15-hedge-offer");
await talkClick(p, 'button[data-a="q:accept:sal_hedge"]');
await p.waitForTimeout(300);
await closeAll();
await G(() => {
  localStorage.setItem("bv_g1", JSON.stringify(window.__G.save));
});
await p.goto(`${BASE}/game.html?dev&raid`);
await p.waitForFunction(() => window.__G?.scene === "raid", null, { timeout: 120000 });
await p.waitForTimeout(1500);
await G(() => {
  const boss = window.__G.enemies.find((e) => e.tag === "plantation-foreman");
  boss.hp = 1;
  window.__g.tp(boss.p.x + 2.5, boss.p.z + 2.5);
});
for (let k = 0; k < 20 && !(await G(() => window.__G.enemies.find((e) => e.tag === "plantation-foreman").down)); k++) {
  const s = await G(() => {
    const e = window.__G.enemies.find((q) => q.tag === "plantation-foreman"),
      v = e.p
        .clone()
        .setY(e.p.y + 1.2)
        .project(window.__G.stage.camera);
    return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
  });
  await p.mouse.move(s.x, s.y);
  await p.mouse.down();
  await p.waitForTimeout(60);
  await p.mouse.up();
  await p.waitForTimeout(350);
}
log(await G(() => window.__G.enemies.find((e) => e.tag === "plantation-foreman").down), "Knucklebark is down");
log(
  await until(() => window.__G.pickups.some((q) => q.item.startsWith("warden_crate")), null, 3000),
  "the Warden's crate shows up on the loading dock",
);
log(
  (await until(
    () =>
      window.__G.crates.some(
        (c) =>
          c.kind === "body" &&
          c.enemy?.tag === "plantation-foreman" &&
          c.session?.slots.some((q) => q.item.startsWith("note_sal_receipt")),
      ),
    null,
    3000,
  )) ||
    (await G(
      () =>
        window.__G.save.quests.notes.includes("note_sal_receipt") ||
        window.__G.save.reserved.some((i) => i.startsWith("note_sal_receipt")),
    )),
  "the receipt rides in his pockets (unless you already hold it)",
);
{
  const c = await G(() => {
    const q = window.__G.pickups.find((x) => x.item.startsWith("warden_crate"));
    return [q.p.x, q.p.z];
  });
  await G(([x, z]) => window.__g.tp(x + 0.6, z + 0.6), c);
  await p.waitForTimeout(500);
  await shot("b16-crate-dock", 0);
  await p.keyboard.press("e");
  await p.waitForTimeout(400);
}
log(await G(() => window.__G.pack.some((i) => i.startsWith("warden_crate"))), "the crate is in the pack");
log(
  await G(() => ["heavy", "over"].some((c) => document.querySelector(".h3-load")?.classList.contains(c))),
  "it's heavy: you waddle",
  await G(() => document.querySelector(".h3-load")?.className),
);
log(await readTab("The Warden's Crate", "c/o The Vault", "b17-crate-label"), "clicking the crate reads its label");
{
  const ex = await G(() => window.__g.exits().find((e) => e.id === "hatch"));
  await G(([x, z]) => window.__g.tp(x + 10, z - 4), [ex.x, ex.z]);
  await p.waitForTimeout(400);
  await G(([x, z]) => window.__g.tp(x, z), [ex.x, ex.z]);
}
log(await until(() => window.__G.scene === "bunker", null, 20000), "home with the crate");
await p.waitForTimeout(700);
await p.keyboard.press("e");
await p.waitForTimeout(400);
await closeAll();
await go3("radio");
await p.keyboard.press("e");
await p.waitForSelector(".panel.npc");
{
  const text = await dialogueText(p);
  log(
    /Steam's lifting the stencil/.test(text) && /Behind the armchair/.test(text),
    "Dial reads the pencil under the stencil",
  );
}
await shot("b18-crate-dial");
await closeAll();
await go3("barney");
log(/wall panel/.test(await p.locator("#hp").innerText()), "the prompt by the armchair is the panel now");
await shot("b19-panel-before", 100);
{
  const m0 = await G(() => window.__G.save.money),
    cap0 = await G(() => document.querySelector(".home-stash")?.textContent);
  await p.keyboard.press("e");
  await p.waitForTimeout(1500);
  await shot("b20-panel-filing", 0);
  log(
    await until(() => /You found the filing/.test(document.querySelector(".panel.npc")?.textContent ?? ""), null, 8000),
    "the panel opens on the filing; Barney, not getting up",
  );
  await shot("b21-barney-filing");
  const s = await G(() => ({ money: window.__G.save.money, q: window.__G.save.quests }));
  log(
    s.q.done.includes("dial_crate") &&
      s.money === m0 + 80 &&
      s.q.notes.includes("note_trust_page") &&
      s.q.unlocks.includes("codex:tip9") &&
      s.q.unlocks.includes("stash:trust"),
    "Follow the Crate pays 80, the Trust page, the ninth tip and a shelf",
    `stash ${cap0}`,
  );
  log((await p.locator('button[data-a="say:barney-whose"]').count()) === 1, "you can ask whose it is");
  await talkClick(p, 'button[data-a="say:barney-whose"]');
  await p.waitForTimeout(300);
  const reply = await dialogueText(p);
  log(/Senior Manager/.test(reply) && /Whose is it/.test(reply), '"Ask me when you\'re a Senior Manager."');
  await shot("b22-whose");
  await p.keyboard.press("Escape");
}
log(
  await until(
    () =>
      /An investor has been asking after a certain exile/.test(
        document.querySelector(".panel.headline")?.textContent ?? "",
      ),
    null,
    4000,
  ),
  "the demo ends on Dial's investor headline",
);
await shot("b23-headline");
await p.keyboard.press("Escape");
await p.waitForTimeout(300);
await p.keyboard.press("j");
await p.waitForSelector(".panel.qlog");
await p.click('.mb3 button[data-tab="notes"]').catch(() => {});
await p.waitForTimeout(300);
{
  const t = await p.locator(".panel.qlog").innerText();
  log(/Trust Ledger, Page One/.test(t) && /Trust/.test(t), "the Trust page and the ninth tip are in Notes");
}
await shot("b24-notes-trust");
await closeAll();
// the Hedge: the receipt read, then a wager Sal judged as won (setup: the judged result, as a raid would leave it)
await G(() => {
  const s = window.__G.save;
  s.quests.notes.push("note_sal_receipt");
  s.econ.lastWager = { id: "haul300", stake: 25, won: true, paid: 50, raid: "won-raid" };
  localStorage.setItem("bv_g1", JSON.stringify(s));
});
await p.goto(`${BASE}/game.html?dev`);
await p.waitForFunction(() => window.__G?.scene === "bunker" && window.__g?.home, null, { timeout: 120000 });
await p.waitForTimeout(1200);
await closeAll();
{
  const s = (await G(() => window.__g.home.stations())).find((q) => q.id === "sal");
  await G(([x, z]) => window.__g.home.pos.set(x, 0, z), [s.x, s.z + 1.7]);
  await p.waitForTimeout(350);
}
await p.keyboard.press("e");
await p.waitForSelector(".panel.npc");
log(
  (await p.locator('button[data-a="q:turnin:sal_hedge"]').count()) === 1,
  "a won wager and the receipt make the Hedge ready",
);
{
  const m0 = await G(() => window.__G.save.money);
  await talkClick(p, 'button[data-a="q:turnin:sal_hedge"]');
  await p.waitForTimeout(400);
  const text = await dialogueText(p);
  log(
    (await G(() => window.__G.save.money)) === m0 + 16 && /I'm not a monster. I'm a notary/.test(text),
    'the Hedge pays 16: "Fifteen back, and one for interest"',
  );
  log(/Partner's Line/.test(text), "Partner's Line is in Sal's book");
  await shot("b25-hedge-done");
}
await closeAll();

if (errs.length) {
  console.log("page errors:", errs.slice(0, 5));
  failed++;
}
await b.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
