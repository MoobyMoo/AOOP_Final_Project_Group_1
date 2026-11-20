// The foreman's rules (ai/boss.ts is the facade): his types, the registry the damage hook reads, damage and the
// stagger meter, the hit geometry the fight, the bot and the fixtures share, his pockets and the escorts' turns.
// The state machine is ai/bossbrain.ts; the numbers ai/bossdata.ts.
import { BOSS, BOSS_POCKETS, type BossAttack, type BossMove, type BossPhase, type BossPoint } from "./bossdata";

export type BossState =
  "patrol" | "notice" | "chase" | "windup" | "active" | "recover" | "stunned" | "roar" | "return" | "down";
export type BossEvent =
  | { type: "phase"; phase: BossPhase }
  | { type: "windup"; attack: BossAttack; yaw: number; target: BossPoint; time: number; combo: boolean }
  | { type: "lock"; attack: "charge"; yaw: number }
  | { type: "attack"; attack: BossAttack; yaw: number; target: BossPoint }
  | { type: "stun"; kind: "charge" | "stagger" }
  | { type: "skid" }
  | { type: "radio" }
  | { type: "spill" }
  | { type: "lastWords" }
  | { type: "down" };
type DealtKind = "front" | "back" | "head" | "stun" | "melee";
type BossStats = {
  attacks: Record<BossAttack, number>;
  stuns: { charge: number; stagger: number };
  phaseAt: number[];
  fightT: number;
  dealt: Record<DealtKind, number>;
};
export type BossBrain = {
  home: BossPoint;
  state: BossState;
  timer: number;
  phase: BossPhase;
  spotted: boolean;
  alerted: boolean;
  introduced: boolean;
  /** he has seen you and the fight is on: he follows you anywhere until one of you is down or you're gone */
  hunting: boolean;
  /** where he last saw or heard you, and how long he has gone without seeing you */
  lastKnown: BossPoint;
  unseenT: number;
  /** the plan step, the move it is on, the attack winding up or landing, what is left of a combo */
  step: number;
  move: BossMove;
  attack: BossAttack;
  queue: BossAttack[];
  substitute: boolean;
  lockedYaw: number;
  target: BossPoint;
  locked: boolean;
  chaseT: number;
  poise: number;
  sinceHit: number;
  staggerAt: number;
  plated: number;
  supervise: number;
  rage: number;
  tossCd: number;
  stunKind: "charge" | "stagger" | null;
  pendingPhase: BossPhase | 0;
  lastWords: boolean;
  /** events raised outside stepBoss (a hit staggering him) wait here for the next step */
  pending: BossEvent[];
  /** the list stepBoss returns, reused every step (no per-frame allocation): read it before the next step */
  out: BossEvent[];
  stats: BossStats;
};
export type BossView = {
  hp: number;
  /** his max HP as spawned (co-op prep: a scaled boss phases on his own max, not BOSS.hp); unset = BOSS.hp */
  maxHp?: number;
  position: BossPoint;
  target: BossPoint;
  visible: boolean;
  onScreen: boolean;
  alive: boolean;
  escortsBusy?: boolean;
  /** he and you are both in his yard (bossInYard): the only place his crates and his office are */
  inYard: boolean;
  /** nothing solid stands between him and you for a charge (ai/bosstells.ts laneClear); unset = open (the tests) */
  laneClear?: () => boolean;
};

export const distance = (a: BossPoint, b: BossPoint) => Math.hypot(a.x - b.x, a.z - b.z);
export const yawTo = (from: BossPoint, to: BossPoint) => Math.atan2(to.x - from.x, to.z - from.z);
const NO_POISE: readonly BossState[] = ["down", "stunned", "roar", "active", "return"];
const brains = new WeakMap<object, BossBrain>();

/** ai/enemies.ts registers each boss so the damage hook (combat.ts -> bossDamage) can see his state */
export function registerBoss(enemy: object, brain: BossBrain) {
  brains.set(enemy, brain);
}
export const brainOf = (enemy: object) => brains.get(enemy);

function freshStats(): BossStats {
  return {
    attacks: { swipe: 0, slam: 0, charge: 0, toss: 0 },
    stuns: { charge: 0, stagger: 0 },
    phaseAt: [],
    fightT: 0,
    dealt: { front: 0, back: 0, head: 0, stun: 0, melee: 0 },
  };
}
export function createBossBrain(home: BossPoint): BossBrain {
  return {
    home: { ...home },
    state: "patrol",
    timer: 0,
    phase: 1,
    spotted: false,
    alerted: false,
    introduced: false,
    hunting: false,
    lastKnown: { ...home },
    unseenT: 0,
    step: 0,
    move: BOSS.plans[1][0],
    attack: "swipe",
    queue: [],
    substitute: false,
    lockedYaw: 0,
    target: { ...home },
    locked: false,
    chaseT: 0,
    poise: 0,
    sinceHit: 99,
    staggerAt: -99,
    plated: 0,
    supervise: 0,
    rage: 0,
    tossCd: 0,
    stunKind: null,
    pendingPhase: 0,
    lastWords: false,
    pending: [],
    out: [],
    stats: freshStats(),
  };
}
export function isBoss(enemy: { tag?: string }): boolean {
  return enemy.tag === BOSS.id;
}
/** a point inside his yard (BOSS.yard u from home) */
export const bossInYard = (brain: BossBrain, p: BossPoint) => distance(p, brain.home) <= BOSS.yard;
/** the phase his HP puts him in, out of his max (BOSS.hp unless he spawned with another) */
export function phaseFor(hp: number, maxHp: number = BOSS.hp): BossPhase {
  if (hp <= maxHp * BOSS.phaseAt[1]) return 3;
  return hp <= maxHp * BOSS.phaseAt[0] ? 2 : 1;
}
/** wind-up length of an attack in a phase (the charge's is its aim plus its lock) */
export function windupTime(attack: BossAttack, phase: BossPhase, combo = false): number {
  if (attack === "swipe") return BOSS.swipe.windup[phase - 1];
  if (attack === "slam") return combo ? BOSS.slam.windup[2] : BOSS.slam.windup[phase - 1];
  if (attack === "charge") return BOSS.charge.aim[phase - 1] + BOSS.charge.lock;
  return BOSS.toss.windup;
}
/** guarded = taking BOSS.guarded: supervising (phase 2 opening) or raging (phase 3 opening); never while stunned */
export const bossGuarded = (brain: BossBrain) => brain.state !== "stunned" && (brain.supervise > 0 || brain.rage > 0);
/** the Hired Guns and escorts hold fire while he telegraphs (fairness: one threat to read at a time) */
export const bossTelegraphing = (brain: BossBrain) => brain.state === "windup" || brain.state === "active";
/** Duckov's armour rule 2/(A - pen + 2) (BALANCE_RANGES) */
const plateFactor = (armor: number, pen = 0) => 2 / (Math.max(0, armor - pen) + 2);

type Hittable = { tag?: string; state?: string; face?: number; hp?: number; max?: number };
type ShotDir = { x: number; z: number };
/** a body shot from -dir lands inside his front arc (where the plates are) */
function frontHit(enemy: Hittable, dir?: ShotDir): boolean {
  if (!dir || enemy.face === undefined) return true;
  const toward = -(dir.x * Math.sin(enemy.face) + dir.z * Math.cos(enemy.face)) / (Math.hypot(dir.x, dir.z) || 1);
  return toward > Math.cos(BOSS.plates.arc);
}
/** combat.ts damage hook: plates by angle and penetration, the stun's loose plates, the guard, the phase mark (his HP
 *  holds at the next threshold until the phase change plays), and the stagger meter */
export function bossDamage(
  enemy: Hittable,
  damage: number,
  hit: "head" | "body" = "body",
  by = "pistol",
  dir?: ShotDir,
  pen = 0,
): number {
  if (!isBoss(enemy)) return damage;
  const brain = brains.get(enemy);
  let n = damage;
  let kind: DealtKind;
  if (brain?.state === "stunned") {
    n *= BOSS.stunBonus;
    kind = "stun";
  } else if (by === "briefcase") {
    n *= 1 - BOSS.plates.briefcase;
    kind = "melee";
  } else if (hit === "head") {
    n *= plateFactor(BOSS.plates.head, pen);
    kind = "head";
  } else {
    const front = frontHit(enemy, dir);
    n *= plateFactor(front ? BOSS.plates.front : BOSS.plates.back, pen);
    kind = front ? "front" : "back";
  }
  if (!brain) return n;
  if (kind === "front") brain.plated++;
  if (bossGuarded(brain)) n *= BOSS.guarded;
  if (enemy.hp !== undefined && brain.phase < 3) {
    const mark = (enemy.max ?? BOSS.hp) * BOSS.phaseAt[brain.phase - 1];
    n = Math.max(0.0001, Math.min(n, enemy.hp - mark));
  }
  brain.stats.dealt[kind] += n;
  fillPoise(brain, n, by === "briefcase", kind === "front");
  return n;
}
function fillPoise(brain: BossBrain, n: number, briefcase: boolean, plated: boolean) {
  brain.sinceHit = 0;
  if (NO_POISE.includes(brain.state)) return;
  if (brain.stats.fightT < brain.staggerAt + BOSS.staggerLock) return;
  brain.poise += n * (briefcase ? 2 : 1) * (plated ? 0.3 : 1);
  if (brain.poise >= BOSS.poise) stun(brain, "stagger");
}
export function enemyHearingRange(enemy: { tag?: string }, radius: number): number {
  return radius * (isBoss(enemy) ? BOSS.hearing : 1);
}
/** his pockets (the KO payoff, bossdata.ts BOSS_POCKETS) */
export function bossPockets(rng: () => number): string[] {
  const out: string[] = [...BOSS_POCKETS.always];
  if (rng() < BOSS_POCKETS.partChance) out.push(BOSS_POCKETS.part);
  return out;
}
function stun(brain: BossBrain, kind: "charge" | "stagger") {
  brain.state = "stunned";
  brain.stunKind = kind;
  brain.timer = kind === "charge" ? BOSS.chargeStun : BOSS.staggerTime;
  brain.queue = [];
  brain.poise = 0;
  brain.locked = false;
  brain.stats.stuns[kind]++;
  if (kind === "stagger") brain.staggerAt = brain.stats.fightT;
  brain.pending.push({ type: "stun", kind });
}
/** ai/bossfight.ts: the charge ran into something solid (it also breaks his phase-3 rage) */
export function bossChargeBlocked(brain: BossBrain) {
  if (brain.state !== "active" || brain.attack !== "charge") return;
  stun(brain, "charge");
  brain.rage = 0;
}

// ---------------------------------------------------------------- shared helpers
/** escort slots: never while he winds up or lands a hit; otherwise the two take turns, 1.4 s of every 2.4 s */
export function escortMayAttack(brain: BossBrain, index: number, time: number): boolean {
  const mine = Math.floor(time / 2.4) % 2 === index;
  if (brain.state === "down") return mine && time % 2.4 < 0.8;
  if (!["chase", "recover", "stunned", "roar"].includes(brain.state)) return false;
  return mine && time % 2.4 < 1.4;
}
export function bossMarker(brain: BossBrain, position: BossPoint) {
  const kind = brain.state === "down" ? "defeated" : brain.spotted ? "boss" : "danger-area";
  const at = brain.spotted ? position : brain.home;
  return {
    id: BOSS.id,
    label: BOSS.name,
    kind,
    x: at.x,
    z: at.z,
    radius: brain.spotted ? 0 : BOSS.yard,
    spotted: brain.spotted,
  };
}
/** pure geometry the fight, the bot and the fixtures share: is a point inside an attack's hit area */
export function inAttackArea(
  attack: BossAttack,
  at: BossPoint,
  yaw: number,
  target: BossPoint,
  p: BossPoint,
  pad = 0,
): boolean {
  if (attack === "slam") return distance(at, p) <= BOSS.slam.radius + pad;
  if (attack === "toss") return distance(target, p) <= BOSS.toss.radius + pad;
  if (attack === "swipe") return inSwipe(at, yaw, p, pad);
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const dx = p.x - at.x;
  const dz = p.z - at.z;
  const along = dx * fx + dz * fz;
  const side = Math.abs(dx * fz - dz * fx);
  return along >= -0.5 && along <= BOSS.charge.length + pad && side <= BOSS.charge.halfWidth + 0.45 + pad;
}
function inSwipe(at: BossPoint, yaw: number, p: BossPoint, pad: number) {
  const d = distance(at, p);
  if (d > BOSS.swipe.reach + pad) return false;
  const a = yawTo(at, p) - yaw;
  const off = Math.atan2(Math.sin(a), Math.cos(a));
  return d < 0.9 || Math.abs(off) <= BOSS.swipe.arc / 2 + (pad > 0 ? 0.25 : 0);
}
