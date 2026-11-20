/* eslint-disable max-lines -- flat unit test suite */
// Foreman Knucklebark's brain (ai/boss.ts): npm run test:boss. Pure, no world: telegraphs come before hits, every
// attack has a recovery, the pattern is learnable, phases fire once each, stuns and the stagger meter work, once he
// has seen you he hunts you for the raid (and keeps his crates in his yard), escorts never overlap a telegraph, and
// the fight's words stay short.
import {
  BOSS,
  bossPockets,
  createBossBrain,
  stepBoss,
  bossDamage,
  bossMarker,
  escortMayAttack,
  enemyHearingRange,
  registerBoss,
  bossChargeBlocked,
  inAttackArea,
  windupTime,
  phaseFor,
  type BossEvent,
  type BossAttack,
  type BossBrain,
  bossGuarded,
} from "./boss";
import { BOSS_BARKS, BOSS_HINTS, BOSS_VOICE, HIRED_LINES } from "./bossdata";
import { portalFor, superviseRange, superviseSpot } from "./bosshunt";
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
    escortsBusy: boolean;
    inYard: boolean;
    laneClear: () => boolean;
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
check(BOSS.hp === 800 && BOSS.hp >= 400 && BOSS.hp <= 2000, "HP inside Duckov boss band (400-2,000)");
const enemy = { tag: BOSS.id, state: "chase" },
  plain = {};
const reg = createBossBrain({ x: 0, z: 0 });
reg.state = "chase";
registerBoss(enemy, reg);
const front = { ...enemy, face: 0 },
  plateBrain = createBossBrain({ x: 0, z: 0 });
plateBrain.state = "active";
registerBoss(front, plateBrain); // (mid-charge: no stagger meter, so each number stands alone)
check(
  Math.round(bossDamage(front, 100, "body", "pistol", { x: 0, z: -1 })) === 40,
  "front plates take 60% off body shots",
);
check(Math.round(bossDamage(front, 100, "body", "pistol", { x: 0, z: 1 })) === 85, "his back takes 15% off");
check(
  Math.round(bossDamage(front, 100, "head", "pistol", { x: 0, z: -1 })) === 85,
  "the head is bare (a thick skull: 15% off)",
);
check(
  Math.round(bossDamage(front, 100, "body", "pistol", { x: 0, z: -1 }, 1)) === 50 &&
    Math.round(bossDamage(front, 100, "head", "pistol", { x: 0, z: -1 }, 1)) === 100,
  "penetration 1 (the Kingpin) beats some of the plate and all of the skull",
);
check(
  Math.round(bossDamage(front, 100, "body", "briefcase", { x: 0, z: -1 })) === 70,
  "the briefcase takes 30% off anywhere",
);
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
check(
  phaseFor(800) === 1 && phaseFor(481) === 1 && phaseFor(480) === 2 && phaseFor(201) === 2 && phaseFor(200) === 3,
  "phase thresholds 60% / 25%",
);

// ---- telegraph windows (Duckov reaction band: bosses 0.2-0.3 s; every wind-up must exceed reaction + a step)
for (const phase of [1, 2, 3] as const)
  for (const attack of ["swipe", "slam", "charge", "toss"] as BossAttack[])
    check(windupTime(attack, phase) >= 0.45, `${attack} phase ${phase} wind-up >= 0.45 s`);
check(windupTime("slam", 1) >= 1 && windupTime("charge", 1) >= 1, "phase 1 big attacks give a full second");

// ---- the phase mark holds: damage can't push him past the next threshold before the change plays
const markBrain = createBossBrain({ x: 0, z: 0 });
markBrain.state = "active";
const marked = { tag: BOSS.id, face: 0, hp: BOSS.hp * BOSS.phaseAt[0] + 10 };
registerBoss(marked, markBrain);
check(bossDamage(marked, 500, "head") <= 10, "phase 1 damage stops at the 60% mark");
markBrain.phase = 3;
check(Math.round(bossDamage(marked, 500, "head")) === 426, "no mark in phase 3");
// ---- the stagger meter
reg.poise = 0;
for (let i = 0; i < 10 && st(reg) !== "stunned"; i++) bossDamage(enemy, 20, "body", "briefcase");
check(st(reg) === "stunned" && reg.stunKind === "stagger", "enough damage staggers him");
plateBrain.state = "stunned";
check(
  bossDamage(front, 100, "body", "pistol", { x: 0, z: -1 }) === 100 * BOSS.stunBonus,
  `hits on a stunned foreman count ${BOSS.stunBonus}x, plates or not`,
);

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
check(st(brain) === "windup" && brain.attack === "swipe", "phase 1 opens with the swipe at close range");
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
check(
  run(brain, view(), 0.2).some((e) => e.type === "attack" && e.attack === "swipe"),
  "swipe lands after its wind-up",
);
check(st(brain) === "recover" && brain.timer >= 0.5, "clear recovery after the swipe");
check(brain.move === "charge", "the pattern advances: swipe, then charge");

// ---- hit areas (where he faces and what he winds up is what lands)
check(inAttackArea("swipe", { x: 0, z: 0 }, 0, { x: 0, z: 0 }, { x: 0, z: 2.5 }), "swipe hits in front");
check(!inAttackArea("swipe", { x: 0, z: 0 }, 0, { x: 0, z: 0 }, { x: 0, z: -2.5 }), "swipe misses behind");
check(!inAttackArea("slam", { x: 0, z: 0 }, 0, { x: 0, z: 0 }, { x: 4.6, z: 0 }), "slam misses outside the ring");
check(
  inAttackArea("charge", { x: 0, z: 0 }, 0, { x: 0, z: 10 }, { x: 0.8, z: 9 }) &&
    !inAttackArea("charge", { x: 0, z: 0 }, 0, { x: 0, z: 10 }, { x: 2, z: 9 }),
  "charge lane width",
);

// ---- the charge: aims, locks, runs; into something solid = stun; open ground = skid and recovery
const c = createBossBrain({ x: 0, z: 0 });
c.state = "chase";
c.move = "charge";
c.step = 1;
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
  "charging into something solid stuns him for 2.8 s",
);
check(
  stepBoss(c, far, 0.01).some((e) => e.type === "stun"),
  "stun event reaches the world",
);
run(c, far, BOSS.chargeStun + 0.4);
check(st(c) === "chase" || st(c) === "windup", "he gets back up");
const s2 = createBossBrain({ x: 0, z: 0 });
s2.state = "chase";
s2.move = "charge";
run(s2, far, windupTime("charge", 1) + 0.05);
const skid = run(s2, far, BOSS.charge.length / BOSS.charge.speed + 0.05);
check(
  skid.some((e) => e.type === "skid") && st(s2) === "recover" && s2.timer >= 1,
  "a missed charge skids into a recovery window",
);

// ---- on the hunt, a charge only down an open lane (Fable's hunt review 2026-11-20: he stunned himself on rocks short
// of a standing hero). Blocked, he keeps walking: no charge from the plan, the forced attack or the chase-give; the
// double charge's second run is dropped. Open again, the plan's charge goes
{
  const blocked = view({ target: { x: 0, z: 9 }, inYard: false, laneClear: () => false });
  const b = createBossBrain({ x: 0, z: 0 });
  b.state = "chase";
  b.introduced = true;
  b.hunting = true;
  b.move = "charge";
  const walked = run(b, blocked, BOSS.stallAfter + BOSS.chaseGive + 1);
  check(!walked.some((e) => e.type === "windup" && e.attack === "charge"), "no charge into a blocked lane");
  check(st(b) === "chase", "he keeps walking instead");
  const open = view({ target: { x: 0, z: 9 }, inYard: false, laneClear: () => true });
  check(
    run(b, open, 0.05).some((e) => e.type === "windup" && e.attack === "charge"),
    "an open lane: he charges",
  );
  const two = createBossBrain({ x: 0, z: 0 });
  two.state = "chase";
  two.introduced = true;
  two.phase = 3;
  two.move = "charge2";
  let clear = true;
  const lane = view({ target: { x: 0, z: 9 }, inYard: false, laneClear: () => clear });
  run(two, lane, windupTime("charge", 3) + 0.05);
  check(st(two) === "active" && two.queue.length === 1, "the double charge's first run");
  clear = false;
  const second = run(two, lane, BOSS.charge.length / BOSS.charge.speed + 0.05);
  check(!second.some((e) => e.type === "windup") && st(two) === "recover", "no second run into a blocked lane");
  // his yard keeps its tuned fight: its props are there to be charged into
  const yard = createBossBrain({ x: 0, z: 0 });
  yard.state = "chase";
  yard.introduced = true;
  yard.move = "charge";
  const inYard = view({ target: { x: 0, z: 9 }, laneClear: () => false });
  check(
    run(yard, inYard, 0.05).some((e) => e.type === "windup" && e.attack === "charge"),
    "in his yard he still charges",
  );
}
// ---- supervising out of his yard he follows superviseGap u behind his Hired Guns (Fable's hunt review: holding
// 10 u off read as "he stopped"): the range is the gap past their distance from you (capped), on his side of you
{
  const H = BOSS.hunt;
  check(superviseRange(H.superviseGap, 8, H.gunLead) === H.superviseGap + 8, "10 u behind Hired Guns 8 u from you");
  check(superviseRange(H.superviseGap, 0, H.gunLead) === H.superviseGap, "none up: 10 u from you");
  check(superviseRange(H.superviseGap, 60, H.gunLead) === H.superviseGap + H.gunLead, "a straggler never parks him");
  const out = { x: 0, z: 0 };
  superviseSpot({ x: 0, z: 0 }, { x: 0, z: 30 }, 18, out);
  check(Math.abs(out.x) < 1e-9 && Math.abs(out.z - 18) < 1e-9, "on his line, the range from you");
  superviseSpot({ x: 5, z: 5 }, { x: 5, z: 5 }, 10, out);
  check(Math.abs(Math.hypot(out.x - 5, out.z - 5) - 10) < 1e-9, "a spot even when he stands on you");
}
// ---- no dead zones: stuck 4 u away (out of pound start, inside charge minimum) he still attacks within ~4 s
const dz = createBossBrain({ x: 0, z: 0 });
dz.state = "chase";
dz.introduced = true;
dz.move = "slam";
check(
  run(dz, view({ target: { x: 0, z: 4.1 } }), BOSS.stallAfter + 0.2).some((e) => e.type === "windup"),
  "a stalled chase forces an attack",
);
const dzOut = createBossBrain({ x: 0, z: 0 });
dzOut.state = "chase";
dzOut.introduced = true;
dzOut.hunting = true;
dzOut.move = "slam";
const stallOut = run(dzOut, view({ target: { x: 0, z: 4.1 }, inYard: false }), BOSS.stallAfter + 0.2);
check(
  stallOut.some((e) => e.type === "windup" && e.attack === "charge"),
  "away from his yard a stalled chase forces a charge (no crates there)",
);
// ---- a long fight: pattern, phases once each, every attack recovers, escorts never overlap a telegraph
const long = createBossBrain({ x: 0, z: 0 });
long.state = "chase";
const seen: Record<BossAttack, number> = { swipe: 0, slam: 0, charge: 0, toss: 0 };
const phases: number[] = [];
const order: BossAttack[] = [];
let hp = BOSS.hp,
  dist = 2,
  t = 0;
for (let tick = 0; tick < 24000; tick++) {
  t += 0.01;
  if (tick % 400 === 0) dist = [2, 7, 2.5, 9, 3][(tick / 400) % 5];
  if (tick % 50 === 0 && hp > 40) hp -= 3;
  for (const ev of stepBoss(long, view({ hp, target: { x: 0, z: dist } }), 0.01)) {
    if (ev.type === "phase") phases.push(ev.phase);
    if (ev.type === "attack") {
      seen[ev.attack]++;
      order.push(ev.attack);
      if (ev.attack !== "charge")
        check(st(long) === "recover", "every non-charge attack goes straight into a recovery");
    }
    if (ev.type === "windup")
      check(!escortMayAttack(long, 0, t) && !escortMayAttack(long, 1, t), "escorts hold while he winds up");
  }
  if (st(long) === "active") {
    if (tick % 2 === 0) bossChargeBlocked(long);
  }
  if (st(long) === "windup" || st(long) === "active")
    check(!escortMayAttack(long, 0, t) && !escortMayAttack(long, 1, t), "escorts silent during a telegraph");
}
check(phases.join() === "2,3", "phase 2 then 3, each exactly once");
const sup = createBossBrain({ x: 0, z: 0 });
sup.state = "chase";
const supEv = run(sup, view({ hp: BOSS.hp * 0.55, target: { x: 0, z: 9 } }), BOSS.roarTime + 6);
check(
  sup.phase === 2 &&
    sup.supervise > 0 &&
    supEv.filter((e) => e.type === "attack").every((e) => e.type === "attack" && e.attack === "toss") &&
    supEv.some((e) => e.type === "attack"),
  "phase 2 opens supervising: crates only from range",
);
check(
  Object.values(seen).every((n) => n > 0),
  `all four attacks happen (${JSON.stringify(seen)})`,
);
check(long.stats.phaseAt.length === 2, "phase times recorded");
// ---- the hunt (Moo, 2026-11-20: "bosses should chase u down completely not stop!"; Duckov has no leash or give-up
// rule in code, BOSS_FINDINGS 1.6): once he has seen you he never goes home while you're up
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
  "150 u from his yard a wind-up still lands (no leash)",
);
run(hunt, view({ position: { x: 0, z: 150 }, target: { x: 0, z: 200 }, visible: false, inYard: false }), 30);
check(st(hunt) === "chase" && hunt.hunting, "out of sight and far from home, he keeps hunting");
// out of sight he goes where he last saw you, then works out where you went
const trail = createBossBrain({ x: 0, z: 0 });
trail.state = "chase";
trail.introduced = true;
trail.hunting = true;
stepBoss(trail, view({ target: { x: 5, z: 5 } }), 0.01);
const hidden = view({ target: { x: 20, z: 30 }, visible: false, onScreen: false });
run(trail, hidden, BOSS.hunt.recheck - 0.1);
check(trail.lastKnown.x === 5 && trail.lastKnown.z === 5, "out of sight he heads for where he last saw you");
run(trail, hidden, 0.2);
check(trail.lastKnown.x === 20 && trail.lastKnown.z === 30, "then he roughly knows where you went");
stepBoss(trail, view({ target: { x: 40, z: 40 }, visible: false, position: { x: 20, z: 30.5 } }), 0.01);
check(trail.lastKnown.x === 40, "reaching the spot with you gone, he picks up your trail at once (never idle)");
// before he has seen you, a noise outside his yard doesn't draw him out of it
const ears = createBossBrain({ x: 0, z: 0 });
ears.alerted = true;
stepBoss(ears, view({ target: { x: 0, z: BOSS.yard + 5 }, visible: false, onScreen: false, inYard: false }), 0.01);
check(st(ears) === "return" && !ears.hunting && !ears.alerted, "an unseen noise past his yard: he stays home");
// you're down: home, attacks cancelled, temper cooled (no guard carries over)
const downed = createBossBrain({ x: 0, z: 0 });
downed.state = "windup";
downed.attack = "slam";
downed.timer = 0.5;
downed.hunting = true;
downed.phase = 2;
downed.supervise = 8;
downed.rage = 4;
stepBoss(downed, view({ hp: BOSS.hp * 0.5, alive: false }), 0.01);
check(
  st(downed) === "return" && !run(downed, view({ alive: false }), 1).some((e) => e.type === "attack"),
  "you're down: attacks cancelled, he goes home",
);
check(downed.supervise === 0 && downed.rage === 0 && !downed.hunting, "and the hunt and the guard end with it");
check(!escortMayAttack(downed, 0, 1) && !escortMayAttack(downed, 1, 1), "escorts stand down when you're down");
// away from his yard: no crates (they're the yard's), no drum smash; his other attacks all still come
const roam = createBossBrain({ x: 0, z: 0 });
roam.state = "chase";
roam.introduced = true;
roam.hunting = true;
const roamSeen: Record<BossAttack, number> = { swipe: 0, slam: 0, charge: 0, toss: 0 };
const roamPhases: number[] = [];
let roamHp = BOSS.hp,
  roamDist = 2,
  spilled = 0;
for (let tick = 0; tick < 24000; tick++) {
  if (tick % 400 === 0) roamDist = [2, 7, 2.5, 9, 3, 12][(tick / 400) % 6];
  if (tick % 50 === 0 && roamHp > 40) roamHp -= 3;
  const at = { x: 60, z: 80 };
  const v = view({ hp: roamHp, position: at, target: { x: 60, z: 80 + roamDist }, inYard: false });
  for (const ev of stepBoss(roam, v, 0.01)) {
    if (ev.type === "attack") roamSeen[ev.attack]++;
    if (ev.type === "phase") roamPhases.push(ev.phase);
    if (ev.type === "spill") spilled++;
  }
  if (st(roam) === "active" && tick % 2 === 0) bossChargeBlocked(roam);
}
check(roamSeen.toss === 0, `no crates outside his yard (${JSON.stringify(roamSeen)})`);
check(roamSeen.swipe > 0 && roamSeen.slam > 0 && roamSeen.charge > 0, "swipe, pound and charge still come");
check(roamPhases.join() === "2,3" && spilled === 0, "phases still turn; the drums stay in the yard");
const hiding = createBossBrain({ x: 0, z: 0 });
hiding.state = "chase";
hiding.introduced = true;
hiding.hunting = true;
hiding.move = "charge";
const behindCover = view({ target: { x: 0, z: 9 }, visible: false, inYard: false });
check(
  !run(hiding, behindCover, BOSS.flushAfter + 1).some((e) => e.type === "windup" && e.attack === "toss"),
  "hiding outside the yard brings no crate over the cover",
);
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
check(!("leash" in BOSS) && !("leash" in BOSS_BARKS), "no leash, no leash bark");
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
// ---- the guard (0.3x while he supervises or rages) and what clears it
const guard = { tag: BOSS.id, face: 0, hp: BOSS.hp * 0.5 };
const guardBrain = createBossBrain({ x: 0, z: 0 });
guardBrain.state = "active";
guardBrain.phase = 3;
guardBrain.rage = 5;
registerBoss(guard, guardBrain);
check(bossGuarded(guardBrain), "a raging foreman is guarded");
check(
  Math.round(bossDamage(guard, 100, "head", "pistol", { x: 0, z: -1 }, 1)) === Math.round(100 * BOSS.guarded),
  `a guarded foreman takes ${BOSS.guarded}x`,
);
guardBrain.attack = "charge";
bossChargeBlocked(guardBrain);
check(guardBrain.rage === 0 && !bossGuarded(guardBrain), "a charge into something solid ends the rage");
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
const farOff = botBoss.guardedCircle(me, { x: 20, z: 0, state: "chase" }, 0, () => true);
const near = botBoss.guardedCircle(me, { x: 7, z: 0, state: "chase" }, 0, () => true);
check(farOff === null && near !== null && Math.abs(near[0]) < 0.5, "a guarded foreman: circle him when near");
check(botBoss.dryGunRetreat(me, { x: 7, z: 0 }, () => true) === null, "a dry gun far enough off stays put");
const back = botBoss.dryGunRetreat(me, { x: 3, z: 0 }, () => true);
check(back !== null && back[0] < 0, "a dry gun backs away from him");
const monkey = { x: 2, z: 0, state: "rooted" };
check(botBoss.escortMeleeSafe({ ...me, hp: 90, maxHp: 100 }, monkey, 0), "a rooted monkey is briefcase work");
check(!botBoss.escortMeleeSafe({ ...me, hp: 90, maxHp: 100 }, monkey, 1), "not while a tell is up");
check(!botBoss.escortMeleeSafe({ ...me, hp: 50, maxHp: 100 }, monkey, 0), "not when hurt");
bossAnimChecks(check);
console.log(`Boss: ${checks} checks passed; pattern sample ${order.slice(0, 12).join(" ")}`);
