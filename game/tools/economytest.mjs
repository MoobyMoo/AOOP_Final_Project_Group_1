/* eslint-disable max-lines -- standalone Playwright economy end-to-end test */
// The Progression v0.2 economy, end to end with real mouse and keys (LORE.md "bananas are power"). Setup (a save with
// a finished look, Associate net worth, the Fence's window and Sal's desk built, a few bananas, coconuts and a sealed
// lockbox in the stash) goes through ?dev; every step under test is real input on the built game:
//   build      B, click the Banana Ripening Room card, aim the ghost with the mouse, click: it's built and paid once
//   wager      walk up to Sal's desk, E, click "🍌 50" on "Extract with 300+": placed; the stake leaves on launch
//   raid       E at the pod, pick Exile Beach, Launch; extract at the hatch with a 300+ haul (setup puts it in pack)
//   slip       the payout slip shows Sal's verdict (won), the ripening room's run, and Double or Nothing
//   double     forced roll that wins: click Coin, Heads, Half, "Sell and roll": the slip steps aside, the camera eases
//              to the Fence's counter, his coin flips heads, money balances, back to the slip with "Rolled the dice"
//   promotion  closing the slip plays the Performance Review (Manager) and the title chip updates
//   collect    E at the ripening room: the tray holds a Premium Bunch; "Collect the tray" moves it into the stash
//   lockbox    E at the Fence: the lockbox row prints its odds; Open pays the fee, shakes the box, grants the prize
//   wheel      two more raids: red/black on the Fence's wheel (forced win + loss); ball lands on the rolled colour
//   reduced    reduced motion on, a forced coin that lands on its edge: no easing or spin, the result pose at once
// node tools/economytest.mjs [--shots DIR] [--headed]   BASE=http://127.0.0.1:5358 (never 5318/5340). Exit 1 on fail.
import { FULL_VAULT, openOnSave, vaultReady } from "./vaultfixture.mjs";
import { preparedBotLoadout } from "./bot-deploycheck.mjs";
import { chromium } from "playwright-core";
import { talkClick, toCounter } from "./test-helpers.mjs";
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
const econ = () =>
  G(() =>
    JSON.parse(
      JSON.stringify({
        money: window.__G.save.money,
        life: window.__G.save.econ.lifetime,
        reviewed: window.__G.save.econ.reviewed,
        wager: window.__G.save.econ.wager,
        lastWager: window.__G.save.econ.lastWager,
        lastGamble: window.__G.save.econ.lastGamble,
        lines: window.__G.save.econ.lines,
        reserved: window.__G.save.reserved,
        locker: window.__G.save.locker,
        delivery: window.__G.save.delivery ?? [],
        raids: window.__G.save.raids,
        ledger: window.__G.save.econ.ledger.slice(-12),
      }),
    ),
  );
const count = (list, type) =>
  list.reduce(
    (sum, inst) =>
      sum + (inst.split(/[@#~]/)[0] === type ? Number(inst.split("@")[0].match(/~([0-9]+)$/)?.[1] ?? 1) : 0),
    0,
  );
/** stand in front of a station and press E (the vault opens the nearest station within reach) */
const useAt = async (x, z) => {
  // whatever is still open goes first: E never closes a conversation (research/ux/KEYBOARD_CONTRACT.md), Esc does, a
  // step at a time; then wait for the last one to go (a loaded machine is slow to)
  for (let k = 0; k < 4 && (await G(() => !!document.querySelector(".panel, .ov3"))); k++) {
    await p.keyboard.press("Escape");
    await p.waitForTimeout(300);
  }
  await until(() => !document.querySelector(".panel, .ov3"), null, 5000);
  await G(([a, c]) => window.__g.home.pos.set(a, 0, c), [x, z]);
  await p.waitForTimeout(250);
  await p.keyboard.press("e");
  await p.waitForTimeout(400);
};
// UI v6: Esc with nothing open opens the pause menu, so only press it when a panel is up; one Esc per step back, so a
// card still talking takes two (the first jumps to the end of its lines: research/ux/KEYBOARD_CONTRACT.md)
const closePanel = async () => {
  // the panel that is up now, until it goes: what opens after it (a Performance Review) is the next step's
  const was = await p.$(".panel, .ov3");
  for (let k = 0; k < 3 && was && (await was.evaluate((el) => el.isConnected)); k++) {
    await p.keyboard.press("Escape");
    await p.waitForTimeout(300);
  }
  await was?.dispose();
};

// ---- setup: Associate (net worth 1,990, reviewed), the Fence's window and Sal's desk, raw bananas and a lockbox
await p.goto(`${BASE}/game.html?dev&fresh`);
await p.waitForFunction(() => window.__G?.save, null, { timeout: 120000 });
await G(() => {
  const s = window.__G.save,
    u = () => crypto.randomUUID();
  s.lookDone = true;
  s.money = 400;
  s.econ.lifetime = 1990;
  s.econ.reviewed = 1;
  // the ripening room's blueprint comes from the Grove Keeper's "Slow Fruit" job (G1.5 row 51)
  s.quests.unlocks.push("fac:ripen");
  // the Fence's window and Sal's desk (an old layout: they become arrivals already seen) and a Market Board (a build:
  // the HUD's movers come with it, research/look/vault/PROGRESSION.md)
  s.base.items = [
    { uid: 1, def: "fence", x: -13, z: -12, r: 0 },
    { uid: 2, def: "sal", x: 10, z: -12, r: 0 },
    { uid: 3, def: "market", x: -6, z: 6, r: 0 },
  ];
  s.base.next = 4;
  s.reserved.push(
    ...Array.from({ length: 6 }, () => `banana@${u()}`),
    `coconut@${u()}`,
    `coconut@${u()}`,
    `lockbox_rare@${u()}`,
  );
  // the ripening room's materials
  s.reserved.push(...["plank", "plank", "plank", "vine_rope", "vine_rope"].map((id) => `${id}@${u()}`));
  localStorage.setItem("bv_g1", JSON.stringify(s));
});
await p.goto(`${BASE}/game.html?dev`);
await p.waitForFunction(() => window.__G?.scene === "bunker" && window.__g?.home && window.__econ, null, {
  timeout: 120000,
});
await p.waitForTimeout(1500);
{
  const chip = await p.locator(".home-title").innerText(),
    rows = await p.locator(".mkt3 .mrow").count();
  log(
    /Associate/.test(chip) && rows === 6,
    "the vault HUD shows the title and today's six market movers",
    chip.replace(/\s+/g, " "),
  );
}
await shot("01-vault-hud");

// ---- build the ripening room with the mouse
await p.keyboard.press("b");
await p.waitForSelector(".bld3-cat");
await p.waitForTimeout(400);
await p.locator(".bmore > summary").click();
await p.waitForFunction(() => document.querySelector(".bmore")?.open);
{
  const lockedScrap = await p.locator('.bcard[data-b="scrappress"] .bs').innerText(),
    lockedCoupon = await p.locator('.bcard[data-b="coupon"] .bs').innerText();
  log(
    /Manager|Coin-Op|generator/i.test(lockedScrap) && /Senior Manager|generator/i.test(lockedCoupon),
    "higher factory lines are locked on the blueprint desk",
    `${lockedScrap} | ${lockedCoupon}`,
  );
}
await p.click('.bcard[data-b="ripen"]');
{
  const s = await G(([x, z]) => window.__g.home.build.cellToScreen(x, z), [3 + 1, -5 + 1]);
  await p.mouse.move(s.x - 30, s.y - 20);
  await p.mouse.move(s.x, s.y, { steps: 6 });
  await p.waitForTimeout(150);
}
await shot("02-build-ripen-ghost");
{
  const m0 = (await econ()).money;
  const mats = () =>
    G(() =>
      window.__G.save.reserved.reduce(
        (total, inst) =>
          total + (/^(plank|vine_rope)(?:[~@#]|$)/.test(inst) ? Number(inst.match(/~(\d+)/)?.[1] ?? 1) : 0),
        0,
      ),
    );
  const k0 = await mats();
  await p.mouse.down();
  await p.mouse.up();
  await p.waitForTimeout(300);
  const it = await G(() => window.__G.save.base.items.find((i) => i.def === "ripen")),
    m1 = (await econ()).money;
  const paid = m1 === m0 - 150 && (await mats()) === k0 - 5;
  log(!!it && paid, "built the Banana Ripening Room for 150, 3 planks and 2 vine rope", JSON.stringify(it));
}
await p.keyboard.press("Escape");
await p.waitForTimeout(400);
await shot("03-ripen-built");
const ripen = await G(() => {
  const it = window.__G.save.base.items.find((i) => i.def === "ripen");
  return window.__g.home.stations().find((s) => s.uid === it.uid);
});

// ---- Sal's wager
await useAt(11, -9.6);
log(
  await until(() => !!document.querySelector('.panel [data-econ="wager:haul300:50"]'), null, 3000),
  "E at Sal's desk shows his book",
);
await shot("04-sal-book");
await talkClick(p, '[data-econ="wager:haul300:50"]'); // Sal's book is on his counter, after his lines
await p.waitForTimeout(400);
{
  const e = await econ();
  log(
    e.wager?.id === "haul300" && e.wager.stake === 50 && e.wager.state === "placed" && e.money === 250,
    "a 50-banana bet on a 300 haul is placed; nothing paid yet",
    JSON.stringify(e.wager),
  );
}
await shot("05-wager-placed");
await closePanel();

// ---- raid: the pod to Exile Beach, a 300+ haul, extract at the hatch
const deployBeach = async () => {
  await useAt(0, -8.6);
  await p.waitForSelector(".panel.dest .dcard");
  await p.click('.dcard[data-a="dest:beach"]');
  await p.waitForSelector(".panel.dest.confirm");
  await p.click('button[data-a="launch:beach"]');
  return until(() => window.__G.scene === "raid", null, 20000);
};
log(await deployBeach(), "launched to Exile Beach");
{
  const e = await econ();
  log(
    e.money === 200 && e.wager?.state === "riding" && e.ledger.some((l) => l.k === "wagerStake" && l.n === -50),
    "the stake left the wallet on launch, through the ledger",
    `money ${e.money}`,
  );
}
const extract = async (n) => {
  await p.waitForTimeout(1200);
  await G((k) => {
    for (let i = 0; i < k; i++) window.__G.pack.push(`golden_banana@${crypto.randomUUID()}`);
  }, n); // setup: the haul
  const ex = await G(() => window.__g.exits().find((e) => e.id === "hatch"));
  await G(([x, z]) => window.__g.tp(x + 10, z - 4), [ex.x, ex.z]);
  await p.waitForTimeout(400);
  await G(([x, z]) => window.__g.tp(x, z), [ex.x, ex.z]);
  return until(() => window.__G.scene === "bunker" && !!document.querySelector(".panel.result .slip"), null, 20000);
};
/** roll Double or Nothing on the open slip with a forced draw, and check the counter shows exactly the rolled result:
 *  the camera eases to the Fence's counter, the coin or the wheel plays, the caption gives the outcome, the camera
 *  comes back to the slip with its stamp. frames = [name, seconds after the roll starts] captured mid-animation. */
async function rollAt(name, { game, pick, stake, u, frames = [], reducedMotion = false }) {
  await G((x) => window.__econ.force(x), u);
  await p.click(`[data-econ="don:game:${game}"]`);
  await p.click(`[data-econ="don:pick:${pick}"]`);
  await p.click(`[data-econ="don:stake:${stake}"]`);
  const before = await econ();
  await p.click('[data-econ="don:roll"]');
  const t0 = Date.now();
  if (!reducedMotion) {
    log(
      await until(
        () => window.__econ.roll()?.phase === "in" && document.querySelector("#ui > .panel.result.rolling"),
        null,
        2000,
      ),
      `${name}: the slip steps aside and the camera heads for the Fence's counter`,
    );
    log(
      await until(() => window.__econ.roll()?.phase === "roll", null, 3000),
      `${name}: the camera reached the counter`,
      `cam ${(await G(() => window.__econ.roll()?.camW))?.toFixed(2)}`,
    );
    const tr = Date.now();
    for (const [f, at] of frames) {
      const wait = at * 1000 - (Date.now() - tr);
      if (wait > 0) await p.waitForTimeout(wait);
      if (SHOTS) await p.screenshot({ path: `${SHOTS}/${f}.png` });
    }
  }
  log(
    await until(() => window.__econ.roll()?.phase === "result", null, reducedMotion ? 1500 : 9000),
    `${name}: the ${game} comes to rest`,
    `${Date.now() - t0} ms`,
  );
  const st = await G(() => window.__econ.roll()),
    after = await econ(),
    g = after.lastGamble;
  const shows = game === "coin" ? st.face : st.colour;
  log(
    g && shows === g.landed,
    `${name}: the counter shows exactly the rolled result`,
    `rolled ${g?.landed}, the ${game === "coin" ? "coin shows" : "ball sits on"} ${shows}`,
  );
  log(
    g &&
      g.game === game &&
      g.pick === pick &&
      after.money === before.money + g.sold - g.stake + g.payout &&
      g.payout === (g.won ? 2 * g.stake : 0),
    `${name}: the ledger is untouched (sold + stake + payout balance)`,
    JSON.stringify(g),
  );
  await shot(`${name}-result`, 150);
  // the result leaves by itself after 1.5-2.2 s; on a slow machine it may be gone, and E would close the slip instead
  if (await G(() => !!document.querySelector(".ov3"))) {
    await p.keyboard.press("e");
    // one press does one thing: give the game a few frames, in which it must not read the same E as "close the slip"
    // (reduced motion removes the result at once, so without the wait the slip check below ran before that frame)
    await G(
      () =>
        new Promise((done) => {
          let frames = 0;
          const tick = () => (++frames >= 6 ? done() : requestAnimationFrame(tick));
          requestAnimationFrame(tick);
        }),
    );
  }
  log(
    await until(
      () =>
        !document.querySelector(".ov3") &&
        !document.querySelector(".panel.result.rolling") &&
        window.__econ.roll()?.phase === "idle" &&
        window.__econ.roll()?.camW === 0,
      null,
      4000,
    ),
    `${name}: back to the slip`,
  );
  log(
    (await p.locator(".slip .stamp.dice").count()) === 1 && (await p.locator(".don3 .droll").count()) === 0,
    `${name}: the slip is stamped "Rolled the dice"; no second roll`,
  );
  await shot(`${name}-slip`, 300);
  return g;
}
log(await extract(4), "extracted at the hatch with four golden bananas");
await p.waitForTimeout(900);
{
  const e = await econ(),
    slip = await p.locator(".slip").innerText();
  log(
    e.lastWager?.won === true && e.lastWager.paid === 100 && /Sal's bet.*won 🍌 100/s.test(slip),
    "Sal paid the bet once (2x) and the slip says so",
    JSON.stringify(e.lastWager),
  );
  log(
    /Banana Ripening Room\s+1 made/.test(slip) &&
      (e.lines.ripen?.tray.length ?? 0) === 1 &&
      count(e.reserved, "banana") === 4,
    "the ripening room ran once: 2 bananas in, 1 Premium Bunch on its tray",
  );
  log(
    (await p.locator(".don3 .droll").count()) === 1 && /49% to win/.test(slip),
    "Double or Nothing is on the slip with its odds",
  );
}
await shot("06-slip");

// ---- Double or Nothing at the counter: the coin, a forced win (< 0.49: the side you called)
{
  const g = await rollAt("07-coin-win", {
    game: "coin",
    pick: "heads",
    stake: 0.5,
    u: 0.2,
    frames: [
      ["07a-coin-toss", 0.5],
      ["07b-coin-high", 1.1],
      ["07c-coin-falling", 1.9],
      ["07d-coin-landed", 2.5],
    ],
  });
  log(g?.won && g.landed === "heads", "coin win: heads, as called");
}

// ---- the promotion: closing the slip plays the Performance Review
await closePanel();
log(
  await until(() => /Manager/.test(document.querySelector(".panel.review .ptitle")?.textContent ?? ""), null, 3000),
  "a Performance Review plays: promoted to Manager",
);
await shot("10-performance-review", 900);
{
  const e = await econ();
  log(e.life >= 2000 && e.reviewed === 2, "net worth passed 2,000 and the review is recorded", `net worth ${e.life}`);
}
await p.click('[data-econ="review:close"]');
await p.waitForTimeout(400);
log(/Manager/.test(await p.locator(".home-title").innerText()), "the title chip says Manager");

// ---- collect the ripening room's tray
await useAt(ripen.x, -3.0);
log(
  await until(() => /Banana Ripening Room/.test(document.querySelector(".panel.line")?.textContent ?? ""), null, 3000),
  "E at the ripening room opens its card and tray",
);
await shot("11-line-panel");
{
  const before = await econ();
  await p.click('[data-econ^="line:collect:"]');
  await p.waitForTimeout(500);
  const after = await econ();
  log(
    count([...after.reserved, ...after.delivery], "premium_bunch") ===
      count([...before.reserved, ...before.delivery], "premium_bunch") + 1 && after.lines.ripen.tray.length === 0,
    "collected: the Premium Bunch is in the stash, the tray is empty",
  );
}
await shot("12-collected");
await closePanel();

await G(() => {
  window.__G.save.econ.lines.ripen.tray = [`premium_bunch~3@${crypto.randomUUID()}`];
});
await useAt(ripen.x, -3.0);
log((await p.locator(".ltray .num").innerText()) === "×3", "tray badge counts all three stacked units");
{
  const before = await econ();
  await p.click('[data-econ^="line:collect:"]');
  log(
    (await p.locator(".floater").filter({ hasText: "Collected 3 items" }).count()) === 1,
    "collection message counts units, not occupied tray slots",
  );
  const after = await econ();
  log(
    count([...after.reserved, ...after.delivery], "premium_bunch") ===
      count([...before.reserved, ...before.delivery], "premium_bunch") + 3 && after.lines.ripen.tray.length === 0,
    "stacked tray collection transfers all three units",
  );
}
await closePanel();

// ---- open the lockbox at the Fence
await useAt(-11.5, -9.6);
log(
  await until(() => !!document.querySelector('.panel [data-econ^="box:"]'), null, 3000),
  "the Fence's window lists the sealed lockbox with its printed odds",
);
log(
  /Premium.*%.*Executive.*%/s.test(await (await toCounter(p), p.locator(".panel .lb3 .odds3").innerText())),
  "the odds table is printed on the row",
);
await shot("13-fence-lockbox");
{
  const before = await econ();
  await G(() => window.__econ.force(0.5, 0.5));
  await p.click('[data-econ^="box:"]');
  log(
    await until(() => !!document.querySelector(".ov3.box3 .lbx.shake"), null, 2000),
    "the box shakes before it opens",
  );
  await shot("14-lockbox-shake", 300);
  log(await until(() => !document.querySelector(".ov3.box3 .prize")?.hidden, null, 4000), "the prize is revealed");
  await shot("15-lockbox-reveal", 500);
  const after = await econ(),
    entry = after.ledger.findLast((l) => l.k === "lockbox");
  const prize = entry?.out?.[0];
  log(
    after.money === before.money - 80 &&
      count(after.reserved, "lockbox_rare") === 0 &&
      !!prize &&
      [...after.reserved, ...after.locker, ...after.delivery].includes(prize),
    "fee 80 paid once; the box is gone; the prize is owned (stash, locker or delivery)",
    prize,
  );
  await p.keyboard.press("e");
  await until(() => !document.querySelector(".ov3"), null, 3000);
}
await closePanel();

// ---- the wheel: a forced win (u 0.3 = pocket 11, red) and a forced loss (black called, red comes up)
const raidAndSlip = async (n, what) => {
  log(await deployBeach(), `launched (${what})`);
  log(await extract(n), `extracted with ${n} golden banana${n > 1 ? "s" : ""}`);
  await p.waitForTimeout(900);
};
await raidAndSlip(2, "wheel win");
{
  const slip = await p.locator(".slip").innerText();
  log(/Banana Ripening Room\s+1 made/.test(slip), "the ripening room ran for this raid too");
}
{
  const g = await rollAt("16-wheel-win", {
    game: "wheel",
    pick: "red",
    stake: 1,
    u: 0.3,
    frames: [
      ["16a-wheel-spin", 0.6],
      ["16b-wheel-chase", 1.8],
      ["16c-ball-drop", 2.85],
      ["16d-ball-settled", 3.6],
    ],
  });
  log(g?.won && g.landed === "red", "wheel win: red, as called");
}
await closePanel();
await raidAndSlip(1, "wheel loss");
{
  const g = await rollAt("17-wheel-loss", {
    game: "wheel",
    pick: "black",
    stake: 1,
    u: 0.3,
    frames: [["17a-wheel-spin", 1.2]],
  });
  log(g && !g.won && g.landed === "red", "wheel loss: black called, red came up");
}
await closePanel();

// ---- reduced motion: no camera ease, no spin, the result pose at once; a coin on its edge (u >= 0.98: the house wins)
await p.emulateMedia({ reducedMotion: "reduce" });
await raidAndSlip(1, "reduced motion");
{
  const g = await rollAt("18-coin-edge-reduced", {
    game: "coin",
    pick: "tails",
    stake: 1,
    u: 0.99,
    reducedMotion: true,
  });
  log(g && !g.won && g.landed === "edge", "coin loss: it landed on its edge");
}

// A migrated ammo pouch is now stash stock. Sell All must still sell only the loot.
{
  const { p: fence, errs: fenceErrors } = await openOnSave(b, BASE, {
    ...FULL_VAULT,
    reserved: ["brass_compass", "honey_pot"],
    ammo: { ammo45: 16 },
  });
  await vaultReady(fence);
  const state = () =>
    fence.evaluate(() => {
      const { reserved, ammo, money } = window.__G.save;
      return { reserved, ammo: ammo.ammo45, money };
    });
  const before = await state();
  await fence.evaluate(() => window.__g.home.open("sell"));
  await talkClick(fence, '#ui > .panel [data-a="sellAll"]');
  const after = await state();
  const rounds = (save) => count(save.reserved, "ammo45") + save.ammo;
  log(
    rounds(before) === 16 && rounds(after) === 16,
    "Sell All keeps stashed .45 rounds",
    `${rounds(before)} → ${rounds(after)}`,
  );
  log(
    count(after.reserved, "brass_compass") === 0 &&
      count(after.reserved, "honey_pot") === 0 &&
      after.money > before.money,
    "Sell All still sells the spare loot",
  );
  errs.push(...fenceErrors);
  await fence.close();
}

{
  const { rounds, packedBefore, packedAfter, opened, errors } = await preparedBotLoadout(b, BASE);
  log(rounds === 168, "the prepared bot deploys with its shopped .45 reserve", `${rounds}/168 rounds`);
  log(
    opened && packedBefore === 200 && packedAfter === packedBefore,
    "a prepared bot keeps its ammo when a full pack makes it choose",
    `${packedBefore} → ${packedAfter} rounds`,
  );
  errs.push(...errors);
}

if (errs.length) {
  console.log("page errors:", errs.slice(0, 5));
  failed++;
}
await b.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
