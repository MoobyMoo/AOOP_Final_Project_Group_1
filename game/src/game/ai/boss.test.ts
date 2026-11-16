// Foreman Knucklebark's brain (ai/boss.ts): npm run test:boss. Pure, no world: telegraphs come before hits, every
// attack has a recovery, the pattern is learnable, phases fire once each, stuns and the stagger meter work, the leash
// holds, escorts never overlap a telegraph.
import { BOSS, bossPockets, createBossBrain, stepBoss, bossDamage, bossMarker, escortMayAttack, enemyHearingRange, registerBoss,
  bossChargeBlocked, inAttackArea, windupTime, phaseFor, type BossEvent, type BossAttack, type BossBrain } from './boss';

let checks = 0;
const st = (b: BossBrain): string => b.state; // (assignments narrow b.state; read it through here)
function check(value: unknown, message: string) { checks++; if (!value) throw new Error(message); }
const view = (over: Partial<{ hp: number; position: { x: number; z: number }; target: { x: number; z: number }; visible: boolean; onScreen: boolean; alive: boolean; escortsBusy: boolean }> = {}) =>
  ({ hp: BOSS.hp, position: { x: 0, z: 0 }, target: { x: 0, z: 2 }, visible: true, onScreen: true, alive: true, ...over });
const run = (brain: BossBrain, v: ReturnType<typeof view>, seconds: number, dt = 0.01) => { const out: BossEvent[] = []; for (let t = 0; t < seconds - 1e-9; t += dt) out.push(...stepBoss(brain, v, dt)); return out; };

// ---- numbers and hooks
check(BOSS.hp === 800 && BOSS.hp >= 400 && BOSS.hp <= 2000, 'HP inside Duckov boss band (400-2,000)');
const enemy = { tag: BOSS.id, state: 'chase' }, plain = {};
const reg = createBossBrain({ x: 0, z: 0 }); reg.state = 'chase'; registerBoss(enemy, reg);
const front = { ...enemy, face: 0 }, plateBrain = createBossBrain({ x: 0, z: 0 }); plateBrain.state = 'active'; registerBoss(front, plateBrain); // (mid-charge: no stagger meter, so each number stands alone)
check(Math.round(bossDamage(front, 100, 'body', 'pistol', { x: 0, z: -1 })) === 40, 'front plates take 60% off body shots');
check(Math.round(bossDamage(front, 100, 'body', 'pistol', { x: 0, z: 1 })) === 85, 'his back takes 15% off');
check(Math.round(bossDamage(front, 100, 'head', 'pistol', { x: 0, z: -1 })) === 85, 'the head is bare (a thick skull: 15% off)');
check(Math.round(bossDamage(front, 100, 'body', 'pistol', { x: 0, z: -1 }, 1)) === 50 && Math.round(bossDamage(front, 100, 'head', 'pistol', { x: 0, z: -1 }, 1)) === 100, 'penetration 1 (the Kingpin) beats some of the plate and all of the skull');
check(Math.round(bossDamage(front, 100, 'body', 'briefcase', { x: 0, z: -1 })) === 70, 'the briefcase takes 30% off anywhere');
check(bossDamage(plain, 100, 'body') === 100, 'ordinary enemy unchanged');
check(enemyHearingRange({ tag: BOSS.id }, 14) === 21 && enemyHearingRange({}, 14) === 14, 'hearing scales the emitted sound radius');
const pockets = bossPockets(() => 0.99);
check(pockets.length === 2 && pockets.includes(BOSS.progressionItem) && pockets.includes('note_foreman_tally'), 'guaranteed seal and ledger');
check(bossPockets(() => 0.49).includes('machine_parts') && !bossPockets(() => 0.5).includes('machine_parts'), '50% Machined Part');
check(phaseFor(800) === 1 && phaseFor(481) === 1 && phaseFor(480) === 2 && phaseFor(201) === 2 && phaseFor(200) === 3, 'phase thresholds 60% / 25%');

// ---- telegraph windows (Duckov reaction band: bosses 0.2-0.3 s; every wind-up must exceed reaction + a step)
for (const phase of [1, 2, 3] as const) for (const attack of ['swipe', 'slam', 'charge', 'toss'] as BossAttack[])
  check(windupTime(attack, phase) >= 0.45, `${attack} phase ${phase} wind-up >= 0.45 s`);
check(windupTime('slam', 1) >= 1 && windupTime('charge', 1) >= 1, 'phase 1 big attacks give a full second');

// ---- the phase mark holds: damage can't push him past the next threshold before the change plays
const markBrain = createBossBrain({ x: 0, z: 0 }); markBrain.state = 'active'; const marked = { tag: BOSS.id, face: 0, hp: BOSS.hp * BOSS.phaseAt[0] + 10 }; registerBoss(marked, markBrain);
check(bossDamage(marked, 500, 'head') <= 10, 'phase 1 damage stops at the 60% mark');
markBrain.phase = 3; check(Math.round(bossDamage(marked, 500, 'head')) === 426, 'no mark in phase 3');
// ---- the stagger meter
reg.poise = 0; for (let i = 0; i < 10 && st(reg) !== 'stunned'; i++) bossDamage(enemy, 20, 'body', 'briefcase');
check(st(reg) === 'stunned' && reg.stunKind === 'stagger', 'enough damage staggers him');
plateBrain.state = 'stunned';
check(bossDamage(front, 100, 'body', 'pistol', { x: 0, z: -1 }) === 100 * BOSS.stunBonus, 'hits on a stunned foreman count 1.5x, plates or not');

// ---- notice, first move, wind-up identity lock, hit after wind-up, recovery
const brain = createBossBrain({ x: 0, z: 0 });
check(bossMarker(brain, { x: 0, z: 0 }).kind === 'danger-area', 'static marker before spotting');
stepBoss(brain, view(), 0.01);
check(st(brain) === 'notice', 'reaction starts on sight');
run(brain, view(), 0.28); check(st(brain) === 'notice', 'reaction not skipped');
run(brain, view(), 0.05); check(st(brain) === 'roar' && brain.introduced, 'the first sighting plays the intro beat');
run(brain, view(), BOSS.introTime - 0.1); check(st(brain) === 'roar', 'no attack during the intro');
const first = run(brain, view(), 0.12);
check(st(brain) === 'windup' && brain.attack === 'swipe', 'phase 1 opens with the swipe at close range');
check(first.some(e => e.type === 'windup' && e.attack === 'swipe'), 'wind-up event (pose, bark, sound, dust) before the hit');
check(bossMarker(brain, { x: 2, z: 3 }).x === 2, 'spotted marker moves');
const lockYaw = brain.lockedYaw;
check(!run(brain, view({ target: { x: 2, z: 0 } }), windupTime('swipe', 1) - 0.1).some(e => e.type === 'attack'), 'no early swipe');
check(brain.lockedYaw === lockYaw, 'the swipe cone does not follow you once it is shown');
check(run(brain, view(), 0.2).some(e => e.type === 'attack' && e.attack === 'swipe'), 'swipe lands after its wind-up');
check(st(brain) === 'recover' && brain.timer >= 0.5, 'clear recovery after the swipe');
check(brain.move === 'charge', 'the pattern advances: swipe, then charge');

// ---- hit areas (where he faces and what he winds up is what lands)
check(inAttackArea('swipe', { x: 0, z: 0 }, 0, { x: 0, z: 0 }, { x: 0, z: 2.5 }), 'swipe hits in front');
check(!inAttackArea('swipe', { x: 0, z: 0 }, 0, { x: 0, z: 0 }, { x: 0, z: -2.5 }), 'swipe misses behind');
check(!inAttackArea('slam', { x: 0, z: 0 }, 0, { x: 0, z: 0 }, { x: 4.6, z: 0 }), 'slam misses outside the ring');
check(inAttackArea('charge', { x: 0, z: 0 }, 0, { x: 0, z: 10 }, { x: 0.8, z: 9 }) && !inAttackArea('charge', { x: 0, z: 0 }, 0, { x: 0, z: 10 }, { x: 2, z: 9 }), 'charge lane width');

// ---- the charge: aims, locks, runs; into something solid = stun; open ground = skid and recovery
const c = createBossBrain({ x: 0, z: 0 }); c.state = 'chase'; c.move = 'charge'; c.step = 1;
const far = view({ target: { x: 0, z: 9 } });
check(stepBoss(c, far, 0.01).some(e => e.type === 'windup' && e.attack === 'charge') && !c.locked, 'charge aims first (lane tracks you)');
const lock = run(c, view({ target: { x: 1, z: 9 } }), BOSS.charge.aim[0]);
check(lock.some(e => e.type === 'lock') && c.locked, 'then locks with a cue');
const yaw = c.lockedYaw; run(c, view({ target: { x: -3, z: 9 } }), 0.2);
check(c.lockedYaw === yaw, 'a locked lane never turns');
run(c, far, BOSS.charge.lock - 0.15); check(st(c) === 'active', 'charge runs after the lock');
bossChargeBlocked(c);
check(st(c) === 'stunned' && c.timer === BOSS.chargeStun && c.stats.stuns.charge === 1, 'charging into something solid stuns him for 2.8 s');
check(stepBoss(c, far, 0.01).some(e => e.type === 'stun'), 'stun event reaches the world');
run(c, far, BOSS.chargeStun + 0.4); check(st(c) === 'chase' || st(c) === 'windup', 'he gets back up');
const s2 = createBossBrain({ x: 0, z: 0 }); s2.state = 'chase'; s2.move = 'charge';
run(s2, far, windupTime('charge', 1) + 0.05);
const skid = run(s2, far, BOSS.charge.length / BOSS.charge.speed + 0.05);
check(skid.some(e => e.type === 'skid') && st(s2) === 'recover' && s2.timer >= 1, 'a missed charge skids into a recovery window');

// ---- no dead zones: stuck 4 u away (out of pound start, inside charge minimum) he still attacks within ~4 s
const dz = createBossBrain({ x: 0, z: 0 }); dz.state = 'chase'; dz.introduced = true; dz.move = 'slam';
check(run(dz, view({ target: { x: 0, z: 4.1 } }), BOSS.stallAfter + 0.2).some(e => e.type === 'windup'), 'a stalled chase forces an attack');
// ---- a long fight: pattern, phases once each, every attack recovers, escorts never overlap a telegraph
const long = createBossBrain({ x: 0, z: 0 }); long.state = 'chase';
const seen: Record<BossAttack, number> = { swipe: 0, slam: 0, charge: 0, toss: 0 };
const phases: number[] = []; const order: BossAttack[] = [];
let hp = BOSS.hp, dist = 2, t = 0;
for (let tick = 0; tick < 24000; tick++) {
  t += 0.01; if (tick % 400 === 0) dist = [2, 7, 2.5, 9, 3][(tick / 400) % 5];
  if (tick % 50 === 0 && hp > 40) hp -= 3;
  for (const ev of stepBoss(long, view({ hp, target: { x: 0, z: dist } }), 0.01)) {
    if (ev.type === 'phase') phases.push(ev.phase);
    if (ev.type === 'attack') {
      seen[ev.attack]++; order.push(ev.attack);
      if (ev.attack !== 'charge') check(st(long) === 'recover', 'every non-charge attack goes straight into a recovery');
    }
    if (ev.type === 'windup') check(!escortMayAttack(long, 0, t) && !escortMayAttack(long, 1, t), 'escorts hold while he winds up');
  }
  if (st(long) === 'active') { if (tick % 2 === 0) bossChargeBlocked(long); }
  if (st(long) === 'windup' || st(long) === 'active') check(!escortMayAttack(long, 0, t) && !escortMayAttack(long, 1, t), 'escorts silent during a telegraph');
}
check(phases.join() === '2,3', 'phase 2 then 3, each exactly once');
const sup = createBossBrain({ x: 0, z: 0 }); sup.state = 'chase';
const supEv = run(sup, view({ hp: BOSS.hp * 0.55, target: { x: 0, z: 9 } }), BOSS.roarTime + 6);
check(sup.phase === 2 && sup.supervise > 0 && supEv.filter(e => e.type === 'attack').every(e => e.type === 'attack' && e.attack === 'toss') && supEv.some(e => e.type === 'attack'), 'phase 2 opens supervising: crates only from range');
check(Object.values(seen).every(n => n > 0), `all four attacks happen (${JSON.stringify(seen)})`);
check(long.stats.phaseAt.length === 2, 'phase times recorded');
// ---- the leash: walk away and he goes home, attacks cancelled, no wind-up continues
const leash = createBossBrain({ x: 0, z: 0 }); leash.state = 'windup'; leash.attack = 'slam'; leash.timer = 0.5;
stepBoss(leash, view({ target: { x: 0, z: 40 } }), 0.01);
check(st(leash) === 'return' && !run(leash, view({ target: { x: 0, z: 40 } }), 1).some(e => e.type === 'attack'), 'leash cancels attacks and sends him home');
check(!escortMayAttack(leash, 0, 1) && !escortMayAttack(leash, 1, 1), 'escorts do not pursue a retreat');
// ---- escort slots never overlap
const owners = new Set<number>(); leash.state = 'chase';
for (let tick = 0; tick < 100; tick++) { const permits = [0, 1].filter(index => escortMayAttack(leash, index, tick / 10)); check(permits.length <= 1, 'escort slots never overlap'); permits.forEach(o => owners.add(o)); }
check(owners.size === 2, 'both escorts get attack windows');
// ---- down
const down = stepBoss(long, view({ hp: 0 }), 0.01);
check(down.some(e => e.type === 'down') && st(long) === 'down' && bossMarker(long, { x: 0, z: 0 }).kind === 'defeated', 'KO event once, marker retires');
check(!stepBoss(long, view({ hp: 0 }), 0.01).some(e => e.type === 'down'), 'KO event fires once');
console.log(`Boss: ${checks} checks passed; pattern sample ${order.slice(0, 12).join(' ')}`);
