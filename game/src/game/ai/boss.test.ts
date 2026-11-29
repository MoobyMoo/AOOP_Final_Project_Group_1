/* eslint-disable max-lines -- flat unit test suite */
// Foreman Knucklebark's brain (ai/boss.ts): npm run test:boss. Pure, no world: telegraphs come before hits, every
// attack has a recovery, each move of FOREMAN_V2.md does what it says (the double, the pound's wave, the charge, the
// leap, the crate, the Spill), big moves leave him open, the pattern never repeats a move, phases fire once each,
// stuns and the stagger meter work, he hunts you until he loses you then searches and goes home (and keeps his crates
// and drums in his yard), escorts never overlap a telegraph, and the fight's words stay short.
import {
  BOSS,
  bossAttacks,
  bossOpen,
  bossOpenHit,
  inWavePath,
  ledTarget,
  searchTime,
  patience,
  bossPockets,
  createBossBrain,
  stepBoss,
  bossDamage,
  bossMarker,
  escortMayAttack,
  enemyHearingRange,
  registerBoss,
  bossChargeBlocked,
  bossChargeBrakes,
  staffHold,
  chargeBaited,
  inAttackArea,
  windupTime,
  phaseFor,
  type BossEvent,
  type BossAttack,
  type BossBrain,
} from "./boss";
import { BOSS_BARKS, BOSS_HINTS, BOSS_VOICE, HIRED_LINES } from "./bossdata";
import { portalFor } from "./bosshunt";
import { PLAYER } from "../combat/weapons";
import { PORTALS } from "../world/map/grove";
import { CRATE_RULES, inFiringSlot, openRound, placeCrate } from "./bossyard";
import { debugGrid, resetRaidColliders } from "../world/grid";
import { unblock } from "../world/grid-block";
import { blockers } from "../world/grid-core";
import { beatAim, beatFov, cameraBeat, resetCameraBeat } from "../render/camerabeat";
import * as botBoss from "../core/botboss";
import { G } from "../core/state";
import { MOLASSES, addPuddle, clearPuddles, slowAt, updatePuddles } from "../world/hazards";
import { bossAnimChecks } from "./bossanim.test";

let checks = 0;
const st = (b: BossBrain): string => b.state; // (assignments narrow b.state; read it through here)
function check(value: unknown, message: string) {
  checks++;
  if (!value) throw new Error(message);
}
const view = (
  over: Partial<{
    hp: number;
    position: { x: number; z: number };
    target: { x: number; z: number };
    visible: boolean;
    onScreen: boolean;
    alive: boolean;
    inYard: boolean;
    laneClear: () => boolean;
    targetVel: { x: number; z: number };
    drum: { x: number; z: number } | null;
  }> = {},
) => ({
  hp: BOSS.hp,
  position: { x: 0, z: 0 },
  target: { x: 0, z: 2 },
  visible: true,
  onScreen: true,
  alive: true,
  inYard: true,
  ...over,
});
const run = (brain: BossBrain, v: ReturnType<typeof view>, seconds: number, dt = 0.01) => {
  const out: BossEvent[] = [];
  for (let t = 0; t < seconds - 1e-9; t += dt) out.push(...stepBoss(brain, v, dt));
  return out;
};

// ---- numbers and hooks
check(BOSS.hp >= 400 && BOSS.hp <= 2000, "HP inside Duckov boss band (400-2,000)");
const enemy = { tag: BOSS.id, state: "chase" },
  plain = {};
const reg = createBossBrain({ x: 0, z: 0 });
reg.state = "chase";
registerBoss(enemy, reg);
const front = { ...enemy, face: 0 },
  plateBrain = createBossBrain({ x: 0, z: 0 });
plateBrain.state = "active";
registerBoss(front, plateBrain); // (mid-charge: no stagger meter, so each number stands alone)
const shot = (hit: "head" | "body", z: number, pen = 0, by = "pistol") =>
  bossDamage(front, 100, hit, by, { x: 0, z }, pen);
const plate = (armor: number, pen = 0) => 200 / (Math.max(0, armor - pen) + 2);
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
check(
  near(shot("body", -1), plate(BOSS.plates.front)) && shot("body", -1) < 35,
  "front plates take most of a body shot",
);
check(near(shot("body", 1), plate(BOSS.plates.back)) && shot("body", 1) > shot("body", -1), "his back takes less off");
check(near(shot("head", -1), plate(BOSS.plates.head)) && shot("head", -1) > shot("body", 1), "the head is his softest");
check(shot("body", -1, 1) > shot("body", -1) && shot("head", -1, 1) > shot("head", -1), "penetration beats some plate");
check(Math.round(shot("body", -1, 0, "briefcase")) === 70, "the briefcase takes 30% off anywhere");
check(bossDamage(plain, 100, "body") === 100, "ordinary enemy unchanged");
check(
  enemyHearingRange({ tag: BOSS.id }, 14) === 21 && enemyHearingRange({}, 14) === 14,
  "hearing scales the emitted sound radius",
);
const pockets = bossPockets(() => 0.99);
check(
  pockets.length === 2 && pockets.includes(BOSS.progressionItem) && pockets.includes("note_foreman_tally"),
  "guaranteed seal and ledger",
);
check(
  bossPockets(() => 0.49).includes("machine_parts") && !bossPockets(() => 0.5).includes("machine_parts"),
  "50% Machined Part",
);
{
  const [m2, m3] = BOSS.phaseAt;
  check(phaseFor(BOSS.hp) === 1 && phaseFor(BOSS.hp * m2 + 1) === 1 && phaseFor(BOSS.hp * m2) === 2, "phase 2 mark");
  check(phaseFor(BOSS.hp * m3 + 1) === 2 && phaseFor(BOSS.hp * m3) === 3, "phase 3 mark");
}

// ---- telegraph windows (Duckov reaction band: bosses 0.2-0.3 s; every wind-up must exceed reaction + a step)
for (const phase of [1, 2, 3] as const)
  for (const attack of bossAttacks())
    check(windupTime(attack, phase) >= 0.45, `${attack} phase ${phase} wind-up >= 0.45 s`);
check(windupTime("slam", 1) >= 1 && windupTime("charge", 1) >= 1, "phase 1 big attacks give a full second");
check(
  windupTime("leap", 1) + BOSS.leap.flight >= 1.5,
  "the leap gives its crouch and its flight to get out from under",
);
check(BOSS.slam.wave.delay >= 0.2, "the wave waits a beat after the pound (a step out of the ring is not a hit)");

// ---- the phase mark holds: damage can't push him past the next threshold before the change plays
const markBrain = createBossBrain({ x: 0, z: 0 });
markBrain.state = "active";
const marked = { tag: BOSS.id, face: 0, hp: BOSS.hp * BOSS.phaseAt[0] + 10 };
registerBoss(marked, markBrain);
check(bossDamage(marked, 500, "head") <= 10, "phase 1 damage stops at the phase 2 mark");
markBrain.phase = 3;
check(bossDamage(marked, 500, "head") === 500, "phase 3: no mark, and no plates (they're off)");
check(bossDamage(marked, 100, "body", "pistol", { x: 0, z: -1 }) === 100, "phase 3: his front is bare too");
markBrain.state = "roar";
check(bossDamage(marked, 100, "head") < 100, "the plates still count while the roar bursts them off");
// ---- the stagger meter
reg.poise = 0;
for (let i = 0; i < 10 && st(reg) !== "stunned"; i++) bossDamage(enemy, 20, "body", "briefcase");
check(st(reg) === "stunned" && reg.stunKind === "stagger", "enough damage staggers him");
// ---- one stun costs him at most BOSS.stunCap of his HP: past it his plates clank back and he is getting up
{
  const capped = { tag: BOSS.id, face: 0, hp: BOSS.hp, max: BOSS.hp };
  const cb = createBossBrain({ x: 0, z: 0 });
  cb.state = "stunned";
  cb.phase = 3;
  cb.timer = 2;
  registerBoss(capped, cb);
  const cap = BOSS.hp * BOSS.stunCap;
  let total = 0;
  for (let i = 0; i < 4; i++) total += bossDamage(capped, 20, "head");
  check(total === 80 && cb.timer === 2 && !cb.pending.length, "under the cap a stun is a stun");
  for (let i = 0; i < 40; i++) total += bossDamage(capped, 20, "head");
  check(total > cap - 1 && total < cap + 0.01, `a stun takes at most ${BOSS.stunCap * 100}% of his HP off him`);
  check(cb.timer <= 0.25 && cb.pending.filter((e) => e.type === "shrug").length === 1, "then it ends early, once");
  check(BOSS.stunCap <= 0.18, "inside FOREMAN_V2's 18% row");
  check(cb.stats.stunMax <= cap + 0.01 && cb.stats.stunMax > cap - 1, "and the fight's stats record the worst stun");
  const again = createBossBrain({ x: 0, z: 0 });
  again.stunTaken = 500;
  again.state = "active";
  again.attack = "charge";
  bossChargeBlocked(again);
  check(again.stunTaken === 0, "each stun starts its count again");
}
// ---- bait is measured from where you stood when the lane locked, not from the led point he aims at
{
  const b = createBossBrain({ x: 0, z: 0 });
  b.state = "chase";
  b.chaseT = 1;
  b.step = 1;
  b.move = "charge";
  run(b, view({ target: { x: 0, z: 9 }, targetVel: { x: 4.6, z: 0 } }), BOSS.charge.aim[0] + 0.02);
  check(b.locked && b.lockedAt.x === 0 && b.lockedAt.z === 9 && b.target.x > 2, "the lock remembers where you stood");
  check(chargeBaited(b, { x: 0, z: 9 + BOSS.charge.bait - 0.1 }), "something solid right behind you is bait");
  check(!chargeBaited(b, { x: b.target.x, z: 9 + BOSS.charge.bait + 1 }), "clutter out along your path is not");
  check(BOSS.charge.bait <= 3, "bait is close: you have to stand in front of it");
}
// ---- any stun starts the stagger lock: no stagger straight out of a thunk
{
  const lk = createBossBrain({ x: 0, z: 0 });
  const body = { tag: BOSS.id, face: 0, hp: BOSS.hp, max: BOSS.hp };
  registerBoss(body, lk);
  lk.state = "active";
  lk.attack = "charge";
  lk.stats.fightT = 30;
  bossChargeBlocked(lk);
  lk.state = "chase";
  lk.stats.fightT = 30 + BOSS.staggerLock - 0.5;
  for (let i = 0; i < 30; i++) bossDamage(body, 20, "body", "briefcase");
  check(st(lk) === "chase", "inside the lock a thunked foreman can't be staggered");
  lk.stats.fightT = 30 + BOSS.staggerLock + 0.1;
  for (let i = 0; i < 30 && st(lk) !== "stunned"; i++) bossDamage(body, 20, "body", "briefcase");
  check(st(lk) === "stunned" && lk.stunKind === "stagger", "after it he can");
}
// ---- something solid in his way that was no bait: he brakes into a skid instead of stunning himself
{
  const br = createBossBrain({ x: 0, z: 0 });
  br.state = "active";
  br.attack = "charge";
  br.timer = 1;
  bossChargeBrakes(br);
  const ev = stepBoss(br, view({ target: { x: 0, z: 9 } }), 0.01);
  check(st(br) === "recover" && br.open && ev.some((e) => e.type === "skid"), "a skid, his back to you, no stun");
  check(br.stats.stuns.charge === 0 && br.stats.brakes === 1, "and no stun counted");
}
// ---- open: stunned, or recovering from a big move. Plates loose, every hit counts BOSS.openBonus x
plateBrain.state = "stunned";
check(bossOpen(plateBrain) && shot("body", -1) === 100 * BOSS.stunBonus, "a stunned foreman's plates hang loose");
check(BOSS.stunBonus >= 1 && BOSS.stunBonus <= BOSS.openBonus, "a stun is worth no more a shot than a recovery");
plateBrain.state = "recover";
plateBrain.staggerAt = 0; // (inside the stagger lock: these shots measure plates, not the meter)
plateBrain.open = true;
check(bossOpen(plateBrain) && shot("body", -1) === 100 * BOSS.openBonus, "so does one recovering from a big move");
check(bossOpenHit(front) && !bossOpenHit(plain), "the hit feedback is told (gold numbers)");
plateBrain.open = false;
check(!bossOpen(plateBrain) && shot("body", -1) < 35, "a small move's recovery leaves his plates on");
check(
  BOSS.openBonus / (plate(BOSS.plates.head) / 100) >= 2,
  "a head shot in a window is worth twice one outside it (FOREMAN_V2 check)",
);
check(
  BOSS.openBonus / (plate(BOSS.plates.front) / 100) >= 4,
  "a body shot in a window is worth four times one into his plates",
);
plateBrain.state = "active";

// ---- notice, first move, wind-up identity lock, hit after wind-up, recovery
const brain = createBossBrain({ x: 0, z: 0 });
check(bossMarker(brain, { x: 0, z: 0 }).kind === "danger-area", "static marker before spotting");
stepBoss(brain, view(), 0.01);
check(st(brain) === "notice", "reaction starts on sight");
run(brain, view(), 0.28);
check(st(brain) === "notice", "reaction not skipped");
run(brain, view(), 0.05);
check(st(brain) === "roar" && brain.introduced, "the first sighting plays the intro beat");
run(brain, view(), BOSS.introTime - 0.1);
check(st(brain) === "roar", "no attack during the intro");
const first = run(brain, view(), 0.12);
check(st(brain) === "windup" && brain.attack === "swipe", "phase 1 opens with the backhand at close range");
check(
  first.some((e) => e.type === "windup" && e.attack === "swipe"),
  "wind-up event (pose, bark, sound, dust) before the hit",
);
check(bossMarker(brain, { x: 2, z: 3 }).x === 2, "spotted marker moves");
const lockYaw = brain.lockedYaw;
check(
  !run(brain, view({ target: { x: 2, z: 0 } }), windupTime("swipe", 1) - 0.1).some((e) => e.type === "attack"),
  "no early swipe",
);
check(brain.lockedYaw === lockYaw, "the swipe cone does not follow you once it is shown");
{
  let landed = false;
  for (let i = 0; i < 20 && !landed; i++) {
    landed = stepBoss(brain, view(), 0.01).some((e) => e.type === "attack" && e.attack === "swipe");
  }
  check(landed, "swipe lands after its wind-up");
}
// ---- the Backhand Double: the second swing re-aims at where you went and leaves him open
{
  const second = run(brain, view({ target: { x: 3, z: 0 } }), BOSS.comboGap + 0.05);
  check(
    second.some((e) => e.type === "windup" && e.attack === "swipe2") && st(brain) === "windup",
    "the forehand follows the backhand",
  );
  check(Math.abs(brain.lockedYaw - Math.PI / 2) < 1e-6, "and aims at where you are now, not where you were");
  const hit = run(brain, view({ target: { x: 3, z: 0 } }), BOSS.swipe2.windup + 0.02);
  check(
    hit.some((e) => e.type === "attack" && e.attack === "swipe2"),
    "the forehand lands",
  );
  check(st(brain) === "recover" && brain.open && brain.timer >= 0.5, "then a recovery with his plates loose");
  check(brain.move === "charge", "the pattern advances: double, then charge");
  run(brain, view({ target: { x: 0, z: 30 } }), BOSS.swipe2.recover + 0.05);
  check(st(brain) === "chase" && !brain.open, "the window closes with the recovery");
}

// ---- hit areas (where he faces and what he winds up is what lands)
const O = { x: 0, z: 0 };
check(inAttackArea("swipe", O, 0, O, { x: 0, z: 2.5 }), "swipe hits in front");
check(!inAttackArea("swipe", O, 0, O, { x: 0, z: -2.5 }), "swipe misses behind");
check(inAttackArea("swipe2", O, 0, O, { x: 0, z: 3.1 }) && !inAttackArea("swipe", O, 0, O, { x: 0, z: 3.1 }), "reach");
check(!inAttackArea("slam", O, 0, O, { x: 4.6, z: 0 }), "slam misses outside the ring");
check(
  inAttackArea("charge", O, 0, { x: 0, z: 10 }, { x: 0.8, z: 9 }) &&
    !inAttackArea("charge", O, 0, { x: 0, z: 10 }, { x: 2, z: 9 }),
  "charge lane width",
);
check(
  inAttackArea("leap", O, 0, { x: 0, z: 9 }, { x: 0, z: 9 + BOSS.leap.radius - 0.1 }) &&
    !inAttackArea("leap", O, 0, { x: 0, z: 9 }, { x: 0, z: 9 + BOSS.leap.radius + 0.1 }) &&
    !inAttackArea("leap", O, 0, { x: 0, z: 9 }, O),
  "the leap hits round where he lands, not where he left",
);
check(
  inAttackArea("drum", O, 0, { x: 5, z: 5 }, { x: 5, z: 6 }) && !inAttackArea("drum", O, 0, { x: 5, z: 5 }, O),
  "the drum hits where it lands",
);
check(
  !inWavePath(O, BOSS.slam.radius, { x: 0, z: 2 }) &&
    inWavePath(O, BOSS.slam.radius, { x: 0, z: 9 }) &&
    !inWavePath(O, 10, { x: 0, z: 9 }) &&
    !inWavePath(O, BOSS.slam.radius, { x: 0, z: BOSS.slam.radius + BOSS.slam.wave.reach + 1 }),
  "the wave is ahead of its front and inside its reach",
);
// ---- the leap and the crate lead you: they land ahead of the way you're going
{
  const moving = view({ target: { x: 0, z: 9 }, targetVel: { x: 4, z: 0 } });
  const led = ledTarget(moving, 0.5);
  check(led.x === 2 && led.z === 9, "half a second of your heading ahead of you");
  check(ledTarget(moving, 5, 4).x === 4, "never more than the cap ahead");
  check(ledTarget(view({ target: { x: 0, z: 9 } }), 1).x === 0, "standing still: on you");
}

// ---- the charge: aims, locks, runs; into something solid = stun; open ground = skid and recovery
const c = createBossBrain({ x: 0, z: 0 });
c.state = "chase";
c.chaseT = 1;
c.step = 1;
c.move = "charge";
const far = view({ target: { x: 0, z: 9 } });
check(
  stepBoss(c, far, 0.01).some((e) => e.type === "windup" && e.attack === "charge") && !c.locked,
  "charge aims first (lane tracks you)",
);
const lock = run(c, view({ target: { x: 1, z: 9 } }), BOSS.charge.aim[0]);
check(lock.some((e) => e.type === "lock") && c.locked, "then locks with a cue");
const yaw = c.lockedYaw;
run(c, view({ target: { x: -3, z: 9 } }), 0.2);
check(c.lockedYaw === yaw, "a locked lane never turns");
run(c, far, BOSS.charge.lock - 0.15);
check(st(c) === "active", "charge runs after the lock");
bossChargeBlocked(c);
check(
  st(c) === "stunned" && c.timer === BOSS.chargeStun && c.stats.stuns.charge === 1,
  "charging into something solid stuns him",
);
check(
  stepBoss(c, far, 0.01).some((e) => e.type === "stun"),
  "stun event reaches the world",
);
run(c, far, BOSS.chargeStun + 0.35);
check(st(c) === "chase" && !c.busy, "he gets back up");
check(c.move !== "charge", "and the pattern has moved on");
const s2 = createBossBrain({ x: 0, z: 0 });
s2.state = "chase";
s2.chaseT = 1;
s2.step = 1;
s2.move = "charge";
run(s2, far, windupTime("charge", 1) + 0.05);
// the run ends BOSS.charge.past u beyond where you stood at the lock: a stun takes something solid right behind you
const runTime = (9 + BOSS.charge.past) / BOSS.charge.speed;
check(st(s2) === "active" && Math.abs(s2.timer - (runTime - 0.05)) < 0.02, "the charge runs to just past you");
check(BOSS.charge.past >= 2 && BOSS.charge.past <= 6, "far enough to carry through you, not across the yard");
const skid = run(s2, far, runTime);
check(
  skid.some((e) => e.type === "skid") && st(s2) === "recover" && s2.timer >= 1 && s2.open,
  "a missed charge skids into a recovery window, his back to you",
);

// ---- the charge's lane leads a player who keeps their heading; standing still, it points straight at them
{
  const lead = createBossBrain({ x: 0, z: 0 });
  lead.state = "chase";
  lead.chaseT = 1;
  lead.step = 1;
  lead.move = "charge";
  const circling = view({ target: { x: 0, z: 9 }, targetVel: { x: 4.6, z: 0 } });
  run(lead, circling, BOSS.charge.aim[0] + 0.02);
  check(lead.locked && lead.lockedYaw > 0.2, "the locked lane points ahead of the way you were walking");
  check(lead.target.x > 2 && lead.target.x <= 4.6 * BOSS.charge.leadMax + 1e-6, "by your heading, capped");
  const still = createBossBrain({ x: 0, z: 0 });
  still.state = "chase";
  still.chaseT = 1;
  still.step = 1;
  still.move = "charge";
  run(still, far, BOSS.charge.aim[0] + 0.02);
  check(still.locked && Math.abs(still.lockedYaw) < 1e-9, "standing still: straight at you");
}
// ---- he only charges down an open lane, in his yard too (a kiting player drew 19 charges, all 19 into yard clutter,
// FOREMAN_V2.md). Blocked, the pattern serves the next move that fits; the double charge's second run is dropped
{
  const blocked = view({ target: { x: 0, z: 9 }, laneClear: () => false });
  const b = createBossBrain({ x: 0, z: 0 });
  b.state = "chase";
  b.introduced = true;
  b.step = 1;
  b.move = "charge";
  const picked = run(b, blocked, 6);
  check(!picked.some((e) => e.type === "windup" && e.attack === "charge"), "no charge into a blocked lane");
  check(
    picked.some((e) => e.type === "windup" && e.attack === "leap"),
    "the leap comes instead",
  );
  const two = createBossBrain({ x: 0, z: 0 });
  two.state = "chase";
  two.chaseT = 1;
  two.introduced = true;
  two.phase = 3;
  two.step = 2;
  two.move = "charge2";
  let clear = true;
  const lane = view({ target: { x: 0, z: 9 }, laneClear: () => clear });
  run(two, lane, windupTime("charge", 3) + 0.05);
  check(st(two) === "active" && two.queue.length === 1, "the double charge's first run");
  clear = false;
  const second = run(two, lane, BOSS.charge.length / BOSS.charge.speed + 0.05);
  check(!second.some((e) => e.type === "windup") && st(two) === "recover", "no second run into a blocked lane");
}
// ---- the leap: the crouch follows you, he lands where you'd be if you kept your heading, then he is open
{
  const l = createBossBrain({ x: 0, z: 0 });
  l.state = "chase";
  l.chaseT = 1;
  l.step = 3;
  l.move = "leap";
  const start = stepBoss(l, view({ target: { x: 0, z: 10 } }), 0.01);
  check(start.some((e) => e.type === "windup" && e.attack === "leap") && !l.locked, "the leap's crouch tracks you");
  const walking = view({ target: { x: 3, z: 10 }, targetVel: { x: 4, z: 0 } });
  const off = run(l, walking, windupTime("leap", 1) + 0.02);
  const takeoff = off.find((e) => e.type === "attack");
  check(takeoff?.type === "attack" && takeoff.attack === "leap" && st(l) === "active", "he leaves the ground");
  check(
    near(l.target.x, 3 + 4 * BOSS.leap.lead) && l.target.z === 10 && l.locked,
    "the landing is fixed at take-off, ahead of the way you were going",
  );
  check(!escortMayAttack(l, 0, 1) && !escortMayAttack(l, 1, 1), "nobody else attacks while he is in the air");
  const down = run(l, view({ target: { x: -5, z: 10 } }), BOSS.leap.flight + 0.02);
  const land = down.find((e) => e.type === "land");
  check(land?.type === "land" && !land.wave && near(land.target.x, 3 + 4 * BOSS.leap.lead), "he lands where he aimed");
  check(st(l) === "recover" && l.open && l.timer >= 1, "and the landing leaves him open");
  const lp = createBossBrain({ x: 0, z: 0 });
  lp.state = "chase";
  lp.chaseT = 1;
  lp.phase = 3;
  lp.move = "leapPound";
  const both = run(lp, view({ target: { x: 0, z: 10 } }), windupTime("leap", 3) + BOSS.leap.flight + 0.05);
  check(
    both.some((e) => e.type === "land" && e.wave),
    "phase 3's leap-pound throws the wave where he lands",
  );
}
// ---- phase 3 spaces his waves: a leap-pound inside BOSS.slam.wave.gap of the last wave comes down as a plain leap,
// and after a leap the wall rises long enough for the dash that got you out from under him to be back
{
  const W = BOSS.slam.wave;
  const ready = PLAYER.roll.time + PLAYER.roll.cooldown; // a dash pressed as he lands is back this much later
  check(W.landDelay + 0.1 >= ready - 0.05, `the rise after a leap (${W.landDelay} s) covers a dash's ${ready} s`);
  check(W.landDelay > W.delay && W.gap >= 4, "longer than after a pound; a wave at most every few seconds");
  const g = createBossBrain({ x: 0, z: 0 });
  g.state = "chase";
  g.chaseT = 1;
  g.phase = 3;
  g.move = "leapPound";
  g.stats.fightT = 50;
  g.waveAt = 48; // a pound two seconds ago
  const flown = run(g, view({ hp: 100, target: { x: 0, z: 10 } }), windupTime("leap", 3) + BOSS.leap.flight + 0.05);
  const down = flown.find((e) => e.type === "land");
  check(down?.type === "land" && !down.wave, "a leap-pound two seconds after a wave lands without one");
  const h = createBossBrain({ x: 0, z: 0 });
  h.state = "chase";
  h.chaseT = 1;
  h.phase = 3;
  h.move = "leapPound";
  h.stats.fightT = 50;
  h.waveAt = 50 - W.gap - 0.1;
  const later = run(h, view({ hp: 100, target: { x: 0, z: 10 } }), windupTime("leap", 3) + BOSS.leap.flight + 0.05);
  check(
    later.some((e) => e.type === "land" && e.wave),
    "past the gap it throws the wave",
  );
}
// ---- Spill: he turns his back and walks to a standing drum, lifts it and throws it ahead of you
{
  const drum = { x: 6, z: 0 };
  const sp = createBossBrain({ x: 0, z: 0 });
  sp.state = "chase";
  sp.chaseT = 1;
  sp.phase = 2;
  sp.step = 3;
  sp.move = "spill";
  const withDrum = (position: { x: number; z: number }) => view({ position, target: { x: 0, z: 9 }, drum });
  stepBoss(sp, withDrum({ x: 0, z: 0 }), 0.01);
  check(st(sp) === "fetch" && sp.target.x === 6, "he goes for the drum");
  check(escortMayAttack(sp, 0, 0.1) || escortMayAttack(sp, 1, 0.1), "(his monkeys may still throw while he fetches)");
  run(sp, withDrum({ x: 2, z: 0 }), 0.5);
  check(st(sp) === "fetch", "still walking to it");
  const lift = run(sp, withDrum({ x: 4, z: 0 }), 0.05);
  check(
    lift.some((e) => e.type === "windup" && e.attack === "drum") && sp.target.z === 9,
    "at the drum he lifts it and aims at you",
  );
  const thrown = run(sp, withDrum({ x: 4, z: 0 }), BOSS.drum.windup + 0.02);
  check(thrown.some((e) => e.type === "attack" && e.attack === "drum") && st(sp) === "recover", "and throws it");
  const none = createBossBrain({ x: 0, z: 0 });
  none.state = "chase";
  none.chaseT = 1;
  none.phase = 2;
  none.step = 3;
  none.move = "spill";
  stepBoss(none, view({ target: { x: 0, z: 9 }, drum: null }), 0.01);
  check(st(none) !== "fetch", "no drum standing: the pattern moves on");
  const late = createBossBrain({ x: 0, z: 0 });
  late.state = "chase";
  late.chaseT = 1;
  late.phase = 2;
  late.step = 3;
  late.move = "spill";
  stepBoss(late, withDrum({ x: 0, z: 0 }), 0.01);
  run(late, withDrum({ x: 0, z: 0 }), BOSS.drum.fetchMax + 0.1);
  check(st(late) !== "fetch", "a drum he can't reach in time: he drops the idea");
}
// ---- no dead zones: whatever range you hold inside his reach, in every phase, with a lane or without, the next
// move starts within a breath, and goes on starting (phase 3 had nothing between 2.7 and 5 u: he stood 200 s)
for (const phase of [1, 2, 3] as const)
  for (const range of [2, 3.5, 4, 5.5, 7, 10, 14])
    for (const lane of [true, false]) {
      const dz = createBossBrain({ x: 0, z: 0 });
      dz.state = "chase";
      dz.introduced = true;
      dz.phase = phase;
      const v = view({
        hp: phase === 3 ? 100 : phase === 2 ? 500 : BOSS.hp,
        target: { x: 0, z: range },
        laneClear: () => lane,
      });
      const started = run(dz, v, 20).filter((e) => e.type === "windup").length;
      check(
        started >= 6,
        `phase ${phase} at ${range} u (lane ${lane}): he keeps attacking (${started} wind-ups in 20 s)`,
      );
    }
// ---- held at 4 u in phase 3 (between his swing and his charge) he alternates a leap and a pound, never pound
// after pound: 95 pounds in one fight from a spot he couldn't leave gave the player no gap to reload in
{
  const held = createBossBrain({ x: 0, z: 0 });
  held.state = "chase";
  held.introduced = true;
  held.phase = 3;
  const seq: string[] = [];
  for (let tick = 0; tick < 3000; tick++) {
    const was = held.busy;
    stepBoss(held, view({ hp: 100, target: { x: 0, z: 4 } }), 0.01);
    if (held.busy && !was && held.lastMove) seq.push(held.lastMove);
  }
  check(seq.length >= 6 && seq.includes("leap") && seq.includes("slam"), `he comes to you (${seq.join(" ")})`);
  check(
    seq.every((m, i) => i === 0 || m !== seq[i - 1]),
    "and never the same move twice running",
  );
}
// ---- phase 3 at mid range with no lane for the charge: the pattern alone would be leap-pound after leap-pound.
// A pound goes between them
{
  const mid = createBossBrain({ x: 0, z: 0 });
  mid.state = "chase";
  mid.introduced = true;
  mid.phase = 3;
  const seq: string[] = [];
  for (let tick = 0; tick < 3000; tick++) {
    const was = mid.busy;
    stepBoss(mid, view({ hp: 100, target: { x: 0, z: 6.5 }, laneClear: () => false }), 0.01);
    if (mid.busy && !was && mid.lastMove) seq.push(mid.lastMove);
  }
  check(seq.includes("leapPound") && seq.includes("slam"), `leaps and pounds (${seq.join(" ")})`);
  check(
    seq.every((m, i) => i === 0 || m !== seq[i - 1]),
    "never the same one twice running",
  );
}
// ---- the pattern never serves the same move twice running, whatever range you hold
for (const range of [2, 7, 10]) {
  const rep = createBossBrain({ x: 0, z: 0 });
  rep.state = "chase";
  rep.introduced = true;
  const moves: string[] = [];
  for (let tick = 0; tick < 6000; tick++) {
    const before = rep.busy;
    stepBoss(rep, view({ target: { x: 0, z: range } }), 0.01);
    if (rep.busy && !before && rep.lastMove) moves.push(rep.lastMove);
    if (st(rep) === "active" && rep.attack === "charge" && tick % 2 === 0) bossChargeBlocked(rep);
  }
  check(moves.length > 8, `at ${range} u he keeps attacking (${moves.length} moves a minute)`);
  check(
    moves.every((m, i) => i === 0 || m !== moves[i - 1]),
    `at ${range} u no move twice running (${moves.slice(0, 8).join(" ")})`,
  );
}
// ---- a long fight: phases once each, every attack recovers, escorts never overlap a telegraph
const long = createBossBrain({ x: 0, z: 0 });
long.state = "chase";
const seen = Object.fromEntries(bossAttacks().map((a) => [a, 0])) as Record<BossAttack, number>;
const phases: number[] = [];
const order: BossAttack[] = [];
let hp = BOSS.hp,
  dist = 2,
  t = 0,
  sheds = 0,
  radios = 0;
for (let tick = 0; tick < 24000; tick++) {
  t += 0.01;
  if (tick % 400 === 0) dist = [2, 7, 2.5, 9, 3][(tick / 400) % 5];
  if (tick % 50 === 0 && hp > 40) hp -= 3;
  const here = { x: 0, z: 0 };
  const drum = st(long) === "fetch" ? { ...long.target } : { x: 2, z: 0 };
  for (const ev of stepBoss(long, view({ hp, position: here, target: { x: 0, z: dist }, drum }), 0.01)) {
    if (ev.type === "phase") phases.push(ev.phase);
    if (ev.type === "shed") sheds++;
    if (ev.type === "radio") radios++;
    if (ev.type === "attack") {
      seen[ev.attack]++;
      order.push(ev.attack);
      if (ev.attack !== "charge" && ev.attack !== "leap")
        check(st(long) === "recover", "every grounded attack goes straight into a recovery");
    }
    if (ev.type === "windup")
      check(!escortMayAttack(long, 0, t) && !escortMayAttack(long, 1, t), "escorts hold while he winds up");
  }
  if (st(long) === "active" && long.attack === "charge") {
    if (tick % 2 === 0) bossChargeBlocked(long);
  }
  if (st(long) === "windup" || st(long) === "active")
    check(!escortMayAttack(long, 0, t) && !escortMayAttack(long, 1, t), "escorts silent during a telegraph");
}
check(phases.join() === "2,3", "phase 2 then 3, each exactly once");
check(radios === 1 && sheds === 1, "one radio call (phase 2), the plates come off once (phase 3)");
check(
  Object.values(seen).every((n) => n > 0),
  `every attack happens (${JSON.stringify(seen)})`,
);
check(long.stats.phaseAt.length === 2, "phase times recorded");
// ---- the hunt (Moo, 2026-11-28: "the boss shouldnt just chase u forever"): he chases while he has you, walks to
// where he lost you, searches a while, gives up and goes home. He never heals what you took
const hunt = createBossBrain({ x: 0, z: 0 });
check(!hunt.hunting, "no hunt before he has seen you");
run(hunt, view(), 0.4);
check(hunt.hunting, "seeing you starts the hunt");
const farAway = view({ position: { x: 0, z: 150 }, target: { x: 0, z: 158 }, inYard: false });
hunt.state = "windup";
hunt.attack = "slam";
hunt.timer = 0.5;
const roamEv = run(hunt, farAway, 1);
check(
  st(hunt) !== "return" && roamEv.some((e) => e.type === "attack" && e.attack === "slam"),
  "150 u from his yard a wind-up still lands while he has you",
);
{
  const trail = createBossBrain({ x: 0, z: 0 });
  trail.state = "chase";
  trail.introduced = true;
  trail.hunting = true;
  trail.spotted = true;
  stepBoss(trail, view({ target: { x: 5, z: 5 } }), 0.01);
  const gone = (position: { x: number; z: number }) =>
    view({ position, target: { x: 20, z: 30 }, visible: false, onScreen: false });
  run(trail, gone({ x: 0, z: 0 }), 3);
  check(trail.lastKnown.x === 5 && trail.lastKnown.z === 5, "out of sight he only knows where he last saw you");
  check(st(trail) === "chase", "and walks there");
  const lost = run(trail, gone({ x: 5, z: 4 }), 0.05);
  check(st(trail) === "search" && lost.some((e) => e.type === "lost"), "at the spot with you gone: he searches (?)");
  check(near(trail.timer, searchTime(Math.hypot(5, 4)) - 0.04) || trail.timer > BOSS.hunt.search - 0.2, "search clock");
  run(trail, gone({ x: 5, z: 4 }), BOSS.hunt.search - 1);
  check(st(trail) === "search" && trail.hunting, "he keeps looking");
  trail.lastKnown.x = 12; // ai/senses.ts hearNoise: a shot from over there
  run(trail, gone({ x: 5, z: 4 }), 0.05);
  check(st(trail) === "chase", "a noise during the search sends him to look there");
  trail.unseenT = BOSS.hunt.lose; // he can't get to it
  run(trail, gone({ x: 5, z: 4 }), 0.05);
  check(st(trail) === "search", "a spot he can't reach: he searches from where he is after a while");
  const quit = run(trail, gone({ x: 5, z: 4 }), BOSS.hunt.search + 0.1);
  check(st(trail) === "return" && !trail.hunting && quit.some((e) => e.type === "giveUp"), "then gives up: home");
  check(!run(trail, gone({ x: 5, z: 4 }), 5).some((e) => e.type === "windup"), "no attacks on the walk home");
  run(trail, gone({ x: 0, z: 0.5 }), 0.05);
  check(st(trail) === "patrol", "home: back on his post");
  const again = run(trail, view({ target: { x: 0, z: 6 } }), BOSS.reaction + 0.1);
  check(st(trail) === "chase" || st(trail) === "windup", "seeing you again starts it again, with no second intro");
  check(!again.some((e) => e.type === "phase"), "and nothing resets: his phase and his HP are as you left them");
  // out of his yard he has given up: sight of you doesn't turn him on his way home, a hit does, for a while
  const back = createBossBrain({ x: 0, z: 0 });
  back.state = "return";
  back.introduced = true;
  back.spotted = true;
  const near60 = view({ position: { x: 0, z: 60 }, target: { x: 0, z: 66 }, inYard: false });
  run(back, near60, 1);
  check(st(back) === "return" && !back.hunting, "seen on his way home out there, he keeps walking");
  const beside = view({ position: { x: 0, z: 60 }, target: { x: 0, z: 62 }, inYard: false });
  check(!run(back, beside, 3).some((e) => e.type === "windup") && st(back) === "return", "even right beside him");
  const body = { tag: BOSS.id, face: 0, hp: BOSS.hp, max: BOSS.hp };
  registerBoss(body, back);
  bossDamage(body, 10, "body");
  stepBoss(back, near60, 0.01);
  check(st(back) === "notice" && back.hunting, "shot on his way home, he turns on you (!)");
  let quitAgain = false;
  let after = 0;
  for (; after < 60 && !quitAgain; after += 0.5) quitAgain = run(back, near60, 0.5).some((e) => e.type === "giveUp");
  check(quitAgain && after <= BOSS.hunt.provoke / BOSS.hunt.seenRate + 6, `and gives up again ${after} s later`);
}
// within BOSS.hunt.sense he needs no sight of you: he never loses a player hiding behind one crate beside him
{
  const nearby = createBossBrain({ x: 0, z: 0 });
  nearby.state = "chase";
  nearby.introduced = true;
  nearby.hunting = true;
  nearby.spotted = true;
  const hidden = view({ target: { x: 0, z: BOSS.hunt.sense - 0.5 }, visible: false });
  const ev = run(nearby, hidden, BOSS.hunt.lose + BOSS.hunt.search + 2);
  check(st(nearby) === "chase" && !ev.some((e) => e.type === "lost"), "a player that close is never lost");
  check(
    ev.every((e) => e.type !== "windup" || e.attack === "toss" || e.attack === "leap"),
    "but without sight of you only the flush comes: a crate, or him over the cover",
  );
  const looking = createBossBrain({ x: 0, z: 0 });
  looking.state = "search";
  looking.timer = 5;
  looking.hunting = true;
  looking.spotted = true;
  stepBoss(looking, hidden, 0.01);
  check(st(looking) === "notice", "searching, he finds a player who comes that close (!)");
}
// away from his yard his patience is one budget: hiding spends it, seeing you again does not refill it (a player
// ducking in and out of cover 26 u past his yard held him for 6.7 minutes; Moo: "still chase u for ever")
{
  const p = createBossBrain({ x: 0, z: 0 });
  p.state = "chase";
  p.introduced = true;
  p.hunting = true;
  p.spotted = true;
  const at = { x: 0, z: 56 };
  const seen = view({ position: at, target: { x: 0, z: 64 }, inYard: false });
  const unseen = view({ position: at, target: { x: 0, z: 64 }, inYard: false, visible: false, onScreen: false });
  const budget = BOSS.hunt.lose + searchTime(56);
  let gaveUp = false;
  let hidden = 0;
  for (let i = 0; i < 400 && !gaveUp; i++) {
    gaveUp = run(p, unseen, 1).some((e) => e.type === "giveUp"); // a second out of sight
    hidden++;
    if (!gaveUp) run(p, seen, 0.2); // then a glimpse of you
  }
  check(gaveUp && hidden <= Math.ceil(budget) + 1, `he gives up after ${Math.ceil(budget)} s of hiding in all`);
  check(st(p) === "return" && !p.hunting, "and turns for home");
  const home = createBossBrain({ x: 0, z: 0 });
  home.state = "chase";
  home.hunting = true;
  home.spotted = true;
  home.lostT = 99;
  stepBoss(home, view({ target: { x: 0, z: 9 } }), 0.01);
  check(home.lostT === 0 && st(home) !== "return", "his yard refills it");
  // in plain sight out there the whole time (a player who lured him out and stands and fights): it still runs out
  const lured = createBossBrain({ x: 0, z: 0 });
  lured.state = "chase";
  lured.introduced = true;
  lured.hunting = true;
  lured.spotted = true;
  let left = false;
  let s = 0;
  for (; s < 120 && !left; s += 0.5) left = run(lured, seen, 0.5).some((e) => e.type === "giveUp");
  check(st(lured) === "return" && !run(lured, seen, 5).some((e) => e.type === "windup"), "and stays given up");
  const most = patience(56) / BOSS.hunt.seenRate;
  check(
    left && s <= most + 6,
    `in sight the whole time out there he still goes home (${s} s; at most ${most.toFixed(0)})`,
  );
  check(patience(56) / BOSS.hunt.seenRate <= 45, "inside three quarters of a minute, 26 u past his yard");
}
check(searchTime(0) === BOSS.hunt.search && searchTime(BOSS.yard) === BOSS.hunt.search, "in his yard: the full search");
check(searchTime(BOSS.hunt.farFrom) === BOSS.hunt.searchFar, "far from home he gives up sooner");
check(searchTime(70) < BOSS.hunt.search && searchTime(70) > BOSS.hunt.searchFar, "in between, in between");
check(BOSS.hunt.searchFar >= 4, "even far from home he looks longer than a grunt's glance");
// before he has seen you, a noise outside his yard doesn't draw him out of it
const ears = createBossBrain({ x: 0, z: 0 });
ears.alerted = true;
stepBoss(ears, view({ target: { x: 0, z: BOSS.yard + 5 }, visible: false, onScreen: false, inYard: false }), 0.01);
check(st(ears) === "patrol" && !ears.hunting && !ears.alerted, "an unseen noise past his yard: he stays home");
// you're down: home, attacks cancelled
const downed = createBossBrain({ x: 0, z: 0 });
downed.state = "windup";
downed.attack = "slam";
downed.timer = 0.5;
downed.hunting = true;
downed.phase = 2;
stepBoss(downed, view({ hp: BOSS.hp * 0.5, alive: false }), 0.01);
check(
  ["return", "patrol"].includes(st(downed)) && !run(downed, view({ alive: false }), 1).some((e) => e.type === "attack"),
  "you're down: attacks cancelled, he goes home",
);
check(!downed.hunting && !downed.open && !downed.busy, "and the hunt ends with it");
check(!escortMayAttack(downed, 0, 1) && !escortMayAttack(downed, 1, 1), "escorts stand down when you're down");
// away from his yard: no crates and no drums (they're the yard's); every phase keeps four moves
const roam = createBossBrain({ x: 0, z: 0 });
roam.state = "chase";
roam.introduced = true;
roam.hunting = true;
const roamSeen = Object.fromEntries(bossAttacks().map((a) => [a, 0])) as Record<BossAttack, number>;
const roamPhases: number[] = [];
const perPhase: Record<number, Set<string>> = { 1: new Set(), 2: new Set(), 3: new Set() };
let roamHp = BOSS.hp,
  roamDist = 2;
for (let tick = 0; tick < 30000; tick++) {
  if (tick % 400 === 0) roamDist = [2, 7, 2.5, 9, 3, 12][(tick / 400) % 6];
  if (tick % 50 === 0 && roamHp > 40) roamHp -= 2;
  roam.lostT = 0; // (this is about his kit out there, not how long his patience lasts: that is checked above)
  const at = { x: 60, z: 80 };
  const v = view({
    hp: roamHp,
    position: at,
    target: { x: 60, z: 80 + roamDist },
    inYard: false,
    drum: { x: 61, z: 80 },
  });
  for (const ev of stepBoss(roam, v, 0.01)) {
    if (ev.type === "attack") {
      roamSeen[ev.attack]++;
      perPhase[roam.phase].add(ev.attack);
    }
    if (ev.type === "phase") roamPhases.push(ev.phase);
  }
  if (st(roam) === "active" && roam.attack === "charge" && tick % 2 === 0) bossChargeBlocked(roam);
}
check(roamSeen.toss === 0 && roamSeen.drum === 0, `no crates or drums outside his yard (${JSON.stringify(roamSeen)})`);
for (const phase of [1, 2, 3]) {
  const kit = perPhase[phase];
  check(
    kit.has("swipe2") && kit.has("slam") && kit.has("charge") && kit.has("leap"),
    `phase ${phase} away from the yard keeps the backhand, the pound, the charge and the leap (${[...kit].join(" ")})`,
  );
}
check(roamPhases.join() === "2,3", "phases still turn out there");
const hiding = createBossBrain({ x: 0, z: 0 });
hiding.state = "chase";
hiding.introduced = true;
hiding.hunting = true;
hiding.lastKnown = { x: 0, z: 9 }; // (he saw you go behind it)
const behindCover = view({ target: { x: 0, z: 9 }, visible: false, inYard: false });
{
  const out = run(hiding, behindCover, BOSS.flushAfter + 1).filter((e) => e.type === "windup");
  check(
    out.length === 1 && out[0].type === "windup" && out[0].attack === "leap",
    "hiding outside the yard: he vaults it",
  );
  const unseen = createBossBrain({ x: 0, z: 0 });
  unseen.state = "chase";
  unseen.introduced = true;
  unseen.hunting = true;
  unseen.lastKnown = { x: 0, z: 9 };
  const offScreen = view({ target: { x: 0, z: 9 }, visible: false, onScreen: false, inYard: false });
  check(
    !run(unseen, offScreen, BOSS.flushAfter + 2).some((e) => e.type === "windup"),
    "off screen nothing starts, the leap included",
  );
}
const flushed = createBossBrain({ x: 0, z: 0 });
flushed.state = "chase";
flushed.introduced = true;
flushed.hunting = true;
stepBoss(flushed, view({ target: { x: 0, z: 9 } }), 0.001);
flushed.state = "chase";
flushed.busy = false;
check(
  run(flushed, view({ target: { x: 0, z: 9 }, visible: false }), BOSS.flushAfter + 0.2).some(
    (e) => e.type === "windup" && e.attack === "toss",
  ),
  "hiding in his yard (on screen): a crate over the cover",
);
{
  const hide = view({ target: { x: 0, z: 9 }, visible: false });
  const next = run(flushed, hide, BOSS.toss.windup + BOSS.toss.recover + BOSS.flushAfter + 0.5).filter(
    (e) => e.type === "windup",
  );
  check(next.length === 1 && next[0].type === "windup" && next[0].attack === "leap", "then he comes over it himself");
  const bare = createBossBrain({ x: 0, z: 0 });
  bare.state = "chase";
  bare.introduced = true;
  bare.hunting = true;
  bare.phase = 3;
  const first = run(bare, view({ target: { x: 0, z: 4 }, visible: false }), BOSS.flushAfter + 0.2).find(
    (e) => e.type === "windup",
  );
  check(first?.type === "windup" && first.attack === "leap", "phase 3 has no crates: the leap, from as close as 4 u");
}
// the grotto: he follows you through the cave mouth you took (world/map/grove.ts PORTALS)
const cave = PORTALS.find((p) => p.id === "cove-cave")!;
const into = portalFor({ x: -80, z: 90 }, { x: 150, z: 60 }, () => true);
check(into?.from.x === cave.a.x && into.to.x === cave.b.x, "hunting you into the grotto, he takes the cave");
const outOf = portalFor({ x: 150, z: 60 }, { x: -80, z: 90 }, () => true);
check(outOf?.from.x === cave.b.x && outOf.to.x === cave.a.x, "and back out");
check(!portalFor({ x: 150, z: 60 }, { x: -80, z: 90 }, () => false), "never through a closed way");
check(!portalFor({ x: -80, z: 90 }, { x: -60, z: 30 }, () => true), "no cave needed on the same side");

// ---- the fight talks far less (Moo, 2026-11-20: "a lot of parts are still way too verbose"): a name, a bar, and
// a few short words. Hints are short phrases; barks four words or so, rate-limited, phase changes and KO override
const words = (text: string) => text.trim().split(/\s+/).length;
for (const [key, hint] of Object.entries(BOSS_HINTS)) check(words(hint) <= 6, `hint ${key} is a short phrase: ${hint}`);
for (const [key, lines] of Object.entries(BOSS_BARKS)) {
  check(lines.length <= 2, `bark ${key}: two lines at most`);
  for (const line of lines) check(words(line) <= 4, `bark ${key} is four words or fewer: ${line}`);
}
for (const line of [
  ...HIRED_LINES.arrive,
  HIRED_LINES.firstSight,
  HIRED_LINES.insolvent,
  HIRED_LINES.offClock,
  HIRED_LINES.contractUp,
])
  check(words(line) <= 4, `the Hired Guns keep it short: ${line}`);
check(BOSS_VOICE.gap >= 6 && BOSS_VOICE.gap <= 8, "he speaks at most once every 6-8 s");
check(BOSS_VOICE.override.join() === "radio,overtime,ko", "only the phase changes and the KO cut in");
// ---- his staff hold while he is open: the window is the player's
{
  const o = createBossBrain({ x: 0, z: 0 });
  o.state = "recover";
  o.open = true;
  let any = false;
  for (let tick = 0; tick < 100; tick++) any ||= escortMayAttack(o, 0, tick / 10) || escortMayAttack(o, 1, tick / 10);
  check(!any && staffHold(o), "no boomerang and no Hired Gun round while he recovers open");
  o.state = "stunned";
  for (let tick = 0; tick < 100; tick++) any ||= escortMayAttack(o, 0, tick / 10) || escortMayAttack(o, 1, tick / 10);
  check(!any && staffHold(o), "nor while he is stunned");
  o.state = "recover";
  o.open = false;
  for (let tick = 0; tick < 100; tick++) any ||= escortMayAttack(o, 0, tick / 10) || escortMayAttack(o, 1, tick / 10);
  check(any && !staffHold(o), "a small move's recovery is theirs again");
}
// ---- escort slots never overlap
const owners = new Set<number>();
downed.state = "chase";
for (let tick = 0; tick < 100; tick++) {
  const permits = [0, 1].filter((index) => escortMayAttack(downed, index, tick / 10));
  check(permits.length <= 1, "escort slots never overlap");
  permits.forEach((o) => owners.add(o));
}
check(owners.size === 2, "both escorts get attack windows");
// ---- down
const down = stepBoss(long, view({ hp: 0 }), 0.01);
check(
  down.some((e) => e.type === "down") && st(long) === "down" && bossMarker(long, { x: 0, z: 0 }).kind === "defeated",
  "KO event once, marker retires",
);
check(!stepBoss(long, view({ hp: 0 }), 0.01).some((e) => e.type === "down"), "KO event fires once");
// ---- no per-frame allocation: stepBoss hands back the same list every step
const reuse = createBossBrain({ x: 0, z: 0 });
check(stepBoss(reuse, view(), 0.01) === stepBoss(reuse, view(), 0.01), "stepBoss reuses its event list");

// ---- the yard rules (ai/bossyard.ts): Hired Guns take turns, crates never box the hero in
for (let time = 0; time < 30; time += 0.05) {
  check(!(inFiringSlot(0, time) && inFiringSlot(1, time)), "the two Hired Guns never fire in the same slot");
}
check(inFiringSlot(0, 0.1) && !inFiringSlot(0, BOSS.hired.window + 0.2), "each fires a window, then waits");
resetRaidColliders();
const blockedAt = (x: number, z: number) => blockers.some((b) => Math.hypot(x - b.x, z - b.z) < b.r);
const field = (x: number, z: number) => Math.abs(x) < 30 && Math.abs(z) < 30 && !blockedAt(x, z);
const hero = { x: 0, z: 0 };
check(openRound(0, 0, CRATE_RULES.openRing, field) === 8, "open ground all round");
check(!placeCrate({ x: 0.5, z: 0.5 }, 0, hero, field), "no crate stays on top of the hero");
check(!placeCrate({ x: 6, z: 0 }, CRATE_RULES.max, hero, field), "no more than the crate cap");
const ring = CRATE_RULES.openRing;
const kept = [0, 1, 2, 3].map((i) =>
  placeCrate({ x: Math.sin((i * Math.PI) / 4) * ring, z: Math.cos((i * Math.PI) / 4) * ring }, i, hero, field),
);
check(kept.every(Boolean) && openRound(0, 0, ring, field) === 4, "crates may close half the ring");
const boxIn = placeCrate({ x: Math.sin(Math.PI) * ring, z: Math.cos(Math.PI) * ring }, 3, hero, field);
check(!boxIn && blockers.length === 4, "a crate that would box the hero in does not stay (and blocks nothing)");
// ---- grid.unblock frees exactly the cells its blocker took
resetRaidColliders();
const nav = debugGrid().navDyn;
const other = placeCrate({ x: 5, z: 5 }, 0, hero, field)!;
const before = nav.reduce((a, n) => a + n, 0);
const extra = placeCrate({ x: 5.6, z: 6 }, 1, hero, field)!; // shares a cell with the first
check(nav.reduce((a, n) => a + n, 0) > before, "a second crate marks its cells");
unblock(extra);
check(nav.reduce((a, n) => a + n, 0) === before && blockers.length === 1, "unblock frees only its own cells");
unblock(other);
check(nav.every((n) => n === 0) && blockers.length === 0, "all cells free again");

// ---- molasses (world/hazards.ts): a puddle grows in, slows walking inside it, and clears with the fight
(G as unknown as { stage: { scene: { add: () => void } } }).stage = { scene: { add: () => undefined } };
addPuddle(10, 10, 2);
check(slowAt(10, 10) === 1 || slowAt(10, 10) === MOLASSES.slow, "a fresh puddle is still small");
updatePuddles(MOLASSES.grow);
check(slowAt(11.5, 10) === MOLASSES.slow && slowAt(12.5, 10) === 1, "a grown puddle slows walking inside it only");
clearPuddles();
check(slowAt(10, 10) === 1, "cleared with the fight");

// ---- the KO beat is the camera's, not the sim's: a FOV punch-in that eases back to 1
resetCameraBeat();
check(beatFov(0.016) === 1, "no beat, no change");
cameraBeat(0.18, 1.6);
let deepest = 1;
for (let time = 0; time < 1.6; time += 0.016) deepest = Math.min(deepest, beatFov(0.016));
check(Math.abs(deepest - 0.82) < 0.01, "the beat punches in by its depth");
check(beatFov(0.1) === 1, "and is over after its length");
// the KO beat frames him, not the hero (Fable's wiring review): the follow goal sits on the aim for the whole beat
{
  const aim = { x: 10, y: 0, z: 4 };
  cameraBeat(0.18, 1.6, () => aim);
  let held = true;
  for (let time = 0.3; time < 1.55; time += 0.05) {
    beatFov(time === 0.3 ? 0.3 : 0.05);
    const goal = beatAim({ x: 0, y: 0, z: 0 });
    held &&= Math.abs(goal.x - 10) < 1e-6 && Math.abs(goal.z - 4) < 1e-6;
  }
  check(held, "the KO beat aims at him to its end");
  beatFov(0.2);
  const after = beatAim({ x: 0, y: 0, z: 0 });
  check(after.x === 0 && after.z === 0, "and lets the camera go after");
  resetCameraBeat();
}

// ---- the test bot reads his tells after its reaction lag (core/botboss.ts)
const seenAt = new Map<string, number>();
const slamOn = (x: number, z: number) => ({
  attack: "slam" as BossAttack,
  at: { x, z },
  yaw: 0,
  target: { x, z },
  left: 0.4,
});
const me = { x: 0, z: 0 };
check(botBoss.threatsToDodge(seenAt, [slamOn(0, 0)], 0, 0.25, me).length === 0, "no dodge inside the reaction lag");
check(botBoss.threatsToDodge(seenAt, [slamOn(0, 0)], 0.3, 0.25, me).length === 1, "then it reads the slam");
check(botBoss.threatsToDodge(seenAt, [slamOn(20, 0)], 0.6, 0.25, me).length === 0, "a slam elsewhere is no threat");
check(seenAt.size === 1, "gone tells are forgotten");
const danger = [slamOn(0, 0)];
const way = botBoss.escapeHeading(me, danger, { x: 0, z: 0.5 }, () => true);
check(way && !inAttackArea("slam", { x: 0, z: 0 }, 0, { x: 0, z: 0 }, { x: way.dx * way.d, z: way.dz * way.d }), "out");
check(!botBoss.escapeHeading(me, danger, undefined, () => false), "no clear way, no escape");
check(botBoss.mustRoll(5, danger) && !botBoss.mustRoll(0.1, danger), "dash only when walking is too slow");
// the pound's wave can't be out-walked: no area to leave, a dash straight through it when its front is close
const wave = (left: number) => ({
  attack: "wave" as const,
  at: { x: 6, z: 0 },
  yaw: 0,
  target: { x: 6, z: 0 },
  left,
  r: 4.2,
});
check(
  botBoss.threatsToDodge(new Map([["wave:6.0:0.0", -9]]), [wave(0.5)], 1, 0.25, me).length === 0,
  "not walked out of",
);
check(botBoss.waveDash([wave(0.5)], me) === null, "too early to dash");
const through = botBoss.waveDash([wave(botBoss.BOT_BOSS.wave.dashAt)], me);
check(through !== null && through[0] === 1 && through[1] === 0, "then straight at where it started");
check(botBoss.BOT_BOSS.wave.dashAt < PLAYER.roll.time, "the dash's protection outlasts the front's pass");
check(
  botBoss.keepRange(me, { x: 7, z: 0 }, () => true, botBoss.BOT_BOSS.dryGun.keepOff) === null,
  "a dry gun far enough off stays put",
);
const back = botBoss.keepRange(me, { x: 3, z: 0 }, () => true, botBoss.BOT_BOSS.dryGun.keepOff);
check(back !== null && back[0] < 0, "a dry gun backs away from him");
const monkey = { x: 2, z: 0, state: "rooted" };
check(botBoss.escortMeleeSafe({ ...me, hp: 90, maxHp: 100 }, monkey, 0), "a rooted monkey is briefcase work");
check(!botBoss.escortMeleeSafe({ ...me, hp: 90, maxHp: 100 }, monkey, 1), "not while a tell is up");
check(!botBoss.escortMeleeSafe({ ...me, hp: 50, maxHp: 100 }, monkey, 0), "not when hurt");
bossAnimChecks(check);
console.log(`Boss: ${checks} checks passed; pattern sample ${order.slice(0, 12).join(" ")}`);
