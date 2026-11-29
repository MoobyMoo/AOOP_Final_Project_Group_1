/* eslint-disable max-lines -- standalone Playwright Barney tutorial end-to-end test */
// Uncle Barney's tutorial end to end (G1.5 row 51; Duckov's Jeff model): a brand-new save played through every step
// with real mouse and keys, to Sal's handoff. Setup through ?dev only where a test can't steer (standing next to a
// crate or a monkey, the hatch teleport the base test uses); every step under test is real input:
//   0 arrival   creator's "Let's get to business", the intro (Esc skips), Barney greets you at the bottom of the hatch
//   1 legs      W walks, Shift runs, Space dashes (the hint plate shows; the step pays itself)
//   2 pod       the arrow over the pod; E, Exile Beach, Launch
//   3 crate     Barney's crate by the spawn; E, the search, double-click to take; Dial echoes the step on the radio
//   4 note      Tab, click Barney's note
//   5 fight     R reloads; the one wild monkey near the spawn (the rest thinned: a gentler first raid) knocked out
//   6 home      M opens the map; the hatch ring; home
//   7 window    the Fence moves in (his scene); the arrow over his window; E says hello
//   8 sell      "Sell everything": Barney pays 30 and two planks
//   9 bench     B, the workbench card, aim, click: the first build; Barney's ledger; Sal moves in (his scene) and
//               offers his first job
// Also: the controls card on the first raid (O toggles it), and every step's prompt captured.
// node tools/tutorialtest.mjs [--shots DIR] [--headed]   BASE=http://127.0.0.1:5358 (never 5318 or 5340). Exit 1 on failure.
import { chromium } from "playwright-core";
import { dialogueText } from "./dialogue-test.mjs";
import { readOn } from "./test-helpers.mjs";
const BASE = process.env.BASE ?? "http://127.0.0.1:5358";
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
    await p.waitForTimeout(60);
  }
  return false;
};
const shot = async (name, wait = 300) => {
  if (SHOTS) {
    await p.waitForTimeout(wait);
    await p.screenshot({ path: `${SHOTS}/${name}.png` });
  }
};
const q = () => G(() => JSON.parse(JSON.stringify(window.__G.save.quests)));
const step = () => G(() => window.__G.save.quests.active.find((id) => id.startsWith("barney_")) ?? null);
const done = (id) => until((i) => window.__G.save.quests.done.includes(i), id, 6000);
const hintOn = () => until(() => !!document.querySelector(".tut3.on"), null, 4000);
const closePanels = async () => {
  for (let k = 0; k < 4 && (await p.locator("#ui > .panel").count()); k++) {
    await p.keyboard.press("Escape");
    await p.waitForTimeout(250);
  }
};
const screenOf = (x, y, z) =>
  G(
    ([a, c, d]) => {
      const v = new window.__G.stage.camera.position.constructor(a, c, d).project(window.__G.stage.camera);
      return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
    },
    [x, y, z],
  );

// ---- 0 arrival: a brand-new player
await p.goto(`${BASE}/game.html?dev&fresh`);
await p.waitForSelector('button[data-go="1"]', { timeout: 120000 });
await p.waitForTimeout(600);
await p.click('button[data-go="1"]');
log(await until(() => !!document.querySelector(".intro3"), null, 5000), "the arrival plays after the creator");
await p.waitForTimeout(1500);
await p.keyboard.press("Escape");
log(await until(() => window.__G.scene === "bunker", null, 8000), "Esc skips to the vault");
log(
  await until(() => /Barney/.test(document.querySelector(".panel.npc")?.textContent ?? ""), null, 4000),
  "Uncle Barney greets you at the bottom of the hatch",
);
{
  const text = await dialogueText(p);
  log(
    /Name's Barney/.test(text) && /Stretch Your Legs/.test(text),
    "his first step is on: Stretch Your Legs",
    text.split("\n").slice(0, 3).join(" | "),
  );
}
log((await q()).tutorial === "on" && (await step()) === "barney_legs", "the tutorial is running, step 1");
log(
  !(await G(() => window.__G.save.quests.active.includes("sal_roadmap"))) &&
    (await G(() => window.__story.quests.questStatus(window.__G.save, "sal_roadmap") === "locked")),
  "Sal's work waits until Barney's done",
);
await shot("t00-barney-greets");
await closePanels();

// ---- 1 legs: walk, run, dash
log(await hintOn(), "the step's hint plate shows by the HUD");
await shot("t01-legs-hint", 100);
await p.keyboard.down("s");
await p.waitForTimeout(1600);
await p.keyboard.up("s");
await p.keyboard.down("d");
await p.keyboard.down("Shift");
await p.waitForTimeout(900);
await p.keyboard.up("Shift");
await p.keyboard.up("d");
await p.keyboard.press(" ");
log(await done("barney_legs"), "walking, running and a dash finish step 1");
log(
  await until(
    () =>
      Array.from(document.querySelectorAll(".panel.npc .npc3-page[data-text]")).some((page) =>
        /You move like/.test(page.dataset.text),
      ),
    null,
    3000,
  ),
  "Barney's thanks and the next step's pitch",
);
await shot("t02-legs-done");
await closePanels();

// ---- 2 pod: the arrow, then the Banana Express
log(
  await until(
    () => {
      const a = window.__G.stage.scene.getObjectByName("tut_arrow");
      return !!a && a.visible && Math.abs(a.position.x) < 0.6 && a.position.z < -10;
    },
    null,
    3000,
  ),
  "the arrow hangs over the pod",
);
await shot("t03-pod-arrow");
// never lost (2026-11-28): from the far side of the vault the pod is above the top of the screen at the 45° camera; a
// pointer at the screen's edge names it and turns toward it
await G(() => window.__g.home.pos.set(-8, 0, 4));
log(
  await until(() => {
    const e = document.querySelector(".tut-edge.on");
    return !!e && /Banana Express/.test(e.textContent ?? "") && e.getBoundingClientRect().top < innerHeight / 3;
  }),
  "from across the vault, a pointer at the top edge leads to the Banana Express",
);
await shot("t03b-pod-edge");
await G(() => window.__g.home.pos.set(0, 0, -6));
log(
  await until(() => {
    const a = window.__G.stage.scene.getObjectByName("tut_arrow");
    if (!a?.visible) return false;
    const v = a.position.clone().project(window.__G.stage.camera);
    return Math.abs(v.x) < 0.95 && Math.abs(v.y) < 0.95 && !document.querySelector(".tut-edge.on");
  }),
  "near the pod, the arrow over it is on screen and the edge pointer steps away",
);
await G(() => window.__g.home.pos.set(0, 0, -8.2));
await p.waitForTimeout(150);
await p.keyboard.down("w");
await until(() => /Banana Express|Departures/.test(document.getElementById("hp")?.textContent ?? ""), null, 3000);
await p.keyboard.up("w");
await p.keyboard.press("e");
await p.waitForSelector(".panel.dest .dcard");
await p.click('.dcard[data-a="dest:beach"]');
await p.waitForSelector(".panel.dest.confirm");
await p.click('button[data-a="launch:beach"]');
log(await until(() => window.__G.scene === "raid", null, 25000), "launched to Exile Beach");
log(await done("barney_pod"), "the launch finishes step 2");
log(
  await G(() => window.__G.tutorialRaid === true),
  "the first raid is flagged as the tutorial raid (the AI can read it)",
);
await p.waitForTimeout(1200);

// ---- the safer first raid and the controls card
{
  const r = await G(() => {
    const pp = window.__G.pp;
    const near = window.__G.enemies.filter((e) => !e.fauna && !e.down && Math.hypot(e.p.x - pp.x, e.p.z - pp.z) < 45);
    return { n: near.length, kinds: near.map((e) => e.kind) };
  });
  log(
    r.n <= 1 && r.kinds.every((k) => k === "wild" || k === "bandit"),
    "near the spawn: at most one monkey, unarmed",
    JSON.stringify(r),
  );
}
// UI v6 (STATUS 2026-11-19): no key list on the HUD; Barney's tip names the one key the step needs, from the bindings
log(await G(() => !document.querySelector(".h3-help, .h3-ctltag")), "no key list on the first raid");
log(
  await until(() => !!document.querySelector(".tut3.on .kc[data-cap]"), null, 4000),
  "Barney's tip carries the step's keycap",
  await G(() => document.querySelector(".tut3")?.textContent),
);
// Dial waits for a lull. Step out of the spawn fight before waiting for the tutorial card to clear.
const listeningSpot = await G(() => {
  const { G: game, walkable, path } = window.__g;
  for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 8) {
    const x = game.pp.x + 24 * Math.cos(angle);
    const z = game.pp.z + 24 * Math.sin(angle);
    if (
      walkable(x, z) &&
      game.enemies.every((e) => e.down || Math.hypot(e.p.x - x, e.p.z - z) > 28) &&
      path(game.pp.x, game.pp.z, x, z).length
    )
      return { x, z };
  }
  throw new Error("No reachable quiet spot near the tutorial spawn");
});
await G(({ x, z }) => window.__g.tp(x, z), listeningSpot);
// HUD retains held radio for 30 seconds. Check the actual toast while the card is off screen.
log(
  await until(
    () =>
      !document.querySelector(".tut3.on") &&
      /Barney says he's proud/.test(document.querySelector(".h3-toast.on")?.textContent ?? ""),
    null,
    33000,
  ),
  "Dial echoes the step after the card",
  await G(() => document.querySelector(".h3-toast")?.textContent),
);
await shot("t04-raid-crate-step", 0);

// ---- 3 crate: E, the search, take
const crate = await G(() => {
  const c = window.__G.crates.find((q) => q.label === "Barney's crate");
  return c ? { x: c.x, z: c.z } : null;
});
log(!!crate, "Barney's crate sits by the spawn", JSON.stringify(crate));
log(
  await until(
    () => {
      const a = window.__G.stage.scene.getObjectByName("tut_arrow");
      return !!a && a.visible;
    },
    null,
    3000,
  ),
  "the arrow hangs over his crate",
);
const by = await G(
  ([x, z]) => {
    const g = window.__g;
    for (let r = 1; r <= 1.7; r += 0.2)
      for (let a = 0; a < 6.3; a += 0.4) {
        const px = x + Math.sin(a) * r,
          pz = z + Math.cos(a) * r;
        if (g.walkable(px, pz)) return [px, pz];
      }
    return null;
  },
  [crate.x, crate.z],
);
await G(([x, z]) => window.__g.tp(x, z), by);
await p.waitForTimeout(400);
await p.keyboard.press("e");
const noteCell = `.lv-them button[aria-label="Barney's Welcome Note"]`;
log(await until((s) => !!document.querySelector(s), noteCell, 10000), "E opens it; the search reveals his note");
await shot("t05-crate-open", 0);
{
  const bb = await p.locator(noteCell).first().boundingBox();
  await p.mouse.dblclick(bb.x + bb.width / 2, bb.y + bb.height / 2);
}
log(await done("barney_crate"), "taking something finishes step 3");
await p.keyboard.press("e");
await p.waitForTimeout(400);

// ---- 4 note: Tab, click it
await p.keyboard.press("Tab");
await p.waitForSelector(".lv");
{
  const bb = await p.locator(`.lv-me button[aria-label="Barney's Welcome Note"]`).first().boundingBox();
  await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
}
log(
  await until(
    () => /That's most of the job\./.test(document.querySelector(".lv-tagwrap")?.textContent ?? ""),
    null,
    3000,
  ),
  "the note reads on the tag",
);
await shot("t06-note-read");
log(await done("barney_note"), "reading it finishes step 4");
await p.keyboard.press("Tab");
await p.waitForTimeout(400);

// ---- 5 fight: reload, then the wild monkey
await p.mouse.move(800, 300);
await p.mouse.down();
await p.waitForTimeout(80);
await p.mouse.up();
await p.waitForTimeout(400); // a shot so there's a round to reload
await p.keyboard.press("r");
log(
  await until(
    () =>
      window.__G.save.quests.progress["barney_fight/0"] === 1 || window.__G.save.quests.done.includes("barney_fight"),
    null,
    3000,
  ),
  "R reloads (task counted)",
);
log(await hintOn(), "the fight hint");
await shot("t07-fight-hint", 0);
for (let k = 0; k < 40 && !(await G(() => window.__G.save.quests.done.includes("barney_fight"))); k++) {
  const m = await G(() => {
    const pp = window.__G.pp,
      e = window.__G.enemies
        .filter((q) => !q.fauna && !q.down)
        .sort((a, b) => Math.hypot(a.p.x - pp.x, a.p.z - pp.z) - Math.hypot(b.p.x - pp.x, b.p.z - pp.z))[0];
    return e ? { x: e.p.x, y: e.p.y, z: e.p.z } : null;
  });
  if (!m) break;
  const d = await G(([x, z]) => Math.hypot(window.__G.pp.x - x, window.__G.pp.z - z), [m.x, m.z]);
  if (d > 5) {
    const at = await G(
      ([x, z]) => {
        const g = window.__g;
        for (let r = 2; r <= 3.4; r += 0.3)
          for (let a = 0; a < 6.3; a += 0.5) {
            const px = x + Math.sin(a) * r,
              pz = z + Math.cos(a) * r;
            if (g.walkable(px, pz)) return [px, pz];
          }
        return null;
      },
      [m.x, m.z],
    );
    if (at) await G(([x, z]) => window.__g.tp(x, z), at);
    await p.waitForTimeout(250);
  }
  const s = await screenOf(m.x, m.y + 1, m.z);
  await p.mouse.move(s.x, s.y);
  if (k % 3 === 2) await p.keyboard.press("v");
  else {
    await p.mouse.down();
    await p.waitForTimeout(60);
    await p.mouse.up();
  }
  if (k % 8 === 7) await p.keyboard.press("r");
  await p.waitForTimeout(450);
}
log(await done("barney_fight"), "knocking out the monkey finishes step 5");
await shot("t08-fight-done", 0);

// ---- 6 home: M, then the hatch ring
await p.keyboard.press("m");
await p.waitForTimeout(600);
log(
  await until(() => window.__G.save.quests.progress["barney_home/0"] === 1, null, 3000),
  "M opens the map (task counted)",
);
await shot("t09-map", 0);
await p.keyboard.press("m");
await p.waitForTimeout(400);
log(
  await until(
    () => {
      const a = window.__G.stage.scene.getObjectByName("tut_arrow");
      return !!a && a.visible;
    },
    null,
    3000,
  ),
  "the arrow now points home at the hatch",
);
{
  const ex = await G(() => window.__g.exits().find((e) => e.id === "hatch"));
  await G(([x, z]) => window.__g.tp(x + 10, z - 4), [ex.x, ex.z]);
  await p.waitForTimeout(400);
  await shot("t10-hatch-arrow", 0);
  await G(([x, z]) => window.__g.tp(x, z), [ex.x, ex.z]);
}
log(await until(() => window.__G.scene === "bunker", null, 20000), "extracted home");
log(await done("barney_home"), "getting home finishes step 6");
await p.waitForTimeout(800);
await p.keyboard.press("e");
await p.waitForTimeout(500); // the payout slip
log(
  await until(() => /Open a Window/.test(document.querySelector(".panel.npc")?.textContent ?? ""), null, 4000),
  "Barney has the next step ready when you're back",
);
log(/dragging a counter down my stairs/.test(await dialogueText(p)), "he hears someone moving in");
await shot("t11-window-offer");
await closePanels();

// ---- 7 the Fence moves in (the first arrival, research/look/vault/PROGRESSION.md): his scene, then say hello
log(await until(() => window.__g.home.arriving(), null, 6000), "the Fence's arrival scene plays");
await p.waitForTimeout(1600);
await shot("t11b-fence-arrives", 0);
log(await until(() => !window.__g.home.arriving(), null, 20000), "and ends");
log(await G(() => window.__g.home.stations().some((s) => s.id === "sell")), "his window stands in its alcove");
/** the tutorial arrow is up, its x inside (lo, hi) */
const arrowX = (lo, hi) =>
  until(
    ([a, b2]) => {
      const arrow = window.__G.stage.scene.getObjectByName("tut_arrow");
      return !!arrow && arrow.visible && arrow.position.x > a && arrow.position.x < b2;
    },
    [lo, hi],
    3000,
  );
log(await arrowX(-99, -8), "the arrow hangs over the Fence's window");
await shot("t12-fence-arrow");
{
  const f = await G(() => window.__g.home.stations().find((s) => s.id === "sell"));
  await G(([x, z]) => window.__g.home.pos.set(x, 0, z + 1.6), [f.x, f.z]);
  await p.waitForTimeout(300);
}
await p.keyboard.press("e");
await p.waitForSelector('button[data-a="sellAll"]');
log(await done("barney_window"), "saying hello finishes step 7");

// ---- 8 sell: "Sell everything"; Barney pays 30 and two planks (real owned items, through the settlement)
await p.click('button[data-a="sellAll"]');
log(await done("barney_sell"), "selling finishes step 8");
{
  const planks = await G(() =>
    window.__G.save.reserved.reduce(
      (total, inst) => total + (/^plank(?:[~@#]|$)/.test(inst) ? Number(inst.match(/~(\d+)/)?.[1] ?? 1) : 0),
      0,
    ),
  );
  log(planks >= 2, "Barney's two planks are in the stash, each with its own identity", `${planks} planks`);
}
log(
  await until(() => /Make It Yours/.test(document.querySelector(".panel.npc")?.textContent ?? ""), null, 4000),
  "Barney's next step: the first build",
);
await shot("t13-bench-offer");
await closePanels();

// ---- 9 the first build: B, the workbench card (15 and Barney's planks), aim, click
log(await arrowX(-6, -2), "the arrow hangs over the blueprint desk");
await p.keyboard.press("b");
await p.waitForSelector(".bld3-cat");
await p.waitForTimeout(400);
await p.click('.bcard[data-b="bench"]');
{
  const s = await G(([x, z]) => window.__g.home.build.cellToScreen(x, z), [3 + 1, -5 + 1]);
  await p.mouse.move(s.x - 30, s.y - 20);
  await p.mouse.move(s.x, s.y, { steps: 6 });
  await p.waitForTimeout(150);
  await shot("t13b-bench-ghost", 0);
  await p.mouse.down();
  await p.mouse.up();
  await p.waitForTimeout(300);
}
log(await G(() => window.__G.save.base.items.some((i) => i.def === "bench")), "the workbench is built");
// leave build mode (Esc only while it's open: the next Esc would shut Barney's handoff as it opens)
for (let k = 0; k < 3 && (await G(() => window.__g.home.build.state().mode !== "off")); k++) {
  await p.keyboard.press("Escape");
  await p.waitForTimeout(250);
}
log(await done("barney_bench"), "building it finishes step 9");
log(
  await until(
    () => /That's the whole lesson/.test(document.querySelector(".panel.npc")?.textContent ?? ""),
    null,
    4000,
  ),
  "Barney hands you to Sal",
);
await shot("t14-handoff");
{
  const s = await q();
  const steps = s.ledger.filter((r) => r.quest.startsWith("barney_")).length;
  const over = s.tutorial === "done" && s.unlocks.includes("codex:barney") && steps === 9;
  log(over, "the tutorial is done: 9 steps paid once each, his ledger unlocked");
}
await closePanels();
// ---- Sal moves in (the second arrival): his desk and the newspaper, then his first job
log(await until(() => window.__g.home.arriving(), null, 6000), "Sal's arrival scene plays");
await p.waitForTimeout(1600);
await shot("t14b-sal-arrives", 0);
log(await until(() => !window.__g.home.arriving(), null, 20000), "and ends");
log(
  await G(() => !!window.__G.stage.scene.getObjectByName("plant_newspaper")?.parent),
  "his newspaper lies on his desk",
);
await p.keyboard.press("j");
await p.waitForSelector(".panel.qlog"); // the job log: J in the vault (Tab is the pack everywhere)
await p.click('.mb3 button[data-tab="notes"]').catch(() => {});
await p.waitForTimeout(300);
log(/Barney's ledger/.test(await p.locator(".panel.qlog").innerText()), "his ledger of island tips is in Notes");
await shot("t15-ledger");
await closePanels();
const sal = await G(() => window.__g.home.stations().find((s) => s.id === "sal"));
await G(([x, z]) => window.__g.home.pos.set(x, 0, z + 1.2), [sal.x, sal.z]);
await p.waitForTimeout(300);
await p.keyboard.press("e");
await p.waitForSelector(".panel.npc");
await readOn(p); // his lines first: the offer is not on screen until they are read (the one-box dialogue)
log(
  /Scout the Plantation Road/.test(await p.locator(".panel.npc").innerText()) &&
    (await p.locator('button[data-a="q:accept:sal_roadmap"]').count()) === 1,
  "Sal offers his first job",
);
await shot("t16-sal-job1");

if (errs.length) {
  console.log("page errors:", errs.slice(0, 5));
  failed++;
}
await b.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
