// The foreman's state machine (ai/boss.ts is the facade): one step per frame from what he can see to what he does,
// raising events ai/bossfight.ts shows. Rules and types: ai/bossrules.ts; numbers: ai/bossdata.ts; the moveset and why
// each move exists: research/look/boss/FOREMAN_V2.md.
import { BOSS, type BossAttack, type BossMove } from "./bossdata";
import { distance, ledTarget, patience, phaseFor, searchTime, windupTime, yawTo } from "./bossrules";
import type { BossBrain, BossEvent, BossState, BossView } from "./bossrules";

const FIGHTING: readonly BossState[] = ["chase", "fetch", "windup", "active", "recover", "stunned", "roar"];
const PHASE_CAN_START: readonly BossState[] = ["chase", "search", "fetch", "windup", "recover", "stunned"];
/** the attacks a chain is made of, first to last */
const CHAIN: Partial<Record<BossMove, readonly BossAttack[]>> = {
  double: ["swipe", "swipe2"],
  triple: ["swipe", "swipe2", "slam"],
  charge2: ["charge", "charge"],
  leapPound: ["leap"],
};
/** the attacks that leave him open while he recovers (the windows, BOSS.openBonus) */
const OPENS: readonly BossAttack[] = ["swipe2", "slam", "leap", "charge"];
/** wind-ups that follow you until they let go (the charge until its lock, the leap until he leaves the ground) */
const TRACKS: readonly BossAttack[] = ["charge", "leap"];

// ---------------------------------------------------------------- moves
/** begin an attack's wind-up: the target and yaw lock now (he faces it), so what you see is what lands. The charge
 *  and the leap keep following you through theirs */
function startWindup(brain: BossBrain, attack: BossAttack, view: BossView, events: BossEvent[], combo = false) {
  brain.state = "windup";
  brain.attack = attack;
  brain.chaseT = 0;
  brain.open = false;
  brain.locked = !TRACKS.includes(attack);
  brain.lockedYaw = yawTo(view.position, view.target);
  brain.target = aimPoint(brain, attack, view);
  brain.timer = windupTime(attack, brain.phase, combo);
  events.push({ type: "windup", attack, yaw: brain.lockedYaw, target: { ...brain.target }, time: brain.timer, combo });
}
/** where an attack lands: round his own fists, where you stand, or ahead of the way you're going */
function aimPoint(brain: BossBrain, attack: BossAttack, view: BossView) {
  if (attack === "slam") return { x: view.position.x, z: view.position.z };
  if (attack === "drum") return ledTarget(view, BOSS.toss.lead, BOSS.toss.leadMax);
  if (attack === "toss" && brain.phase >= 2) return ledTarget(view, BOSS.toss.lead, BOSS.toss.leadMax);
  return { x: view.target.x, z: view.target.z };
}
function nextMove(brain: BossBrain) {
  const plan = BOSS.plans[brain.phase];
  brain.move = plan[brain.step % plan.length];
}
function finishMove(brain: BossBrain) {
  brain.busy = false;
  if (!brain.substitute) brain.step++;
  brain.substitute = false;
  nextMove(brain);
}
function beginMove(brain: BossBrain, move: BossMove, view: BossView, events: BossEvent[]) {
  brain.lastMove = move;
  brain.busy = true;
  brain.landWave = move === "leapPound";
  if (move === "spill") {
    brain.state = "fetch";
    brain.timer = BOSS.drum.fetchMax;
    brain.chaseT = 0;
    brain.target = { ...view.drum! };
    return;
  }
  const chain = CHAIN[move];
  if (!chain) {
    startWindup(brain, move as BossAttack, view, events);
    return;
  }
  brain.queue = chain.slice(1);
  startWindup(brain, chain[0], view, events, move !== "leapPound" && move !== "charge2");
}
/** a move outside the plan altogether (never advances the pattern) */
function offPlan(brain: BossBrain, move: BossMove, view: BossView, events: BossEvent[]) {
  brain.substitute = true;
  beginMove(brain, move, view, events);
}
/** he only charges down an open lane, in his yard too: with something solid between you he picks another move (a
 *  kiting player drew 19 charges, all 19 into yard clutter, FOREMAN_V2.md). Baiting him into what stands behind you
 *  still works: the sweep stops at your near side */
const laneOpen = (view: BossView) => !view.laneClear || view.laneClear();
const between = (d: number, r: { min: number; max: number }) => d >= r.min && d <= r.max;
/** can he start this move from where you both stand */
function fits(move: BossMove, view: BossView, d: number): boolean {
  if (move === "double" || move === "triple") return d <= BOSS.swipe.start;
  if (move === "slam") return d <= BOSS.slam.start;
  if (move === "charge" || move === "charge2") return between(d, BOSS.charge) && laneOpen(view);
  if (move === "leap" || move === "leapPound") return between(d, BOSS.leap);
  if (move === "toss") return view.inYard && between(d, BOSS.toss);
  return view.inYard && !!view.drum && between(d, BOSS.drum);
}
/** the next step of the pattern that fits where you stand, never the move he did last unless it is the only one;
 *  the steps passed over are skipped. Null when nothing fits (you're too far: he keeps walking) */
function pickMove(brain: BossBrain, view: BossView, d: number): BossMove | null {
  const plan = BOSS.plans[brain.phase];
  let repeat = -1;
  for (let i = 0; i < plan.length; i++) {
    const move = plan[(brain.step + i) % plan.length];
    if (!fits(move, view, d)) continue;
    if (move === brain.lastMove && plan.length > 1) {
      if (repeat < 0) repeat = i;
      continue;
    }
    brain.step += i;
    return move;
  }
  // only a repeat fits (or nothing): a plain move of another kind first, so no stretch of the fight is one move
  const other = outOfPattern(brain, view, d);
  if (other && FAMILY[other] !== FAMILY[brain.lastMove ?? "spill"]) return other;
  if (repeat < 0) return other;
  brain.step += repeat;
  return plan[brain.step % plan.length];
}
/** moves that read as the same thing to the player */
const FAMILY: Record<BossMove, string> = {
  double: "swing",
  triple: "swing",
  slam: "pound",
  charge: "charge",
  charge2: "charge",
  leap: "leap",
  leapPound: "leap",
  toss: "crate",
  spill: "drum",
};
/** a plain move from outside the pattern, of another kind than his last where one fits. He comes to you with a
 *  leap, from as close as BOSS.flushMin u (which also gets him off whatever he is wedged on), or pounds. It serves
 *  when nothing in the phase's pattern reaches you (phase 3 between his swing and his charge: he stood 4 u from a
 *  player for 200 s) and when the pattern would only repeat itself (leap after leap at mid range, 95 pounds running
 *  from a spot he couldn't leave) */
function outOfPattern(brain: BossBrain, view: BossView, d: number): BossMove | null {
  const last = FAMILY[brain.lastMove ?? "spill"];
  const leap = between(d, { min: BOSS.flushMin, max: BOSS.leap.max });
  const pound = fits("slam", view, d);
  if (leap && last !== "leap") return "leap";
  if (pound && last !== "pound") return "slam";
  return leap ? "leap" : pound ? "slam" : null;
}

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
  if (brain.spotted && FIGHTING.includes(brain.state)) brain.hunting = true;
  notePhase(brain, view, events);
  if (homeward(brain, view)) return events;
  track(brain, view, dt, events);
  tick(brain, dt);
  if (startPhase(brain, events)) return events;
  const d = distance(view.position, view.target);
  if (brain.state === "patrol") patrol(brain, view, d);
  else if (brain.state === "notice") notice(brain);
  else if (brain.state === "return") goingHome(brain, view);
  else if (brain.state === "roar") roar(brain);
  else if (brain.state === "chase") chase(brain, view, d, dt, events);
  else if (brain.state === "search") search(brain, view, events);
  else if (brain.state === "fetch") fetch(brain, view, events);
  else if (brain.state === "windup") windup(brain, view, events);
  else if (brain.state === "active") active(brain, view, events);
  else if (brain.state === "recover") recover(brain, view, events);
  else if (brain.state === "stunned") stunned(brain);
  return events;
}
/** phase thresholds wait until he can roar; his last words come once */
function notePhase(brain: BossBrain, view: BossView, events: BossEvent[]) {
  const max = view.maxHp ?? BOSS.hp,
    want = phaseFor(view.hp, max);
  if (want > brain.phase && !brain.pendingPhase) brain.pendingPhase = want;
  if (brain.lastWords || view.hp > max * BOSS.lastWordsAt) return;
  brain.lastWords = true;
  events.push({ type: "lastWords" });
}
/** home, attacks cancelled, when you're down (all of you, in co-op), when his search has run out (hunting is off),
 *  or when something he never saw drew him past his yard. On the way home he still has eyes: seeing you starts the
 *  hunt again */
function homeward(brain: BossBrain, view: BossView): boolean {
  if (!view.alive) brain.hunting = false;
  const yard = BOSS.yard;
  const strayed = distance(view.target, brain.home) > yard || distance(view.position, brain.home) > yard;
  if (view.alive && (brain.hunting || !strayed)) return false;
  // out here he has given up: sight of you no longer turns him, a hit does (for BOSS.hunt.provoke s of patience)
  if (view.alive && brain.provoked) {
    brain.provoked = false;
    brain.hunting = true;
    brain.lostT = Math.max(0, patience(distance(view.position, brain.home)) - BOSS.hunt.provoke);
    brain.state = "notice";
    brain.timer = BOSS.reaction;
    return false;
  }
  if (brain.state !== "return" && brain.state !== "patrol") goHome(brain);
  if (brain.state === "return" && distance(view.position, brain.home) < 1) brain.state = "patrol";
  brain.alerted = false;
  return true;
}
const sees = (view: BossView) => view.visible && distance(view.position, view.target) <= BOSS.sight;
/** he has you: in sight, or so close he needs no sight of you (BOSS.hunt.sense) */
const senses = (view: BossView) => sees(view) || distance(view.position, view.target) <= BOSS.hunt.sense;
function goHome(brain: BossBrain) {
  brain.state = "return";
  brain.provoked = false;
  brain.timer = 0;
  brain.queue = [];
  brain.locked = false;
  brain.open = false;
  brain.busy = false;
  brain.poise = 0;
}
/** in sight (or within BOSS.hunt.sense) he knows where you are. Out of it he only knows where he last saw or heard
 *  you (ai/senses.ts hearNoise moves it): he walks there, and at it, or BOSS.hunt.lose s later if he can't reach it,
 *  he starts to search. Away from his yard every second spends his patience, and at its end he gives up */
function track(brain: BossBrain, view: BossView, dt: number, events: BossEvent[]) {
  const has = view.visible || distance(view.position, view.target) <= BOSS.hunt.sense;
  if (view.inYard) brain.lostT = 0;
  else if (brain.hunting) brain.lostT += has ? dt * BOSS.hunt.seenRate : dt;
  const walking = brain.state === "chase" || brain.state === "search";
  if (brain.hunting && walking && brain.lostT >= patience(distance(view.position, brain.home))) {
    giveUp(brain, events);
    return;
  }
  if (has) {
    brain.unseenT = 0;
    brain.lastKnown.x = view.target.x;
    brain.lastKnown.z = view.target.z;
    return;
  }
  brain.unseenT += dt;
  if (!brain.hunting || brain.state !== "chase") return;
  // hiding in his yard where the screen still shows him, inside his leap: that is the flush's business, not a search
  if (view.inYard && view.onScreen && distance(view.position, view.target) <= BOSS.leap.max) return;
  const there = distance(view.position, brain.lastKnown) < BOSS.hunt.reach;
  if (!there && brain.unseenT < BOSS.hunt.lose) return;
  brain.state = "search";
  brain.timer = searchTime(distance(view.position, brain.home));
  brain.target = { x: brain.lastKnown.x, z: brain.lastKnown.z };
  events.push({ type: "lost" });
}
function giveUp(brain: BossBrain, events: BossEvent[]) {
  brain.hunting = false;
  brain.alerted = false;
  goHome(brain);
  events.push({ type: "giveUp" });
}
/** looking round where he lost you (ai/foreman-body.ts wanders him round brain.target). Seeing you, or a noise that
 *  moves his last-known spot, puts him back on you; when the time runs out he gives up and walks home */
function search(brain: BossBrain, view: BossView, events: BossEvent[]) {
  if (senses(view)) {
    brain.state = "notice";
    brain.timer = BOSS.reaction;
    return;
  }
  if (distance(brain.lastKnown, brain.target) > BOSS.hunt.reach) {
    brain.state = "chase"; // he heard something: off to look there
    brain.chaseT = 0;
    brain.unseenT = 0;
    return;
  }
  if (brain.timer <= 0) giveUp(brain, events);
}
function tick(brain: BossBrain, dt: number) {
  brain.timer = Math.max(0, brain.timer - dt);
  brain.sinceHit += dt;
  if (brain.sinceHit > BOSS.poiseDelay) brain.poise = Math.max(0, brain.poise - BOSS.poiseDrain * dt);
  if (FIGHTING.includes(brain.state)) brain.stats.fightT += dt;
}
/** a wind-up or a drum fetch is cancelled by the phase change; a charge or a leap in flight plays out first */
function startPhase(brain: BossBrain, events: BossEvent[]): boolean {
  if (!brain.pendingPhase || !PHASE_CAN_START.includes(brain.state)) return false;
  brain.phase = brain.pendingPhase;
  brain.pendingPhase = 0;
  brain.stats.phaseAt.push(brain.stats.fightT);
  brain.state = "roar";
  brain.timer = BOSS.roarTime;
  brain.queue = [];
  brain.locked = false;
  brain.open = false;
  brain.step = 0;
  brain.substitute = false;
  brain.busy = false;
  brain.lastMove = null;
  brain.stunKind = null;
  nextMove(brain);
  events.push({ type: "phase", phase: brain.phase });
  events.push({ type: brain.phase === 2 ? "radio" : "shed" });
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
/** walking home inside his yard: seeing you starts it again (no second intro); at home he is back on his post */
function goingHome(brain: BossBrain, view: BossView) {
  // (only in his yard: out of it he has given up, and a player standing beside him turned him round every 3 s)
  if (view.alive && brain.spotted && view.inYard && senses(view)) {
    brain.provoked = false;
    brain.hunting = true;
    brain.state = "notice";
    brain.timer = BOSS.reaction;
    return;
  }
  if (distance(view.position, brain.home) >= 1) return;
  brain.state = "patrol";
  brain.timer = 0;
}
function roar(brain: BossBrain) {
  if (brain.timer > 0) return;
  brain.state = "chase";
  brain.chaseT = BOSS.breath; // the beat was the breath: the first move comes straight out of it
}
/** between moves: a breath, then the next step of the pattern that fits where you stand. He never waits on his
 *  monkeys (they wait on him, escortMayAttack): the old hold left him walking at you for seconds at a time */
function chase(brain: BossBrain, view: BossView, d: number, dt: number, events: BossEvent[]) {
  brain.chaseT += dt;
  if (!view.visible && view.onScreen && brain.chaseT > BOSS.flushAfter && flush(brain, view, d, events)) return;
  if (view.visible) brain.flushedCrate = false;
  if (!view.visible || !view.onScreen || brain.chaseT < BOSS.breath) return;
  const move = brain.forced ?? pickMove(brain, view, d);
  if (!move || (move === "spill" && !view.drum)) return;
  // a capture tool's order, or a move from outside the pattern: the pattern stays where it was
  if (brain.forced || !BOSS.plans[brain.phase].includes(move)) brain.substitute = true;
  brain.forced = null;
  beginMove(brain, move, view, events);
}
/** you've hidden a while where the screen still shows him: a crate over the cover (his yard, phases 1 and 2), then
 *  he vaults it. The leap is the one move that starts without sight of you: its tell is his own body, on screen */
function flush(brain: BossBrain, view: BossView, d: number, events: BossEvent[]): boolean {
  const crate = view.inYard && brain.phase < 3 && !brain.flushedCrate && between(d, BOSS.toss);
  if (!crate && !between(d, { min: BOSS.flushMin, max: BOSS.leap.max })) return false;
  brain.flushedCrate = crate;
  offPlan(brain, crate ? "toss" : "leap", view, events);
  return true;
}
/** Spill: walking to the drum (ai/foreman-body.ts walks him to brain.target), his back to you. At it, he lifts and
 *  throws; if it is gone or he can't get there in time he drops the idea */
function fetch(brain: BossBrain, view: BossView, events: BossEvent[]) {
  const there = distance(view.position, brain.target) <= BOSS.drum.grab;
  const gone = !view.drum || distance(view.drum, brain.target) > 0.5;
  if (!there && !gone && brain.timer > 0) return;
  if (there && !gone && view.visible && view.onScreen) {
    startWindup(brain, "drum", view, events);
    return;
  }
  finishMove(brain);
  brain.state = "chase";
  brain.chaseT = 0;
}
function windup(brain: BossBrain, view: BossView, events: BossEvent[]) {
  if (TRACKS.includes(brain.attack) && !brain.locked) follow(brain, view, events);
  if (brain.timer > 0) return;
  brain.stats.attacks[brain.attack]++;
  if (brain.attack === "leap") brain.target = ledTarget(view, BOSS.leap.lead);
  events.push({ type: "attack", attack: brain.attack, yaw: brain.lockedYaw, target: { ...brain.target } });
  if (brain.attack === "charge" || brain.attack === "leap") {
    brain.state = "active";
    brain.locked = true;
    brain.timer = brain.attack === "leap" ? BOSS.leap.flight : chargeRun(brain, view) / BOSS.charge.speed;
  } else if (brain.queue.length) {
    brain.state = "recover";
    brain.timer = BOSS.comboGap;
  } else settle(brain, brain.attack);
}
/** how far the charge runs: to where you stood at the lock and BOSS.charge.past u beyond, never past its length */
const chargeRun = (brain: BossBrain, view: BossView) =>
  Math.min(BOSS.charge.length, distance(view.position, brain.target) + BOSS.charge.past);
/** the leap's crouch turns with you; the charge's lane points at where you'll be when he arrives if you keep your
 *  heading, then locks with a cue */
function follow(brain: BossBrain, view: BossView, events: BossEvent[]) {
  const C = BOSS.charge;
  const arrive = brain.timer + distance(view.position, view.target) / C.speed;
  brain.target = brain.attack === "charge" ? ledTarget(view, Math.min(C.leadMax, arrive)) : { ...view.target };
  brain.lockedYaw = yawTo(view.position, brain.target);
  if (brain.attack !== "charge" || brain.timer > BOSS.charge.lock) return;
  brain.locked = true;
  brain.lockedAt = { x: view.target.x, z: view.target.z };
  events.push({ type: "lock", attack: "charge", yaw: brain.lockedYaw });
}
/** a move is over: its recovery (open after a big one), and the pattern moves on */
function settle(brain: BossBrain, attack: BossAttack) {
  brain.state = "recover";
  brain.timer = BOSS[attack].recover * BOSS.recoverScale[brain.phase - 1];
  brain.open = OPENS.includes(attack);
  finishMove(brain);
}
/** the charge's run or the leap's flight (ai/bossfight.ts moves him; a charge that meets something solid calls
 *  bossChargeBlocked) */
function active(brain: BossBrain, view: BossView, events: BossEvent[]) {
  if (brain.timer > 0) return;
  if (brain.attack === "leap") {
    events.push({ type: "land", target: { ...brain.target }, wave: brain.landWave });
    settle(brain, "leap");
    return;
  }
  events.push({ type: "skid" });
  if (brain.queue.length && !(between(distance(view.position, view.target), BOSS.charge) && laneOpen(view))) {
    brain.queue.length = 0; // the second run only down an open lane with room to run
  }
  if (!brain.queue.length) {
    settle(brain, "charge");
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
  brain.open = false;
  brain.state = "chase";
  brain.chaseT = 0;
}
function stunned(brain: BossBrain) {
  if (brain.timer > 0) return;
  brain.stunKind = null;
  brain.state = "recover";
  brain.timer = 0.3;
  if (brain.busy) finishMove(brain); // a stagger or a thunk cut the move short: the pattern moves on
  brain.queue = [];
}
