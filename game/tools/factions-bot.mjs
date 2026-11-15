import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { captureBuild } from './botbuild.mjs';
import { installFixtureLedger } from './botfixture.mjs';

const base = process.env.BASE ?? 'http://127.0.0.1:5357';
assert.ok(Number(new URL(base).port) >= 5352 && Number(new URL(base).port) <= 5359);
const output = process.env.FACTION_OUT ?? 'playlogs/encounters-2026-11-16/bot-encounters';
const directory = process.env.BOT_DIST ?? '/tmp/bv-factions-dist';
const build = await captureBuild(directory, base);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
const results = [];
try {
  for (const faction of ['wild', 'hired', 'pirate']) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    await page.goto(`${base}/game.html?fresh=1&raid=1&bot=1&dev=1&seed=2&greed=0.8&lag=0.25&ts=4&post=0&dpr=1&fixdpr=1${faction === 'hired' ? '&botgun=contraband_carbine' : ''}`);
    await page.waitForFunction(() => window.__ui && window.__g?.G.raidT > 0.25, null, { timeout: 90000 });
    await installFixtureLedger(page);
    await page.evaluate(faction => {
      const { G, walkable, los } = window.__g;
      for (const enemy of G.enemies) enemy.wakeAt = 1e9;
      if (faction === 'hired') {
        G.hp = G.maxHp = 125;
        G.gear = { head: 'warden_helmet', face: 'shades', body: 'warden_vest', back: 'satchel', ears: null };
        G.pack = ['smoothie', 'smoothie', 'smoothie'];
      }
      const points = Array.from({ length: 32 }, (_, index) => ({ x: G.pp.x + Math.sin(index * Math.PI / 16) * 8, z: G.pp.z + Math.cos(index * Math.PI / 16) * 8 })).filter(point => walkable(point.x, point.z) && los(G.pp.x, G.pp.z, point.x, point.z));
      const ids = [];
      for (let index = 0; index < (faction === 'hired' ? 2 : 1); index++) {
        const point = points[index * 4];
        if (!point) throw new Error('Missing walkable encounter point');
        const gun = faction === 'hired' ? ['cash_flow', 'contraband_carbine'][index] : faction === 'pirate' ? 'coconut_cracker' : 'peel_sprayer';
        const enemy = window.__ui.spawnFaction(point.x, point.z, faction, gun, 'bot-encounter');
        enemy.face = Math.atan2(G.pp.x - enemy.p.x, G.pp.z - enemy.p.z);
        enemy.lastSeen = G.pp.clone(); enemy.state = 'notice'; enemy.t = 0.475;
        ids.push(enemy.id);
      }
      window.FixtureLedger.begin(G);
      window.__encounter = { faction, ids, start: G.raidT, kit: { hp: G.hp, gear: { ...G.gear }, gun: G.save.guns[G.slot]?.inst } };
    }, faction);
    await page.waitForFunction(() => {
      const { G } = window.__g, fixture = window.__encounter;
      return !G.alive || G.scene !== 'raid' || G.enemies.filter(enemy => fixture.ids.includes(enemy.id)).every(enemy => enemy.down) || G.raidT - fixture.start > 75;
    }, null, { timeout: 150000 });
    const result = await page.evaluate(() => {
      const { G } = window.__g, fixture = window.__encounter;
      return { ...fixture, elapsed: G.raidT - fixture.start, hp: G.hp, alive: G.alive, enemies: G.enemies.filter(enemy => fixture.ids.includes(enemy.id)).map(enemy => ({ id: enemy.id, hp: enemy.hp, down: enemy.down, state: enemy.state })), log: G.factionLog, shots: G.log.shots };
    });
    result.errors = errors;
    results.push(result);
    await page.screenshot({ path: `${output}/${faction}-outcome.png` });
    await writeFile(`${output}/results.json`, JSON.stringify({ build, results, scope: 'Actual 250ms-lag player bot and live AI; isolated close encounters with unrelated enemies frozen. Hired pair uses a supplied prepared rifle, armour, 125HP and three smoothies. Not population or full-raid rates.' }, null, 2));
    console.log(JSON.stringify(result));
    assert.deepEqual(errors, []);
    assert.ok(result.log.shots[faction] > 0, `${faction} actually fired at the bot`);
    assert.ok(result.alive && result.hp > 0, `${faction}: bot survives`);
    await context.close();
  }
  assert.deepEqual(await captureBuild(directory, base), build);
} finally { await browser.close(); }
