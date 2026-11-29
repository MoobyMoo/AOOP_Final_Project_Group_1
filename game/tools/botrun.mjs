/* eslint-disable max-lines -- standalone campaign bot runner and policy self-test CLI */
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { systemsPortAllowed } from "./systems-port.mjs";
import { buildEntry, captureBuild } from "./botbuild.mjs";
import { campaignBatch, campaignClock, frameDeadlineError, openCampaign } from "./botclock.mjs";
import { installCampaignMonitor } from "./botmonitor.mjs";
import {
  campaignFile,
  hitFrameDeadline,
  hitRaidCeiling,
  incompleteCampaign,
  matrix,
  preparedRate,
  preparedSeeds,
} from "./botmatrix.mjs";
import { runInNewContext } from "node:vm";
import { CALIBERS } from "../src/game/combat/calibers.ts";
import { BOSS } from "../src/game/ai/bossdata.ts";

const outputDir = process.env.BOT_OUT ?? "/tmp/bv-systems-bot";
const buildDir = process.env.BOT_DIST ?? "/tmp/bv-systems-dist";
const campaignWallMs = Number(process.env.BOT_WALL_MS ?? 1_800_000);
assert.ok(Number.isSafeInteger(campaignWallMs) && campaignWallMs > 0, "positive campaign wall-clock allowance");

/** the foreman at his phase-2 mark: the self-test fixtures that open phase 2 */
const PHASE2_HP = BOSS.hp * BOSS.phaseAt[0];

async function importSource(input) {
  const { rolldown } = await import("rolldown");
  const bundle = await rolldown({ input });
  try {
    const { output } = await bundle.generate({ format: "esm" });
    return import(`data:text/javascript;base64,${Buffer.from(output[0].code).toString("base64")}`);
  } finally {
    await bundle.close();
  }
}

function settlementLedger(record) {
  const identities = (inst) => {
    const [body, id] = inst.split("@"),
      type = body.split(/[#~]/)[0];
    assert.ok(id, "owned ledger instance");
    const fallback = CALIBERS[type]?.stack ?? 1;
    const count = Number(/~([1-9][0-9]*)$/.exec(body)?.[1] ?? fallback);
    const units = id.startsWith("units__")
      ? id.slice(7).split("__")
      : Array.from({ length: count }, (_, index) => `${id}-u${index}`);
    assert.equal(units.length, count, "unit count matches provenance");
    return units.map((unit) => `${type}:${unit}`);
  };
  const before = record.before.flatMap(identities),
    after = record.after.flatMap(identities);
  const consumed = record.consumed.flatMap(identities),
    abandoned = record.abandoned.flatMap(identities);
  const accounted = [...after, ...consumed, ...abandoned];
  const missing = before.filter((id) => !accounted.includes(id));
  const unexpected = accounted.filter((id) => !before.includes(id));
  const duplicates = accounted.filter((id, index) => accounted.indexOf(id) !== index);
  assert.ok([...before, ...accounted].every(Boolean), `identified items ${record.id}`);
  assert.equal(new Set(before).size, before.length, `unique origin items ${record.id}`);
  // rounds are per caliber since the arsenal ({ ammo45, ammo_rifle, ... }); an old record holds plain numbers
  const r = record.rounds,
    cals = typeof r.before === "number" ? [null] : Object.keys(r.before),
    at = (v, c) => (c === null ? v : (v[c] ?? 0));
  for (const c of cals)
    assert.equal(
      at(r.before, c),
      at(r.after, c) + at(r.spent, c) + at(r.abandoned, c),
      `ammunition ledger ${record.id}${c ? " " + c : ""}`,
    );
  assert.deepEqual(
    { missing, unexpected, duplicates },
    { missing: [], unexpected: [], duplicates: [] },
    `item-id ledger ${record.id}`,
  );
  return {
    raidId: record.id,
    reason: record.reason,
    before,
    after,
    consumed,
    abandoned,
    missing,
    unexpected,
    duplicates,
    rounds: record.rounds,
  };
}

async function selfTest() {
  assert.deepEqual(await campaignBatch(async () => ({ samples: [] })), { samples: [] });
  const stalled = { failure: "Error: Game failure: stall", current: { t: 900.1 }, monitor: { softlocks: [{}] } };
  assert.ok(hitRaidCeiling(stalled));
  assert.ok(!hitRaidCeiling({ ...stalled, failure: "Error: browser disconnected" }));
  assert.ok(!hitRaidCeiling({ ...stalled, current: { t: 899 } }));
  const frozen = { failure: `Error: ${frameDeadlineError}`, current: { scene: "raid" } };
  assert.ok(incompleteCampaign(frozen));
  assert.ok(!incompleteCampaign({ ...frozen, current: null }));
  const clear = { bossState: { down: true, escortsDown: 2 } };
  const partial = { bossState: { down: true, escortsDown: 1 } };
  const sameCampaign = (engagements) => preparedRate(preparedSeeds.map((seed) => ({ seed, attempts: 6, engagements })));
  assert.equal(sameCampaign([clear, clear, clear, partial]).rate, 0.5, "missed engagements count as losses");
  assert.equal(sameCampaign([clear, clear, clear, clear, partial, partial]).rate, 2 / 3);
  assert.equal(sameCampaign(Array(5).fill(clear)).rate, 5 / 6);
  const pooled = preparedRate(
    preparedSeeds.map((seed, index) => ({
      seed,
      attempts: 6,
      engagements: Array(index < 4 ? 2 : index === 4 ? 6 : index === 5 ? 4 : 5).fill(clear),
    })),
  );
  assert.equal(pooled.attempts, 96);
  assert.equal(pooled.clears, 68);
  assert.ok(
    pooled.withoutOne[0] < 0.7 && pooled.withoutOne[1] > 0.7,
    "a passing pool can still be sensitive to which seed was sampled",
  );
  {
    const enemy = { id: 1, hp: 150, down: false, p: { distanceTo: () => 10 } };
    const game = {
      scene: "raid",
      save: { raids: 0, upgrades: {} },
      pp: { x: 0, z: 0 },
      extract: { t: 0 },
      enemies: [enemy],
      log: { shots: 0, crates: 0 },
      factionLog: { damage: {} },
      hp: 100,
      raidT: 0,
    };
    let sample;
    const brain = { phase: 2, attack: "swipe2" };
    const window = { __g: { G: game, home: { panelOpen: () => false }, bossBrain: () => [enemy, { brain }] } };
    runInNewContext(`(${installCampaignMonitor.toString()})()`, {
      window,
      setInterval: (callback) => {
        sample = callback;
      },
    });
    sample();
    game.hp = 80;
    game.factionLog.damage["foreman swipe"] = 20;
    brain.phase = 3;
    brain.attack = "swipe";
    game.hp = 65;
    game.factionLog.damage["foreman swipe"] = 35;
    assert.deepEqual(
      JSON.parse(JSON.stringify(window.__botMonitor.hits)).map(({ damage, phase, move, hp }) => [
        damage,
        phase,
        move,
        hp,
      ]),
      [
        [20, 2, "swipe2", 80],
        [15, 3, "swipe", 65],
      ],
      "record actual damage and phase at the hit",
    );
    assert.deepEqual(structuredClone(game.factionLog.damage), { "foreman swipe": 35 });
    game.raidT = 12;
    enemy.hp = 120;
    game.log.shots++;
    sample();
    game.raidT = 21;
    sample();
    assert.equal(window.__botMonitor.softlocks.length, 0, "confirmed combat damage is progress without moving");
    game.raidT = 33;
    game.log.shots++;
    sample();
    assert.equal(window.__botMonitor.softlocks.length, 1, "shots without damage cannot conceal a stationary softlock");
    game.save.raids++;
    game.raidT = 0;
    sample();
    game.raidT = 901;
    enemy.hp = 100;
    sample();
    assert.equal(window.__botMonitor.softlocks.length, 2, "combat cannot extend the 900-second hard ceiling");
    console.log("PASS combat progress monitor keeps stationary-idle and hard-raid deadlines");
  }
  const record = {
    id: "test",
    reason: "hatch",
    before: ["banana@one", "bandage@two"],
    after: ["banana@one"],
    consumed: ["bandage@two"],
    abandoned: [],
    rounds: { before: 12, after: 7, spent: 5, abandoned: 0 },
  };
  assert.deepEqual(settlementLedger(record).missing, []);
  assert.throws(() => settlementLedger({ ...record, after: [] }));
  assert.throws(() => settlementLedger({ ...record, after: ["banana@one", "banana@one"] }));
  assert.throws(() => settlementLedger({ ...record, rounds: { ...record.rounds, spent: 4 } }));
  console.log("PASS reject missing, duplicated and unbalanced settlement ledgers");
  assert.equal(buildEntry('<script type="module" src="/assets/game-current.js"></script>'), "game-current.js");
  assert.throws(() => buildEntry('<script src="/assets/game-stale.js"></script>'));
  assert.throws(() => buildEntry('<script type="module" src="/assets/../game.js"></script>'));
  console.log("PASS identify the entry from HTML rather than stale asset files");
  const { createBot } = await importSource("src/game/core/bot.ts");
  const { recoveryPosition, route } = await importSource("src/game/core/bot-nav.ts");
  const { createBotState } = await importSource("src/game/core/bot-state.ts");
  const { preparedResupply, botResupply } = await importSource("src/game/core/bot-policy.ts");
  const { aimRang } = await importSource("src/game/combat/weapons.ts");
  const observation = () => ({
    t: 0,
    scene: "raid",
    raidT: 0,
    raids: 0,
    money: 0,
    player: {
      x: 0,
      z: 0,
      hearts: 3,
      maxHearts: 3,
      hp: 100,
      maxHp: 100,
      ammo: 8,
      mag: 8,
      packFree: 8,
      packValue: 0,
      rolling: false,
      reloading: false,
    },
    crates: [{ id: 1, x: 1.5, z: 0, tier: "wood", opened: false }],
    enemies: [],
    pickups: [],
    exits: [{ id: "hatch", x: -10, z: 0, armed: true }],
    stations: [],
    walkable: (x, z) => Math.hypot(x - 1.5, z) > 1,
    path: () => [{ x: 0, z: 0 }],
    los: () => true,
    upgrades: { mag: 0, pack: 0, heart: 0 },
    combatEvents: [],
  });
  // the boss self-tests (G1.5 boss pass): a prepared bot on open ground, the foreman `ahead` u along +x
  const preparedView = () => {
    const view = observation();
    view.bossRoute = "prepared";
    view.player.ammo = 120;
    view.player.healing = 80;
    view.walkable = () => true;
    view.path = (fromX, fromZ, toX, toZ) => [{ x: toX, z: toZ }];
    return view;
  };
  const foreman = (view, ahead, fields) => ({
    id: 9,
    x: view.player.x + ahead,
    z: view.player.z,
    kind: "brute",
    boss: true,
    ...fields,
  });
  /** one of his Hired Guns, 12 u to the bot's side */
  const contractedGun = (state) => ({
    id: 10,
    x: 0,
    z: 12,
    hp: 75,
    kind: "bandit",
    state,
    armed: true,
    elite: true,
    hiredGun: true,
  });
  /** the bot moves at some point in `ticks` steps of 0.3 s */
  const movesWithin = (bot, view, ticks) => {
    let moved = false;
    for (let i = 0; i < ticks; i++) {
      view.t = i * 0.3;
      if (Math.hypot(...bot.tick(view, 0.3).move) > 0.1) moved = true;
    }
    return moved;
  };
  const tests = [
    [
      "prepared routes finish surviving escorts without extending the return deadline",
      () => {
        for (const state of ["escort-alive", "all-cleared", "deadline"]) {
          const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
          const view = observation();
          view.demo = true;
          view.bossRoute = "prepared";
          view.player.ammo = 100;
          view.player.healing = 80;
          view.walkable = () => true;
          view.path = (fromX, fromZ, toX, toZ) => [{ x: toX, z: toZ }];
          view.enemies = [
            { id: 99, x: 6, z: 0, hp: BOSS.hp, kind: "brute", state: "chase", boss: true },
            { id: 100, x: 30, z: 0, hp: 75, kind: "bandit", state: "patrol", escort: true },
          ];
          bot.tick(view, 0.3);
          assert.ok(bot.events.some((event) => event.type === "boss-engaged"));
          view.enemies[0].hp = 0;
          view.enemies[1].hp = state === "all-cleared" ? 0 : 75;
          view.player.healing = 0;
          view.raidT = state === "deadline" ? 240 : 190;
          const input = bot.tick(view, 0.3);
          assert.equal(input.move[0] > 0, state === "escort-alive", state);
        }
      },
    ],
    [
      "ordinary routes buy one heal without supplying the unprepared stress profile",
      () => {
        const stock = { rounds: 32, healing: 0, money: 100, freeSlots: 2 };
        const prices = { ammo8: 24, smoothie: 36 };
        assert.deepEqual(botResupply(stock, prices, null), ["buySmoothie"]);
        assert.deepEqual(botResupply(stock, prices, "unprepared"), []);
        assert.deepEqual(botResupply(stock, prices, "prepared"), preparedResupply(stock, prices));
        assert.deepEqual(botResupply({ ...stock, healing: 40 }, prices, null), []);
        assert.deepEqual(botResupply({ ...stock, money: 35 }, prices, null), []);
        assert.deepEqual(botResupply({ ...stock, freeSlots: 0 }, prices, null), []);
      },
    ],
    [
      "prepared route buys supplies with earned money at real shop prices",
      () => {
        const plan = preparedResupply(
          { rounds: 152, healing: 40, money: 30, freeSlots: 2 },
          { ammo8: 4, smoothie: 10 },
        );
        assert.deepEqual(plan, ["buySmoothie", "buyAmmo", "buyAmmo"]);
        const stocked = { rounds: 168, healing: 80, money: 100, freeSlots: 2 };
        assert.deepEqual(preparedResupply(stocked, { ammo8: 4, smoothie: 10 }), []);
      },
    ],
    [
      "prepared shopping respects the wallet and reserved-pack capacity",
      () => {
        const plan = preparedResupply({ rounds: 80, healing: 0, money: 13, freeSlots: 1 }, { ammo8: 4, smoothie: 10 });
        assert.deepEqual(plan, ["buySmoothie"]);
        const short = { rounds: 160, healing: 0, money: 8, freeSlots: 0 };
        assert.deepEqual(preparedResupply(short, { ammo8: 4, smoothie: 10 }), ["buyAmmo"]);
      },
    ],
    [
      "strafe while shooting an armed enemy instead of standing in its locked aim",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0, seed: 1 });
        const view = observation();
        view.walkable = () => true;
        view.los = () => true;
        view.enemies = [{ id: 1, x: 10, z: 0, hp: 48, kind: "bandit", state: "chase", armed: true, gunRange: 25 }];
        const input = bot.tick(view, 0.3);
        assert.equal(input.fire, true);
        assert.ok(Math.abs(input.move[1]) > 0.5);
      },
    ],
    [
      "keep moving during a heal under armed fire without canceling it with a roll",
      () => {
        for (const usingItem of [false, true]) {
          const bot = createBot({ greed: 0.5, reactionLag: 0, seed: 1 });
          const view = observation();
          view.walkable = () => true;
          view.player.hp = 35;
          view.player.smoothies = 3;
          view.player.usingItem = usingItem;
          view.enemies = [
            { id: 1, x: 10, z: 0, hp: 150, kind: "bandit", state: "gunwind", armed: true, gunRange: 25, windup: true },
          ];
          const input = bot.tick(view, 0.3);
          assert.ok(Math.abs(input.move[1]) > 0.5, `strafe while ${usingItem ? "using" : "starting"} a heal`);
          assert.equal(!!input.roll, false);
          assert.equal(!!input.fire, false);
          assert.equal(!!input.heal, !usingItem);
        }
      },
    ],
    [
      "ordinary routes do not provoke a passive elite squad",
      () => {
        const bot = createBot({ greed: 0.3, reactionLag: 0, seed: 1 });
        const view = observation();
        view.walkable = () => true;
        view.los = () => true;
        view.enemies = [
          { id: 1, x: 15, z: 0, hp: 150, kind: "bandit", state: "patrol", armed: true, elite: true, gunRange: 26.5 },
        ];
        view.crates = [{ id: 1, x: -12, z: 0, tier: "wood", opened: false }];
        const input = bot.tick(view, 0.3);
        assert.ok(!input.fire && input.move[0] < 0);
      },
    ],
    [
      "a supplied boss-route bot still avoids an unrelated passive elite squad",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = observation();
        view.walkable = () => true;
        view.los = () => true;
        view.bossRoute = "prepared";
        view.demo = true;
        view.player.ammo = 96;
        view.player.healing = 80;
        view.enemies = [
          { id: 1, x: 15, z: 0, hp: 150, kind: "bandit", state: "patrol", armed: true, elite: true, gunRange: 26.5 },
        ];
        view.crates = [{ id: 1, x: -12, z: 0, tier: "wood", opened: false }];
        const input = bot.tick(view, 0.3);
        assert.ok(!input.fire && input.move[0] < 0);
      },
    ],
    [
      "close on a nearby unarmed wild monkey, but strafe a loaded gun instead",
      () => {
        for (const armed of [false, true]) {
          const bot = createBot({ greed: 0.5, reactionLag: 0, seed: 1 });
          const view = observation();
          view.walkable = () => true;
          view.path = (_fromX, _fromZ, toX, toZ) => [{ x: toX, z: toZ }];
          view.enemies = [{ id: 1, x: 7.5, z: 0, hp: 48, kind: "wild", state: "kite", armed, gunRange: 25 }];
          const input = bot.tick(view, 0.3);
          assert.equal(!!input.fire, armed);
          assert.ok(armed ? Math.abs(input.move[1]) > 0.5 : input.move[0] > 0.5);
        }
      },
    ],
    [
      "prepared tactics do not turn distant ordinary monkeys into rifle targets",
      () => {
        for (const armed of [false, true]) {
          const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
          const view = observation();
          view.walkable = () => true;
          view.bossRoute = "prepared";
          view.enemies = [
            { id: 1, x: 12, z: 0, hp: 48, kind: "wild", state: "kite", armed, gunRange: armed ? 25 : undefined },
          ];
          view.crates = [{ id: 1, x: -12, z: 0, tier: "wood", opened: false }];
          assert.equal(!!bot.tick(view, 0.3).fire, armed);
        }
      },
    ],
    [
      "avoid a passive elite hearing a shot beyond its sight radius",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = observation();
        view.walkable = () => true;
        view.player.shotNoise = 20;
        view.enemies = [
          { id: 1, x: 22, z: 0, hp: 150, kind: "bandit", state: "patrol", armed: true, elite: true, gunRange: 26.5 },
        ];
        view.crates = [
          { id: 1, x: 6, z: 0, tier: "wood", opened: false },
          { id: 2, x: -12, z: 0, tier: "wood", opened: false },
        ];
        assert.ok(bot.tick(view, 0.3).move[0] < 0);
        view.enemies.push({ id: 2, x: -8.5, z: 0, hp: 48, kind: "wild", state: "kite" });
        assert.ok(!bot.tick(view, 0.3).fire, "do not alert the elite while shooting an unrelated monkey");
      },
    ],
    [
      "draw the other gun when the one in hand is dry (two gun slots)",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0, seed: 1 });
        const view = observation();
        view.player.mag = 0;
        view.player.ammo = 0;
        view.player.gun = { slot: 0, interval: 0.08, range: 26.5, drawing: false, other: { slot: 1, rounds: 20 } };
        assert.equal(bot.tick(view, 0.3).swap, 2);
        const full = observation();
        full.player.gun = { slot: 0, interval: 0.08, range: 26.5, drawing: false, other: { slot: 1, rounds: 20 } };
        assert.equal(bot.tick(full, 0.3).swap, undefined);
      },
    ],
    [
      "boss tours go around a visible resting boar and leave it alone",
      () => {
        for (const profile of ["prepared", "unprepared"]) {
          const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 3 });
          const v = preparedView();
          v.bossRoute = profile;
          v.boars = [{ x: 7, z: 0, notice: 9 }];
          v.crates = [
            { id: 1, x: 5, z: 0, tier: "wood", opened: false },
            { id: 2, x: -5, z: 0, tier: "wood", opened: false },
          ];
          const input = bot.tick(v, 1 / 60);
          assert.ok(input.move[0] < 0, profile);
          assert.equal(!!input.fire, false);
        }
      },
    ],
    [
      "plan a path against a single snapshot of the tour and enemy hazards",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 3 });
        const v = preparedView();
        v.demo = true;
        v.enemies = [foreman(v, 85, { state: "patrol", hp: BOSS.hp })];
        let reads = 0;
        const crate = {
          id: 3,
          x: 10,
          z: 0,
          tier: "wood",
          get opened() {
            reads++;
            return false;
          },
        };
        v.crates = [crate];
        let searches = 0;
        v.safePath = (x, z, tx, tz, allow) => {
          searches++;
          const before = reads;
          for (let n = 0; n < 100; n++) {
            assert.equal(allow(85, 0), false, "an incomplete tour keeps the boss yard off limits");
            assert.equal(allow(10, 0), true);
          }
          assert.equal(reads, before, "a cell test must not scan the container list");
          return [{ x: tx, z: tz }];
        };
        bot.tick(v, 1 / 60);
        assert.ok(searches > 0);
      },
    ],
    [
      "finish the last fraction of a repaired path into pickup range",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0, seed: 3 });
        const v = observation();
        v.crates = [];
        v.pickups = [{ id: 418, x: 1.04, z: 0, item: "banana" }];
        v.walkable = (x) => x <= 0.9;
        v.path = () => [{ x: 0, z: 0 }];
        assert.ok(bot.tick(v, 1 / 60).move[0] > 0, "approach the pickup until it can be collected");
      },
    ],
    [
      "repair a pinched corridor requiring an eighth-cell lateral step",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0, seed: 1 });
        const view = observation();
        view.player.x = 0.3;
        view.player.z = 0.275;
        view.walkable = (x, z) =>
          x >= 3 || (x >= 0 && x <= 1.3 && Math.abs(z - 0.275) < 0.01) || (x >= 1 && Math.abs(z - 0.15) < 0.01);
        view.path = (fromX, fromZ, toX, toZ) => (fromX >= 3 ? [{ x: toX, z: toZ }] : []);
        view.crates = [{ id: 1, x: 10, z: 0.5, tier: "wood", opened: false }];
        assert.ok(bot.tick(view, 0.3).move[0] > 0);
      },
    ],
    [
      "preserve the exact origin through a sub-grid clearance corridor",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0, seed: 1 });
        const view = observation();
        view.player.x = 0.3;
        view.player.z = 0.275;
        view.walkable = (x, z) => x >= 3 || (x >= 0 && Math.abs(z - 0.275) < 0.01);
        view.path = (fromX, fromZ, toX, toZ) => (fromX >= 3 ? [{ x: toX, z: toZ }] : []);
        view.crates = [{ id: 1, x: 10, z: 0.5, tier: "wood", opened: false }];
        assert.ok(bot.tick(view, 0.3).move[0] > 0);
      },
    ],
    [
      "bridge a physically open corridor out of a closed coarse navigation cell",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0, seed: 1 });
        const view = observation();
        view.player.x = 0.25;
        view.player.z = 0.25;
        view.walkable = (x, z) => x >= 3 || (x >= 0 && Math.abs(z - 0.25) < 0.12);
        view.path = (fromX, fromZ, toX, toZ) => (fromX >= 3 ? [{ x: toX, z: toZ }] : []);
        view.crates = [{ id: 1, x: 10, z: 0.5, tier: "wood", opened: false }];
        assert.ok(bot.tick(view, 0.3).move[0] > 0);
      },
    ],
    [
      "avoid a boss hearing a loud Kingpin outside its sight radius",
      () => {
        const bot = createBot({ greed: 0.3, reactionLag: 0, seed: 1 });
        const view = observation();
        view.walkable = () => true;
        view.path = (fromX, fromZ, toX, toZ) => [{ x: toX, z: toZ }];
        view.enemies = [{ id: 99, x: 32, z: 0, hp: BOSS.hp, kind: "brute", state: "patrol", boss: true }];
        view.crates = [
          { id: 1, x: 4, z: 0, tier: "wood", opened: false },
          { id: 2, x: -10, z: 0, tier: "wood", opened: false },
        ];
        assert.ok(bot.tick(view, 0.3).move[0] < 0);
        view.player.shotNoise = 5;
        assert.ok(
          createBot({ greed: 0.3, reactionLag: 0, seed: 1 }).tick(view, 0.3).move[0] > 0,
          "a suppressor uses the sight-limited buffer rather than the unsuppressed noise radius",
        );
      },
    ],
    [
      "repair a route through a radius-safe quarter-cell corridor",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0, seed: 1 });
        const view = observation();
        view.player.x = 0.25;
        view.walkable = (x) => Math.abs(x - 0.25) < 0.1;
        view.path = () => [
          { x: 0.5, z: 5 },
          { x: 0.5, z: 10 },
        ];
        view.crates = [{ id: 1, x: 0.25, z: 10, tier: "wood", opened: false }];
        assert.ok(bot.tick(view, 0.3).move[1] > 0);
      },
    ],
    [
      "retain loot-screen timing when an outcome arrives before the scene transition",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0, seed: 1 });
        const view = observation();
        view.lootTiming = { searchSeconds: 12, itemsTaken: 5, opens: 3 };
        bot.tick(view, 0.3);
        view.outcome = { type: "bonk-out", raidT: 20 };
        bot.tick(view, 0.3);
        const timing = bot.events.find((event) => event.type === "loot-timing");
        assert.equal(timing.searchSeconds, 12);
        assert.equal(timing.itemsTaken, 5);
        assert.equal(timing.opens, 3);
      },
    ],
    [
      "keep fighting at melee range after an unprepared forced engagement",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = observation();
        view.demo = true;
        view.walkable = () => true;
        view.path = (fromX, fromZ, toX, toZ) => [{ x: toX, z: toZ }];
        view.enemies = [{ id: 99, x: 5, z: 0, hp: BOSS.hp, kind: "brute", state: "chase", boss: true }];
        bot.tick(view, 0.3);
        view.player.ammo = 0;
        view.player.mag = 0;
        assert.ok(bot.tick(view, 0.3).move[0] > 0);
      },
    ],
    [
      "retreat from an engaged boss even without supplies or the demo tour",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = observation();
        view.demo = true;
        view.walkable = () => true;
        view.path = (fromX, fromZ, toX, toZ) => [{ x: toX, z: toZ }];
        view.enemies = [{ id: 99, x: 2.5, z: 0, hp: BOSS.hp, kind: "brute", state: "chase", boss: true }];
        bot.tick(view, 0.3);
        view.enemies[0].windup = true;
        view.enemies[0].state = "windup";
        const input = bot.tick(view, 0.3);
        assert.equal(input.roll, true);
        assert.ok(input.move[0] < 0);
      },
    ],
    [
      "start the return before the demo expedition exceeds its travel budget",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = observation();
        view.demo = true;
        view.raidT = 215;
        view.walkable = () => true;
        view.path = (fromX, fromZ, toX, toZ) => [{ x: toX, z: toZ }];
        view.crates[0].x = 10;
        assert.ok(bot.tick(view, 0.3).move[0] < 0);
      },
    ],
    [
      "permit the toured boss detour only at every preparation threshold",
      () => {
        for (const deficit of ["none", "ammo", "heals", "health", "tour"]) {
          const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
          const view = observation();
          view.demo = true;
          // + the 8 in the mag = the 112-round boss threshold (G1.5 boss pass; was 64)
          view.player.ammo = deficit === "ammo" ? 103 : 104;
          view.player.healing = deficit === "heals" ? 59 : 60;
          view.player.hp = deficit === "health" ? 79 : 80;
          view.walkable = () => true;
          view.path = (fromX, fromZ, toX, toZ) => [{ x: toX, z: toZ }];
          view.enemies = [{ id: 99, x: 30, z: 0, hp: BOSS.hp, kind: "brute", state: "patrol", boss: true }];
          view.crates = Array.from({ length: 10 }, (_, index) => ({
            id: index,
            x: -10,
            z: 0,
            tier: "wood",
            opened: true,
            area: deficit === "tour" ? "beach" : ["beach", "camp", "checkpoint"][index % 3],
          }));
          view.crates.push({ id: 11, x: -10, z: 0, tier: "wood", opened: false, area: "camp", type: "medical" });
          const input = bot.tick(view, 0.3);
          assert.equal(
            bot.events.some((event) => event.type === "boss-detour"),
            deficit === "none",
            deficit,
          );
          assert.equal(input.move[0] > 0, deficit === "none", deficit);
        }
      },
    ],
    [
      "bound container routing work by the best reachable path rather than population size",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0, seed: 1 });
        const view = observation();
        let paths = 0;
        view.walkable = () => true;
        view.path = (fx, fz, tx, tz) => {
          paths++;
          return [{ x: tx, z: tz }];
        };
        view.crates = Array.from({ length: 46 }, (_, id) => ({
          id,
          x: 10 + id * 10,
          z: 0,
          tier: "wood",
          opened: false,
        }));
        assert.ok(bot.tick(view, 0.3).move[0] > 0);
        assert.ok(paths <= 2, `only the nearest viable goal and its walking route need pathfinding: ${paths}`);
      },
    ],
    [
      "advance a melee approach beyond the coarse origin instead of orbiting it",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = observation();
        view.player.x = 0.2;
        view.player.ammo = 0;
        view.player.mag = 0;
        view.enemies = [{ id: 88, x: 8, z: 0, hp: 75, kind: "bandit", state: "chase", awake: true }];
        view.walkable = (x, z) => !(x >= 2 && x <= 6 && z < 2.5);
        view.path = () => [
          { x: 0.5, z: 0 },
          { x: 0.5, z: 3 },
          { x: 8, z: 3 },
          { x: 8, z: 0 },
        ];
        assert.ok(bot.tick(view, 0.3).move[1] > 0.9);
      },
    ],
    [
      "commit a prepared campaign to a distant boss after touring",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = observation();
        view.demo = true;
        view.bossRoute = "prepared";
        view.raidT = 170;
        view.player.ammo = 120;
        view.player.healing = 80;
        view.walkable = () => true;
        view.path = (fx, fz, tx, tz) => [{ x: tx, z: tz }];
        view.crates = Array.from({ length: 14 }, (_, id) => ({
          id,
          x: -10,
          z: 0,
          tier: "wood",
          opened: true,
          area: ["beach", "camp", "checkpoint"][id % 3],
        }));
        view.enemies = [{ id: 99, x: 50, z: 0, hp: BOSS.hp, kind: "brute", state: "patrol", boss: true }];
        assert.ok(bot.tick(view, 0.3).move[0] > 0);
        assert.equal(bot.events.find((event) => event.type === "boss-detour")?.profile, "prepared");
      },
    ],
    [
      "only the explicit unprepared stress profile commits to boss melee range",
      () => {
        for (const profile of ["prepared", "unprepared", undefined]) {
          const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
          const view = observation();
          view.bossRoute = profile;
          view.player.ammo = 120;
          view.player.healing = profile === "prepared" ? 80 : 0;
          view.walkable = () => true;
          view.path = (fx, fz, tx, tz) => [{ x: tx, z: tz }];
          view.enemies = [{ id: 99, x: 8, z: 0, hp: BOSS.hp, kind: "brute", state: "recover", boss: true, open: true }];
          const input = bot.tick(view, 0.3);
          assert.equal(!!input.fire, profile !== "unprepared");
          assert.equal(input.move[0] > 0, profile === "unprepared");
        }
      },
    ],
    [
      "explicit unprepared campaign tours before accepting the boss risk",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = observation();
        view.demo = true;
        view.bossRoute = "unprepared";
        view.player.healing = 0;
        view.walkable = () => true;
        view.path = (fx, fz, tx, tz) => [{ x: tx, z: tz }];
        view.crates = Array.from({ length: 10 }, (_, id) => ({
          id,
          x: -10,
          z: 0,
          tier: "wood",
          opened: true,
          area: ["beach", "camp", "checkpoint"][id % 3],
        }));
        view.enemies = [{ id: 99, x: 30, z: 0, hp: BOSS.hp, kind: "brute", state: "patrol", boss: true }];
        assert.ok(bot.tick(view, 0.3).move[0] > 0);
        assert.equal(bot.events.find((event) => event.type === "boss-detour")?.prepared, false);
      },
    ],
    [
      "unprepared routes finish the same eight-container tour before taking the risk",
      () => {
        for (const opened of [6, 7, 8]) {
          const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
          const view = observation();
          view.demo = true;
          view.bossRoute = "unprepared";
          view.player.healing = 0;
          view.walkable = () => true;
          view.path = (fromX, fromZ, toX, toZ) => [{ x: toX, z: toZ }];
          view.crates = Array.from({ length: opened }, (_, id) => ({
            id,
            x: -10,
            z: 0,
            tier: "wood",
            opened: true,
            area: ["beach", "camp", "checkpoint"][id % 3],
          }));
          view.crates.push({ id: 20, x: -4, z: 0, tier: "wood", opened: false, area: "camp" });
          view.enemies = [{ id: 99, x: 30, z: 0, hp: BOSS.hp, kind: "brute", state: "patrol", boss: true }];
          bot.tick(view, 0.3);
          const detour = bot.events.find((event) => event.type === "boss-detour");
          assert.equal(!!detour, opened === 8, `${opened} containers`);
          if (detour) assert.equal(detour.prepared, false);
        }
      },
    ],
    [
      "stop the boss tour at its configured area count instead of visiting every area",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = observation();
        view.demo = true;
        view.bossRoute = "prepared";
        view.player.ammo = 120;
        view.player.healing = 80;
        view.walkable = () => true;
        view.path = (fx, fz, tx, tz) => [{ x: tx, z: tz }];
        view.crates = Array.from({ length: 3 }, (_, id) => ({
          id,
          x: -10,
          z: 0,
          tier: "wood",
          opened: true,
          area: ["beach", "camp", "checkpoint"][id],
        }));
        view.crates.push(
          { id: 4, x: -4, z: 0, tier: "wood", opened: false, area: "camp" },
          { id: 5, x: 30, z: 0, tier: "wood", opened: false, area: "grotto" },
        );
        assert.ok(bot.tick(view, 0.3).move[0] < 0);
      },
    ],
    [
      "a supplied boss route commits after eight containers across three areas",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = observation();
        view.demo = true;
        view.bossRoute = "prepared";
        view.player.ammo = 120;
        view.player.healing = 80;
        view.walkable = () => true;
        view.path = (fx, fz, tx, tz) => [{ x: tx, z: tz }];
        view.crates = Array.from({ length: 8 }, (_, id) => ({
          id,
          x: -10,
          z: 0,
          tier: "wood",
          opened: true,
          area: ["beach", "camp", "checkpoint"][id % 3],
        }));
        view.crates.push({ id: 8, x: -4, z: 0, tier: "wood", opened: false, area: "camp" });
        view.enemies = [{ id: 9, x: 30, z: 0, hp: BOSS.hp, kind: "brute", state: "patrol", boss: true }];
        assert.ok(bot.tick(view, 0.3).move[0] > 0);
      },
    ],
    [
      "an unsupplied boss route keeps seeking medicine within its expedition budget",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = observation();
        view.demo = true;
        view.bossRoute = "prepared";
        view.raidT = 190;
        view.player.ammo = 120;
        view.player.healing = 0;
        view.walkable = () => true;
        view.path = (fx, fz, tx, tz) => [{ x: tx, z: tz }];
        view.crates = [{ id: 6, x: 10, z: 0, tier: "wood", opened: false, area: "camp", type: "medical" }];
        view.enemies = [{ id: 9, x: 100, z: 0, hp: BOSS.hp, kind: "brute", state: "patrol", boss: true }];
        assert.ok(bot.tick(view, 0.3).move[0] > 0);
      },
    ],
    [
      "phase two targets the contracted gun even while it is patrolling, and him once it walks off",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = preparedView();
        view.enemies = [foreman(view, 7, { hp: PHASE2_HP, state: "chase" }), contractedGun("patrol")];
        const input = bot.tick(view, 0.3);
        assert.ok(input.fire);
        assert.deepEqual(input.aim, [0, 12]);
        assert.notEqual(input.sprint, true);
        view.enemies[1].offDuty = true;
        view.enemies[1].state = "return";
        assert.deepEqual(bot.tick(view, 0.3).aim, [view.enemies[0].x, view.enemies[0].z]);
      },
    ],
    [
      "an open foreman comes before his Hired Gun (the window is where the damage is)",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = preparedView();
        view.enemies = [foreman(view, 7, { hp: PHASE2_HP, state: "recover", open: true }), contractedGun("aim")];
        const input = bot.tick(view, 0.3);
        assert.ok(input.fire);
        assert.deepEqual(input.aim, [view.enemies[0].x, view.enemies[0].z]);
      },
    ],
    [
      "the prepared bot backs off without firing into closed plates, then shoots when they open",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = preparedView();
        view.enemies = [foreman(view, 4, { hp: BOSS.hp, state: "chase" })];
        const close = bot.tick(view, 0.3);
        assert.ok(close.move[0] < -0.5, "backs away from him");
        assert.notEqual(close.fire, true, "save the rounds for the opening");
        view.enemies = [foreman(view, 4, { hp: BOSS.hp, state: "recover", open: true, wakeIn: 1.2 })];
        assert.ok(bot.tick(view, 0.3).fire, "use the opening");
        view.enemies = [foreman(view, 8, { hp: BOSS.hp, state: "chase" })];
        assert.ok(Math.hypot(...createBot({ greed: 0.8, reactionLag: 0, seed: 1 }).tick(view, 0.3).move) < 0.1);
      },
    ],
    [
      "an open foreman is hit until just before he is up, then left at a sprint",
      () => {
        const view = preparedView();
        view.player.stamina = 100;
        view.enemies = [foreman(view, 3, { hp: BOSS.hp, state: "recover", open: true, wakeIn: 1.2 })];
        const during = createBot({ greed: 0.8, reactionLag: 0, seed: 1 }).tick(view, 0.3);
        assert.ok(!(during.move[0] < -0.5), "stays on him while the window is open");
        view.enemies = [foreman(view, 3, { hp: BOSS.hp, state: "recover", open: true, wakeIn: 0.3 })];
        const leaving = createBot({ greed: 0.8, reactionLag: 0, seed: 1 }).tick(view, 0.3);
        assert.ok(leaving.move[0] < -0.5 && leaving.sprint);
        assert.notEqual(leaving.fire, true);
      },
    ],
    [
      "a swing is answered at a sprint with the gun down, and the dash is kept when a sprint is enough",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = preparedView();
        view.player.stamina = 100;
        const boss = foreman(view, 2.8, { hp: BOSS.hp, state: "windup", windup: true });
        view.enemies = [boss];
        const at = { x: boss.x, z: boss.z };
        const yaw = Math.atan2(view.player.x - boss.x, view.player.z - boss.z);
        view.bossThreats = [{ attack: "swipe", at, yaw, target: at, left: 0.6 }];
        const input = bot.tick(view, 0.3);
        assert.ok(Math.hypot(...input.move) > 0.5 && input.sprint);
        assert.notEqual(input.fire, true);
        assert.notEqual(input.roll, true);
      },
    ],
    [
      "the leap is read from his crouch: the bot is moving at a sprint before he leaves the ground, dash unspent",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = preparedView();
        view.player.stamina = 100;
        const boss = foreman(view, 9, { hp: 800, state: "windup", windup: true });
        view.enemies = [boss];
        const under = { x: view.player.x, z: view.player.z };
        const crouch = {
          attack: "leap",
          at: { x: boss.x, z: boss.z },
          yaw: 0,
          target: under,
          left: 1.4,
          key: "leap#0",
        };
        view.bossThreats = [crouch];
        const input = bot.tick(view, 0.3);
        assert.ok(Math.hypot(...input.move) > 0.5 && input.sprint, "on the move");
        assert.notEqual(input.roll, true);
        assert.notEqual(input.fire, true);
      },
    ],
    [
      "the pound's wave: no walking out of it, a dash straight through when its front is on the bot",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = preparedView();
        view.player.stamina = 100;
        const boss = foreman(view, 8, { hp: PHASE2_HP, state: "recover" });
        view.enemies = [boss];
        const wave = (left) => ({ attack: "wave", at: { x: boss.x, z: boss.z }, yaw: 0, target: boss, left, r: 4.2 });
        view.bossThreats = [wave(0.6)];
        assert.notEqual(bot.tick(view, 0.3).roll, true);
        view.bossThreats = [wave(0.1)];
        const input = bot.tick(view, 0.3);
        assert.ok(input.roll);
        assert.ok(input.move[0] > 0.9);
      },
    ],
    [
      "the prepared bot keeps shooting in phase three after the plates are gone",
      () => {
        const view = preparedView();
        view.enemies = [foreman(view, 8, { hp: 200, state: "chase", phase: 3 })];
        assert.ok(createBot({ greed: 0.8, reactionLag: 0, seed: 1 }).tick(view, 0.3).fire);
      },
    ],
    [
      "a nearly empty magazine is topped up in the Foreman's radio break",
      () => {
        const view = preparedView();
        view.player.mag = 2;
        view.enemies = [foreman(view, 8, { hp: PHASE2_HP, state: "roar", wakeIn: 3 })];
        const input = createBot({ greed: 0.8, reactionLag: 0, seed: 1 }).tick(view, 0.3);
        assert.ok(input.reload, "start while there is time to finish");
        assert.notEqual(input.fire, true);
      },
    ],
    [
      "a dry campaign gun waits for a tell to pass before reloading on the move",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 16 });
        const view = preparedView();
        view.player.mag = 0;
        view.player.ammo = 153;
        view.player.stamina = 100;
        const boss = foreman(view, 4, { hp: PHASE2_HP, state: "windup" });
        view.enemies = [boss];
        view.bossThreats = [{ attack: "wave", at: boss, yaw: 0, target: boss, left: 0.35 }];
        assert.notEqual(bot.tick(view, 1 / 60).reload, true, "the wave would cancel it");
        view.bossThreats = [];
        boss.state = "recover";
        boss.open = true;
        boss.wakeIn = 1.8;
        const input = bot.tick(view, 1 / 60);
        assert.ok(input.reload, "use the recovery to reload");
        assert.ok(input.move[0] < -0.5, "make room while reloading");
      },
    ],
    ...[
      ["sprint out of a crate tell while reloading", "toss", 0.7],
      ["sprint out of a leap while the plates are closed", "leap", 0.9],
    ].map(([name, attack, left]) => [
      name,
      () => {
        const view = preparedView();
        view.player.stamina = 100;
        view.player.reloading = attack === "toss";
        if (view.player.reloading) view.player.mag = 0;
        const boss = foreman(view, 8, { hp: PHASE2_HP, state: attack === "toss" ? "windup" : "active" });
        view.enemies = [boss];
        view.bossThreats = [{ attack, at: boss, yaw: 0, target: view.player, left }];
        const input = createBot({ greed: 0.8, reactionLag: 0, seed: 16 }).tick(view, 1 / 60);
        assert.ok(input.sprint);
        assert.notEqual(input.roll, true);
      },
    ]),
    [
      "keep enough stamina for a dash while spacing a closed Foreman",
      () => {
        const view = preparedView();
        view.player.stamina = 23;
        view.enemies = [foreman(view, 4, { hp: BOSS.hp, state: "chase" })];
        const input = createBot({ greed: 0.8, reactionLag: 0, seed: 16 }).tick(view, 1 / 60);
        assert.ok(input.move[0] < -0.5);
        assert.notEqual(input.sprint, true);
      },
    ],
    [
      "a ready smoothie yields to an imminent wave, then starts in the radio break",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 16 });
        const view = preparedView();
        view.player.hp = 32;
        view.player.smoothies = 1;
        view.player.stamina = 100;
        const boss = foreman(view, 8, { hp: PHASE2_HP, state: "recover" });
        view.enemies = [boss];
        view.bossThreats = [{ attack: "wave", at: boss, yaw: 0, target: boss, left: 0.1 }];
        const dodge = bot.tick(view, 1 / 60);
        assert.ok(dodge.roll, "move through the wave before reaching for a heal");
        assert.notEqual(dodge.heal, true);
        view.bossThreats = [];
        boss.state = "roar";
        boss.wakeIn = 3;
        assert.ok(bot.tick(view, 0.6).heal, "take the heal during the break");
      },
    ],
    [
      "a blocked boss approach backs off before retrying navigation",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = preparedView();
        view.crates = [];
        view.enemies = [foreman(view, 12, { hp: PHASE2_HP, state: "chase" })];
        view.los = () => false;
        view.walkable = (x) => x < 1;
        view.path = () => [];
        for (let step = 0; step < 5; step++) bot.tick(view, 0.3);
        const approaches = bot.events.filter((event) => event.type === "route-goal" && event.goal === "boss:9");
        assert.equal(approaches.length, 1);
      },
    ],
    [
      "prepared routes shoot the ranged escort before the closer boss",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = observation();
        view.bossRoute = "prepared";
        view.player.ammo = 120;
        view.player.healing = 80;
        view.enemies = [
          { id: 9, x: 12, z: 0, hp: BOSS.hp, kind: "brute", state: "recover", boss: true },
          { id: 10, x: 0, z: 14, hp: 75, kind: "wild", state: "throwing", escort: true },
        ];
        const input = bot.tick(view, 0.3);
        assert.ok(input.fire);
        assert.deepEqual(input.aim, [0, 14]);
      },
    ],
    [
      "a prepared boss route remains committed after fighting an escort spends healing",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = observation();
        view.bossRoute = "prepared";
        view.player.ammo = 120;
        view.player.healing = 80;
        view.walkable = () => true;
        view.path = (fx, fz, tx, tz) => [{ x: tx, z: tz }];
        view.enemies = [{ id: 9, x: 30, z: 0, hp: BOSS.hp, kind: "brute", state: "patrol", boss: true }];
        bot.tick(view, 0.3);
        view.enemies.push({ id: 10, x: 0, z: 14, hp: 75, kind: "wild", state: "throwing", escort: true });
        const attack = bot.tick(view, 0.3);
        assert.ok(attack.fire);
        assert.equal(bot.events.find((event) => event.type === "boss-engaged")?.enemyId, 9);
        view.player.healing = 40;
        view.player.hp = 90;
        view.enemies = [view.enemies[0]];
        view.bodies = [{ id: 11, x: -4, z: 0 }];
        assert.ok(bot.tick(view, 0.3).move[0] > 0);
      },
    ],
    [
      "ordinary routes dodge a gunner sideways after reaction lag",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0.25, seed: 1 });
        const view = observation();
        view.player.stamina = 100;
        view.walkable = () => true;
        view.enemies = [
          {
            id: 9,
            x: 12,
            z: 0,
            hp: 150,
            kind: "bandit",
            state: "gunwind",
            armed: true,
            gunRange: 24,
            windup: true,
            awake: true,
          },
        ];
        bot.tick(view, 0.3);
        view.t = 0.6;
        const input = bot.tick(view, 0.3);
        assert.ok(input.roll);
        assert.ok(Math.abs(input.move[1]) > Math.abs(input.move[0]));
      },
    ],
    [
      "a foreman far off or walking home never freezes the bot (G1.5 boss pass softlock)",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = preparedView();
        view.enemies = [foreman(view, 20, { hp: 300, state: "chase" })];
        view.crates = [];
        view.raidT = 300;
        assert.ok(movesWithin(bot, view, 20));
      },
    ],
    [
      "the bot keeps moving when the Foreman closes in between attacks",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = preparedView();
        view.enemies = [foreman(view, 4.3, { hp: 220, state: "chase", open: false })];
        let still = 0;
        for (let i = 0; i < 40; i++) {
          view.t = i * 0.3;
          const input = bot.tick(view, 0.3);
          if (Math.hypot(...input.move) < 0.1) still++;
        }
        assert.ok(still < 5);
      },
    ],
    [
      "sidestep the Foreman when the direct retreat is blocked",
      () => {
        for (const opening of [1.5, 0.25]) {
          const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 14 });
          const view = preparedView();
          view.enemies = [foreman(view, 1.6, { hp: 480, state: "roar", open: false })];
          // The longer corridor runs through the Foreman. A short sidestep reaches the opening.
          view.walkable = (x, z) => (x >= 0 && Math.abs(z) < 1e-6) || (Math.abs(x) < 1e-6 && z >= -opening && z <= 0);
          const input = bot.tick(view, 1 / 60);
          assert.ok(input.move[1] < -0.99, `use the ${opening} u side opening instead of walking through the Foreman`);
        }
      },
    ],
    [
      "stay on the exit route with a dry gun when the Foreman is outside the melee opening",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 15 });
        const view = preparedView();
        view.raidT = 300;
        view.crates = [];
        view.exits = [{ id: "hatch", x: 0, z: 10, open: true }];
        assert.ok(bot.tick(view, 1 / 60).move[1] > 0.99, "start extracting");

        view.player.ammo = 0;
        view.player.mag = 0;
        view.enemies = [foreman(view, 4.2, { hp: 270, state: "chase" })];
        assert.ok(bot.tick(view, 1 / 60).move[0] < -0.99, "normally back off from the Foreman");
        bot.tick(view, 4.1);
        assert.ok(bot.events.some((event) => event.type === "stuck" && event.goal === "exit:hatch"));
        const input = bot.tick(view, 1 / 60);
        assert.ok(input.move[1] > 0.99, "follow the repathed exit instead of repeating the retreat");
        view.player.z += 0.1;
        assert.ok(bot.tick(view, 1 / 60).move[1] > 0.99, "keep following that exit on the next tick");
      },
    ],
    [
      "a dry gun never parks next to a foreman walking home (G1.5 boss pass softlock)",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = preparedView();
        view.player.ammo = 0;
        view.player.mag = 0;
        view.player.hp = 60;
        view.enemies = [foreman(view, 7, { hp: 325, state: "return" })];
        // nothing to search, past the return time: it should be walking to the hatch
        view.crates = [];
        view.raidT = 300;
        assert.ok(movesWithin(bot, view, 20));
      },
    ],
    [
      "prepared routes sidestep a locked boss charge lane after reaction lag, and ignore one that misses",
      () => {
        // G1.5 boss pass: the bot reads the foreman's marked areas (view.bossThreats) instead of dashing at any wind-up
        const bot = createBot({ greed: 0.8, reactionLag: 0.25, seed: 1 });
        const view = preparedView();
        view.player.stamina = 100;
        const px = view.player.x,
          pz = view.player.z;
        view.enemies = [foreman(view, 12, { hp: BOSS.hp, state: "windup", windup: true })];
        const charge = (dz) => ({
          attack: "charge",
          at: { x: px + 12, z: pz + dz },
          yaw: Math.atan2(-12, 0),
          target: { x: px, z: pz + dz },
          left: 0.3,
        });
        view.bossThreats = [charge(0)];
        bot.tick(view, 0.3);
        view.t = 0.6;
        const input = bot.tick(view, 0.3);
        assert.ok(input.roll);
        assert.ok(Math.abs(input.move[1]) > Math.abs(input.move[0]));
        const calm = createBot({ greed: 0.8, reactionLag: 0.25, seed: 1 });
        view.t = 0;
        view.bossThreats = [charge(6)];
        calm.tick(view, 0.3);
        view.t = 0.6;
        assert.notEqual(calm.tick(view, 0.3).roll, true);
      },
    ],
    [
      "dodge a Foreman crate when the only clear heading enters a patrolling gun's avoidance radius",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0.25, seed: 3 });
        const view = preparedView();
        view.crates = [];
        view.exits = [];
        view.los = () => false;
        view.walkable = (x, z) => x <= 0 && Math.abs(z) < 0.5;
        view.player.shotNoise = 20;
        view.enemies = [
          foreman(view, 16.5, { hp: PHASE2_HP, state: "recover" }),
          { id: 10, x: -24.65, z: 0, hp: 150, kind: "bandit", state: "patrol", armed: true, elite: true },
        ];
        view.bossThreats = [{ attack: "toss", at: { x: 0, z: 0 }, yaw: 0, target: { x: 0, z: 0 }, left: 0.35 }];
        assert.deepEqual(bot.tick(view, 0.3).move, [0, 0], "wait for reaction lag");
        const input = bot.tick(view, 0.3);
        assert.ok(input.move[0] < -0.9 && input.roll, "roll through the open corridor before the crate lands");
        assert.notEqual(input.fire, true);
      },
    ],
    [
      "mid-dodge the bot shoots his Hired Gun, not his plates",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = preparedView();
        view.player.stamina = 100;
        const px = view.player.x,
          pz = view.player.z;
        const gun = { id: 10, x: px - 8, z: pz, hp: 70, kind: "bandit", state: "aim", armed: true, gunRange: 20 };
        view.enemies = [foreman(view, 6, { hp: 300, state: "windup", windup: true }), { ...gun, hiredGun: true }];
        const toss = { attack: "toss", at: { x: px + 6, z: pz }, yaw: 0, target: { x: px, z: pz }, left: 0.6 };
        view.bossThreats = [toss];
        const input = bot.tick(view, 0.3);
        assert.ok(Math.hypot(...input.move) > 0.1);
        assert.ok(input.fire);
        assert.deepEqual(input.aim, [px - 8, pz]);
      },
    ],
    [
      "prepared routes answer ranged population threats before starting a non-emergency heal",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = observation();
        view.bossRoute = "prepared";
        view.player.hp = 70;
        view.player.healing = 80;
        view.player.smoothies = 2;
        view.enemies = [{ id: 10, x: 13, z: 0, hp: 48, kind: "wild", state: "throwing", awake: true }];
        const input = bot.tick(view, 0.3);
        assert.ok(input.fire);
        assert.notEqual(input.heal, true);
      },
    ],
    [
      "prepared routes keep moving sideways while a timed heal is in progress",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = observation();
        view.bossRoute = "prepared";
        view.player.usingItem = true;
        view.player.hp = 30;
        view.walkable = () => true;
        view.enemies = [{ id: 10, x: 13, z: 0, hp: 48, kind: "wild", state: "throwing", awake: true }];
        const input = bot.tick(view, 0.3);
        assert.ok(Math.abs(input.move[1]) > 0);
        assert.notEqual(input.roll, true);
      },
    ],
    [
      "tour new slice areas before a nearby prepared boss",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = observation();
        view.demo = true;
        view.player.ammo = 80;
        view.player.healing = 80;
        view.walkable = () => true;
        view.path = (fromX, fromZ, toX, toZ) => [{ x: toX, z: toZ }];
        view.enemies = [{ id: 9, x: 30, z: 0, hp: BOSS.hp, kind: "brute", state: "patrol", boss: true }];
        view.crates = [{ id: 2, x: -10, z: 0, tier: "wood", opened: false, area: "camp", type: "parts" }];
        assert.ok(bot.tick(view, 0.3).move[0] < 0);
      },
    ],
    [
      "never approach an unprepared boss merely because ammunition was collected",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = observation();
        view.walkable = () => true;
        view.player.healing = 0;
        view.path = (fromX, fromZ, toX, toZ) => [{ x: toX, z: toZ }];
        bot.tick(view, 0.3);
        view.player.ammo = 80;
        view.enemies = [{ id: 9, x: 30, z: 0, hp: BOSS.hp, kind: "brute", state: "patrol", boss: true }];
        view.crates = [{ id: 2, x: -10, z: 0, tier: "wood", opened: false, type: "medical" }];
        assert.ok(bot.tick(view, 0.3).move[0] < 0);
      },
    ],
    [
      "keep exploring the compact slice after the former six-container quota",
      () => {
        const bot = createBot({ greed: 0.3, reactionLag: 0, seed: 1 });
        const view = observation();
        view.demo = true;
        view.walkable = () => true;
        view.path = (fromX, fromZ, toX, toZ) => [{ x: toX, z: toZ }];
        view.crates = Array.from({ length: 7 }, (_, index) => ({
          id: index,
          x: 10,
          z: 0,
          tier: "wood",
          opened: index < 6,
        }));
        assert.ok(bot.tick(view, 0.3).move[0] > 0);
      },
    ],
    [
      "reload manually while moving to loot, then resume fire after completion",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0, seed: 1 });
        const view = observation();
        view.player.mag = 0;
        view.walkable = () => true;
        view.path = (fromX, fromZ, toX, toZ) => [{ x: toX, z: toZ }];
        view.crates[0].x = 8;
        assert.equal(bot.tick(view, 0.3).reload, true);
        view.player.reloading = true;
        assert.notEqual(bot.tick(view, 0.3).reload, true);
        view.player.reloading = false;
        view.player.mag = 8;
        view.player.ammo = 0;
        view.enemies = [{ id: 1, x: 8.5, z: 0, hp: 24, kind: "wild", state: "recover", awake: true, windup: false }];
        assert.equal(bot.tick(view, 0.3).fire, true);
      },
    ],
    [
      "top up a partial magazine between encounters under manual reload rules",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0, seed: 1 });
        const view = observation();
        view.player.mag = 2;
        assert.equal(bot.tick(view, 0.3).reload, true);
        view.player.ammo = 0;
        assert.notEqual(bot.tick(view, 0.3).reload, true);
      },
    ],
    [
      "reload an empty magazine even during a threat reaction window",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0.25, seed: 1 });
        const view = observation();
        view.player.mag = 0;
        view.enemies = [{ id: 1, x: 6, z: 0, hp: 24, kind: "wild", state: "recover", awake: true, windup: false }];
        const input = bot.tick(view, 1 / 60);
        assert.equal(input.reload, true);
        assert.notEqual(input.fire, true);
        view.player.reloading = true;
        assert.notEqual(bot.tick(view, 0.3).reload, true);
        assert.notEqual(bot.tick(view, 0.3).fire, true);
      },
    ],
    [
      "close a clear short gap to bonk an ordinary bandit and conserve rounds",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0, seed: 1 });
        const view = observation();
        view.walkable = () => true;
        view.path = (fromX, fromZ, toX, toZ) => [{ x: toX, z: toZ }];
        view.enemies = [{ id: 1, x: 3, z: 0, hp: 48, kind: "bandit", state: "chase", awake: true, windup: false }];
        const input = bot.tick(view, 0.3);
        assert.ok(input.move[0] > 0);
        assert.notEqual(input.fire, true);
      },
    ],
    [
      "punish an ordinary rooted thrower with melee without changing escort tactics",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0, seed: 1 });
        const view = observation();
        view.walkable = () => true;
        view.path = (fromX, fromZ, toX, toZ) => [{ x: toX, z: toZ }];
        view.enemies = [{ id: 1, x: 7, z: 0, hp: 24, kind: "wild", state: "rooted", awake: true, windup: false }];
        assert.ok(bot.tick(view, 0.3).move[0] > 0);
        view.enemies[0].escort = true;
        assert.equal(bot.tick(view, 0.3).fire, true);
      },
    ],
    [
      "search a fresh nearby body before continuing a distant container route",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0, seed: 1 });
        const view = observation();
        view.walkable = () => true;
        view.path = (fromX, fromZ, toX, toZ) => [{ x: toX, z: toZ }];
        view.crates[0].x = 12;
        assert.ok(bot.tick(view, 0.3).move[0] > 0);
        view.bodies = [{ id: 2, x: -1, z: 0 }];
        assert.equal(bot.tick(view, 0.3).interact, true);
      },
    ],
    [
      "collect opened ammo before voluntarily chasing the boss",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = observation();
        view.walkable = () => true;
        view.path = (fromX, fromZ, toX, toZ) => [{ x: toX, z: toZ }];
        view.crates = [];
        view.pickups = [{ id: 2, item: "ammo45", x: 1.2, z: 0 }];
        view.enemies = [
          { id: 1, x: 0, z: 30, hp: BOSS.hp, kind: "brute", boss: true, state: "patrol", awake: true, windup: false },
        ];
        const input = bot.tick(view, 0.3);
        assert.ok(input.move[0] > 0);
        assert.equal(input.move[1], 0);
      },
    ],
    [
      "visit a safe ammo stop before the greedy boss detour",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = observation();
        view.walkable = () => true;
        view.path = (fromX, fromZ, toX, toZ) => [{ x: toX, z: toZ }];
        view.crates = [
          { id: 1, x: 0, z: 20, type: "ammo", tier: "wood", opened: false },
          { id: 2, x: -20, z: 0, type: "ammo", tier: "wood", opened: false },
        ];
        view.enemies = [
          { id: 1, x: 0, z: 30, hp: BOSS.hp, kind: "brute", boss: true, state: "patrol", awake: true, windup: false },
        ];
        assert.ok(bot.tick(view, 0.3).move[0] < 0);
        view.player.ammo = 120;
        view.player.healing = 80;
        view.crates = [];
        assert.ok(bot.tick(view, 0.3).move[1] > 0);
      },
    ],
    [
      "never mistake a manual reload for new ammunition",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 1 });
        const view = observation();
        view.walkable = () => true;
        view.path = (fromX, fromZ, toX, toZ) => [{ x: toX, z: toZ }];
        view.player.mag = 0;
        view.player.ammo = 24;
        view.crates = [{ id: 2, x: -20, z: 0, type: "ammo", tier: "wood", opened: false }];
        view.enemies = [
          { id: 1, x: 0, z: 30, hp: BOSS.hp, kind: "brute", boss: true, state: "patrol", awake: true, windup: false },
        ];
        bot.tick(view, 0.3);
        view.player.mag = 8;
        view.player.ammo = 16;
        assert.ok(bot.tick(view, 0.3).move[0] < 0);
        assert.ok(!bot.events.some((event) => event.type === "ammo-collected"));
      },
    ],
    [
      "shoot a bandit outside melee reach rather than path-locking at a fence",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0.25, seed: 1 });
        const view = observation();
        view.walkable = (x) => x < 1 || x > 2;
        view.enemies = [{ id: 1, x: 2.5, z: 0, hp: 48, kind: "bandit", state: "chase", awake: true, windup: false }];
        bot.tick(view, 0.3);
        assert.equal(bot.tick(view, 0.3).fire, true);
      },
    ],
    [
      "open a reachable door when extraction starts inside a closed room",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0.25, seed: 1 });
        const view = observation();
        view.crates = [];
        view.walkable = () => true;
        view.raidT = 421;
        view.exits = [{ id: "raft", x: 20, z: 0, open: true }];
        view.gates = [{ id: "room", x: 1.5, z: 0, nx: 1, nz: 0, open: false, breakable: false, usable: true }];
        view.path = (fromX, fromZ, toX, toZ) => (toX < 2 ? [{ x: toX, z: toZ }] : []);
        bot.tick(view, 1 / 60);
        assert.equal(bot.tick(view, 1 / 60).interact, true);
      },
    ],
    [
      "compensate the boomerang curve at the intended intercept",
      () => {
        for (const target of [
          { x: 6, z: 0 },
          { x: -3, z: 4 },
          { x: 0, z: -2 },
        ]) {
          const out = Math.hypot(target.x, target.z) + 1.5;
          const aim = aimRang(target.x, target.z, out);
          const lateral = Math.sin((aim.travel / out) * Math.PI) * 1.6;
          assert.ok(
            Math.hypot(
              aim.x * aim.travel - aim.z * lateral - target.x,
              aim.z * aim.travel + aim.x * lateral - target.z,
            ) < 0.01,
          );
        }
      },
    ],
    [
      "finish an in-range rubble attack without a movement timeout",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0.25, seed: 1 });
        const view = observation();
        view.raidId = 2;
        view.crates = [];
        view.walkable = () => true;
        view.exits.push({ id: "tunnel", x: 20, z: 0, open: false });
        view.gates = [{ id: "grotto-rubble", x: 1.5, z: 0, nx: 1, nz: 0, open: false, breakable: true, usable: true }];
        for (let tick = 0; tick < 600; tick++) bot.tick(view, 1 / 60);
        assert.ok(!bot.events.some((event) => event.type === "stuck" && event.goal.startsWith("break:")));
      },
    ],
    [
      "try both sides of a closed tunnel barrier",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0.25, seed: 1 });
        const view = observation();
        view.raidId = 2;
        view.crates = [];
        view.walkable = () => true;
        view.exits.push({ id: "tunnel", x: 20, z: 0, open: false });
        view.gates = [{ id: "grotto-rubble", x: 10, z: 0, nx: 1, nz: 0, open: false, breakable: true, usable: true }];
        view.path = (fromX, fromZ, toX, toZ) => (toX > 10 || toX < 0 ? [{ x: toX, z: toZ }] : []);
        assert.ok(bot.tick(view, 1 / 60).move[0] > 0);
      },
    ],
    [
      "use the pistol rather than request exhausted melee",
      () => {
        const bot = createBot({ greed: 0.3, reactionLag: 0.25, seed: 1 });
        const view = observation();
        view.player.stamina = 0;
        view.enemies = [{ id: 1, x: 1, z: 0, hp: 48, kind: "bandit", state: "chase", awake: true, windup: false }];
        bot.tick(view, 0.3);
        const input = bot.tick(view, 0.3);
        assert.notEqual(input.melee, true);
        assert.equal(input.fire, true);
      },
    ],
    [
      "choose the tunnel when it is the available exit",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0.25, seed: 1 });
        const view = observation();
        view.crates = [];
        view.walkable = () => true;
        view.path = (fromX, fromZ, toX, toZ) => [{ x: toX, z: toZ }];
        view.exits = [{ id: "tunnel", x: 10, z: 0, open: true }];
        assert.ok(bot.tick(view, 1 / 60).move[0] > 0);
      },
    ],
    [
      "route to a tunnel through a real portal interaction",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0.25, seed: 1 });
        const view = observation();
        view.crates = [];
        view.walkable = () => true;
        view.path = (fromX, fromZ, toX, toZ) => (fromX < 100 === toX < 100 ? [{ x: toX, z: toZ }] : []);
        view.portals = [
          { id: "cave", x: 1, z: 0, to: { x: 150, z: 0 } },
          { id: "return", x: 150, z: 0, to: { x: 1, z: 0 } },
        ];
        view.exits = [{ id: "tunnel", x: 160, z: 0, open: true }];
        assert.equal(bot.tick(view, 1 / 60).interact, true);
        view.player.x = 150;
        const afterPortal = bot.tick(view, 1 / 60);
        assert.equal(afterPortal.interact, undefined, "do not take the return portal");
        assert.ok(afterPortal.move[0] > 0, "continue toward the exit");
      },
    ],
    [
      "interact from the reachable crate cell centre",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0.25, seed: 1 });
        assert.equal(bot.tick(observation(), 1 / 60).interact, true);
      },
    ],
    [
      "replan extraction with player clearance when a grid route leads through a pinch point",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0, seed: 2 });
        const view = observation();
        const hatch = { id: "hatch", x: 12, z: 0, open: true };
        const pinch = { x: 4, z: 0 };
        const detour = [{ x: 0, z: 3 }, { x: hatch.x, z: 3 }, hatch];
        view.raidT = 170;
        view.crates = [];
        view.exits = [hatch];
        view.walkable = (x, z) => x < 2.5 || x > 6 || z >= 2.5;
        view.safePath = (fromX, fromZ, toX, toZ, allow) =>
          allow(pinch.x, pinch.z) ? [pinch, { x: toX, z: toZ }] : detour;
        const input = bot.tick(view, 1 / 60);
        assert.deepEqual(input.move, [0, 1]);
        assert.ok(bot.events.some((event) => event.goal === "exit:hatch"));
      },
    ],
    [
      "continue around a boar after it goes out of sight on the way to an exit",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 16 });
        const view = observation();
        const exit = { id: "tube-halfway", kind: "tube", x: 12, z: 0, open: true };
        const detour = [{ x: 0, z: 5 }, { x: 12, z: 5 }, exit];
        const walkable = (x, z) => x < 1 || x > 11 || z >= 5 || z <= 0.25;
        view.demo = true;
        view.raidT = 208;
        view.crates = [];
        view.exits = [exit];
        view.walkable = walkable;
        view.boars = [{ x: 8, z: 0, notice: 3 }];
        view.safePath = (_x, _z, _tx, _tz, allow) => (allow(8, 0) ? [{ x: 0, z: 0 }, exit] : detour);
        assert.deepEqual(bot.tick(view, 1 / 60).move, [0, 1], "start the detour");

        view.player.z = 1;
        view.boars = [];
        assert.deepEqual(bot.tick(view, 1.6).move, [0, 1], "keep walking the clear detour when the boar disappears");

        view.walkable = (x, z) => walkable(x, z) && !(x < 1 && z > 1.5);
        assert.deepEqual(bot.tick(view, 1.6).move, [0, -1], "reroute if the detour actually closes");
      },
    ],
    [
      "bridge to an alternate origin when the current grid cell has no usable clearance route",
      () => {
        const view = observation();
        const hatch = { id: "hatch", x: 12, z: 6, open: true };
        const blocked = { x: 0, z: -2 };
        view.raidT = 250;
        view.crates = [];
        view.exits = [hatch];
        view.walkable = (x, z) => z >= 5.5 || (x >= 0 && x <= 0.6 && z >= 0);
        for (const hasDetour of [true, false]) {
          const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 16 });
          view.safePath = (_fromX, fromZ, _toX, _toZ, allow) => {
            if (fromZ >= 5.5) return [hatch];
            return hasDetour || allow(blocked.x, blocked.z) ? [blocked, hatch] : [];
          };
          const input = bot.tick(view, 1 / 60);
          assert.ok(input.move[1] > 0.9, "walk to a grid cell that can reach the hatch");
          assert.ok(bot.events.some((event) => event.goal === "exit:hatch"));
        }
      },
    ],
    [
      "step out of a sub-cell pocket when both exit routes fail from the current point",
      () => {
        const view = observation();
        view.player = { ...view.player, x: 0.1, z: 0.02 };
        const start = { x: view.player.x, z: view.player.z };
        const pinch = { x: 2.5, z: 0.5 };
        const hatch = { x: start.x, z: -10 };
        view.walkable = (x, z) => x >= 0 && x <= 0.3 && z > -12 && z < 1;
        view.safePath = (_x, z, toX, toZ, allow) => {
          if (!allow(pinch.x, pinch.z)) return [];
          return z < -0.15 ? [{ x: toX, z: toZ }] : [pinch, hatch];
        };
        const bot = createBotState({ greed: 0.8, reactionLag: 0, seed: 7 });
        bot.extracting = true;

        const points = route(bot, view, hatch, 1.3);
        assert.ok(points?.length, "a legal nudge can connect to the hatch route");
        assert.ok(points[0].z < start.z && Math.hypot(points[0].x - start.x, points[0].z - start.z) <= 0.25);
        assert.deepEqual(points.at(-1), hatch);
      },
    ],
    [
      "retry a dropped hatch before the stationary monitor fires",
      () => {
        const bot = createBot({ greed: 0.8, reactionLag: 0, seed: 19 });
        const view = observation();
        view.raidT = 316;
        view.crates = [];
        view.exits = [{ id: "hatch", x: 12, z: 0, open: true }];
        view.walkable = () => true;
        view.path = (_fromX, _fromZ, toX, toZ) => [{ x: toX, z: toZ }];
        assert.ok(bot.tick(view, 1 / 60).move[0] > 0);
        for (let tick = 0; tick < 10; tick++) {
          bot.tick(view, 1);
          if (bot.events.some((event) => event.type === "stuck" && event.action === "drop")) break;
        }
        assert.ok(bot.events.some((event) => event.type === "stuck" && event.action === "drop"));
        assert.deepEqual(bot.tick(view, 1).move, [0, 0], "give other exits a chance before retrying");
        assert.ok(bot.tick(view, 4).move[0] > 0, "resume toward the only exit after a short cooldown");
      },
    ],
    [
      "clearance searches from neighboring cells reuse collision checks",
      () => {
        const view = observation();
        const exit = { x: 12, z: 6 };
        const blocked = { x: 0, z: -2 };
        const probes = [0, 0];
        let checkingCell = false;
        view.walkable = (x, z) => {
          if (checkingCell && x === 5.5 && z === 6.5) probes[0]++;
          if (checkingCell && x === 5.5 && z === 3.5) probes[1]++;
          return z >= 5.5 || (x >= 0 && x <= 0.6 && z >= 0);
        };
        view.safePath = (_fromX, fromZ, _toX, _toZ, allow) => {
          checkingCell = true;
          allow(5.5, 6.5);
          allow(5.5, 3.5);
          checkingCell = false;
          if (fromZ >= 5.5) return [exit];
          return allow(blocked.x, blocked.z) ? [blocked, exit] : [];
        };
        const bot = createBotState({ greed: 0.8, reactionLag: 0, seed: 6 });
        const points = route(bot, view, exit);
        assert.ok(points?.length && points[0].z > 0, "the bridge still leads to the exit");
        assert.deepEqual(probes, [1, 1], "collision checked once for each clear or blocked cell");
      },
    ],
    [
      "seed 17 returns to clear terrain after the Foreman pushes the bot outside the outline",
      () => {
        const pushed = { x: -24.548057425, z: 42.0229375 };
        const foreman = { x: -23.02020123, z: 41.49960162 };
        const onLand = (x) => x >= -23.5;
        const hasRoom = (x, z) => Math.hypot(x - foreman.x, z - foreman.z) >= 1.6;
        const restored = recoveryPosition(pushed, onLand, hasRoom);
        assert.deepEqual(restored, { x: -23.5, z: 43.5 }, "skip nearer cells off terrain or overlapping the Foreman");
        assert.equal(recoveryPosition(restored, onLand, hasRoom), undefined, "stay put on walkable terrain");
        assert.equal(
          recoveryPosition(pushed, onLand, () => false),
          undefined,
          "stay local when no cell is safe",
        );
      },
    ],
    [
      "bridge from an off-grid pocket to a reachable path origin",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0, seed: 1 });
        const view = observation();
        view.crates = [];
        view.walkable = () => true;
        view.exits = [{ id: "hatch", x: 20, z: 0, open: true }];
        view.path = (fromX, fromZ, toX, toZ) => (fromX >= 1 ? [{ x: toX, z: toZ }] : []);
        assert.ok(bot.tick(view, 0.3).move[0] > 0);
      },
    ],
    [
      "never bridge a rejected path origin across an unwalkable segment",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0, seed: 1 });
        const view = observation();
        view.crates = [];
        view.walkable = (x) => x < 0.8;
        view.exits = [{ id: "hatch", x: 20, z: 0, open: true }];
        view.path = (fromX, fromZ, toX, toZ) => (fromX >= 1 ? [{ x: toX, z: toZ }] : []);
        assert.deepEqual(bot.tick(view, 0.3).move, [0, 0]);
      },
    ],
    [
      "never infer kills from a scene reset",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0.25, seed: 1 });
        const view = observation();
        view.enemies = [{ id: 1, x: 30, z: 0, hp: 24, kind: "wild", state: "patrol", awake: false, windup: false }];
        bot.tick(view, 1 / 60);
        bot.tick(
          { ...view, scene: "bunker", enemies: [], outcome: { type: "extract", exit: "hatch", value: 5, raidT: 20 } },
          1 / 60,
        );
        assert.equal(bot.events.filter((event) => event.type === "kill").length, 0);
        assert.equal(bot.events.filter((event) => event.type === "extract").length, 1);
      },
    ],
    [
      "move into pickup range rather than using crate range",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0.25, seed: 1 });
        const view = observation();
        view.crates = [];
        view.pickups = [{ id: 2, item: "banana", x: 1.2, z: 0 }];
        view.walkable = () => true;
        view.path = () => [{ x: 1.2, z: 0 }];
        assert.ok(bot.tick(view, 1 / 60).move[0] > 0);
      },
    ],
    [
      "track a pickup while its landing position changes",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0.25, seed: 1 });
        const view = observation();
        view.crates = [];
        view.pickups = [{ id: 2, item: "banana", x: 1.2, z: 0 }];
        view.walkable = () => true;
        view.path = (fromX, fromZ, toX, toZ) => [{ x: toX, z: toZ }];
        bot.tick(view, 1 / 60);
        view.player.x = 1.2;
        view.pickups[0].x = 3;
        assert.ok(bot.tick(view, 2).move[0] > 0);
      },
    ],
    [
      "deduplicate authoritative combat and wait for the real bonk outcome",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0.25, seed: 1 });
        const view = observation();
        view.combatEvents = [
          { serial: 1, type: "shot", weapon: "pistol", raidT: 1 },
          { serial: 2, type: "kill", weapon: "melee", enemyId: 7, raidT: 2 },
        ];
        bot.tick(view, 1 / 60);
        bot.tick(view, 1 / 60);
        assert.equal(bot.events.filter((event) => event.type === "shot").length, 1);
        assert.equal(bot.events.filter((event) => event.type === "kill").length, 1);
        view.player.hp = 0;
        view.player.hearts = 0;
        bot.tick(view, 1 / 60);
        assert.equal(bot.events.filter((event) => event.type === "bonk-out").length, 0);
        view.outcome = { type: "bonk-out", raidT: 4 };
        bot.tick(view, 1 / 60);
        bot.tick(view, 1 / 60);
        assert.equal(bot.events.filter((event) => event.type === "bonk-out").length, 1);
      },
    ],
    [
      "close summary, sell, buy and deploy without pathing on the raid grid",
      () => {
        const bot = createBot({ greed: 0.5, reactionLag: 0.25, seed: 1 });
        const view = observation();
        view.scene = "bunker";
        view.homePanelOpen = true;
        view.money = 500;
        assert.equal(bot.tick(view, 1 / 60).ui, "leave");
        view.homePanelOpen = false;
        assert.equal(bot.tick(view, 1 / 60).interact, true);
        assert.equal(bot.tick(view, 1 / 60).buy, "mag");
        view.upgrades.mag = 1;
        assert.equal(bot.tick(view, 1 / 60).ui, "start");
      },
    ],
    [
      "leave an unarmed hatch and return only once it arms",
      () => {
        const bot = createBot({ greed: 0.3, reactionLag: 0.25, seed: 1 });
        const view = observation();
        view.crates = [];
        view.player.hearts = 1;
        view.player.hp = 33;
        view.exits = [{ id: "hatch", x: 0, z: 0 }];
        view.exitArmed = { hatch: false };
        view.walkable = () => true;
        view.path = (fromX, fromZ, toX, toZ) => [{ x: toX, z: toZ }];
        assert.ok(bot.tick(view, 1 / 60).move[0] > 0);
        view.player.x = 10;
        view.exitArmed.hatch = true;
        assert.ok(bot.tick(view, 2).move[0] < 0);
      },
    ],
  ];
  let failed = 0;
  for (const [name, test] of tests) {
    try {
      test();
      console.log(`PASS ${name}`);
    } catch (error) {
      failed++;
      console.error(`FAIL ${name}: ${error.message}`);
    }
  }
  assert.equal(failed, 0, `${failed} bot regressions`);
}

if (process.argv.includes("--self-test")) await selfTest();

async function runCampaign(browser, { raids, ts, greed, seed, lag = 0.25, bossRoute }) {
  const context = await browser.newContext({ viewport: { width: 640, height: 360 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  const base = process.env.BASE ?? "http://127.0.0.1:5352";
  assert.ok(systemsPortAllowed(base), "campaigns require a systems port or the wave-1 loopback server");
  // BOT_GUN: start in gun 1 with this gun (main.ts, test only)
  const url = `${base}/game.html?fresh=1&bot=1&ts=${ts}&post=0&dpr=1&fixdpr=1&greed=${greed}&lag=${lag}&seed=${seed}${bossRoute ? `&botroute=${bossRoute}` : ""}${process.env.BOT_GUN ? `&botgun=${process.env.BOT_GUN}` : ""}`;
  const started = Date.now();
  const build = await captureBuild(buildDir, base);
  const report = {
    config: { raids, ts, greed, seed, lag, bossRoute, url, clock: campaignClock, wallClockMs: campaignWallMs },
    build,
    started: new Date().toISOString(),
    errors,
    itemLedger: [],
  };
  const destination = `${outputDir}/g${greed}-s${seed}.json`;
  let logged = -1,
    lastProgress = 0;
  try {
    await openCampaign(page, url);
    await page.evaluate(installCampaignMonitor);
    while (Date.now() - started < campaignWallMs) {
      // One frame and one monitor sample per 100 ms of browser time. The game still steps at 1/60.
      const state = await campaignBatch(async () => {
        for (let frame = 0; frame < 20; frame++) await page.clock.fastForward(campaignClock.frameMs);
        return page.evaluate(() => ({
          raids: window.__raids ?? [],
          events: window.__bot?.events ?? [],
          monitor: window.__botMonitor,
          settlements: window.__g?.G.save.settlements ?? [],
          current: window.__g
            ? {
                scene: window.__g.G.scene,
                t: window.__g.G.raidT,
                raid: window.__g.G.save.raids,
                x: window.__g.G.pp.x,
                z: window.__g.G.pp.z,
                hp: window.__g.G.hp,
                ammo: window.__g.G.ammo + window.__g.G.mag,
                crates: window.__g.G.log.crates,
                intent: window.__g.G.intent,
                enemies: window.__g.G.enemies
                  .filter((enemy) => !enemy.down && enemy.p.distanceTo(window.__g.G.pp) < 15)
                  .map((enemy) => ({ id: enemy.id, hp: enemy.hp, state: enemy.state, x: enemy.p.x, z: enemy.p.z })),
                pack: [...window.__g.G.pack],
                searches: window.__g.G.crates
                  .filter((crate) => crate.started && !crate.opened)
                  .map((crate) => ({
                    id: crate.id,
                    x: crate.x,
                    z: crate.z,
                    elapsed: crate.session?.elapsed,
                    duration: crate.session?.duration,
                    slots: crate.session?.slots,
                  })),
              }
            : null,
        }));
      });
      Object.assign(report, state, { elapsedSeconds: (Date.now() - started) / 1000 });
      if (state.settlements.length !== report.itemLedger.length) {
        assert.deepEqual(
          await captureBuild(buildDir, base),
          build,
          "build and runtime sources unchanged during campaign",
        );
        const previousCount = report.itemLedger.length;
        report.itemLedger = state.settlements.map(settlementLedger);
        for (const diff of report.itemLedger.slice(previousCount))
          console.log(
            JSON.stringify({
              ledger: diff.raidId,
              reason: diff.reason,
              before: diff.before.length,
              after: diff.after.length,
              consumed: diff.consumed.length,
              abandoned: diff.abandoned.length,
              missing: diff.missing,
              unexpected: diff.unexpected,
              duplicates: diff.duplicates,
              rounds: diff.rounds,
            }),
          );
      }
      if (state.raids.length !== logged || Date.now() - lastProgress > 15000) {
        logged = state.raids.length;
        lastProgress = Date.now();
        console.log(JSON.stringify({ greed, seed, complete: logged, ...state.current }));
        await writeFile(destination, JSON.stringify(report, null, 2) + "\n");
      }
      const softlocks = state.monitor?.softlocks ?? [];
      const hardTimeout = state.current?.t > 900;
      if (errors.length || hardTimeout || (softlocks.length && !process.argv.includes("--matrix")))
        throw new Error(`Game failure: ${JSON.stringify(errors.length ? errors : state.monitor.softlocks)}`);
      if (state.raids.length >= raids && state.current?.scene === "raid" && state.current.raid >= raids) {
        report.complete = true;
        break;
      }
    }
    if (!report.complete)
      throw new Error(`Campaign exceeded the ${campaignWallMs / 60_000}-minute wall-clock deadline`);
    assert.equal(report.itemLedger.length, raids, "every completed raid has an audited settlement");
    assert.deepEqual(await captureBuild(buildDir, base), build, "build and runtime sources unchanged during campaign");
    for (const result of report.raids) {
      const events = report.events.filter((event) => event.raid === result.raid);
      assert.equal(
        events.filter((event) => event.type === "kill").length,
        Object.values(result.log.kills).reduce((sum, count) => sum + count, 0),
        "authoritative kill total",
      );
      assert.equal(
        events.filter((event) => event.type === "shot").length,
        result.log.shots,
        "authoritative shot total",
      );
      assert.equal(
        events.filter((event) => ["extract", "bonk-out"].includes(event.type)).length,
        1,
        "exactly one authoritative outcome",
      );
      assert.equal(
        events.some((event) => event.inferred),
        false,
        "no inferred combat or outcomes",
      );
    }
  } catch (error) {
    report.failure = String(error);
    if (!(process.argv.includes("--matrix") && incompleteCampaign(report))) throw error;
    console.error(
      `Seed ${seed} stopped at raid ${report.current.raid + 1}. Remaining scheduled raids will count as missing.`,
    );
  } finally {
    await writeFile(destination, JSON.stringify(report, null, 2) + "\n");
    await context.close();
  }
  return report;
}

async function writeReport() {
  const { estimateHumanRaid } = await importSource("src/game/loot/search.ts");
  const { BOT_POLICY: botPolicy } = await importSource("src/game/core/bot-policy.ts");
  const bossPolicy = botPolicy.boss;
  const files = matrix.map(campaignFile);
  const campaigns = await Promise.all(
    files.map(async (file) => JSON.parse(await readFile(`${outputDir}/${file}`, "utf8"))),
  );
  const identity = ({ greed, seed, raids, bossRoute }) => [greed, seed, raids, bossRoute];
  assert.deepEqual(
    campaigns.map((campaign) => identity(campaign.config)),
    matrix.map(identity),
  );
  for (const campaign of campaigns) {
    assert.deepEqual(campaign.config.clock, campaigns[0].config.clock, "all campaigns use the same clock");
    assert.equal(campaign.config.ts, 4);
    assert.equal(campaign.config.lag, 0.25);
    if (incompleteCampaign(campaign)) {
      assert.ok(campaign.raids.length < campaign.config.raids, "a hard abort leaves scheduled raids unfinished");
    } else {
      assert.equal(campaign.complete, true, "all campaigns must finish or record a timeout");
      assert.equal(campaign.failure, undefined);
      assert.equal(campaign.raids.length, campaign.config.raids);
    }
    assert.equal(campaign.errors.length, 0);
    assert.equal(campaign.itemLedger.length, campaign.raids.length);
    for (const settlement of campaign.settlements) settlementLedger(settlement);
    for (const raid of campaign.raids) {
      const events = campaign.events.filter((event) => event.raid === raid.raid);
      assert.equal(events.filter((event) => event.type === "shot").length, raid.log.shots);
      assert.equal(
        events.filter((event) => event.type === "kill" && event.weapon === "pistol").length,
        raid.log.killsBy.pistol,
      );
      assert.equal(
        events.filter((event) => event.type === "kill" && event.weapon === "melee").length,
        raid.log.killsBy.briefcase,
      );
      const outcomes = events.filter((event) => event.type === "extract" || event.type === "bonk-out");
      assert.equal(
        events.filter((event) => event.type === "loot-timing").length,
        1,
        "every raid records its loot-screen timing",
      );
      const timing = events.find((event) => event.type === "loot-timing");
      assert.ok(
        Number.isFinite(timing.searchSeconds) && timing.searchSeconds >= 0 && timing.searchSeconds <= raid.t + 1e-6,
      );
      assert.ok(
        Number.isInteger(timing.itemsTaken) &&
          timing.itemsTaken >= 0 &&
          Number.isInteger(timing.opens) &&
          timing.opens >= 0,
      );
      assert.equal(outcomes.length, 1);
      assert.equal(outcomes[0].inferred, false);
      assert.equal(outcomes[0].raidT, raid.t);
      assert.equal(outcomes[0].type, raid.how === "bonked" ? "bonk-out" : "extract");
      if (raid.how !== "bonked") assert.equal(outcomes[0].exit, raid.how);
    }
  }
  const allRows = campaigns.flatMap((campaign) =>
    campaign.raids.map((raid) => {
      const events = campaign.events.filter((event) => event.raid === raid.raid);
      const kills = Object.values(raid.log.kills).reduce((sum, count) => sum + count, 0);
      return {
        greed: campaign.config.greed,
        botSeed: campaign.config.seed,
        lag: campaign.config.lag,
        bossRoute: campaign.config.bossRoute,
        ...raid,
        bossEngaged: events.some((event) => event.type === "boss-engaged"),
        bossState: campaign.monitor.bosses[raid.raid],
        bossDetours: events.filter((event) => event.type === "boss-detour"),
        lootTiming: events.find((event) => event.type === "loot-timing"),
        humanSeconds: estimateHumanRaid(
          raid.t,
          events.find((event) => event.type === "loot-timing") ?? { searchSeconds: 0, itemsTaken: 0, opens: 0 },
        ),
        kills,
        hpLost: events.filter((event) => event.type === "hurt").reduce((sum, event) => sum + (event.hp ?? 0), 0),
        upgradesBought: events
          .filter((event) => event.type === "upgrade-bought")
          .map((event) => `${event.upgrade} ${event.level} (${event.cost})`),
      };
    }),
  );
  const rows = allRows.filter((row) => row.botSeed <= 4);
  const pool = preparedRate(
    preparedSeeds.map((seed) => ({
      seed,
      attempts: matrix.find((config) => config.seed === seed).raids,
      engagements: allRows.filter(
        (row) => row.botSeed === seed && row.bossEngaged && row.bossDetours.some((event) => event.prepared),
      ),
    })),
  );
  const softlocks = campaigns.flatMap((campaign) => campaign.monitor.softlocks);
  const timedOut = campaigns.filter(incompleteCampaign);
  const frameTimeouts = timedOut.filter(hitFrameDeadline).length;
  const scheduled = matrix.reduce((sum, config) => sum + config.raids, 0);
  assert.equal(rows.length, 18, "the legacy pacing cohorts require 18 raids");
  assert.ok(new Set(rows.map((row) => row.botSeed)).size >= 3);
  const totalKills = rows.reduce((sum, row) => sum + row.kills, 0);
  const meleeKills = rows.reduce((sum, row) => sum + row.log.killsBy.briefcase, 0);
  const zeroAmmo = rows.filter((row) => row.ammo === 0).length;
  const useful = rows.filter((row) => row.usefulFound > 0).length;
  const inLength = rows.filter(
    (row) => row.humanSeconds >= 180 && row.humanSeconds <= (row.bossRoute ? 450 : 360),
  ).length;
  const high = rows.filter((row) => row.greed === 0.8 && row.lag === 0.25),
    bonks = high.filter((row) => row.how === "bonked").length;
  const bossHigh = high.filter((row) => row.bossEngaged),
    bossBonks = bossHigh.filter((row) => row.how === "bonked").length;
  const low = rows.filter((row) => row.greed === 0.3),
    lowEngaged = low.filter((row) => row.bossEngaged).length;
  const detours = rows.flatMap((row) => row.bossDetours);
  const normalDetours = detours.filter((event) => event.profile !== "unprepared");
  const preparedDetours = normalDetours.filter(
    (event) =>
      event.prepared &&
      event.ammo >= bossPolicy.ammo &&
      event.healing >= bossPolicy.healing &&
      event.hp >= event.maxHp * bossPolicy.healthFraction &&
      event.opened >= bossPolicy.containers &&
      new Set(event.areas).size >= bossPolicy.areas,
  );
  const preparedRoutes = rows.filter(
    (row) => row.bossRoute === "prepared" && row.bossEngaged && row.bossDetours.some((event) => event.prepared),
  );
  const unpreparedRoutes = rows.filter(
    (row) => row.bossRoute === "unprepared" && row.bossEngaged && row.bossDetours.some((event) => !event.prepared),
  );
  const unpreparedBonks = unpreparedRoutes.filter((row) => row.how === "bonked");
  const percentage = (numerator, denominator) => ((100 * numerator) / denominator).toFixed(1) + "%";
  const range = (values) => `${Math.min(...values).toFixed(2)}–${Math.max(...values).toFixed(2)}`;
  const gates = [
    {
      name: "Demo human-estimated length 3–6 min ordinary; up to 7.5 min boss routes",
      pass: inLength === rows.length,
      measured: `${inLength}/${rows.length} in range; ${range(rows.map((row) => row.humanSeconds / 60))} min; mean ${(rows.reduce((sum, row) => sum + row.humanSeconds, 0) / rows.length / 60).toFixed(2)} min`,
    },
    {
      name: "Briefcase ≥30% of all kills",
      pass: totalKills > 0 && meleeKills / totalKills >= 0.3,
      measured: `${meleeKills}/${totalKills} = ${percentage(meleeKills, totalKills)}`,
    },
    {
      name: "<20% of raids end with zero ammo",
      pass: zeroAmmo / rows.length < 0.2,
      measured: `${zeroAmmo}/${rows.length} = ${percentage(zeroAmmo, rows.length)}; loaded + reserve`,
    },
    {
      name: "Every raid yields a useful find",
      pass: useful === rows.length,
      measured: `${useful}/${rows.length} raids rolled ≥1 useful item; minimum ${Math.min(...rows.map((row) => row.usefulFound))}`,
    },
    {
      name: "Low-greed avoids the boss",
      pass: low.length > 0 && lowEngaged === 0,
      measured: `${lowEngaged}/${low.length} engaged`,
    },
    {
      name: "Prepared boss-route campaign coverage",
      pass: preparedRoutes.length >= 4,
      measured: `${preparedRoutes.length}/6 raids toured, prepared and engaged the live boss`,
    },
    {
      name: "Unprepared boss-route campaign coverage",
      pass: unpreparedRoutes.length >= 4,
      measured: `${unpreparedRoutes.length}/4 raids toured and knowingly engaged unprepared`,
    },
    {
      name: "Prepared campaign clears ≥70%",
      pass: pool.rate >= 0.7,
      measured:
        `${pool.clears}/${pool.attempts} (${percentage(pool.clears, pool.attempts)}), ` +
        `95% campaign interval ${pool.interval.map((value) => percentage(value, 1)).join("–")}`,
    },
    {
      name: "Unprepared campaign bonks ≥40%",
      pass: unpreparedRoutes.length >= 4 && unpreparedBonks.length / unpreparedRoutes.length >= 0.4,
      measured: `${unpreparedBonks.length}/${unpreparedRoutes.length} bonked`,
    },
    {
      name: "Normal boss detours require supplies and area tour",
      pass: preparedDetours.length === normalDetours.length,
      measured: `${preparedDetours.length}/${normalDetours.length} non-stress detours met all preparation and tour thresholds`,
    },
    {
      name: "Settlement identity and round conservation",
      pass: allRows.length === scheduled,
      measured: `${allRows.length}/${scheduled} scheduled raids audited with balanced ledgers`,
    },
    {
      name: "Zero softlocks",
      pass: softlocks.length === 0 && frameTimeouts === 0,
      measured:
        `${softlocks.length} stationary softlocks across ${scheduled} scheduled raids, ` +
        `${timedOut.length - frameTimeouts} raid ceilings, ${frameTimeouts} unresponsive clocks`,
    },
  ];
  const build = campaigns[0].build;
  assert.ok(build?.sha256 && build?.sourceHashes, "campaign must capture build identity at execution time");
  for (const campaign of campaigns) assert.deepEqual(campaign.build, build, "all campaigns use the same build");
  assert.deepEqual(
    await captureBuild(buildDir, process.env.BASE ?? "http://127.0.0.1:5352"),
    build,
    "report matches the served build and current runtime sources",
  );
  const { entry, sha256: buildSha256 } = build;
  const summary = {
    generated: new Date().toISOString(),
    build,
    inputs: files,
    gates,
    pool,
    timedOut: timedOut.map((campaign) => ({
      seed: campaign.config.seed,
      raid: campaign.current.raid,
      raidT: campaign.current.t,
      reason: hitFrameDeadline(campaign) ? "unresponsive game clock" : "900 s raid ceiling",
    })),
    rows: allRows,
  };
  await writeFile(`${outputDir}/G1_PACING.json`, JSON.stringify(summary, null, 2) + "\n");
  const perGreed = campaigns.slice(0, 4).map((campaign) => {
    const subset = rows.filter((row) => row.greed === campaign.config.greed && row.botSeed === campaign.config.seed);
    return `| ${campaign.config.greed} | ${campaign.config.seed} | ${subset.length} | ${(subset.reduce((sum, row) => sum + row.humanSeconds / 60, 0) / subset.length).toFixed(2)} | ${subset.filter((row) => row.how === "bonked").length} | ${subset.filter((row) => row.ammo === 0).length} |`;
  });
  const raidRows = rows.map(
    (row) =>
      `| ${row.greed} / ${row.botSeed} / ${row.raid + 1} | ${row.how} | ${row.t.toFixed(2)} | ${(row.humanSeconds / 60).toFixed(2)} | ${row.log.crates} | ${row.log.killsBy.pistol} / ${row.log.killsBy.briefcase} / ${row.kills - row.log.killsBy.pistol - row.log.killsBy.briefcase} | ${row.log.shots} | ${row.hpLost} | ${row.value + row.bonus} | ${row.ammo} | ${row.usefulFound} | ${row.upgradesBought.join(", ") || "—"} |`,
  );
  const document = `# G1 pacing: real-game bot runs

Local run date: ${new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Taipei" })} (Asia/Taipei). ${rows.length} completed raids, four fresh-save campaigns, bot seeds 1/2/3/4, greed 0.3/0.5/0.8, 250 ms simulated reaction lag throughout. High greed includes six prepared-route attempts and four explicit unprepared stress-route attempts. These are full-population production-build raids from normal deployments, with no teleports, supplied kits or removed encounters. Build and source identities are recorded in the accompanying JSON.

## Gates

| Gate | Result | Measurement |
| --- | --- | --- |
${gates.map((gate) => `| ${gate.name} | ${gate.pass ? "PASS" : "FAIL"} | ${gate.measured} |`).join("\n")}

The length gate includes bonk-outs in the original 18-raid pacing cohort. Human seconds = (raid seconds − observed search seconds) ×1.33 + observed search seconds + items taken ×0.75 + loot sessions opened ×1.5. Shared search sessions already apply the per-quality reveal schedule (TIER_REVEAL in src/game/loot/tiers.ts); their elapsed time is not counted twice. Take time (0.75 seconds/item) and open/close time (1.5 seconds/session) are explicit assumptions, not measured human behavior. The useful-find gate follows the shipped \`isUseful\` / \`LootContext.usefulFound\` definition: a useful item was generated, not necessarily collected or brought home. This is not evidence of a delivery guarantee. The prepared clear rate uses all ${pool.attempts} prepared attempts over ${preparedSeeds.length} fresh-save seeds. Its approximate 95% Student t interval treats campaigns as independent because consecutive raids share a save. Campaigns added for this estimate also undergo the ledger and softlock checks. Post-processing was off as requested; FPS, asset quality, council scores and human feel were not evaluated.

Campaign boss-engaging high-greed bonks: ${bossBonks}/${bossHigh.length}; all high-greed bonks: ${bonks}/${high.length}. Prepared-route coverage requires an observed prepared detour followed by real engagement. Unprepared stress-route coverage requires an observed unprepared detour followed by real engagement. A route request alone is not coverage. Stress bots deliberately commit to briefcase range without preparation after their area tour; ordinary bots retain preparation checks and their original boss tactics. All identity and ammunition ledger assertions run unchanged for every cohort.

## Prepared clears by seed

Dropping any single seed gives a pooled rate of ${pool.withoutOne.map((value) => percentage(value, 1)).join("–")}.

| Seed | Clears | Scheduled raids |
| --- | ---: | ---: |
${pool.counts.map(({ seed, clears, attempts }) => `| ${seed} | ${clears} | ${attempts} |`).join("\n")}

## Per-raid measurements

Kills are pistol / briefcase / environment. HP lost sums observed raw-HP decreases at fixed ticks; \`log.hurt\` also retains the game's incoming damage counter (which can include lethal overkill). Value extracted means retained item value plus raft bonus; on bonk-outs this is the safe-pouch value, not the lost pack. Upgrade purchases happen after the listed raid, before the next deployment; numbers in parentheses are prices.

| Greed / bot seed / raid | Exit | Bot s | Human min | Crates | Kills P / B / E | Rounds | HP lost | Value extracted | End ammo | Useful rolled | Upgrades bought |
| --- | --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
${raidRows.join("\n")}

| Greed | Bot seed | Raids | Mean human min | Bonked | Zero ammo |
| --- | --- | ---: | ---: | ---: | ---: |
${perGreed.join("\n")}

## Systems tuning and interpretation

This run includes master's population pass: 64 authored sockets, seven additional container kinds, encounter groups and fauna filtering. Normal container quotas are ${[0.3, 0.5, 0.8].map((greed) => botPolicy.demo.baseContainers + Math.round(greed * botPolicy.demo.containersPerGreed)).join("/")} with a ${botPolicy.demo.returnSeconds}-second expedition budget. An explicit boss-route objective has a ${bossPolicy.routeReturnSeconds}-second return budget. Prepared bots tour ${bossPolicy.containers} containers across ${bossPolicy.areas} areas and require ${bossPolicy.ammo} rounds, ${bossPolicy.healing} HP of carried healing and ${bossPolicy.healthFraction * 100}% current health. They retain needed medicine instead of trading it for sale loot. Explicit unprepared stress bots tour ${bossPolicy.unpreparedContainers} containers across ${bossPolicy.areas} areas before accepting the risk. No minimum duration or idle wait was added. The boss yard remains at (1, 48.5).

The demo target is 3–6 human-estimated minutes for ordinary routes and up to 7.5 minutes for explicit boss routes, with the loot-aware estimator above. Bonk-outs count too. Boss outcomes here come from the full campaign, not isolated arenas.

Boat extraction coverage: ${rows.filter((row) => row.how === "boat").length}/${rows.length}. Shared contracts.ts remains unchanged; bot-only observations extend the shared view without editing its contract.

See research/economy/G1_5_SYSTEMS.md for API details, the economy comparison and integration boundaries. Completing a campaign does not imply the numeric gates pass.

## Reproduction and evidence

Build with npx vite build --outDir /tmp/bv-systems-dist and serve it on a free port 5352–5359 or the wave-1 server at 127.0.0.1:5362. Set BASE to that server, BOT_DIST=/tmp/bv-systems-dist and BOT_OUT=<evidence-directory>, then run node tools/botrun.mjs --matrix and --report. Use --camp-regression with a separate output directory for the two six-raid regressions. Campaigns use isolated browser contexts, fresh saves, Chromium at /usr/bin/chromium, ts=4, post=0, dpr=1 and fixdpr=1. The runner rejects ports 5318 and 5340.

The runner samples every 100 ms of ${campaigns[0].config.clock ? "fixed browser time" : "wall time"}. It records a stationary softlock after 20 simulated raid seconds without progress and aborts above 900 s. The matrix records stationary softlocks and keeps the remaining seeds scheduled. If a raid hits the ceiling or the game clock stops responding, unfinished raids count as missing settlements and losses in the prepared-clear denominator. It checks authoritative shot, kill and outcome events against game logs, rejects inferred outcomes and requires another deployment after each final result. Diagnostic runs are excluded from this aggregate. Bot seeds differ from actual world seeds; both are retained in raw evidence.

Raw evidence: ${files.map((file) => `\`${file}\``).join(", ")}; aggregate G1_PACING.json. Build entry: ${entry}; SHA-256: ${buildSha256}. The JSON records source hashes.
`;
  await writeFile(`${outputDir}/G1_PACING.md`, document);
  console.log(gates.map((gate) => `${gate.pass ? "PASS" : "FAIL"} ${gate.name}: ${gate.measured}`).join("\n"));
  assert.ok(
    gates.every((gate) => gate.pass),
    "campaign gates; measurements were saved before this assertion",
  );
}

if (process.argv.includes("--report")) await writeReport();
if (process.argv.includes("--boss-matrix")) await (await import("./bossrun.mjs")).runBossMatrix();

if (
  !process.argv.includes("--self-test") &&
  !process.argv.includes("--report") &&
  !process.argv.includes("--boss-matrix")
) {
  await mkdir(outputDir, { recursive: true });
  const browser = await chromium.launch({
    executablePath: "/usr/bin/chromium",
    args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
  });
  try {
    if (process.argv.includes("--camp-regression")) {
      const campaigns = [];
      for (const seed of [1, 2]) campaigns.push(await runCampaign(browser, { ts: 4, greed: 0.5, seed, raids: 6 }));
      assert.deepEqual(campaigns[0].build, campaigns[1].build, "both camp regressions use one build");
      await writeFile(
        `${outputDir}/CAMP_REGRESSION.json`,
        JSON.stringify(
          {
            build: campaigns[0].build,
            completed: campaigns.reduce((sum, campaign) => sum + campaign.raids.length, 0),
            errors: campaigns.flatMap((campaign) => campaign.errors),
            softlocks: campaigns.flatMap((campaign) => campaign.monitor.softlocks),
            itemLedgers: campaigns.flatMap((campaign) => campaign.itemLedger),
            rows: campaigns.flatMap((campaign) =>
              campaign.raids.map((raid) => ({ botSeed: campaign.config.seed, ...raid })),
            ),
          },
          null,
          2,
        ),
      );
    } else if (process.argv.includes("--matrix")) {
      const shard = process.argv.find((arg) => arg.startsWith("--seeds="));
      const seeds = shard ? shard.slice("--seeds=".length).split(",").map(Number) : matrix.map((config) => config.seed);
      assert.ok(
        new Set(seeds).size === seeds.length && seeds.every((seed) => matrix.some((config) => config.seed === seed)),
        "valid, distinct matrix seeds",
      );
      const configs = seeds.map((seed) => matrix.find((config) => config.seed === seed));
      for (const config of configs) await runCampaign(browser, { ts: 4, ...config });
    } else {
      const [raids = "4", ts = "4", greed = "0.5", seed = "1", lag = "0.25"] = process.argv.slice(2);
      await runCampaign(browser, {
        raids: +raids,
        ts: +ts,
        greed: +greed,
        seed: +seed,
        lag: +lag,
        bossRoute: process.env.BOT_ROUTE,
      });
    }
  } finally {
    await browser.close();
  }
}
