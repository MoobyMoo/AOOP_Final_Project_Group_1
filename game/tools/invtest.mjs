// The inventory works like Duckov's (research/duckov-re/INVENTORY_WEAPONS_PARITY.md B, "The 15 inventory fixes"; Moo,
// 2026-11-28: "we should be able to work it like duckov", "the backpack isnt accessible in the bunker"). Every task
// drives the built game with the real mouse and keys; setup uses the ?dev hooks (src/game/ui/devhooks.ts).
//   vault   Tab opens the storage screen: the home pack beside the stash, the menu bar's Pack tab lit; Tab closes it
//   store   drag a stash item into an exact pack cell; Store all skips a locked cell; the home pack goes on the raid
//   cell    (fix 2) drag into an exact empty cell; taking an item leaves a hole, the rest keep their cells
//   merge   (fix 3) drag onto a matching stack fills that stack to its cap, the rest stays at the source
//   click   (fix 4) click an item, click an empty cell: it moves there; Esc drops the pick without closing
//   split   (fix 5) Ctrl-drag onto an empty cell asks how many; Esc cancels with nothing moved
//   menu    (fix 6) right-click opens the item's menu with only what it can do; Esc closes the menu only
//   quick   (fix 7) hover + F takes a container item like a double-click
//   lock    (fix 12) L over a cell locks it: Sort leaves it; a pickup doesn't reshuffle the pack
//   count   (fix 13) a stackable item shows its count, one included; an emptied box shows no "(0/0)"
// node --import ./tools/routed.mjs tools/invtest.mjs [--headed] [--shots DIR]   (DIST + BASE, never 5318)
import { mkdirSync } from "node:fs";
import { enterFreshVault, pageTools, runTask } from "./test-helpers.mjs";

const { chromium } = await import("playwright-core");
const BASE = process.env.BASE ?? "http://127.0.0.1:5352";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  headless: !process.argv.includes("--headed"),
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
let failed = 0;
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
const errs = [];
p.on("pageerror", (e) => errs.push(String(e)));
const { G, center, click, hover, drag: drag0, until } = pageTools(p, { wait: 5000 });
const dbg = () => G(() => window.__ui.lootDebug());
const drag = async (from, to, ctrl = false) => {
  await drag0(from, to, ctrl);
  await p.waitForTimeout(120);
};
const task = async (name, f) => {
  const t0 = Date.now();
  const { ok, note } = await runTask(f);
  if (!ok) {
    failed++;
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name.replace(/[^a-z0-9]+/gi, "-")}.png` }).catch(() => {});
  }
  console.log(`${ok ? "PASS" : "FAIL"}  ${name.padEnd(46)} ${((Date.now() - t0) / 1000).toFixed(1)} s ${note}`);
  // one layer per Esc (the menu, a pick, the screen): until the screen is gone, never past it (Esc with nothing open
  // opens the pause menu)
  for (let k = 0; k < 8 && (await p.locator(".lv").count()); k++) {
    await p.keyboard.press("Escape");
    await p.waitForTimeout(250);
  }
};
const cell = (z, i) => `.lv [data-src="${z}:${i}"], .lv [data-drop="${z}:${i}"]`;
/** the pack's cells as dev seeds them: list order, cell i = item i */
const seedPack = (items) =>
  G((list) => {
    const me = window.__G;
    window.__ui.clearPack();
    me.pack.push(...list.map(window.__ui.own));
    window.__ui.hud.pack();
  }, items);
/** Tab in the vault until the storage screen is up (a fresh save's move-in scene holds the keys for a while) */
const openVaultPack = async () => {
  for (let k = 0; k < 40; k++) {
    await p.keyboard.press("Tab");
    if (await until(() => window.__ui.lootDebug().open, null, 700)) return;
  }
  throw new Error("Tab never opened the storage screen");
};

// ================================================================ the vault
await enterFreshVault(p, BASE);
await p.waitForTimeout(1200);
await G(() => {
  const s = window.__G.save,
    own = window.__ui.own;
  s.reserved.push(own("plank~4"), own("banana~3"), own("bandage~2"));
  s.locker.push(own("leaf_vest"));
  s.pack = [];
});

await task("vault: Tab opens pack beside the stash", async () => {
  await openVaultPack();
  await p.waitForSelector(".lv .lv-them .lv-grid", { timeout: 3000 });
  const d = await dbg();
  if (d.target !== "Stash") return `target ${d.target}`;
  if ((await p.locator(".lv-me .lv-grid [data-drop^='pack:'], .lv-me .lv-grid [data-src^='pack:']").count()) < 10)
    return "no pack grid on the left";
  const types = d.themCells.filter(Boolean).map((t) => t.split("~")[0]);
  for (const t of ["plank", "banana", "bandage", "leaf_vest"]) if (!types.includes(t)) return `stash lacks ${t}`;
  if (!(await p.locator(".lv-them .lv-title small").innerText()).match(/^\(\d+\/\d+\)$/)) return "no used/capacity";
  if (!(await p.locator(".mb3 button[data-tab='pack'].on").count())) return "menu bar has no lit Pack tab";
  await p.keyboard.press("Tab");
  if (!(await until(() => !window.__ui.lootDebug().open))) return "Tab did not close it";
  return true;
});

await task("store: drag stash item into exact pack cell", async () => {
  await openVaultPack();
  await p.waitForSelector(".lv .lv-them .lv-grid");
  const d = await dbg();
  const at = d.themCells.findIndex((t) => t?.startsWith("plank"));
  await drag(cell("them", at), cell("pack", 4));
  const e = await dbg();
  if (e.packCells[4] !== "plank~4") return `pack cell 4 holds ${e.packCells[4]}`;
  if (!(await G(() => window.__G.save.pack.length === 1))) return "save.pack not written";
  // Store all leaves a locked cell
  const at2 = e.themCells.findIndex((t) => t?.startsWith("banana"));
  await drag(cell("them", at2), cell("pack", 1));
  await hover(cell("pack", 4));
  await p.keyboard.press("l");
  if (!(await dbg()).locked.includes(4)) return "L did not lock cell 4";
  await click(".lv-them [data-act='storeall']");
  const f = await dbg();
  if (f.packCells[1] !== null) return "Store all left the unlocked banana";
  if (f.packCells[4] !== "plank~4") return "Store all moved the locked plank";
  await hover(cell("pack", 4));
  await p.keyboard.press("l");
  return true;
});

await task("store: the home pack goes on the raid", async () => {
  if (!(await G(() => window.__G.save.pack.length === 1))) return "home pack not kept";
  await G(() => window.__ui.deploy());
  if (!(await until(() => window.__G.scene === "raid", null, 60000))) return "the raid never started";
  const d = await G(() => window.__ui.lootDebug());
  if (d.packCells[4] !== "plank~4") return `raid pack ${JSON.stringify(d.packCells)}`;
  if (await G(() => (window.__G.save.pack ?? []).length)) return "the home pack still holds it during the raid";
  return true;
});

// ================================================================ the raid
await p.goto(`${BASE}/game.html?raid&dev&fresh&peace=1&nofauna=1`);
await p.waitForFunction(() => window.__ui && window.__G?.scene === "raid", null, { timeout: 90000 });
await p.waitForTimeout(1500);

await task("cell (2): drag into an exact empty cell", async () => {
  await seedPack(["brass_compass", "golden_banana", "coconut"]);
  await p.keyboard.press("Tab");
  await p.waitForSelector(".lv .lv-me .lv-grid [data-src], .lv .lv-me .lv-grid [data-drop]");
  await drag(cell("pack", 0), cell("pack", 7));
  let d = await dbg();
  if (d.packCells[7] !== "brass_compass~1" || d.packCells[0] !== null) return `cells ${JSON.stringify(d.packCells)}`;
  // using / taking one leaves a hole; the others keep their cells
  await G(() => window.__ui.useUp("golden_banana"));
  d = await dbg();
  if (d.packCells[1] !== null || d.packCells[2] !== "coconut~1") return `after removal ${JSON.stringify(d.packCells)}`;
  return true;
});

await task("cell (2): container item into an exact pack hole", async () => {
  await seedPack(["brass_compass", "golden_banana"]);
  await G(() => window.__ui.body(["coconut", "honey_pot"]));
  await until(() => window.__ui.lootDebug().them.every((t) => t !== "?"), null, 8000);
  const d = await dbg();
  const at = d.themCells.findIndex((t) => t?.startsWith("honey_pot"));
  await drag(cell("them", at), cell("pack", 6));
  const e = await dbg();
  if (e.packCells[6] !== "honey_pot~1") return `pack ${JSON.stringify(e.packCells)}`;
  // the coconut stays in its container cell (no shift left)
  const c0 = d.themCells.findIndex((t) => t?.startsWith("coconut"));
  if (e.themCells[c0] !== "coconut~1") return `container shifted ${JSON.stringify(e.themCells)}`;
  return true;
});

await task("merge (3): onto the chosen stack, rest stays", async () => {
  await seedPack(["plank~4", "brass_compass", "plank~3"]);
  await p.keyboard.press("Tab");
  await p.waitForSelector(".lv .lv-me .lv-grid [data-src], .lv .lv-me .lv-grid [data-drop]");
  await drag(cell("pack", 0), cell("pack", 2));
  const d = await dbg();
  if (d.packCells[2] !== "plank~5" || d.packCells[0] !== "plank~2") return `cells ${JSON.stringify(d.packCells)}`;
  return true;
});

await task("click (4): click, then click an empty cell", async () => {
  await seedPack(["brass_compass", "golden_banana"]);
  await p.keyboard.press("Tab");
  await p.waitForSelector(".lv .lv-me .lv-grid [data-src], .lv .lv-me .lv-grid [data-drop]");
  await click(cell("pack", 1));
  await click(cell("pack", 8));
  let d = await dbg();
  if (d.packCells[8] !== "golden_banana~1") return `click-place failed ${JSON.stringify(d.packCells)}`;
  await click(cell("pack", 0));
  await p.keyboard.press("Escape");
  d = await dbg();
  if (!d.open) return "Esc closed the screen instead of dropping the pick";
  if (d.sel) return "Esc kept the pick";
  await click(cell("pack", 5));
  if ((await dbg()).packCells[5] !== null) return "an empty cell click moved something after Esc";
  return true;
});

await task("split (5): Ctrl-drag asks how many", async () => {
  await seedPack(["plank~5"]);
  await p.keyboard.press("Tab");
  await p.waitForSelector(".lv .lv-me .lv-grid [data-src], .lv .lv-me .lv-grid [data-drop]");
  await drag(cell("pack", 0), cell("pack", 3), true);
  if (!(await p.locator(".lv-split").count())) return "no quantity dialog";
  const v = await p.locator(".lv-split input[type=range]").inputValue();
  if (v !== "2") return `default ${v}, not half`;
  await p.keyboard.press("Escape");
  let d = await dbg();
  if (!d.open || d.packCells[3] !== null || d.packCells[0] !== "plank~5") return "Esc did not cancel cleanly";
  await drag(cell("pack", 0), cell("pack", 3), true);
  await p.locator(".lv-split input[type=range]").fill("1");
  await p.keyboard.press("Enter");
  d = await dbg();
  if (d.packCells[3] !== "plank~1" || d.packCells[0] !== "plank~4") return `split ${JSON.stringify(d.packCells)}`;
  return true;
});

await task("menu (6): right-click shows only what it can do", async () => {
  await seedPack(["bandage~2", "brass_compass"]);
  await G(() => {
    window.__G.hp = 20; // a heal is useful
  });
  await p.keyboard.press("Tab");
  await p.waitForSelector(".lv .lv-me .lv-grid [data-src], .lv .lv-me .lv-grid [data-drop]");
  await click(cell("pack", 0), { button: "right" });
  if (!(await p.locator(".lv-menu").count())) return "no item menu";
  const acts = await p.locator(".lv-menu button[data-menu]").evaluateAll((bs) => bs.map((x) => x.dataset.menu));
  for (const a of ["use", "split", "drop"]) if (!acts.includes(a)) return `menu lacks ${a}: ${acts}`;
  if (acts.includes("wear")) return "a bandage offers Wear";
  await p.keyboard.press("Escape");
  if ((await p.locator(".lv-menu").count()) || !(await dbg()).open) return "Esc did not close only the menu";
  await click(cell("pack", 1), { button: "right" });
  const acts2 = await p.locator(".lv-menu button[data-menu]").evaluateAll((bs) => bs.map((x) => x.dataset.menu));
  if (acts2.includes("use") || acts2.includes("split")) return `a compass offers ${acts2}`;
  await p.locator(".lv-menu button[data-menu='drop']").click();
  if ((await dbg()).packCells[1] !== null) return "menu Drop did nothing";
  return true;
});

await task("quick (7): hover + F takes like a double-click", async () => {
  await seedPack([]);
  await G(() => window.__ui.body(["coconut"]));
  await until(() => window.__ui.lootDebug().them.every((t) => t !== "?"), null, 8000);
  const d = await dbg();
  await hover(
    cell(
      "them",
      d.themCells.findIndex((t) => t?.startsWith("coconut")),
    ),
  );
  await p.keyboard.press("f");
  const e = await dbg();
  if (!e.packCells.includes("coconut~1")) return "F did not take it";
  if (!e.open) return "F closed the screen";
  return true;
});

await task("bind (8): the chosen stack first, then its kind; clear; saved", async () => {
  await seedPack(["bandage", "bandage~3"]);
  await G(() => {
    window.__G.hp = 10;
  });
  await p.keyboard.press("Tab");
  await p.waitForSelector(".lv .lv-me .lv-grid [data-src], .lv .lv-me .lv-grid [data-drop]");
  await drag(cell("pack", 1), '.lv [data-drop="hot:1"]');
  await p.keyboard.press("Tab");
  await until(() => !window.__ui.lootDebug().open);
  await p.keyboard.press("4");
  if (!(await until(() => window.__ui.lootDebug().packCells[1] === "bandage~2", null, 6000)))
    return `slot 4 did not use the bound stack: ${JSON.stringify((await dbg()).packCells)}`;
  if ((await dbg()).packCells[0] !== "bandage~1") return "the other stack was touched";
  const saved = await G(() => window.__G.save.quick?.[1] ?? "");
  if (!saved.startsWith("bandage|")) return `binding not saved: "${saved}"`;
  // the bound stack used up: the other stack of its kind takes over
  for (const left of ["bandage~1", null]) {
    await p.keyboard.press("4");
    const used = await until((want) => window.__ui.lootDebug().packCells[1] === want, left, 6000);
    if (!used) return `the bound stack was not used up: ${JSON.stringify((await dbg()).packCells)}`;
    await until(() => !window.__G.useItem, null, 3000);
    await G(() => {
      window.__G.hp = 10;
    });
  }
  await p.waitForTimeout(100);
  await p.keyboard.press("4");
  if (!(await until(() => window.__ui.lootDebug().packCells[0] === null, null, 6000))) return "no fallback to its kind";
  // empty: the slot shows nothing, no 0
  if (await p.locator(".h3-quick .h3-q").nth(1).locator(".n").count()) return "an empty slot still shows a count";
  // right-click clears it
  await seedPack(["bandage"]);
  await p.keyboard.press("Tab");
  await p.waitForSelector(".lv .lv-me .lv-grid [data-src], .lv .lv-me .lv-grid [data-drop]");
  await click('.lv [data-drop="hot:1"]', { button: "right" });
  if (await G(() => window.__G.save.quick?.[1])) return "right-click did not clear the slot";
  return true;
});

await task("lock (12): Sort keeps a locked cell; pickups don't reshuffle", async () => {
  await seedPack(["coconut", "brass_compass", "golden_banana"]);
  await p.keyboard.press("Tab");
  await p.waitForSelector(".lv .lv-me .lv-grid [data-src], .lv .lv-me .lv-grid [data-drop]");
  await hover(cell("pack", 0));
  await p.keyboard.press("l");
  await p.keyboard.press("r");
  let d = await dbg();
  if (d.packCells[0] !== "coconut~1") return `Sort moved the locked coconut ${JSON.stringify(d.packCells)}`;
  const before = d.packCells;
  await G(() => window.__ui.give("honey_pot"));
  d = await dbg();
  const kept = before.every((t, i) => !t || d.packCells[i] === t);
  if (!kept) return `a pickup reshuffled ${JSON.stringify(before)} -> ${JSON.stringify(d.packCells)}`;
  await hover(cell("pack", 0));
  await p.keyboard.press("l");
  return true;
});

await task("count (13): a stackable one shows 1; empty box no (0/0)", async () => {
  await seedPack(["bandage"]);
  await p.keyboard.press("Tab");
  await p.waitForSelector(".lv .lv-me .lv-grid [data-src], .lv .lv-me .lv-grid [data-drop]");
  const ct = await p
    .locator(`.lv [data-src="pack:0"] .ct`)
    .innerText()
    .catch(() => "");
  if (ct !== "1") return `count "${ct}"`;
  await p.keyboard.press("Tab");
  await until(() => !window.__ui.lootDebug().open); // the game reads Tab on its next step
  await G(() => window.__ui.body(["coconut"]));
  await until(() => window.__ui.lootDebug().them.every((t) => t !== "?"), null, 8000);
  const d = await dbg();
  await p.mouse.dblclick(...Object.values(await center(cell("them", d.themCells.findIndex(Boolean)))));
  const title = await p.locator(".lv-them .lv-title").innerText();
  if (title.includes("0/0")) return `title ${title}`;
  return true;
});

await task("ammo: a pickup is a pack stack; reload empties it; the last round clears the cell", async () => {
  await seedPack(["brass_compass"]);
  await G(() => window.__ui.give("ammo45~8"));
  let d = await dbg();
  if (!d.packCells.includes("ammo45~8")) return `the rounds did not land in the pack: ${JSON.stringify(d.packCells)}`;
  // three rounds, an empty Kingpin: R takes all three out of the pack
  await seedPack(["ammo45~3"]);
  await G(() => {
    const g = window.__g.G;
    g.players[0].loaded[g.players[0].slot] = 0;
    window.__arsenal.switchTo?.(0);
  });
  await p.keyboard.press("r");
  const done = await until(() => window.__G.mag === 3 && !window.__ui.lootDebug().packCells.some(Boolean), null, 6000);
  if (!done) return `after R: mag ${await G(() => window.__G.mag)}, pack ${JSON.stringify((await dbg()).packCells)}`;
  return true;
});

await task("starter case beside the arrival: a Kingpin and .45", async () => {
  const c = await G(() => {
    const g = window.__g.G,
      me = g.players[0];
    const s = g.crates.find((q) => q.fixed === "starter");
    return s && { d: Math.hypot(s.x - me.pp.x, s.z - me.pp.z), items: s.items, type: s.type };
  });
  if (!c) return "no starter case";
  if (c.type !== "weapon") return `case type ${c.type}`;
  if (!c.items.some((i) => i.startsWith("kingpin")) || !c.items.some((i) => i.startsWith("ammo45")))
    return `contents ${c.items}`;
  if (c.d > 6) return `it stands ${c.d.toFixed(1)} u from you`;
  return true;
});

await task("affordance: buttons 32 px+, one primary, hand only on a click", async () => {
  await seedPack(["bandage~2", "brass_compass"]);
  await G(() => window.__ui.crate("food", ["coconut"]));
  await until(() => !window.__ui.lootDebug().them.includes("?"), null, 12000);
  // nothing picked: an empty cell, a quick slot or an unknown cell does nothing on a click, so no hand
  const handOnEmpty = await G(() =>
    [...document.querySelectorAll(".lv .c6.empty, .lv .c6.hot, .lv .c6.unk")].some(
      (c) => getComputedStyle(c).cursor === "pointer",
    ),
  );
  if (handOnEmpty) return "a hand cursor on a cell a click does nothing to";
  await click(cell("pack", 0));
  await p.waitForTimeout(150);
  // picked: now a click on an empty cell puts it there, so the hand shows
  if (!(await G(() => getComputedStyle(document.querySelector(".lv .c6.empty")).cursor === "pointer")))
    return "no hand on an empty cell while an item is picked";
  const r = await G(() => {
    const small = [],
      pri = [];
    for (const b of document.querySelectorAll(".lv button:not(.c6), .lv .lv-act:not(.hint)")) {
      const box = b.getBoundingClientRect();
      if (!box.width) continue;
      if (Math.min(box.width, box.height) < 32) small.push(`${b.textContent.trim()} ${box.width}x${box.height}`);
      if (b.matches(".pri, .lv-pill") && getComputedStyle(b).backgroundColor.startsWith("rgb(255, 241"))
        pri.push(b.textContent.trim());
    }
    return { small, pri };
  });
  if (r.small.length) return `under 32 px: ${r.small.join(", ")}`;
  if (r.pri.length > 1) return `more than one primary: ${r.pri.join(", ")}`;
  return true;
});

if (errs.length) {
  failed++;
  console.log(`FAIL  page errors: ${errs.slice(0, 3).join(" | ")}`);
}
await b.close();
console.log(failed ? `invtest: ${failed} FAILED` : "invtest: all PASS");
process.exit(failed ? 1 : 0);
