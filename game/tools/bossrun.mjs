import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { captureBuild } from "./botbuild.mjs";
import { installFixtureLedger } from "./botfixture.mjs";

export async function runBossMatrix() {
  const base = process.env.BASE ?? "http://127.0.0.1:5352";
  assert.ok(
    (process.env.DIST && base === "http://bv.localhost") ||
      (Number(new URL(base).port) >= 5352 && Number(new URL(base).port) <= 5359),
    "boss fixtures use a systems-only port from 5352 to 5359",
  );
  const output = process.env.BOT_OUT ?? "/tmp/bv-systems-boss";
  const directory = process.env.BOT_DIST ?? "/tmp/bv-systems-dist";
  const build = await captureBuild(directory, base);
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({
    executablePath: "/usr/bin/chromium",
    args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
  });
  const rows = [];
  try {
    // BOSS_ONLY=prepared BOSS_SEEDS=5: a quick tuning run of one mode (no gates, no BOSS_MATRIX.json)
    const only = process.env.BOSS_ONLY,
      seeds = Number(process.env.BOSS_SEEDS ?? 10);
    const runs = [];
    for (const mode of only ? [only] : ["avoid", "greedy", "prepared"]) {
      const count = mode === "avoid" ? 3 : only ? seeds : 10;
      const from = only ? Number(process.env.BOSS_SEED_FROM ?? 1) : 1;
      for (let seed = from; seed < from + count; seed++) runs.push([mode, seed]);
    }
    for (const [mode, seed] of runs) {
      const context = await browser.newContext({ viewport: { width: 960, height: 540 } });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(String(error)));
      await page.goto(
        `${base}/game.html?fresh=1&raid=1&bot=1&dev&ts=8&post=0&dpr=1&fixdpr=1&greed=${mode === "avoid" ? 0.3 : 0.8}&lag=0.25&seed=${seed}`,
      );
      await page.waitForFunction(
        () =>
          window.__g?.G.scene === "raid" &&
          window.__ui &&
          window.__g.G.enemies.some((enemy) => enemy.tag === "plantation-foreman"),
        null,
        { timeout: 90000 },
      );
      await installFixtureLedger(page);
      await page.evaluate(
        ([mode, kit]) => {
          const { G, tp, walkable, los } = window.__g;
          const boss = G.enemies.find((enemy) => enemy.tag === "plantation-foreman");
          // BOSS_KIT=raid: the campaign kit, and the fight as the campaign has it: the gunmen who live within
          // NEIGHBOURS u of his yard stay and join in (not the boars: 3% of the campaign's damage), and the bot
          // arrives a little hurt. The 19-seed campaign lost to his staff and the neighbours as much as to him
          // (fatal-hits.txt, 2026-11-29). In this mode read `defeated` (he is down), not `cleared` (everyone is)
          const raid = mode === "prepared" && kit === "raid";
          const NEIGHBOURS = 55;
          const stays = (enemy) =>
            enemy.group === "plantation-boss" ||
            (raid && !enemy.fauna && Math.hypot(enemy.p.x - boss.home.x, enemy.p.z - boss.home.z) < NEIGHBOURS);
          for (const enemy of G.enemies) if (!stays(enemy)) enemy.rig.root.removeFromParent();
          G.enemies = G.enemies.filter(stays);
          const radius = mode === "avoid" ? 26 : 12;
          const start = Array.from({ length: 32 }, (_, index) => ({
            x: boss.home.x + Math.sin((index * Math.PI) / 16) * radius,
            z: boss.home.z + Math.cos((index * Math.PI) / 16) * radius,
          })).find((point) => walkable(point.x, point.z) && los(point.x, point.z, boss.p.x, boss.p.z));
          if (!start) throw new Error("No valid arena fixture start");
          tp(start.x, start.z);
          // BOSS_KIT=campaign: the kit the campaign's prepared bot really arrives with (100 HP, a hardhat and a peel
          // jacket, about 210 rounds, two smoothies; G1_PACING boss-detour events), not this fixture's Warden set
          const campaign = raid || (mode === "prepared" && kit === "campaign");
          G.hp = G.maxHp = mode === "prepared" && !campaign ? 125 : 100;
          if (raid) G.hp = 88;
          if (mode === "prepared") window.__gunStats.fit("att_mag_ext");
          else window.__gunStats.unfit("mag");
          G.mag = G.magSize;
          G.gear = campaign
            ? { head: "hardhat", face: "shades", body: "peel_jacket", back: "satchel", ears: null }
            : mode === "prepared"
              ? { head: "warden_helmet", face: "shades", body: "warden_vest", back: "satchel", ears: null }
              : { head: "bowler", face: "shades", body: "suit", back: "satchel", ears: null };
          G.pack = campaign ? ["smoothie~2"] : mode === "prepared" ? ["smoothie~3"] : [];
          G.stamina = 100;
          window.FixtureLedger.begin(G);
          const reserve = campaign ? 210 : mode === "prepared" ? 140 : 16;
          if (!window.__ui.rounds("ammo45", reserve)) throw new Error("Fixture ammo did not fit");
          boss.face = Math.atan2(G.pp.x - boss.p.x, G.pp.z - boss.p.z);
          window.__bossFixture = {
            startT: G.raidT,
            bossId: boss.id,
            maxBossHp: boss.max,
            start: { x: G.pp.x, z: G.pp.z },
          };
        },
        [mode, process.env.BOSS_KIT ?? ""],
      );
      await page.waitForFunction(
        () => {
          const game = window.__g.G,
            fixture = window.__bossFixture;
          const boss = game.enemies.find((enemy) => enemy.id === fixture.bossId);
          // 240 s of raid time (was 120): the G1.5 boss pass targets 60-120 s fights, escorts and Hired Guns on top.
          // The gate thresholds are unchanged
          const cleared = boss?.down && game.enemies.every((enemy) => enemy.down);
          const timeUp = game.raidT - fixture.startT > 240;
          return !game.alive || cleared || timeUp || game.scene !== "raid";
        },
        null,
        { timeout: 300000 },
      );
      const row = await page.evaluate(() => {
        const game = window.__g.G,
          fixture = window.__bossFixture;
        const boss = game.enemies.find((enemy) => enemy.id === fixture.bossId);
        return {
          elapsed: game.raidT - fixture.startT,
          hp: game.hp,
          bossHp: boss?.hp ?? null,
          defeated: boss?.down ?? false,
          cleared: !!boss?.down && game.enemies.every((enemy) => enemy.down),
          bonked: !game.alive && game.hp <= 0,
          engaged: (window.__bot?.events ?? []).some(
            (event) => event.type === "boss-engaged" && event.enemyId === fixture.bossId,
          ),
          shots: game.log.shots,
          damageBy: game.factionLog.damage,
          deathCause: game.factionLog.deathCause ?? null,
          phase: window.__g.boss()?.phase ?? null,
          mag: game.mag,
          reserve: game.ammo,
          escortsDown: game.enemies.filter((enemy) => enemy.group === "plantation-boss" && enemy !== boss && enemy.down)
            .length,
          start: fixture.start,
          errors: [],
        };
      });
      row.errors = errors;
      rows.push({ mode, seed, ...row });
      console.log(JSON.stringify(rows.at(-1)));
      await writeFile(`${output}/boss-matrix.partial.json`, JSON.stringify(rows, null, 2));
      await context.close();
      assert.equal(errors.length, 0, "no runtime exceptions");
    }
  } finally {
    await browser.close();
  }
  if (process.env.BOSS_ONLY) return rows;
  const high = rows.filter((row) => row.mode === "greedy" && row.engaged);
  const avoided = rows.filter((row) => row.mode === "avoid" && !row.engaged && !row.bonked);
  const prepared = rows.filter((row) => row.mode === "prepared" && row.cleared && !row.bonked);
  const fightTimes = rows
    .filter((row) => row.mode === "prepared" && row.cleared)
    .map((row) => +row.elapsed.toFixed(1))
    .sort((a, b) => a - b);
  const gates = {
    avoidance: { pass: avoided.length === 3, count: avoided.length, total: 3 },
    greedyBonks: {
      pass: high.length === 10 && high.filter((row) => row.bonked).length / high.length >= 0.4,
      bonks: high.filter((row) => row.bonked).length,
      engaged: high.length,
    },
    preparedWin: { pass: prepared.length >= 7, wins: prepared.length, total: 10, minimum: 7, clearSeconds: fightTimes },
  };
  assert.deepEqual(await captureBuild(directory, base), build, "build and runtime sources unchanged during boss suite");
  const result = {
    gates,
    rows,
    build,
    scope:
      "Live isolated arena fixtures, actual AI/combat/player bot; other encounters removed. Existing combat hook integration is reported separately. Not full-raid population rates.",
  };
  await writeFile(`${output}/BOSS_MATRIX.json`, JSON.stringify(result, null, 2));
  console.log(JSON.stringify(gates, null, 2));
  assert.ok(
    Object.values(gates).every((gate) => gate.pass),
    "boss matrix gates",
  );
}
