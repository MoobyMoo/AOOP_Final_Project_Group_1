import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { captureBuild } from "./botbuild.mjs";

const base = process.env.BASE ?? "http://127.0.0.1:5357";
assert.ok(
  (process.env.DIST && base === "http://bv.localhost") ||
    (Number(new URL(base).port) >= 5352 && Number(new URL(base).port) <= 5359),
);
const output = process.env.FACTION_OUT ?? "playlogs/encounters-2026-11-16/live";
await mkdir(output, { recursive: true });
const directory = process.env.BOT_DIST ?? "/tmp/bv-factions-dist";
const build = await captureBuild(directory, base);
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [],
  results = [];
page.on("pageerror", (error) => errors.push(String(error)));
try {
  for (const faction of ["wild", "hired", "pirate"]) {
    await page.goto(`${base}/game.html?fresh=1&raid=1&dev=1&seed=1&post=0&dpr=1&fixdpr=1`);
    await page.waitForFunction(() => window.__ui && window.__g?.G.scene === "raid", null, { timeout: 90000 });
    await page.evaluate((faction) => {
      const { G, walkable, los } = window.__g;
      for (const enemy of G.enemies) enemy.wakeAt = 1e9;
      G.hp = G.maxHp = 1000;
      const points = Array.from({ length: 32 }, (_, index) => ({
        x: G.pp.x + Math.sin((index * Math.PI) / 16) * 6,
        z: G.pp.z + Math.cos((index * Math.PI) / 16) * 6,
      })).filter((point) => walkable(point.x, point.z) && los(G.pp.x, G.pp.z, point.x, point.z));
      const ids = [];
      for (let index = 0; index < (faction === "hired" ? 2 : 1); index++) {
        const point = points[index * 3],
          gun = faction === "hired" ? "cash_flow" : faction === "pirate" ? "coconut_cracker" : "peel_sprayer";
        const enemy = window.__ui.spawnFaction(point.x, point.z, faction, gun, "live-fixture");
        enemy.face = Math.atan2(G.pp.x - enemy.p.x, G.pp.z - enemy.p.z);
        enemy.lastSeen = G.pp.clone();
        if (index === 0) enemy.armed.loaded = faction === "hired" ? 0 : 1;
        ids.push(enemy.id);
      }
      window.__live = {
        faction,
        ids,
        start: G.raidT,
        firstShot: null,
        windups: [],
        reloaded: false,
        covering: false,
        samples: [],
        before: G.enemies.filter((enemy) => ids.includes(enemy.id)).flatMap((enemy) => enemy.carry),
      };
      const sample = () => {
        const live = window.__live,
          enemies = G.enemies.filter((enemy) => live.ids.includes(enemy.id));
        const states = enemies.map((enemy) => enemy.state),
          shots = G.factionLog.shots[faction];
        if (shots && live.firstShot === null) live.firstShot = G.raidT - live.start;
        if (enemies.some((enemy) => enemy.armed.glint.visible)) live.windups.push(G.raidT - live.start);
        if (states.includes("reload")) live.reloaded = true;
        if (states.includes("reload") && states.some((state) => ["burst", "gunwind"].includes(state)))
          live.covering = true;
        live.samples.push({ t: G.raidT - live.start, states, shots });
        if (G.raidT - live.start < 12) requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    }, faction);
    await page.waitForFunction(() => window.__live.windups.length > 0, null, { timeout: 20000 });
    await page.screenshot({ path: `${output}/${faction}-windup.png` });
    await page.waitForFunction(() => window.__g.G.raidT - window.__live.start >= 12, null, { timeout: 60000 });
    const result = await page.evaluate(() => {
      const { G } = window.__g,
        live = window.__live;
      return {
        ...live,
        log: G.factionLog,
        after: G.enemies.filter((enemy) => live.ids.includes(enemy.id)).flatMap((enemy) => enemy.carry),
      };
    });
    assert.ok(result.log.shots[faction] > 0, `${faction} fires actual projectiles`);
    assert.ok(result.windups[0] < result.firstShot, `${faction} glints before firing`);
    assert.ok(result.reloaded, `${faction} reloads after spending its magazine`);
    const rounds = (items) =>
      items.filter((item) => /^ammo/.test(item)).reduce((sum, item) => sum + Number(item.match(/~(\d+)/)?.[1] ?? 0), 0);
    assert.equal(
      rounds(result.before) - rounds(result.after),
      result.log.shots[faction],
      `${faction}: one owned round spent per trigger pull`,
    );
    if (faction === "hired") {
      assert.ok(result.log.alerts > 0, "radio reaches squad");
      assert.ok(result.covering, "squadmate covers a reload");
    }
    results.push(result);
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(await captureBuild(directory, base), build);
  await writeFile(`${output}/results.json`, JSON.stringify({ build, results, errors }, null, 2));
  console.log("PASS live glint-before-shot, finite owned ammo, wild/pirate reloads, Hired Gun radio and reload cover");
} finally {
  await browser.close();
}
