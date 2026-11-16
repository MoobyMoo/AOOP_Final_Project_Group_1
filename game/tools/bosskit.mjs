// Shared by tools/bossfight.mjs (win-rate fixtures) and tools/bossshots.mjs (captures): the scripted players and the
// isolated-yard setup. See bossfight.mjs for what each player does.
import { installFixtureLedger } from './botfixture.mjs';

/** the in-page controllers; installed as a string so they run against the live game objects */
export const CONTROLLERS = String.raw`
window.__makeBossCtl = (kind, opts) => {
  const g = window.__g, G = g.G, B = g.bossConst, area = g.bossArea, LAG = 0.25;
  const STATIC_BAIT = [[-8, 46.6], [9.6, 53.4], [-9.6, 53.4], [11.2, 47.4], [12.1, 48.3], [-10.9, 52.1]];
  const aimHist = [], wob = { x: 0, z: 0 }; let blind = 0;
  let seenKey = '', seenAt = 0, tick = 0, nextMelee = 0, lastHeal = -9, stats = { dodges: 0, dashes: 0, heals: 0, melee: 0, hitsTaken: 0 }, lastHp = G.hp;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const inMolasses = (p) => g.puddles().some(q => Math.hypot(p.x - q.x, p.z - q.z) < q.r);
  const clearWalk = (a, b) => { const n = Math.ceil(dist(a, b) / 0.25); for (let i = 1; i <= n; i++) if (!g.walkable(a.x + (b.x - a.x) * i / n, a.z + (b.z - a.z) * i / n)) return false; return true; };
  function threats(b, reacted) {
    const list = [];
    if (b && reacted && b.state === 'windup') {
      const at = b.attack === 'slam' ? b.target : { x: b.x, z: b.z };
      const left = b.attack === 'charge' ? b.timer + Math.max(0, dist(b, G.pp) - 1.5) / B.charge.speed : b.attack === 'toss' ? b.timer + B.toss.flight : b.timer;
      if (b.attack !== 'charge' || b.locked) list.push({ attack: b.attack, at, yaw: b.yaw, target: b.target, left });
    }
    if (b && b.state === 'active') list.push({ attack: 'charge', at: { x: b.x, z: b.z }, yaw: b.yaw, target: b.target, left: Math.max(0.05, (dist(b, G.pp) - 1.5) / B.charge.speed) });
    for (const f of b?.flying ?? []) list.push({ attack: 'toss', at: f, yaw: 0, target: f, left: f.t });
    return list;
  }
  const hit = (t, p, pad) => area(t.attack, t.at, t.yaw, t.target, p, pad);
  return { events: [], stats, tick(v, dt) {
    tick++;
    const b = g.boss(), me = { x: G.pp.x, z: G.pp.z }, input = { move: [0, 0] };
    if (G.hp < lastHp) stats.hitsTaken++; lastHp = G.hp;
    if (!b || b.state === 'down') return input;
    const key = b.state === 'windup' ? b.attack + b.phase + JSON.stringify(b.stats.attacks) : '';
    if (key !== seenKey) { seenKey = key; seenAt = G.raidT; }
    const reacted = G.raidT - seenAt >= LAG;
    const foes = G.enemies.filter(e => !e.down && e.active && e.id !== b.id);
    const escorts = foes.filter(e => e.group === 'plantation-boss');
    const hired = foes.filter(e => e.tag === 'foreman-hired');
    const dBoss = dist(me, b);
    // ---- target: a stunned or recovering foreman first, then escorts, then the Hired Guns, then him
    let target = { x: b.x, z: b.z }, targetIsBoss = true;
    if (kind === 'skilled' && (b.guarded || !['stunned', 'recover', 'roar'].includes(b.state))) {
      const side = [...escorts, ...hired].filter(e => dist(me, e.p) < 14 && g.los(me.x, me.z, e.p.x, e.p.z)).sort((l, r) => dist(me, l.p) - dist(me, r.p))[0];
      if (side) { target = { x: side.p.x, z: side.p.z }; targetIsBoss = false; }
    }
    // human aim: tracks where the target was 0.2 s ago (mouse tracking lag on a target walking 5 u/s), with up to
    // 0.6 u of wobble re-picked every 0.1 s. The fixture is a good player, not an aimbot
    aimHist.push({ t: G.raidT, x: target.x, z: target.z }); while (aimHist.length > 2 && aimHist[1].t <= G.raidT - 0.2) aimHist.shift();
    if (tick % 6 === 0) { wob.x = (Math.random() + Math.random() - 1) * 0.6; wob.z = (Math.random() + Math.random() - 1) * 0.6; }
    input.aim = [aimHist[0].x + wob.x, aimHist[0].z + wob.z];
    // the skilled player aims for heads (the foreman's is bare); the face-tank sprays centre mass
    if (kind === 'skilled') { const who = targetIsBoss ? G.enemies.find(e => e.id === b.id) : G.enemies.find(e => Math.hypot(e.p.x - target.x, e.p.z - target.z) < 0.01); if (who) { const h = g.head(who), lagX = aimHist[0].x - target.x, lagZ = aimHist[0].z - target.z; input.aim = [h.x + lagX + wob.x * 0.7, h.z + lagZ + wob.z * 0.7]; input.aimY = h.y; } }
    // ---- dodge
    let moving = false;
    if (kind === 'skilled') {
      const ts = threats(b, reacted).filter(t => hit(t, me, 0.35));
      if (ts.length) {
        const t = ts.sort((l, r) => l.left - r.left)[0];
        let best = null;
        for (let i = 0; i < 24; i++) {
          const a = i / 24 * Math.PI * 2, dx = Math.sin(a), dz = Math.cos(a);
          let d = 0.25; while (d < 6 && ts.some(q => hit(q, { x: me.x + dx * d, z: me.z + dz * d }, 0.45))) d += 0.25;
          const end = { x: me.x + dx * d, z: me.z + dz * d };
          if (d >= 6 || !clearWalk(me, end)) continue;
          const sticky = inMolasses(me) || inMolasses(end);
          const speed = sticky ? 4.6 * 0.55 : 4.6;
          const score = d / speed + (inMolasses(end) ? 0.4 : 0) + (dist(end, b) < 3 ? 0.5 : 0) + Math.abs(dist(end, b) - 7) * 0.03;
          if (!best || score < best.score) best = { dx, dz, d, score, time: d / speed };
        }
        if (best) {
          input.move = [best.dx, best.dz]; moving = true; stats.dodges++;
          if (best.time > t.left - 0.08 && G.rollCd <= 0 && G.rollT < 0 && G.stamina >= 10) { input.roll = true; stats.dashes++; }
        }
      }
    }
    // ---- spacing: skilled keeps 6-8 u with a prop behind it (charge bait); facetank holds 4-5 u
    if (!moving) {
      if (kind === 'facetank') { if (dBoss > 9 || !g.los(me.x, me.z, b.x, b.z)) input.move = [(b.x - me.x) / dBoss, (b.z - me.z) / dBoss]; } /* stands its ground */ else if (b.guarded && b.phase === 2 && [...escorts, ...hired].length) {
        // he's supervising, guarded: go and deal with his help (close to 8 u of the nearest, keep moving so the pistols miss)
        const near = [...escorts, ...hired].sort((l, r) => dist(me, l.p) - dist(me, r.p))[0], dn = dist(me, near.p);
        if (dn > 8 || !g.los(me.x, me.z, near.p.x, near.p.z)) input.move = [(near.p.x - me.x) / dn, (near.p.z - me.z) / dn];
        else { const s = Math.sin(G.raidT * 1.3) > 0 ? 1 : -1; input.move = [-(near.p.z - me.z) / dn * s, (near.p.x - me.x) / dn * s]; }
      } else if (b.state === 'stunned' && dBoss < 4.5 && targetIsBoss) {
        if (dBoss > 2.2) input.move = [(b.x - me.x) / dBoss, (b.z - me.z) / dBoss];
      } else {
        const anchors = [...STATIC_BAIT.map(([x, z]) => ({ x, z })), ...(b.props ?? [])].filter(p => dist(p, b) > 7 && dist(p, b) < 15);
        let goal = null;
        for (const a of anchors) { const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz), p = { x: a.x + dx / l * 1.7, z: a.z + dz / l * 1.7 };
          if (!g.walkable(p.x, p.z) || inMolasses(p)) continue; const c = dist(me, p) + Math.abs(dist(p, b) - 7.5); if (!goal || c < goal.c) goal = { ...p, c }; }
        if (!goal) { const l = Math.max(0.01, dBoss), want = 7; goal = { x: b.x + (me.x - b.x) / l * want, z: b.z + (me.z - b.z) / l * want }; }
        const gd = dist(me, goal);
        if (gd > 0.6) input.move = [(goal.x - me.x) / gd, (goal.z - me.z) / gd];
        if (!g.los(me.x, me.z, b.x, b.z)) { blind += dt; if (blind > 2) input.move = [(b.x - me.x) / dBoss, (b.z - me.z) / dBoss]; } else blind = 0; // peek out
        if (dBoss < 4 && ['chase'].includes(b.state)) input.move = [-(b.x - me.x) / dBoss, -(b.z - me.z) / dBoss];
        if (inMolasses(me) && Math.hypot(...input.move) > 0 && G.rollCd <= 0 && G.rollT < 0 && G.stamina >= 30) input.roll = true;
      }
    }
    // ---- attack: briefcase on a stunned foreman in reach, else the gun (semi-auto taps every other tick)
    if (kind === 'skilled' && b.state === 'stunned' && dBoss < 2.6 && G.raidT >= nextMelee && G.stamina >= 8) { input.melee = true; nextMelee = G.raidT + 0.46; stats.melee++; }
    else if (G.mag > 0 && g.los(me.x, me.z, target.x, target.z) && dist(me, target) < (kind === 'skilled' ? 14 : 18) && !(kind === 'skilled' && targetIsBoss && b.guarded)) input.fire = tick % 2 === 0; // the skilled player holds fire on a guarded foreman and past SMG range
    if (G.mag === 0 && G.reloadT < 0 && G.ammo > 0) input.reload = true;
    // ---- heal in a safe window
    const safe = kind === 'facetank' || !['windup', 'active'].includes(b.state) && !(b.flying ?? []).length;
    if (G.hp < G.maxHp * (kind === 'facetank' ? 0.35 : 0.5) && safe && !G.useItem && G.raidT - lastHeal > 3 && G.pack.some(i => /smoothie|firstaid|bandage/.test(i))) { input.heal = true; lastHeal = G.raidT; stats.heals++; }
    return input;
  } };
};`;

export async function setup(page, { gun, kind }) {
  await page.waitForFunction(() => window.__g?.G.scene === 'raid' && window.__ui && window.__g.G.enemies.some(e => e.tag === 'plantation-foreman'), null, { timeout: 90000 });
  await installFixtureLedger(page);
  await page.evaluate(({ gun, kind }) => {
    const { G, tp, walkable, los } = window.__g;
    const boss = G.enemies.find(e => e.tag === 'plantation-foreman');
    for (const e of G.enemies) if (e.group !== 'plantation-boss') e.rig.root.removeFromParent();
    G.enemies = G.enemies.filter(e => e.group === 'plantation-boss');
    const start = Array.from({ length: 32 }, (_, i) => ({ x: boss.home.x + Math.sin(i * Math.PI / 16) * 13, z: boss.home.z + Math.cos(i * Math.PI / 16) * 13 }))
      .find(p => walkable(p.x, p.z) && los(p.x, p.z, boss.p.x, boss.p.z));
    tp(start.x, start.z);
    G.hp = G.maxHp = 125; G.stamina = 100;
    G.gear = { head: 'guard_helmet', face: 'shades', body: 'guard_plate', back: 'satchel', ears: null }; // mid-tier armour (body 2, head 2)
    G.pack = ['smoothie', 'smoothie', 'smoothie'];
    window.FixtureLedger.begin(G);
    if (gun !== 'kingpin45') window.__ui.gun2(gun);
    window.__bossFixture = { start: G.raidT, kind, gun };
  }, { gun, kind });
  if (gun !== 'kingpin45') {
    await page.evaluate(gun => {
      const { G } = window.__g; const ui = window.__ui;
      const cal = { cash_flow: 'ammo45', peel_sprayer: 'ammo45', bootleg_rifle: 'ammo_rifle', contraband_carbine: 'ammo_rifle', coconut_cracker: 'ammo_shell', golden_parachute: 'ammo45' }[gun] ?? 'ammo45';
      ui.rounds(cal, 330); // eleven 30-round magazines
      window.__swap = true; void G; // the controller presses 2 on its first tick
    }, gun);
  } else await page.evaluate(() => { const { G } = window.__g; G.ammo = 120; G.mag = G.magSize; });
}

