// Foreman Knucklebark, the Plantation boss: the pure fight brain (no three.js, no world). ai/bossfight.ts draws the
// telegraphs, moves the charge, flies the crates, spills the molasses and calls the Hired Guns; ai/enemies.ts runs it.
// Design: research/duckov-re/BOSS_FINDINGS.md ("Bananaville port"). Duckov has no phase engine, stun or poise in code
// (BOSS_FINDINGS 2, 5): the phases, the stagger meter and the charge stun are ours, built on two Duckov facts we keep:
// bosses are mostly preset numbers (reaction 0.2-0.3 s, 1.15-1.5x move, hearing up to 3x) and their pressure comes from
// readable actions with recovery windows.
//
// The fight in one breath: every attack has a wind-up with its own pose, sound, bark, dust and lock glint (nothing is
// drawn on the ground: the owner's call, BOSS_FINDINGS 1.8), long enough to react to; every attack has a counter (step out of where it lands, dash through it on the i-frames, or break line of sight);
// big attacks leave him open; a charge that ends in something solid (a crate stack, a barrel, sandbags, the vat, one of
// his own thrown crates) knocks him silly, and hits on a stunned foreman count 1.5x. He fights to a learnable pattern
// per phase, never random spam. Phase 2 (60%) he radios for two cheap Hired Guns and starts throwing crates that stay
// where they land; phase 3 (25%) he smashes the molasses drums, the yard turns sticky (not for him) and his combos
// chain. You can always walk out past the leash and come back: he goes home, keeps his wounds, loses his temper.
export type BossPoint = { x: number; z: number };
/** the attacks that hit (each has one telegraph); combo and charge2 are plan entries made of them */
export type BossAttack = 'swipe' | 'slam' | 'charge' | 'toss';
export type BossMove = BossAttack | 'combo' | 'charge2';
export type BossPhase = 1 | 2 | 3;
type ByPhase = readonly [number, number, number];

export const BOSS = {
  id: 'plantation-foreman', name: 'Foreman Knucklebark', title: 'Plantation Payroll',
  hp: 800, reaction: 0.3,
  /** where you hit him matters more than what you hit him with: the head is bare (x1); the plates on his chest and
   *  arms are armour 3 on his front 140 degrees (60% off, 50% off for pen 1); his back, flanks and skull armour 0.35 (15% off, none at pen 1); the briefcase 30% off
   *  anywhere. A stunned foreman's plates hang loose: x1.5 on everything (BOSS_FINDINGS: Duckov armour 2/(A+2) at A=3
   *  is 0.4, the front plate factor). Shots that glance off the plates fill the stagger meter at 30% */
  plates: { front: 3, back: 0.35, head: 0.35, briefcase: 0.3, arc: 70 * Math.PI / 180 }, guarded: 0.3, staggerLock: 6, bodyMitigation: 0.3, sight: 22, hearing: 1.5, escortHp: 75, leash: 30,
  /** chase speed per phase, u/s (the bandit's 4.4 x 1.15, then x1.25 enraged); the hero walks 4.6, sprints 6.6 */
  speed: [5.06, 5.06, 5.6] as ByPhase,
  /** HP fractions where phase 2 and 3 start; his last words at 10% */
  phaseAt: [0.6, 0.25] as const, lastWordsAt: 0.1,
  /** punish windows: hits on a stunned foreman x1.5. Poise: damage fills a stagger meter (heads 1.5x, the briefcase 2x);
   *  full = a 2 s stagger. It drains 12/s after 2.5 s without a hit, so chip damage never staggers him by itself */
  /** his blows are blunt: armour counts half (Warden's Kevlar 4 acts as 2) */
  blunt: 0.5,
  stunBonus: 1.25, poise: 220, poiseDrain: 12, poiseDelay: 2.5, staggerTime: 2.0, chargeStun: 2.8,
  /** the phase change: roar, radio (phase 2) or smash the drums (phase 3); he does not attack during it. His HP holds at
   *  each phase mark until the change plays (a stun can't carry him through two phases at once) */
  roarTime: 5.5,
  /** the first time he spots you: a 4 s stomp-and-bark intro before the first attack (the fight's opening beat) */
  introTime: 4,
  /** phase 2 opens with him supervising: he backs off to his office end of the yard and lobs a crate every 2.6 s while
   *  his Hired Guns work, for up to 18 s or until both are down (step within swipe reach and he swipes) */
  supervise: 18, superviseToss: 2.6,
  /** phase 3 opens in a rage: plates locked (guarded, 0.3x) until a charge thunks into something solid, or 18 s */
  rage: 18,
  swipe: { windup: [0.6, 0.55, 0.45] as ByPhase, reach: 3.0, arc: 2.1, damage: 26, recover: 0.75, start: 2.7 },
  slam: { windup: [1.1, 1.05, 0.9] as ByPhase, radius: 4.2, damage: 40, recover: 1.6, start: 3.3 },
  charge: { aim: [0.75, 0.65, 0.55] as ByPhase, lock: 0.45, speed: 13, length: 15, halfWidth: 0.9, damage: 36, recover: 1.1, min: 4.5, max: 16 },
  toss: { windup: 0.75, flight: 1.05, radius: 2.1, damage: 30, recover: 0.7, min: 5, max: 18 },
  comboGap: 0.25, chaseGive: 2.6,
  /** seconds of you hiding out of sight (but on screen) before he lobs a crate over the cover */
  flushAfter: 4,
  /** seconds of chasing without starting an attack before he forces one (no dead zones) */
  stallAfter: 4,
  /** the radio call: two Basic-tier Hired Guns walk in after `delay` s and leave when the contract (s) runs out or he falls */
  hired: { delay: 4, contract: 35, hp: 70, gun: 'pocket_change', window: 1.2, cycle: 3, damage: 0.6 },
  /** the learnable patterns: he works through the list in order and loops (a step he can't do from here is skipped) */
  plans: {
    1: ['swipe', 'charge', 'swipe', 'slam'],
    2: ['toss', 'swipe', 'charge', 'slam', 'toss', 'charge'],
    3: ['charge2', 'combo', 'toss', 'combo', 'charge'],
  } as Record<BossPhase, readonly BossMove[]>,
  progressionItem: 'plantation_seal',
} as const;

export type BossState = 'patrol' | 'notice' | 'chase' | 'windup' | 'active' | 'recover' | 'stunned' | 'roar' | 'return' | 'down';
export type BossEvent =
  | { type: 'phase'; phase: BossPhase }
  | { type: 'windup'; attack: BossAttack; yaw: number; target: BossPoint; time: number; combo: boolean }
  | { type: 'lock'; attack: 'charge'; yaw: number }
  | { type: 'attack'; attack: BossAttack; yaw: number; target: BossPoint }
  | { type: 'stun'; kind: 'charge' | 'stagger' }
  | { type: 'skid' }
  | { type: 'radio' } | { type: 'spill' } | { type: 'lastWords' } | { type: 'down' };
export type BossBrain = {
  home: BossPoint; state: BossState; timer: number; phase: BossPhase; spotted: boolean; alerted: boolean;
  /** the plan step, the move it is on, the attack winding up or landing, what is left of a combo */
  step: number; move: BossMove; attack: BossAttack; queue: BossAttack[]; substitute: boolean;
  lockedYaw: number; target: BossPoint; locked: boolean; chaseT: number;
  introduced: boolean; poise: number; sinceHit: number; staggerAt: number; plated: number; supervise: number; rage: number; tossCd: number; stunKind: 'charge' | 'stagger' | null; pendingPhase: BossPhase | 0; lastWords: boolean;
  /** events raised outside stepBoss (a hit staggering him) wait here for the next step */
  pending: BossEvent[];
  stats: { attacks: Record<BossAttack, number>; stuns: { charge: number; stagger: number }; phaseAt: number[]; fightT: number; dealt: Record<'front' | 'back' | 'head' | 'stun' | 'melee', number> };
};
export type BossView = { hp: number; position: BossPoint; target: BossPoint; visible: boolean; onScreen: boolean; alive: boolean; escortsBusy?: boolean };

const distance = (left: BossPoint, right: BossPoint) => Math.hypot(left.x - right.x, left.z - right.z);
const yawTo = (from: BossPoint, to: BossPoint) => Math.atan2(to.x - from.x, to.z - from.z);
const MELEE: readonly BossMove[] = ['swipe', 'slam', 'combo'];
const brains = new WeakMap<object, BossBrain>();
/** ai/enemies.ts registers each boss so the damage hook (combat.ts -> bossDamage) can see his state */
export function registerBoss(enemy: object, brain: BossBrain) { brains.set(enemy, brain); }
export const brainOf = (enemy: object) => brains.get(enemy);

export function createBossBrain(home: BossPoint): BossBrain {
  return { home: { ...home }, state: 'patrol', timer: 0, phase: 1, spotted: false, alerted: false,
    step: 0, move: BOSS.plans[1][0], attack: 'swipe', queue: [], substitute: false, lockedYaw: 0, target: { ...home }, locked: false, chaseT: 0,
    introduced: false, poise: 0, sinceHit: 99, staggerAt: -99, plated: 0, supervise: 0, rage: 0, tossCd: 0, stunKind: null, pendingPhase: 0, lastWords: false, pending: [],
    stats: { attacks: { swipe: 0, slam: 0, charge: 0, toss: 0 }, stuns: { charge: 0, stagger: 0 }, phaseAt: [], fightT: 0, dealt: { front: 0, back: 0, head: 0, stun: 0, melee: 0 } } };
}
export function isBoss(enemy: { tag?: string }): boolean { return enemy.tag === BOSS.id; }
/** the phase his HP puts him in */
export function phaseFor(hp: number): BossPhase { return hp <= BOSS.hp * BOSS.phaseAt[1] ? 3 : hp <= BOSS.hp * BOSS.phaseAt[0] ? 2 : 1; }
/** windup length of an attack in a phase (charge = aim + lock) */
export function windupTime(attack: BossAttack, phase: BossPhase, combo = false): number {
  if (attack === 'swipe') return BOSS.swipe.windup[phase - 1];
  if (attack === 'slam') return combo ? BOSS.slam.windup[2] : BOSS.slam.windup[phase - 1];
  if (attack === 'charge') return BOSS.charge.aim[phase - 1] + BOSS.charge.lock;
  return BOSS.toss.windup;
}
/** combat.ts damage hook: the plates take 60% off front body hits (15% off his back and his thick skull; penetration cuts through), a
 *  stunned foreman takes 1.25x with the plates hanging loose, a supervising one (phase 2 opening, behind his crates)
 *  takes 0.3x, and every hit fills the stagger meter (not while he is mid-charge, mid-roar, down, or within 6 s of a
 *  stagger) */
/** Duckov's armour rule (BALANCE_RANGES: 2/(A+2), penetration subtracts from A): plates are armour 3 on his front
 *  (0.4 at pen 0, 0.5 for the Kingpin's pen 1), 0.35 on his back and skull (0.85, gone at pen 1) */
export const plateFactor = (armor: number, pen = 0) => 2 / (Math.max(0, armor - pen) + 2);
export function bossDamage(enemy: { tag?: string; state?: string; face?: number; hp?: number }, damage: number, hit: 'head' | 'body' = 'body', by = 'pistol', dir?: { x: number; z: number }, pen = 0): number {
  if (!isBoss(enemy)) return damage;
  const brain = brains.get(enemy);
  let n = damage, plated = false;
  if (brain?.state === 'stunned') n *= BOSS.stunBonus;
  else if (by === 'briefcase') n *= 1 - BOSS.plates.briefcase;
  else if (hit === 'head') n *= plateFactor(BOSS.plates.head, pen);
  else {
    // the shot comes from -dir; inside his front arc it meets the plates
    const front = !dir || enemy.face === undefined || -(dir.x * Math.sin(enemy.face) + dir.z * Math.cos(enemy.face)) / (Math.hypot(dir.x, dir.z) || 1) > Math.cos(BOSS.plates.arc);
    n *= plateFactor(front ? BOSS.plates.front : BOSS.plates.back, pen);
    if (brain && front) brain.plated++;
    plated = front;
  }
  if (brain && bossGuarded(brain)) n *= BOSS.guarded;
  // the phase mark holds: damage past the next threshold is lost until the phase change has played
  if (brain && enemy.hp !== undefined && brain.phase < 3) { const mark = BOSS.hp * BOSS.phaseAt[brain.phase - 1]; n = Math.max(0.0001, Math.min(n, enemy.hp - mark)); }
  if (brain) brain.stats.dealt[brain.state === 'stunned' ? 'stun' : by === 'briefcase' ? 'melee' : hit === 'head' ? 'head' : plated ? 'front' : 'back'] += n;
  if (brain && !['down', 'stunned', 'roar', 'active', 'return'].includes(brain.state) && brain.stats.fightT >= brain.staggerAt + BOSS.staggerLock) {
    brain.poise += n * (by === 'briefcase' ? 2 : 1) * (plated ? 0.3 : 1); brain.sinceHit = 0;
    if (brain.poise >= BOSS.poise) stun(brain, 'stagger');
  } else if (brain) brain.sinceHit = 0;
  return n;
}
export function enemyHearingRange(enemy: { tag?: string }, radius: number): number { return radius * (isBoss(enemy) ? BOSS.hearing : 1); }
/** his pockets (the KO payoff, BOSS_FINDINGS "drop table"): the workshop seal (progression), the official ledger with his
 *  bonk tally and the banana-bread recipes on the back, a 50% Machined Part (Hostile Takeover progress: Sal wants two;
 *  the gun itself is that job's blueprint). No boomerang (he no longer throws one) and no honey: npm run sim keeps the boss
 *  route's haul and Sal's 300-haul wager at their old odds (a 10% rare-pistol roll took the wager to EV 1.06) */
export function bossPockets(rng: () => number): string[] {
  return [BOSS.progressionItem, 'note_foreman_tally', ...(rng() < 0.5 ? ['machine_parts'] : [])];
}
function stun(brain: BossBrain, kind: 'charge' | 'stagger') {
  brain.state = 'stunned'; brain.stunKind = kind; brain.timer = kind === 'charge' ? BOSS.chargeStun : BOSS.staggerTime;
  brain.queue = []; brain.poise = 0; brain.locked = false; brain.stats.stuns[kind]++; if (kind === 'stagger') brain.staggerAt = brain.stats.fightT;
  brain.pending.push({ type: 'stun', kind });
}
/** ai/bossfight.ts: the charge ran into something solid */
export function bossChargeBlocked(brain: BossBrain) { if (brain.state === 'active' && brain.attack === 'charge') { stun(brain, 'charge'); brain.rage = 0; } }
/** begin an attack's wind-up: the target and yaw lock now (he faces it), so what you see is what lands */
function startWindup(brain: BossBrain, attack: BossAttack, view: BossView, events: BossEvent[], combo = false) {
  brain.state = 'windup'; brain.attack = attack; brain.chaseT = 0; brain.locked = attack !== 'charge';
  brain.lockedYaw = yawTo(view.position, view.target);
  brain.target = attack === 'slam' ? { ...view.position } : { ...view.target };
  brain.timer = windupTime(attack, brain.phase, combo);
  events.push({ type: 'windup', attack, yaw: brain.lockedYaw, target: { ...brain.target }, time: brain.timer, combo });
}
function nextMove(brain: BossBrain) { const plan = BOSS.plans[brain.phase]; brain.move = plan[brain.step % plan.length]; }
function finishMove(brain: BossBrain) { if (!brain.substitute) brain.step++; brain.substitute = false; nextMove(brain); }
function beginMove(brain: BossBrain, move: BossMove, view: BossView, events: BossEvent[]) {
  if (move === 'combo') { brain.queue = ['swipe', 'slam']; startWindup(brain, 'swipe', view, events, true); }
  else if (move === 'charge2') { brain.queue = ['charge']; startWindup(brain, 'charge', view, events); }
  else startWindup(brain, move, view, events);
}
const rangedFits = (move: BossMove, d: number) => move === 'toss' ? d >= BOSS.toss.min && d <= BOSS.toss.max : d >= BOSS.charge.min && d <= BOSS.charge.max;
const meleeFits = (move: BossMove, d: number) => d <= (move === 'slam' ? BOSS.slam.start : BOSS.swipe.start);

export function stepBoss(brain: BossBrain, view: BossView, dt: number): BossEvent[] {
  const events: BossEvent[] = brain.pending.splice(0);
  if (!Number.isFinite(dt) || dt < 0) return events;
  if (view.hp <= 0) { if (brain.state !== 'down') events.push({ type: 'down' }); brain.state = 'down'; return events; }
  if (brain.state === 'down') return events;
  if (view.visible && view.onScreen) brain.spotted = true;
  // phase thresholds: a wind-up is cancelled by the roar; a charge in flight and a stun play out first
  const want = phaseFor(view.hp);
  if (want > brain.phase && !brain.pendingPhase) brain.pendingPhase = want;
  if (!brain.lastWords && view.hp <= BOSS.hp * BOSS.lastWordsAt) { brain.lastWords = true; events.push({ type: 'lastWords' }); }
  const targetDistance = distance(view.position, view.target);
  const outside = distance(view.target, brain.home) > BOSS.leash || distance(view.position, brain.home) > BOSS.leash;
  if (!view.alive || outside) {
    if (brain.state !== 'return') { brain.state = 'return'; brain.timer = 0; brain.queue = []; brain.locked = false; brain.poise = 0; brain.supervise = 0; brain.rage = 0; } // home cools his temper: no guard carries over
    brain.alerted = false; return events;
  }
  brain.timer = Math.max(0, brain.timer - dt);
  brain.rage = Math.max(0, brain.rage - dt);
  brain.sinceHit += dt;
  if (brain.sinceHit > BOSS.poiseDelay) brain.poise = Math.max(0, brain.poise - BOSS.poiseDrain * dt);
  if (!['patrol', 'notice', 'return'].includes(brain.state)) brain.stats.fightT += dt;
  if (brain.pendingPhase && ['chase', 'windup', 'recover', 'stunned'].includes(brain.state)) {
    brain.phase = brain.pendingPhase; brain.pendingPhase = 0; brain.stats.phaseAt.push(brain.stats.fightT);
    brain.state = 'roar'; brain.timer = BOSS.roarTime; brain.queue = []; brain.locked = false; brain.step = 0; brain.substitute = false; brain.stunKind = null; nextMove(brain);
    if (brain.phase === 2) { brain.supervise = BOSS.supervise; brain.tossCd = 1.5; /* counts down after the roar */ }
    if (brain.phase === 3) brain.rage = BOSS.rage + BOSS.roarTime;
    events.push({ type: 'phase', phase: brain.phase }, { type: brain.phase === 2 ? 'radio' : 'spill' });
    return events;
  }
  switch (brain.state) {
    case 'patrol':
      if ((view.visible && targetDistance <= BOSS.sight) || brain.alerted) { brain.state = 'notice'; brain.timer = BOSS.reaction; }
      break;
    case 'notice': if (brain.timer <= 0) { if (!brain.introduced) { brain.introduced = true; brain.state = 'roar'; brain.timer = BOSS.introTime; } else { brain.state = 'chase'; brain.chaseT = 0; } nextMove(brain); } break;
    case 'return': if (distance(view.position, brain.home) < 1) { brain.state = 'patrol'; brain.timer = 0; } break;
    case 'roar': if (brain.timer <= 0) { brain.state = 'chase'; brain.chaseT = 0; } break;
    case 'chase': {
      brain.chaseT += dt;
      if (brain.supervise > 0) {
        // supervising (phase 2 opening): crates from his end of the yard, a swipe if you walk up to him
        brain.supervise -= dt; brain.tossCd -= dt;
        if (!view.visible || !view.onScreen) break;
        if (targetDistance <= BOSS.swipe.start) { brain.substitute = true; beginMove(brain, 'swipe', view, events); }
        else if (brain.tossCd <= 0 && rangedFits('toss', targetDistance)) { brain.substitute = true; brain.tossCd = BOSS.superviseToss; beginMove(brain, 'toss', view, events); }
        break;
      }
      if (!view.visible && view.onScreen && !view.escortsBusy && brain.chaseT > BOSS.flushAfter && targetDistance >= 3 && targetDistance <= BOSS.toss.max) {
        brain.substitute = brain.move !== 'toss'; beginMove(brain, 'toss', view, events); break; // you've been behind cover a while: he lobs a crate over it (marked like any toss)
      }
      if (!view.visible || !view.onScreen || view.escortsBusy) break;
      // a chase that starts nothing for 4 s (you're in a nook he can't path into, in the gap between pound and charge
      // range): the pound if you're inside its ring, else a crate lobbed on you, marked as always
      if (brain.chaseT > BOSS.stallAfter) {
        if (targetDistance <= BOSS.slam.radius - 0.3) { brain.substitute = brain.move !== 'slam'; beginMove(brain, 'slam', view, events); break; }
        if (targetDistance >= 2.5 && targetDistance <= BOSS.toss.max) { brain.substitute = brain.move !== 'toss'; beginMove(brain, 'toss', view, events); break; }
      }
      let move = brain.move;
      if (!MELEE.includes(move) && !rangedFits(move, targetDistance) && targetDistance < BOSS.charge.min) { finishMove(brain); move = brain.move; }
      if (MELEE.includes(move)) {
        if (meleeFits(move, targetDistance)) { beginMove(brain, move, view, events); break; }
        if (brain.chaseT > BOSS.chaseGive * 0.6 && targetDistance < BOSS.charge.min && targetDistance <= BOSS.slam.radius - 0.3) {
          brain.substitute = move !== 'slam'; beginMove(brain, 'slam', view, events); break; // you keep backing off just out of reach: the ground pound covers it
        }
        if (brain.chaseT > BOSS.chaseGive && targetDistance >= BOSS.charge.min) {
          // you kept out of reach: he closes the gap his way (phase 1 charges; later he alternates crates and charges)
          const sub: BossMove = brain.phase === 1 || brain.stats.attacks.toss > brain.stats.attacks.charge ? 'charge' : 'toss';
          if (rangedFits(sub, targetDistance)) { brain.substitute = true; beginMove(brain, sub, view, events); }
        }
      } else if (rangedFits(move, targetDistance)) beginMove(brain, move, view, events);
      else if (targetDistance <= BOSS.swipe.start) { brain.substitute = true; beginMove(brain, 'swipe', view, events); }
      break;
    }
    case 'windup':
      if (brain.attack === 'charge' && !brain.locked) {
        brain.lockedYaw = yawTo(view.position, view.target); brain.target = { ...view.target }; // the lane tracks you, then locks
        if (brain.timer <= BOSS.charge.lock) { brain.locked = true; events.push({ type: 'lock', attack: 'charge', yaw: brain.lockedYaw }); }
      }
      if (brain.timer <= 0) {
        brain.stats.attacks[brain.attack]++;
        events.push({ type: 'attack', attack: brain.attack, yaw: brain.lockedYaw, target: { ...brain.target } });
        if (brain.attack === 'charge') { brain.state = 'active'; brain.timer = BOSS.charge.length / BOSS.charge.speed; }
        else if (brain.queue.length) { brain.state = 'recover'; brain.timer = BOSS.comboGap; }
        else { brain.state = 'recover'; brain.timer = BOSS[brain.attack].recover; finishMove(brain); }
      }
      break;
    case 'active': // the charge: ai/bossfight.ts moves him and calls bossChargeBlocked() when he meets something solid
      if (brain.timer <= 0) {
        events.push({ type: 'skid' });
        if (brain.queue.length) { brain.queue.shift(); brain.state = 'windup'; brain.attack = 'charge'; brain.locked = false; brain.timer = BOSS.charge.aim[2] - 0.05 + BOSS.charge.lock;
          brain.lockedYaw = yawTo(view.position, view.target); events.push({ type: 'windup', attack: 'charge', yaw: brain.lockedYaw, target: { ...view.target }, time: brain.timer, combo: true }); }
        else { brain.state = 'recover'; brain.timer = BOSS.charge.recover; finishMove(brain); }
      }
      break;
    case 'recover':
      if (brain.timer <= 0) {
        const next = brain.queue.shift();
        if (next) startWindup(brain, next, view, events, true);
        else { brain.state = 'chase'; brain.chaseT = 0; }
      }
      break;
    case 'stunned':
      if (brain.timer <= 0) { brain.stunKind = null; brain.state = 'recover'; brain.timer = 0.3; if (brain.attack === 'charge' || brain.queue.length) finishMove(brain); brain.queue = []; }
      break;
  }
  return events;
}
/** escort slots: never while he winds up or lands a hit (you only read one telegraph at a time); otherwise the two take
 *  turns, 1.4 s each of every 2.4 s, so one at most is ever throwing */
export function escortMayAttack(brain: BossBrain, index: number, time: number): boolean {
  if (brain.state === 'down') return Math.floor(time / 2.4) % 2 === index && time % 2.4 < 0.8;
  if (!['chase', 'recover', 'stunned', 'roar'].includes(brain.state)) return false;
  return Math.floor(time / 2.4) % 2 === index && time % 2.4 < 1.4;
}
/** the Hired Guns and escorts hold fire while he telegraphs (fairness: one threat to read at a time) */
/** guarded = taking 0.3x: supervising his Hired Guns (phase 2 opening) or raging (phase 3 opening); never while stunned */
export const bossGuarded = (brain: BossBrain) => brain.state !== 'stunned' && (brain.supervise > 0 || brain.rage > 0);
export const bossTelegraphing = (brain: BossBrain) => brain.state === 'windup' || brain.state === 'active';
export function bossMarker(brain: BossBrain, position: BossPoint) {
  return { id: BOSS.id, label: BOSS.name, kind: brain.state === 'down' ? 'defeated' : brain.spotted ? 'boss' : 'danger-area',
    x: brain.spotted ? position.x : brain.home.x, z: brain.spotted ? position.z : brain.home.z,
    radius: brain.spotted ? 0 : BOSS.leash, spotted: brain.spotted };
}
/** pure geometry the fight and the fixtures share: is a point inside an attack's hit area */
export function inAttackArea(attack: BossAttack, at: BossPoint, yaw: number, target: BossPoint, p: BossPoint, pad = 0): boolean {
  if (attack === 'slam') return distance(at, p) <= BOSS.slam.radius + pad;
  if (attack === 'toss') return distance(target, p) <= BOSS.toss.radius + pad;
  if (attack === 'swipe') {
    const d = distance(at, p); if (d > BOSS.swipe.reach + pad) return false;
    const off = Math.atan2(Math.sin(yawTo(at, p) - yaw), Math.cos(yawTo(at, p) - yaw));
    return d < 0.9 || Math.abs(off) <= BOSS.swipe.arc / 2 + (pad > 0 ? 0.25 : 0);
  }
  // charge lane: along yaw from `at`, length, half width
  const fx = Math.sin(yaw), fz = Math.cos(yaw), dx = p.x - at.x, dz = p.z - at.z, along = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx);
  return along >= -0.5 && along <= BOSS.charge.length + pad && side <= BOSS.charge.halfWidth + 0.45 + pad;
}
