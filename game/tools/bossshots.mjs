// Foreman Knucklebark captures (G1.5 boss pass): stills and a short webm per scene, from the production build at real
// speed with post-processing on. The skilled scripted player (tools/bosskit.mjs) fights; to reach each scene in a few
// seconds the capture sets his HP just above a phase threshold or queues the move it wants (stated in each file name's
// scene; the fight logic itself is untouched). Video: Chrome's screencast frames (CDP), encoded to VP9 webm with the
// system ffmpeg at their real timestamps (Playwright's recorder needs its own ffmpeg build).
//   BASE=http://127.0.0.1:535x node tools/bossshots.mjs [outDir]
import assert from 'node:assert/strict';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { CONTROLLERS, setup } from './bosskit.mjs';

const base = process.env.BASE ?? 'http://127.0.0.1:5355';
assert.ok(Number(new URL(base).port) >= 5352 && Number(new URL(base).port) <= 5359, 'systems port 5352-5359');
const out = process.argv[2] ?? 'research/look/boss';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });

async function scene(name, script) {
  const dir = `/tmp/bv-bossshots-${name}`; await rm(dir, { recursive: true, force: true }); await mkdir(dir, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage(); const errors = [], frames = [];
  const cdp = await context.newCDPSession(page);
  cdp.on('Page.screencastFrame', async ({ data, sessionId, metadata }) => { const file = `${dir}/f${String(frames.length).padStart(5, '0')}.jpg`; frames.push({ file, t: metadata.timestamp }); await writeFile(file, Buffer.from(data, 'base64')); await cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {}); });
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(`${base}/game.html?fresh=1&raid=1&bot=1&dev&ts=1&post=1&dpr=1&fixdpr=1&seed=3&notutorial`);
  await setup(page, { gun: 'cash_flow', kind: 'skilled' });
  await page.addScriptTag({ content: CONTROLLERS });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 82, maxWidth: 1280, maxHeight: 720 });
  await page.evaluate(() => { const g = window.__g, ctl = window.__makeBossCtl('skilled'); window.__ctl = ctl; window.__hold = false;
    g.setBot({ events: [], tick: (v, dt) => { if (window.__hold) return { move: [0, 0] }; const i = ctl.tick(v, dt); if (window.__swap) { i.swap = 2; window.__swap = false; } return i; } }); });
  const shot = async (file) => { await page.screenshot({ path: `${out}/${file}.jpg`, quality: 86 }); console.log(`${name}: ${file}`); };
  const until = (fn, arg, s = 40) => page.waitForFunction(fn, arg, { timeout: s * 1000, polling: 50 }).then(() => true, () => false);
  try { await script({ page, shot, until }); } finally {
    await cdp.send('Page.stopScreencast').catch(() => {}); await page.waitForTimeout(300); await context.close();
    // concat list with each frame's real duration, then VP9
    const list = frames.map((f, i) => `file '${f.file}'\nduration ${Math.max(0.01, (frames[i + 1]?.t ?? f.t + 0.04) - f.t).toFixed(3)}`).join('\n') + (frames.length ? `\nfile '${frames.at(-1).file}'\n` : '');
    await writeFile(`${dir}/list.txt`, list);
    if (frames.length) execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', `${dir}/list.txt`, '-vf', 'fps=30,scale=1280:-2', '-c:v', 'libvpx-vp9', '-b:v', '1.4M', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '4', `${out}/${name}.webm`]);
    console.log(`${name}: video ${frames.length ? `${frames.length} frames` : 'missing'}; errors ${errors.length}`); errors.forEach(e => console.log('  ', e));
  }
}
// wind-up well under way: the decal is most of the way filled
const windup = (a) => { const b = window.__g.boss(); return b && b.state === 'windup' && b.attack === a && (a !== 'charge' || b.locked) && b.timer < 0.35; };
const queue = (page, move) => page.evaluate(m => { const f = window.__g.bossBrain(); if (f) { f[1].brain.move = m; f[1].brain.substitute = true; } }, move);

await scene('phase1-telegraphs', async ({ page, shot, until }) => {
  await until(() => window.__g.boss()?.state === 'chase', null, 20); await shot('p1-00-intro');
  for (const [m, file] of [['swipe', 'p1-01-swipe-cone'], ['slam', 'p1-02-pound-ring'], ['charge', 'p1-03-charge-lane-locked']]) {
    // the charge needs room: the hero waits 8 u in front of him until the lane locks, then sidesteps
    if (m === 'charge') await page.evaluate(() => { const { G, tp } = window.__g; const [e] = window.__g.bossBrain(); tp(e.p.x + Math.sin(e.face) * 8, e.p.z + Math.cos(e.face) * 8); window.__hold = true; });
    await queue(page, m);
    if (await until(windup, m, 25)) await shot(file);
    await page.evaluate(() => { window.__hold = false; });
    await until(() => ['chase'].includes(window.__g.boss()?.state), null, 10);
  }
});
await scene('charge-stun', async ({ page, shot, until }) => {
  // bait: the hero stands in front of the west crate stack with him across the yard; the skilled player sidesteps the locked lane
  await page.evaluate(() => { const { G, tp } = window.__g; const f = window.__g.bossBrain(); const [e, fight] = f; for (const x of G.enemies) if (x !== e) { x.hp = 0; x.down = true; }
    e.p.set(1, e.p.y, 48.5); tp(-6.4, 47.2); window.__hold = true; fight.brain.state = 'chase'; fight.brain.move = 'charge'; fight.brain.substitute = true; });
  if (await until(() => { const b = window.__g.boss(); return b && b.state === 'windup' && b.attack === 'charge' && b.locked; }, null, 20)) await shot('stun-01-lane-locked-on-bait');
  await page.evaluate(() => { window.__hold = false; }); // now the player sidesteps; the lane runs on into the crate stack
  if (await until(() => window.__g.boss()?.state === 'stunned', null, 10)) { await page.waitForTimeout(250); await shot('stun-02-thunk'); await page.waitForTimeout(900); await shot('stun-03-punish'); }
});
await scene('phase2', async ({ page, shot, until }) => {
  await until(() => window.__g.boss()?.state === 'chase', null, 20);
  await page.evaluate(() => { const [e] = window.__g.bossBrain(), B = window.__g.bossConst; e.hp = B.hp * B.phaseAt[0] + 4; });
  if (await until(() => window.__g.boss()?.state === 'roar', null, 25)) { await page.waitForTimeout(500); await shot('p2-01-radio-call'); }
  if (await until(() => window.__g.boss()?.hired.length > 0, null, 10)) { await page.waitForTimeout(700); await shot('p2-02-hired-guns'); }
  await queue(page, 'toss');
  if (await until(() => (window.__g.boss()?.flying ?? []).length > 0, null, 20)) { await page.waitForTimeout(450); await shot('p2-03-crate-toss'); }
  await page.waitForTimeout(1500); await shot('p2-04-crate-landed');
});
await scene('phase3', async ({ page, shot, until }) => {
  await until(() => window.__g.boss()?.state === 'chase', null, 20);
  // straight to the phase-3 mark from phase 1: phase 2 plays first (the HP mark holds), then the next hits open phase 3
  await page.evaluate(() => { const [e, f] = window.__g.bossBrain(), B = window.__g.bossConst; f.brain.phase = 2; f.brain.supervise = 0; e.hp = B.hp * B.phaseAt[1] + 4; });
  if (await until(() => window.__g.boss()?.phase === 3, null, 25)) { await page.waitForTimeout(1600); await shot('p3-01-drum-smash'); }
  if (await until(() => window.__g.puddles().length > 0, null, 10)) { await page.waitForTimeout(1200); await shot('p3-02-molasses'); }
  await queue(page, 'combo');
  if (await until(() => { const b = window.__g.boss(); return b && b.state === 'windup' && b.queue.length > 0; }, null, 25)) await shot('p3-03-overtime-combo');
});
await scene('ko', async ({ page, shot, until }) => {
  await until(() => window.__g.boss()?.state === 'chase', null, 20);
  await page.evaluate(() => { const [e, f] = window.__g.bossBrain(); e.hp = 20; f.brain.phase = 3; f.brain.state = 'stunned'; f.brain.timer = 2.5; });
  if (await until(() => window.__g.boss()?.state === 'down', null, 25)) { await page.waitForTimeout(350); await shot('ko-01-slowmo'); await page.waitForTimeout(1600); await shot('ko-02-bonked'); }
});
await browser.close();
