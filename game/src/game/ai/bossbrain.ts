// The foreman's state machine (ai/boss.ts is the facade): one step per frame from what he can see to what he does,
// raising events ai/bossfight.ts shows. Rules and types: ai/bossrules.ts; numbers: ai/bossdata.ts.
import { BOSS, type BossAttack, type BossMove } from "./bossdata";
import { distance, phaseFor, windupTime, yawTo } from "./bossrules";
import type { BossBrain, BossEvent, BossState, BossView } from "./bossrules";

const MELEE: readonly BossMove[] = ["swipe", "slam", "combo"];
const FIGHTING: readonly BossState[] = ["chase", "windup", "active", "recover", "stunned", "roar"];
const PHASE_CAN_START: readonly BossState[] = ["chase", "windup", "recover", "stunned"];

// ---------------------------------------------------------------- moves
/** begin an attack's wind-up: the target and yaw lock now (he faces it), so what you see is what lands */
function startWindup(brain: BossBrain, attack: BossAttack, view: BossView, events: BossEvent[], combo = false) {
  brain.state = "windup";
  brain.attack = attack;
  brain.chaseT = 0;
  brain.locked = attack !== "charge";
  brain.lockedYaw = yawTo(view.position, view.target);
  brain.target = attack === "slam" ? { ...view.position } : { ...view.target };
  brain.timer = windupTime(attack, brain.phase, combo);
  events.push({ type: "windup", attack, yaw: brain.lockedYaw, target: { ...brain.target }, time: brain.timer, combo });
}
function nextMove(brain: BossBrain) {
  const plan = BOSS.plans[brain.phase];
  brain.move = plan[brain.step % plan.length];
}
function finishMove(brain: BossBrain) {
  if (!brain.substitute) brain.step++;
  brain.substitute = false;
  nextMove(brain);
}
function beginMove(brain: BossBrain, move: BossMove, view: BossView, events: BossEvent[]) {
  if (move === "combo") {
    brain.queue = ["swipe", "slam"];
    startWindup(brain, "swipe", view, events, true);
  } else if (move === "charge2") {
    brain.queue = ["charge"];
    startWindup(brain, "charge", view, events);
  } else startWindup(brain, move, view, events);
}
/** a move instead of the plan's (it doesn't advance the pattern unless it is the plan's own move) */
function substitute(brain: BossBrain, move: BossMove, view: BossView, events: BossEvent[]) {
  brain.substitute = brain.move !== move;
  beginMove(brain, move, view, events);
}
/** a move outside the plan altogether (never advances the pattern) */
function offPlan(brain: BossBrain, move: BossMove, view: BossView, events: BossEvent[]) {
  brain.substitute = true;
  beginMove(brain, move, view, events);
}
function rangedFits(move: BossMove, d: number) {
  if (move === "toss") return d >= BOSS.toss.min && d <= BOSS.toss.max;
  return d >= BOSS.charge.min && d <= BOSS.charge.max;
}
const meleeFits = (move: BossMove, d: number) => d <= (move === "slam" ? BOSS.slam.start : BOSS.swipe.start);

// ---------------------------------------------------------------- the step
/** one step of his brain. The returned events list is brain.out, reused every step: read it before the next one */
export function stepBoss(brain: BossBrain, view: BossView, dt: number): BossEvent[] {
  const events = brain.out;
  events.length = 0;
  for (const ev of brain.pending) events.push(ev);
  brain.pending.length = 0;
  if (!Number.isFinite(dt) || dt < 0) return events;
  if (view.hp <= 0) {
    if (brain.state !== "down") events.push({ type: "down" });
    brain.state = "down";
    return events;
  }
  if (brain.state === "down") return events;
  if (view.visible && view.onScreen) brain.spotted = true;
  notePhase(brain, view, events);
  if (leashed(brain, view)) return events;
  tick(brain, dt);
  if (startPhase(brain, events)) return events;
  const d = distance(view.position, view.target);
  if (brain.state === "patrol") patrol(brain, view, d);
  else if (brain.state === "notice") notice(brain);
  else if (brain.state === "return") goingHome(brain, view);
  else if (brain.state === "roar") roar(brain);
  else if (brain.state === "chase") chase(brain, view, d, dt, events);
  else if (brain.state === "windup") windup(brain, view, events);
  else if (brain.state === "active") charging(brain, view, events);
  else if (brain.state === "recover") recover(brain, view, events);
  else if (brain.state === "stunned") stunned(brain);
  return events;
}
/** phase thresholds wait until he can roar; his last words come once */
function notePhase(brain: BossBrain, view: BossView, events: BossEvent[]) {
  const want = phaseFor(view.hp);
  if (want > brain.phase && !brain.pendingPhase) brain.pendingPhase = want;
  if (brain.lastWords || view.hp > BOSS.hp * BOSS.lastWordsAt) return;
  brain.lastWords = true;
  events.push({ type: "lastWords" });
}
/** past the leash (or you're down): home, attacks cancelled, temper cooled (no guard carries over) */
function leashed(brain: BossBrain, view: BossView): boolean {
  const outside = distance(view.target, brain.home) > BOSS.leash || distance(view.position, brain.home) > BOSS.leash;
  if (view.alive && !outside) return false;
  if (brain.state !== "return") {
    brain.state = "return";
    brain.timer = 0;
    brain.queue = [];
    brain.locked = false;
    brain.poise = 0;
    brain.supervise = 0;
    brain.rage = 0;
  }
  brain.alerted = false;
  return true;
}
function tick(brain: BossBrain, dt: number) {
  brain.timer = Math.max(0, brain.timer - dt);
  brain.rage = Math.max(0, brain.rage - dt);
  brain.sinceHit += dt;
  if (brain.sinceHit > BOSS.poiseDelay) brain.poise = Math.max(0, brain.poise - BOSS.poiseDrain * dt);
  if (FIGHTING.includes(brain.state)) brain.stats.fightT += dt;
}
/** a wind-up is cancelled by the roar; a charge in flight plays out first */
function startPhase(brain: BossBrain, events: BossEvent[]): boolean {
  if (!brain.pendingPhase || !PHASE_CAN_START.includes(brain.state)) return false;
  brain.phase = brain.pendingPhase;
  brain.pendingPhase = 0;
  brain.stats.phaseAt.push(brain.stats.fightT);
  brain.state = "roar";
  brain.timer = BOSS.roarTime;
  brain.queue = [];
  brain.locked = false;
  brain.step = 0;
  brain.substitute = false;
  brain.stunKind = null;
  nextMove(brain);
  if (brain.phase === 2) {
    brain.supervise = BOSS.supervise;
    brain.tossCd = 1.5; // counts down once the roar is over
  }
  if (brain.phase === 3) brain.rage = BOSS.rage + BOSS.roarTime;
  events.push({ type: "phase", phase: brain.phase }, { type: brain.phase === 2 ? "radio" : "spill" });
  return true;
}
function patrol(brain: BossBrain, view: BossView, d: number) {
  if (!(view.visible && d <= BOSS.sight) && !brain.alerted) return;
  brain.state = "notice";
  brain.timer = BOSS.reaction;
}
function notice(brain: BossBrain) {
  if (brain.timer > 0) return;
  if (!brain.introduced) {
    brain.introduced = true;
    brain.state = "roar";
    brain.timer = BOSS.introTime;
  } else {
    brain.state = "chase";
    brain.chaseT = 0;
  }
  nextMove(brain);
}
function goingHome(brain: BossBrain, view: BossView) {
  if (distance(view.position, brain.home) >= 1) return;
  brain.state = "patrol";
  brain.timer = 0;
}
function roar(brain: BossBrain) {
  if (brain.timer > 0) return;
  brain.state = "chase";
  brain.chaseT = 0;
}
function chase(brain: BossBrain, view: BossView, d: number, dt: number, events: BossEvent[]) {
  brain.chaseT += dt;
  if (brain.supervise > 0) {
    supervising(brain, view, d, dt, events);
    return;
  }
  const hidden = !view.visible && view.onScreen && !view.escortsBusy;
  if (hidden && brain.chaseT > BOSS.flushAfter && d >= 3 && d <= BOSS.toss.max) {
    substitute(brain, "toss", view, events); // you've hidden a while: a crate over the cover
    return;
  }
  if (!view.visible || !view.onScreen || view.escortsBusy) return;
  if (brain.chaseT > BOSS.stallAfter && forceAttack(brain, view, d, events)) return;
  let move = brain.move;
  if (!MELEE.includes(move) && !rangedFits(move, d) && d < BOSS.charge.min) {
    finishMove(brain);
    move = brain.move;
  }
  if (MELEE.includes(move)) chaseToMelee(brain, view, d, move, events);
  else if (rangedFits(move, d)) beginMove(brain, move, view, events);
  else if (d <= BOSS.swipe.start) offPlan(brain, "swipe", view, events);
}
/** supervising (phase 2 opening): crates from his end of the yard, a swipe if you walk up to him */
function supervising(brain: BossBrain, view: BossView, d: number, dt: number, events: BossEvent[]) {
  brain.supervise -= dt;
  brain.tossCd -= dt;
  if (!view.visible || !view.onScreen) return;
  if (d <= BOSS.swipe.start) {
    offPlan(brain, "swipe", view, events);
  } else if (brain.tossCd <= 0 && rangedFits("toss", d)) {
    brain.tossCd = BOSS.superviseToss;
    offPlan(brain, "toss", view, events);
  }
}
/** a chase that started nothing for stallAfter s (you're in a nook he can't path into, between pound and charge
 *  range): the pound if you're inside its ring, else a crate lobbed on you */
function forceAttack(brain: BossBrain, view: BossView, d: number, events: BossEvent[]): boolean {
  if (d <= BOSS.slam.radius - 0.3) {
    substitute(brain, "slam", view, events);
    return true;
  }
  if (d < 2.5 || d > BOSS.toss.max) return false;
  substitute(brain, "toss", view, events);
  return true;
}
function chaseToMelee(brain: BossBrain, view: BossView, d: number, move: BossMove, events: BossEvent[]) {
  if (meleeFits(move, d)) {
    beginMove(brain, move, view, events);
    return;
  }
  // you keep backing off just out of reach: the ground pound covers it
  if (brain.chaseT > BOSS.chaseGive * 0.6 && d < BOSS.charge.min && d <= BOSS.slam.radius - 0.3) {
    substitute(brain, "slam", view, events);
    return;
  }
  if (brain.chaseT <= BOSS.chaseGive || d < BOSS.charge.min) return;
  // you kept out of reach: he closes the gap his way (phase 1 charges; later he alternates crates and charges)
  const tossedMore = brain.stats.attacks.toss > brain.stats.attacks.charge;
  const sub: BossMove = brain.phase === 1 || tossedMore ? "charge" : "toss";
  if (rangedFits(sub, d)) offPlan(brain, sub, view, events);
}
function windup(brain: BossBrain, view: BossView, events: BossEvent[]) {
  if (brain.attack === "charge" && !brain.locked) {
    brain.lockedYaw = yawTo(view.position, view.target); // the charge tracks you, then locks
    brain.target = { ...view.target };
    if (brain.timer <= BOSS.charge.lock) {
      brain.locked = true;
      events.push({ type: "lock", attack: "charge", yaw: brain.lockedYaw });
    }
  }
  if (brain.timer > 0) return;
  brain.stats.attacks[brain.attack]++;
  events.push({ type: "attack", attack: brain.attack, yaw: brain.lockedYaw, target: { ...brain.target } });
  if (brain.attack === "charge") {
    brain.state = "active";
    brain.timer = BOSS.charge.length / BOSS.charge.speed;
  } else if (brain.queue.length) {
    brain.state = "recover";
    brain.timer = BOSS.comboGap;
  } else {
    brain.state = "recover";
    brain.timer = BOSS[brain.attack].recover;
    finishMove(brain);
  }
}
/** the charge itself: ai/bossfight.ts moves him and calls bossChargeBlocked() when he meets something solid */
function charging(brain: BossBrain, view: BossView, events: BossEvent[]) {
  if (brain.timer > 0) return;
  events.push({ type: "skid" });
  if (!brain.queue.length) {
    brain.state = "recover";
    brain.timer = BOSS.charge.recover;
    finishMove(brain);
    return;
  }
  // the double charge: the second aims quicker
  brain.queue.shift();
  brain.state = "windup";
  brain.attack = "charge";
  brain.locked = false;
  brain.timer = BOSS.charge.aim[2] - 0.05 + BOSS.charge.lock;
  brain.lockedYaw = yawTo(view.position, view.target);
  events.push({
    type: "windup",
    attack: "charge",
    yaw: brain.lockedYaw,
    target: { ...view.target },
    time: brain.timer,
    combo: true,
  });
}
function recover(brain: BossBrain, view: BossView, events: BossEvent[]) {
  if (brain.timer > 0) return;
  const next = brain.queue.shift();
  if (next) {
    startWindup(brain, next, view, events, true);
    return;
  }
  brain.state = "chase";
  brain.chaseT = 0;
}
function stunned(brain: BossBrain) {
  if (brain.timer > 0) return;
  brain.stunKind = null;
  brain.state = "recover";
  brain.timer = 0.3;
  if (brain.attack === "charge" || brain.queue.length) finishMove(brain);
  brain.queue = [];
}
