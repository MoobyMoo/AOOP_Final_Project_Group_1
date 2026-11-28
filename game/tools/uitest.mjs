/* eslint-disable max-lines -- standalone Playwright UI v6 end-to-end test */
// UI usability check (G1.5 row 24): the four first-time tasks, done with real mouse and keys on the built game, each
// timed and asserted. Setup (stocking the pack, opening a container) uses the ?dev hooks in src/game/ui/devhooks.ts
// because the world's E-opens-the-loot-screen wiring is the world worker's; every task step itself is real input.
//   1 equip a vest      Tab, double-click the vest in your pack, wait for the 1 s put-on
//   2 move loot          open a body, wait for the search reveal, drag an item into your pack, drag one back,
//                        then press "Take searched"
//   3 use a heal         Tab, double-click the bandage; also quick key 3 with the screen closed
//   4 what does it do    Tab, click the compass: the leather tag names it and says what it is for; hover a fact
//                        label for its tooltip
//   5 fit a sight       open a weapon crate, drag the scope onto the Kingpin's sight slot, read its stat lines on
//                        the tag, double-click the slot to take it off, double-click it in the pack to fit it again
//   6 swap guns 1/2     take a carbine from a crate straight into gun 2, then 2 / 1 / the wheel draw each gun: the
//                        HUD card frame, the ammo block's caliber and the 0.15 s draw all follow (POLISH_FINDINGS 17)
//   7 right caliber      R on the carbine loads rifle rounds only; .45 picked up goes to the .45 reserve
//   8 tier reveal        a Boardroom (q5) find takes 2.3 s to reveal against a Petty (q1) one's 0.55 s (our per-tier
//                        curve, loot/tiers.ts), and its cell and tag carry the tier colour
// Also: Ctrl-drag splits an ammo stack, R sorts, Esc and E close, nothing overlaps at 1280x720.
// node tools/uitest.mjs [--headed] [--shots DIR] [--self-test]   BASE=http://127.0.0.1:5349 (never 5318 or 5340).
// Exit code 1 on any failure.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { pass, runTask } from "./test-helpers.mjs";

if (process.argv.includes("--self-test")) {
  const cases = [
    [
      "throw fails",
      async () => {
        throw new Error("boom");
      },
      false,
      "boom",
    ],
    ["false fails", async () => false, false, ""],
    ["bare string fails", async () => "quick slot 3 has no key label", false, "quick slot 3 has no key label"],
    ["truthy object fails", async () => ({ bad: true }), false, "unexpected return value: [object Object]"],
    ["true passes", async () => true, true, ""],
    ["undefined passes", async () => {}, true, ""],
    ["pass(note) passes with note", async () => pass("aim zoom"), true, "aim zoom"],
  ];
  for (const [name, fn, ok, note] of cases) {
    assert.deepEqual(await runTask(fn), { ok, note }, name);
  }
  console.log(`PASS uitest --self-test (${cases.length} cases)`);
  process.exit(0);
}

const { chromium } = await import("playwright-core");

const BASE = process.env.BASE ?? "http://127.0.0.1:5349";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const SIZES = (process.env.SIZES ?? "1920x1080,1280x720").split(",").map((s) => s.split("x").map(Number));
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  headless: !process.argv.includes("--headed"),
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const results = [];
let failed = 0;

async function run(w, h) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto(`${BASE}/game.html?raid&dev&fresh`);
  await p.waitForFunction(() => window.__ui && window.__G?.scene === "raid", null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  const G = (fn, arg) => p.evaluate(fn, arg);
  const center = async (sel) => {
    const bb = await p.locator(sel).first().boundingBox();
    if (!bb) throw new Error("not on screen: " + sel);
    return { x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 };
  };
  const dbl = async (sel) => {
    const c = await center(sel);
    await p.mouse.dblclick(c.x, c.y);
  };
  const click = async (sel) => {
    const c = await center(sel);
    await p.mouse.click(c.x, c.y);
  };
  const drag = async (from, to, ctrl = false) => {
    const a = await center(from),
      z = await center(to);
    if (ctrl) await p.keyboard.down("Control");
    await p.mouse.move(a.x, a.y);
    await p.mouse.down();
    await p.mouse.move(a.x + 12, a.y + 8, { steps: 3 });
    await p.mouse.move(z.x, z.y, { steps: 12 });
    await p.mouse.up();
    if (ctrl) await p.keyboard.up("Control");
  };
  const until = async (fn, arg, ms = 6000) => {
    const t = Date.now();
    while (Date.now() - t < ms) {
      if (await G(fn, arg)) return true;
      await p.waitForTimeout(50);
    }
    return false;
  };
  const task = async (name, f) => {
    const t0 = Date.now();
    const { ok, note } = await runTask(f);
    const s = ((Date.now() - t0) / 1000).toFixed(1);
    let shotPath = "";
    if (!ok && SHOTS) {
      const slug = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      shotPath = `${SHOTS}/${w}x${h}-${slug}.png`;
      await p.screenshot({ path: shotPath }).catch(() => {});
    }
    results.push({ size: `${w}x${h}`, task: name, ok, s, note, shot: shotPath });
    if (!ok) failed++;
    console.log(
      `${ok ? "PASS" : "FAIL"}  ${w}x${h}  ${name.padEnd(34)} ${s} s ${note}${shotPath ? ` [${shotPath}]` : ""}`,
    );
    await closeAll();
  };
  // Esc with nothing open now opens the settings plate (ui/settings.ts) and pauses the raid, so only press it while the
  // loot screen or that plate is up
  const closeAll = async () => {
    for (let k = 0; k < 3 && (await p.locator(".lv, .set3").count()); k++) {
      await p.keyboard.press("Escape");
      await p.waitForTimeout(250);
    }
  };
  const cell = (panel, name) => `.lv-${panel} button[aria-label="${name}"]`;

  // ---- 1 equip a vest
  await G(() => {
    const g = window.__G;
    window.__ui.clearPack();
    g.pack.push(...["leaf_vest", "brass_compass", "bandage", "golden_banana"].map(window.__ui.own));
    window.__ui.hud.pack();
  });
  await task("1 equip a vest (Tab, double-click)", async () => {
    await p.keyboard.press("Tab");
    await p.waitForSelector(".lv");
    await dbl(cell("me", "Banana-Leaf Vest"));
    if (!(await until(() => (window.__G.gear.body ?? "").startsWith("leaf_vest"), null, 4000))) return false;
    if ((await p.locator('.lv-me [data-src="slot:body"] img[alt="Banana-Leaf Vest"]').count()) !== 1) {
      throw new Error("slot not redrawn");
    }
    return true;
  });

  // ---- 2 move loot between panels
  await task("2 move loot (drag both ways, take all)", async () => {
    await G(() => window.__ui.body(["bandage", "brass_compass", "ammo45", "coconut", "peel_jacket#64"]));
    await p.waitForSelector(".lv-them .c6.unk");
    await G(() => {
      window.__t2Grid = document.querySelector(".lv-them .lv-grid");
    });
    const unknownAtOpen = await p.locator(".lv-them .c6.unk").count();
    if (unknownAtOpen < 1) throw new Error("nothing was hidden at open");
    if (!(await p.locator(".lv-them .c6.scan .ring").count())) throw new Error("no search ring");
    if (!(await until(() => window.__ui.lootDebug().them[0] !== "?", null, 4000)))
      throw new Error("first item never revealed");
    const before = await G(() => window.__G.pack.length);
    const bandages = await G(() =>
      window.__G.pack
        .filter((inst) => window.__ui.itemType(inst) === "bandage")
        .reduce((sum, inst) => sum + Number(/~([0-9]+)@/.exec(inst)?.[1] ?? 1), 0),
    );
    await drag(cell("them", "Banana-Leaf Bandage"), '.lv-me [data-drop="pack:' + before + '"]');
    if (
      !(await until(
        (n) =>
          window.__G.pack
            .filter((inst) => window.__ui.itemType(inst) === "bandage")
            .reduce((sum, inst) => sum + Number(/~([0-9]+)@/.exec(inst)?.[1] ?? 1), 0) ===
          n + 1,
        bandages,
        1500,
      ))
    )
      throw new Error("drag into pack failed to conserve its bandage");
    if ((await G(() => window.__G.pack.length)) !== before)
      throw new Error("taking a bandage used a new slot instead of merging");
    const afterDrag1 = await G(() => ({
      sameGrid: document.querySelector(".lv-them .lv-grid") === window.__t2Grid && window.__t2Grid?.isConnected,
      sel: window.__ui.lootDebug().sel,
    }));
    if (!afterDrag1.sameGrid) throw new Error("container grid was detached across drag/reveal");
    if (afterDrag1.sel !== null) throw new Error(`mouse drag left unexpected sel=${afterDrag1.sel}`);
    await drag(cell("me", "Golden Banana"), ".lv-them .lv-grid");
    if (!(await until(() => window.__ui.lootDebug().them.includes("golden_banana"), null, 1500)))
      throw new Error("drag into body failed");
    await until(() => !window.__ui.lootDebug().them.includes("?"), null, 9000);
    if (
      !(await G(() => document.querySelector(".lv-them .lv-grid") === window.__t2Grid && window.__t2Grid?.isConnected))
    )
      throw new Error("container grid was detached during search reveals");
    await click('.lv-them [data-act="takeall"]');
    if (
      !(await until(
        () => window.__ui.lootDebug().them.length === 0 || window.__G.pack.length >= window.__G.packSlots,
        null,
        2000,
      ))
    )
      throw new Error("take searched left items");
    return true;
  });

  // ---- Ctrl-drag splits an ammo stack
  await task("ctrl-drag splits a stack of rounds", async () => {
    await G(() => {
      window.__ui.clearPack();
      window.__ui.crate("ammo", ["ammo45", "bandage~3"]);
    }); // the tin rolls every caliber now: make sure a .45 stack is in it
    // the tin rolls 6-7 (Sol) plus this stack
    await until(() => !window.__ui.lootDebug().them.includes("?"), null, 15000);
    const a0 = await G(() => window.__G.ammo);
    await drag(cell("them", ".45 Rounds"), '.lv-me [data-drop="pack:0"]', true);
    const a1 = await G(() => window.__G.ammo);
    if (a1 - a0 !== 4) throw new Error(`took ${a1 - a0} rounds, expected 4 of 8`);
    await drag(cell("them", "Banana-Leaf Bandage"), '.lv-me [data-drop="pack:0"]', true);
    const quantities = await G(() => {
      const count = (inst) => Number(/~([0-9]+)(?:@|$)/.exec(inst)?.[1] ?? 1);
      const pack = window.__G.pack
        .filter((inst) => window.__ui.itemType(inst) === "bandage")
        .reduce((sum, inst) => sum + count(inst), 0);
      const debug = window.__ui.lootDebug();
      const source = debug.them.reduce((sum, type, index) => sum + (type === "bandage" ? debug.counts[index] : 0), 0);
      return { pack, source };
    });
    if (quantities.pack !== 1 || quantities.source !== 2) {
      throw new Error(`generic split lost units: ${JSON.stringify(quantities)}`);
    }
    const slots = await G(() => {
      const game = window.__G;
      window.__ui.clearPack();
      const slots = game.packSlots;
      game.packSlots = 1;
      game.pack.push(window.__ui.own("banana~4"));
      window.__ui.body(["banana~12"]);
      return slots;
    });
    try {
      if (!(await until(() => window.__ui.lootDebug().them.includes("banana"), null, 9000))) {
        throw new Error("overflow source never revealed");
      }
      await drag(cell("them", "Banana Bunch"), '.lv-me [data-src="pack:0"]', true);
      const overflow = await G(() => {
        const count = (inst) => Number(/~([0-9]+)(?:@|$)/.exec(inst)?.[1] ?? 1),
          debug = window.__ui.lootDebug();
        return {
          pack: window.__G.pack.reduce((sum, inst) => sum + count(inst), 0),
          source: debug.them.reduce((sum, type, index) => sum + (type === "banana" ? debug.counts[index] : 0), 0),
          bounded: debug.counts.every((count) => count <= 5),
        };
      });
      if (!(overflow.pack === 5 && overflow.source === 11 && overflow.bounded)) {
        throw new Error(`overflow transfer lost units: ${JSON.stringify(overflow)}`);
      }
      return true;
    } finally {
      await G((slots) => {
        window.__G.packSlots = slots;
      }, slots);
    }
  });

  // ---- 3 use a heal
  await G(() => {
    const g = window.__G;
    window.__ui.clearPack();
    g.pack.push(...["bandage", "bandage", "brass_compass"].map(window.__ui.own));
    g.hp = 50;
    window.__ui.hud.health();
    window.__ui.hud.pack();
  });
  await task("3 use a heal (Tab, double-click)", async () => {
    await p.keyboard.press("Tab");
    await p.waitForSelector(".lv");
    await dbl(cell("me", "Banana-Leaf Bandage"));
    return await until(
      () => window.__G.hp > 50 && window.__G.pack.filter((i) => window.__ui.itemType(i) === "bandage").length === 1,
      null,
      3000,
    );
  });
  await task("3b use a heal (quick key 3)", async () => {
    await closeAll();
    await G(() => {
      window.__G.hp = 50;
    });
    const hint = await p.locator(".h3-quick .h3-q").first().innerText();
    if (!hint.includes("3")) throw new Error("quick slot 3 has no key label");
    await p.keyboard.press("3");
    const used = await until(
      () => window.__G.hp > 50 && !window.__G.pack.some((i) => window.__ui.itemType(i) === "bandage"),
      null,
      3000,
    );
    if (used !== true) return used;
    // Moo, 2026-11-28: a used-up stack leaves its slot, it doesn't stay as a greyed 0
    const cleared = await until(
      () => {
        const q = document.querySelector(".h3-quick .h3-q");
        return !!q && !q.classList.contains("none") && q.children.length === 1; // only the key cap left
      },
      null,
      2000,
    );
    if (cleared !== true) throw new Error("quick slot 3 still shows the spent bandage");
    return true;
  });

  // ---- 4 find out what an item does
  await task("4 what does it do (click, read the tag)", async () => {
    await p.keyboard.press("Tab");
    await p.waitForSelector(".lv");
    await click(cell("me", "Brass Compass"));
    const name = await p.locator(".lv-tagwrap h3").innerText(),
      blurb = await p.locator(".lv-tagwrap .blurb").innerText(),
      worth = await p.locator(".lv-tagwrap .facts").innerText();
    if (name !== "Brass Compass" || !blurb.length || !/Worth/.test(worth)) throw new Error(`tag shows "${name}"`);
    const w = await center(".lv-tagwrap .facts [data-tip]");
    await p.mouse.move(w.x, w.y);
    await p.waitForTimeout(200);
    if ((await p.locator(".tip3.on").count()) !== 1) throw new Error("no tooltip on the tag");
    return true;
  });

  // ---- 5 fit a sight from a weapon crate (G1.5 row 36)
  await task("5 fit a sight (weapon crate, drag)", async () => {
    await G(() => {
      const g = window.__G;
      window.__ui.clearPack();
      for (const k of Object.keys(g.save.guns[0].atts)) window.__gunStats.unfit(k, 0);
      window.__ui.hud.pack();
      window.__ui.crate("weapon", ["att_sight_2x"]);
    });
    if (!(await until(() => window.__ui.lootDebug().them.includes("att_sight_2x"), null, 9000)))
      throw new Error("the scope was never revealed");
    const z0 = await G(() => window.__gunStats.GUN.adsDist);
    // UI v6: a gun's attachment slots sit on its card (Duckov shows a gun's slots in its details): pin gun 1 first
    await click('.lv-me [data-src="gun:0"]');
    await p.waitForTimeout(150);
    await drag('.lv-them button[aria-label="Lookout 2x Scope"]', '.lv-tagwrap [data-src="att:0.sight"]');
    if (
      !(await until(
        () => window.__ui.itemType(window.__G.save.guns[0].atts.sight ?? "") === "att_sight_2x",
        null,
        1500,
      ))
    )
      throw new Error("dragging onto the sight slot did not fit it");
    const z1 = await G(() => window.__gunStats.GUN.adsDist);
    const lines = await p.locator(".lv-tagwrap .does.stats").innerText();
    if (!/Aim zoom \+72%/.test(lines)) throw new Error(`tag lines: ${lines.replace(/\n/g, " | ")}`);
    if (
      !(await p.locator('.lv-tagwrap [data-src="att:0.sight"] img, .lv-tagwrap [data-src="att:0.sight"] .emo').count())
    )
      throw new Error("slot not redrawn");
    const sightOff = () =>
      until(
        () =>
          window.__G.save.guns[0].atts.sight === null &&
          window.__G.pack.some((i) => window.__ui.itemType(i) === "att_sight_2x"),
        null,
        1500,
      );
    await dbl('.lv-tagwrap [data-src="att:0.sight"]');
    if (!(await sightOff())) throw new Error("double-clicking the slot did not take it off");
    await dbl(cell("me", "Lookout 2x Scope"));
    if (
      !(await until(
        () =>
          window.__ui.itemType(window.__G.save.guns[0].atts.sight ?? "") === "att_sight_2x" &&
          !window.__G.pack.some((i) => window.__ui.itemType(i) === "att_sight_2x"),
        null,
        1500,
      ))
    )
      throw new Error("double-clicking it in the pack did not fit it");
    await drag('.lv-tagwrap [data-src="att:0.sight"]', ".lv-me .lv-grid");
    if (!(await sightOff())) throw new Error("dragging it off did not remove it");
    return pass(`aim zoom x${z0.toFixed(2)} -> x${z1.toFixed(2)}; ${lines.replace(/\n/g, ", ")}`);
  });

  // ---- 6 swap guns 1/2 (POLISH_FINDINGS 17: keys 1 / 2, the wheel, 0.15 s draw, HUD follows)
  await task("6 swap guns 1/2 (crate, keys, wheel)", async () => {
    await G(() => {
      window.__ui.clearPack();
      const g = window.__G;
      if (g.save.guns[1]) window.__arsenal.takeGun(1);
      g.slot = 0;
      window.__ui.crate("weapon", ["contraband_carbine"]);
    });
    if (!(await until(() => window.__ui.lootDebug().them.includes("contraband_carbine"), null, 12000)))
      throw new Error("the carbine was never revealed");
    await drag('.lv-them button[aria-label="Contraband Carbine"]', '.lv-me [data-src="gun:1"]');
    if (
      !(await until(
        () => window.__ui.itemType(window.__G.save.guns[1]?.inst ?? "") === "contraband_carbine",
        null,
        1500,
      ))
    )
      throw new Error("dragging onto gun 2 did not slot it");
    if (!(await p.locator('.lv-me [data-src="gun:1"]').getAttribute("aria-label")).includes("Contraband"))
      throw new Error("gun 2 card not redrawn");
    await click('.lv-me [data-src="gun:1"]');
    await p.waitForTimeout(200);
    const atts = await p.locator(".lv-tagwrap .c6.part").count();
    if (atts !== 6) throw new Error(`the carbine's card shows ${atts} attachment slots, expected 6`);
    const fitTag = await G(() => {
      const t = document.querySelector(".lv-tagwrap .lv-card").getBoundingClientRect(),
        k = document.querySelector(".lv-hot").getBoundingClientRect();
      return {
        ok: t.bottom <= innerHeight && (t.bottom <= k.top + 1 || t.right <= k.left || t.left >= k.right),
        t: t.bottom,
        k: k.top,
      };
    });
    if (!fitTag.ok) throw new Error(`the gun card runs off screen or into the hotbar: ${JSON.stringify(fitTag)}`);
    await closeAll();
    await p.keyboard.press("2");
    if (!(await until(() => window.__G.slot === 1, null, 1000))) throw new Error("2 did not draw gun 2");
    const drawing = await G(() => window.__G.drawT < 0.15);
    if (!(await until(() => document.querySelector('.h3-weapons [data-k="1"]').classList.contains("on"), null, 1000)))
      throw new Error("HUD frame did not move to gun 2");
    const cap2 = await p.locator(".h3-ammo .c").innerText();
    await p.keyboard.press("1");
    if (!(await until(() => window.__G.slot === 0, null, 1000))) throw new Error("1 did not draw gun 1");
    const cap1 = await p.locator(".h3-ammo .c").innerText();
    const c = await center("#ui canvas, canvas");
    await p.mouse.move(c.x, c.y);
    await p.mouse.wheel(0, 120);
    if (!(await until(() => window.__G.slot === 1, null, 1500))) throw new Error("the wheel did not cycle");
    if (!/rifle/i.test(cap2) || !/\.45/.test(cap1))
      throw new Error(`ammo block captions: gun 2 "${cap2}", gun 1 "${cap1}"`);
    return pass(`draw lock seen: ${drawing}; captions "${cap2}" / "${cap1}"`);
  });
  // ---- 7 reload uses the right caliber
  await task("7 reload uses the right caliber", async () => {
    // rounds must come from somewhere (the settlement ledger rejects rounds from nothing): take two rifle stacks (30)
    await G(() => window.__ui.crate("ammo", ["ammo_rifle", "ammo_rifle"]));
    if (
      !(await until(
        () =>
          window.__ui.lootDebug().them.filter((t) => t === "ammo_rifle").length >= 2 &&
          !window.__ui.lootDebug().them.includes("?"),
        null,
        15000,
      ))
    )
      throw new Error("rifle rounds never revealed"); // the tin rolls 6-7 (Sol), plus these two
    await click('.lv-them [data-act="takeall"]');
    await closeAll();
    await G(() => {
      const g = window.__G;
      g.loaded[1] = 0;
      window.__arsenal.switchTo(1);
      g.drawT = 1;
      window.__ui.hud.ammo();
    });
    const have = await G(() => ({ ...window.__G.reserve }));
    if (have.ammo_rifle < 30) throw new Error(`only ${have.ammo_rifle} rifle rounds taken`);
    if ((await G(() => window.__G.slot)) !== 1) throw new Error("carbine not in hand");
    await p.keyboard.press("r");
    if (!(await until(() => window.__G.reloadT >= 0, null, 1000))) throw new Error("R did not start a reload");
    if (!(await until(() => window.__G.reloadT < 0 && window.__G.loaded[1] === 30, null, 5000)))
      throw new Error("reload never finished");
    const r = await G(() => ({ ...window.__G.reserve }));
    if (r.ammo_rifle !== have.ammo_rifle - 30 || r.ammo45 !== have.ammo45)
      throw new Error(`reserve before ${JSON.stringify(have)}, after ${JSON.stringify(r)}`);
    await G(() => window.__ui.crate("ammo", ["ammo45"]));
    if (!(await until(() => window.__ui.lootDebug().them.includes("ammo45"), null, 15000)))
      throw new Error("no .45 revealed");
    const i = await G(() => window.__ui.lootDebug().them.indexOf("ammo45"));
    const a0 = await G(() => ({ ...window.__G.reserve }));
    await dbl(`.lv-them [data-src="them:${i}"]`);
    const a1 = await G(() => ({ ...window.__G.reserve }));
    if (!(a1.ammo45 - a0.ammo45 === 8 && a1.ammo_rifle === a0.ammo_rifle))
      throw new Error(`taking .45 changed ${JSON.stringify(a0)} -> ${JSON.stringify(a1)}`);
    return pass(
      `rifle ${have.ammo_rifle} -> ${r.ammo_rifle} into the carbine (30), .45 untouched at ${r.ammo45}; a .45 stack went to .45 only`,
    );
  });
  // ---- 8 a high-tier find reveals slower, in its tier colour
  await task("8 tier reveal (q5 2.3 s, slower than q1)", async () => {
    await G(() => window.__ui.body(["banana", "long_ledger"]));
    const t0 = Date.now();
    if (!(await until(() => window.__ui.lootDebug().them[0] === "banana", null, 4000)))
      throw new Error("banana never revealed");
    const t1 = Date.now();
    if (!(await until(() => window.__ui.lootDebug().them[1] === "long_ledger", null, 5000)))
      throw new Error("the Long Ledger never revealed");
    // the reveal schedule itself (loot/search.ts revealAt, in search seconds): wall-clock gaps swing with machine load,
    // the schedule does not. Each item's reveal time is the gap from the one before it
    const t2 = Date.now(),
      at = await G(() => window.__ui.lootDebug().revealAt),
      q1 = at[0] - 0,
      q5 = at[1] - at[0],
      wall = [(t1 - t0) / 1000, (t2 - t1) / 1000];
    // loot/tiers.ts TIER_REVEAL: q5 is 2.3 s, and every tier is slower than the ones below (Moo, 2026-11-28)
    if (Math.abs(q5 - 2.3) > 0.05 || q5 < q1 + 1)
      throw new Error(
        `reveal schedule q1 ends ${q1.toFixed(2)} s, q5 takes ${q5.toFixed(2)} s (wall ${wall.map((w) => w.toFixed(2)).join(" / ")} s)`,
      );
    await click('.lv-them [data-src="them:1"]');
    const rar = await p.locator(".lv-tagwrap .rar").innerText(),
      col = await G(() =>
        getComputedStyle(document.querySelector('.lv-them [data-src="them:1"]')).getPropertyValue("--rar"),
      );
    if (!/Boardroom/.test(rar)) throw new Error(`tag tier line "${rar}"`);
    return pass(
      `schedule: q1 ends at ${q1.toFixed(2)} s (incl. the open), q5 takes ${q5.toFixed(2)} s; wall ${wall.map((w) => w.toFixed(2)).join(" / ")} s; tag "${rar}", cell ${col.trim()}`,
    );
  });

  // ---- keys and layout
  await task("R sorts, E closes a target", async () => {
    await G(() => {
      const g = window.__G;
      window.__ui.clearPack();
      g.pack.push(...["banana", "golden_banana", "banana", "banana"].map(window.__ui.own));
    });
    await p.keyboard.press("Tab");
    await p.waitForSelector(".lv");
    await p.keyboard.press("r");
    if ((await G(() => window.__ui.itemType(window.__G.pack[0]))) !== "golden_banana") {
      throw new Error("sort did nothing");
    }
    if (!(await G(() => window.__G.pack.length === 2 && window.__G.pack.some((inst) => /^banana~3@/.test(inst))))) {
      throw new Error("sort failed to merge all three bananas");
    }
    if ((await G(() => window.__G.reloadT)) >= 0) throw new Error("R also reloaded");
    await p.keyboard.press("Escape");
    await G(() => window.__ui.crate("food"));
    await p.waitForSelector(".lv");
    await p.keyboard.press("e");
    if ((await p.locator(".lv").count()) !== 0) throw new Error("E did not close");
    return true;
  });
  await task("no overlap between panels and the tag", async () => {
    await G(() => window.__ui.body());
    await until(() => window.__ui.lootDebug().them[0] !== "?", null, 4000);
    await click('.lv-them [data-src="them:0"]');
    await p.waitForTimeout(200);
    const r = await G(() => {
      const q = (s) => document.querySelector(s).getBoundingClientRect();
      const a = q(".lv-me"),
        t = q(".lv-tagwrap .lv-card"),
        z = q(".lv-them .lv-box"),
        k = q(".lv-hot");
      const clearOfHot = t.bottom <= k.top || t.right <= k.left || t.left >= k.right;
      return {
        ok:
          a.right <= t.left &&
          t.right <= z.left &&
          clearOfHot &&
          t.bottom <= innerHeight &&
          z.bottom <= innerHeight &&
          a.top >= 0,
        a: [a.left, a.right],
        t: [t.left, t.right, t.bottom],
        z: [z.left, z.right],
        k: k.top,
      };
    });
    if (!r.ok) throw new Error(JSON.stringify(r));
    return true;
  });
  if (errs.length) {
    console.log("page errors:", errs.slice(0, 3));
    failed++;
  }
  await p.close();
}
for (const [w, h] of SIZES) await run(w, h);
await b.close();
console.log(`\n${results.filter((r) => r.ok).length} of ${results.length} passed`);
process.exit(failed ? 1 : 0);
