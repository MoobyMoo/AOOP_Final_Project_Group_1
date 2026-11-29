// The foreman's rules (ai/boss.ts is the facade): his types, the registry the damage hook reads, damage and the
// stagger meter, the hit geometry the fight, the bot and the fixtures share, his pockets and the escorts' turns.
// The state machine is ai/bossbrain.ts; the numbers ai/bossdata.ts.
import { BOSS, BOSS_POCKETS, type BossAttack, type BossMove, type BossPhase, type BossPoint } from "./bossdata";

/** active = the charge's run or the leap's flight; fetch = walking to a drum for a Spill, his back to you; search =
 *  he lost you and is looking round where he last had you */
export type BossState =
  | "patrol"
  | "notice"
  | "chase"
  | "search"
  | "fetch"
  | "windup"
  | "active"
  | "recover"
  | "stunned"
  | "roar"
  | "return"
  | "down";
export type BossEvent =
  | { type: "phase"; phase: BossPhase }
  | { type: "windup"; attack: BossAttack; yaw: number; target: BossPoint; time: number; combo: boolean }
  | { type: "lock"; attack: "charge"; yaw: number }
  | { type: "attack"; attack: BossAttack; yaw: number; target: BossPoint }
  /** the leap comes down; wave = the landing throws the pound's wave (phase 3's leapPound) */
  | { type: "land"; target: BossPoint; wave: boolean }
  | { type: "stun"; kind: "charge" | "stagger" }
  /** a stun cut short: it had cost him BOSS.stunCap of his HP, his plates clank back */
  | { type: "shrug" }
  | { type: "skid" }
  | { type: "radio" }
  /** phase 3: his plates burst off (and the Hired Guns walk) */
  | { type: "shed" }
  /** he lost you and starts to search ("?"); the search ran out and he walks home */
  | { type: "lost" }
  | { type: "giveUp" }
  | { type: "lastWords" }
  | { type: "down" };
type DealtKind = "front" | "back" | "head" | "open" | "melee";
type BossStats = {
  attacks: Record<BossAttack, number>;
  stuns: { charge: number; stagger: number };
  /** the most HP one stun has cost him so far (BOSS.stunCap bounds it), and charges that braked short of clutter */
  stunMax: number;
  brakes: number;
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
  /** he has seen you and the fight is on: he follows you until he loses you and his search runs out */
  hunting: boolean;
  /** where he last saw or heard you, and how long he has gone without seeing you */
  lastKnown: BossPoint;
  unseenT: number;
  /** his patience spent away from his yard on this hunt (s; BOSS.hunt), and whether a hit has just provoked him
   *  on his walk home */
  lostT: number;
  provoked: boolean;
  /** the plan step, the move it is on, the attack winding up or landing, what is left of a combo */
  step: number;
  move: BossMove;
  attack: BossAttack;
  queue: BossAttack[];
  substitute: boolean;
  lockedYaw: number;
  target: BossPoint;
  locked: boolean;
  /** where you actually stood when the charge's lane locked (the lane itself points at brain.target, led) */
  lockedAt: BossPoint;
  chaseT: number;
  poise: number;
  sinceHit: number;
  staggerAt: number;
  plated: number;
  /** recovering from a big move: plates loose, hits count BOSS.openBonus x (ai/bossdata.ts) */
  open: boolean;
  /** the chain this move belongs to throws the pound's wave when the leap lands */
  landWave: boolean;
  /** fight time of the last move that throws a wave (BOSS.slam.wave.gap spaces them in phase 3) */
  waveAt: number;
  /** a move is under way (from its first wind-up or the drum fetch to its recovery) */
  busy: boolean;
  /** the last plan move he started: the pattern never serves the same one twice running */
  lastMove: BossMove | null;
  /** the last thing that flushed you out of hiding was a crate (the next is his leap over the cover) */
  flushedCrate: boolean;
  /** a capture tool's order for his next move, whatever the pattern says (tools/wiredshots.mjs); never set in play */
  forced: BossMove | null;
  stunKind: "charge" | "stagger" | null;
  /** damage taken in the stun he is in (BOSS.stunCap ends it early) */
  stunTaken: number;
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
  /** he and you are both in his yard (bossInYard): the only place his crates and his office are */
  inYard: boolean;
  /** nothing solid stands between him and you for a charge (ai/bosstells.ts laneClear); unset = open (the tests) */
  laneClear?: () => boolean;
  /** how fast and which way you're moving, u/s (the leap and the crate lead you); unset = standing */
  targetVel?: BossPoint;
  /** the nearest molasses drum still standing in his yard within BOSS.drum.reach, or null */
  drum?: BossPoint | null;
};

export const distance = (a: BossPoint, b: BossPoint) => Math.hypot(a.x - b.x, a.z - b.z);
export const yawTo = (from: BossPoint, to: BossPoint) => Math.atan2(to.x - from.x, to.z - from.z);
const NO_POISE: readonly BossState[] = ["down", "stunned", "roar", "active"];
const ATTACKS: readonly BossAttack[] = ["swipe", "swipe2", "slam", "charge", "leap", "toss", "drum"];
const brains = new WeakMap<object, BossBrain>();

/** ai/enemies.ts registers each boss so the damage hook (combat.ts -> bossDamage) can see his state */
export function registerBoss(enemy: object, brain: BossBrain) {
  brains.set(enemy, brain);
}
export const brainOf = (enemy: object) => brains.get(enemy);

function freshStats(): BossStats {
  return {
    attacks: { swipe: 0, swipe2: 0, slam: 0, charge: 0, leap: 0, toss: 0, drum: 0 },
    stuns: { charge: 0, stagger: 0 },
    stunMax: 0,
    brakes: 0,
    phaseAt: [],
    fightT: 0,
    dealt: { front: 0, back: 0, head: 0, open: 0, melee: 0 },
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
    lostT: 0,
    provoked: false,
    step: 0,
    move: BOSS.plans[1][0],
    attack: "swipe",
    queue: [],
    substitute: false,
    lockedYaw: 0,
    target: { ...home },
    locked: false,
    lockedAt: { ...home },
    chaseT: 0,
    poise: 0,
    sinceHit: 99,
    staggerAt: -99,
    plated: 0,
    open: false,
    landWave: false,
    waveAt: -99,
    busy: false,
    lastMove: null,
    flushedCrate: false,
    forced: null,
    stunKind: null,
    stunTaken: 0,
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
/** his patience away from his yard, from `fromHome` u out (s of BOSS.hunt budget) */
export const patience = (fromHome: number) => BOSS.hunt.lose + searchTime(fromHome);
/** how long he searches where he lost you: BOSS.hunt.search s in his yard, down to searchFar s by farFrom u from
 *  home (the further he has strayed, the sooner he gives up) */
export function searchTime(fromHome: number): number {
  const H = BOSS.hunt;
  const k = Math.min(1, Math.max(0, (fromHome - BOSS.yard) / (H.farFrom - BOSS.yard)));
  return H.search + (H.searchFar - H.search) * k;
}
/** wind-up length of an attack in a phase (the charge's is its aim plus its lock) */
export function windupTime(attack: BossAttack, phase: BossPhase, combo = false): number {
  if (attack === "swipe") return BOSS.swipe.windup[phase - 1];
  if (attack === "swipe2") return BOSS.swipe2.windup;
  if (attack === "slam") return combo ? BOSS.slam.windup[2] : BOSS.slam.windup[phase - 1];
  if (attack === "charge") return BOSS.charge.aim[phase - 1] + BOSS.charge.lock;
  if (attack === "leap") return BOSS.leap.windup[phase - 1];
  return attack === "drum" ? BOSS.drum.windup : BOSS.toss.windup;
}
export const bossAttacks = () => ATTACKS;
/** open = his plates hang loose and hits count BOSS.openBonus x: stunned, or recovering from a big move */
export const bossOpen = (brain: BossBrain) => brain.state === "stunned" || (brain.state === "recover" && brain.open);
/** combat/bullets.ts: a hit on an open foreman shows as a big gold number (the window is in the hit feedback) */
export function bossOpenHit(enemy: object): boolean {
  const brain = brains.get(enemy);
  return !!brain && bossOpen(brain);
}
/** the Hired Guns and escorts hold fire while he telegraphs (fairness: one threat to read at a time) */
const bossTelegraphing = (brain: BossBrain) => brain.state === "windup" || brain.state === "active";
/** his staff hold their fire: he is telegraphing, or he is open */
export const staffHold = (brain: BossBrain) => bossTelegraphing(brain) || bossOpen(brain);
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
/** combat.ts damage hook: plates by angle and penetration (none in phase 3: they're off), the open bonus, the phase
 *  mark (his HP holds at the next threshold until the phase change plays), and the stagger meter */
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
  const bare = brain?.phase === 3 && brain.state !== "roar"; // the plates are still coming off during the roar
  let n = damage;
  let kind: DealtKind;
  if (brain && bossOpen(brain)) {
    n *= brain.state === "stunned" ? BOSS.stunBonus : BOSS.openBonus;
    kind = "open";
  } else if (by === "briefcase") {
    n *= 1 - BOSS.plates.briefcase;
    kind = "melee";
  } else if (hit === "head") {
    n *= bare ? 1 : plateFactor(BOSS.plates.head, pen);
    kind = "head";
  } else {
    const front = frontHit(enemy, dir);
    n *= bare ? 1 : plateFactor(front ? BOSS.plates.front : BOSS.plates.back, pen);
    kind = front && !bare ? "front" : "back";
  }
  if (!brain) return n;
  if (brain.state === "return") brain.provoked = true;
  if (brain.state === "stunned") n = cappedStun(brain, n, enemy.max ?? BOSS.hp);
  if (kind === "front") brain.plated++;
  if (enemy.hp !== undefined && brain.phase < 3) {
    const mark = (enemy.max ?? BOSS.hp) * BOSS.phaseAt[brain.phase - 1];
    n = Math.max(0.0001, Math.min(n, enemy.hp - mark));
  }
  brain.stats.dealt[kind] += n;
  fillPoise(brain, n, by === "briefcase", kind === "front");
  return n;
}
/** a hit on a stunned foreman, held to what is left of BOSS.stunCap; the hit that reaches it ends the stun early */
function cappedStun(brain: BossBrain, n: number, maxHp: number): number {
  const left = Math.max(0, maxHp * BOSS.stunCap - brain.stunTaken);
  const dealt = Math.min(n, left);
  brain.stunTaken += dealt;
  brain.stats.stunMax = Math.max(brain.stats.stunMax, brain.stunTaken);
  if (dealt < n || dealt === left) {
    if (brain.timer > STUN_SHRUG) {
      brain.timer = STUN_SHRUG;
      brain.pending.push({ type: "shrug" });
    }
  }
  return Math.max(0.0001, dealt);
}
/** a capped stun lasts this much longer (s): time to see his plates come back, not to hit him again */
const STUN_SHRUG = 0.25;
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
  brain.open = false;
  brain.stunTaken = 0;
  brain.stats.stuns[kind]++;
  brain.staggerAt = brain.stats.fightT; // any stun starts the stagger lock: no stagger straight out of a thunk
  brain.pending.push({ type: "stun", kind });
}
/** ai/bosstells.ts: the charge ran into the solid thing you stood in front of (bait) */
export function bossChargeBlocked(brain: BossBrain) {
  if (brain.state !== "active" || brain.attack !== "charge") return;
  stun(brain, "charge");
}
/** ai/bosstells.ts: something solid ahead that was no bait: he sees it coming and the run ends here in a skid */
export function bossChargeBrakes(brain: BossBrain) {
  if (brain.state !== "active" || brain.attack !== "charge") return;
  brain.timer = 0;
  brain.stats.brakes++;
}
/** what his charge is about to run into at `impact` is bait: it stands within BOSS.charge.bait u of where you stood
 *  when the lane locked */
export const chargeBaited = (brain: BossBrain, impact: BossPoint) =>
  distance(impact, brain.lockedAt) <= BOSS.charge.bait;

// ---------------------------------------------------------------- shared helpers
/** escort slots: never while he winds up or lands a hit, and never while he is open (the window is the player's:
 *  with him on the attack over half the fight, his staff in every gap left no moment that was only his opening, and
 *  boomerangs and Hired Guns did half the campaign bot's damage); otherwise the two take turns, 1.4 s of every 2.4 s */
export function escortMayAttack(brain: BossBrain, index: number, time: number): boolean {
  const mine = Math.floor(time / 2.4) % 2 === index;
  if (brain.state === "down") return mine && time % 2.4 < 0.8;
  if (!["chase", "search", "fetch", "recover", "roar"].includes(brain.state) || bossOpen(brain)) return false;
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
/** pure geometry the fight, the bot and the fixtures share: is a point inside an attack's hit area. `at` is where he
 *  stands when it lands (for the second swing: after his step in), `target` where a thrown or leaping thing lands */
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
  if (attack === "drum") return distance(target, p) <= BOSS.drum.radius + pad;
  if (attack === "leap") return distance(target, p) <= BOSS.leap.radius + pad;
  if (attack === "swipe") return inSwipe(at, yaw, p, pad, BOSS.swipe.reach, BOSS.swipe.arc);
  if (attack === "swipe2") return inSwipe(at, yaw, p, pad, BOSS.swipe2.reach, BOSS.swipe2.arc);
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const dx = p.x - at.x;
  const dz = p.z - at.z;
  const along = dx * fx + dz * fz;
  const side = Math.abs(dx * fz - dz * fx);
  return along >= -0.5 && along <= BOSS.charge.length + pad && side <= BOSS.charge.halfWidth + 0.45 + pad;
}
function inSwipe(at: BossPoint, yaw: number, p: BossPoint, pad: number, reach: number, arc: number) {
  const d = distance(at, p);
  if (d > reach + pad) return false;
  const a = yawTo(at, p) - yaw;
  const off = Math.atan2(Math.sin(a), Math.cos(a));
  return d < 0.9 || Math.abs(off) <= arc / 2 + (pad > 0 ? 0.25 : 0);
}
/** the pound's wave: its front is `r` u from `at` now and a point is in its way if the front has yet to pass it and
 *  it is inside the wave's reach of where it started (BOSS.slam.radius + wave.reach) */
export function inWavePath(at: BossPoint, r: number, p: BossPoint, pad = 0): boolean {
  const d = distance(at, p);
  return d >= r - pad && d <= BOSS.slam.radius + BOSS.slam.wave.reach + pad;
}
/** where the leap comes down or a led crate lands: where you are plus `lead` s of the way you're going, at most
 *  `max` u ahead */
export function ledTarget(view: BossView, lead: number, max = Infinity): BossPoint {
  const v = view.targetVel;
  if (!v) return { x: view.target.x, z: view.target.z };
  const ahead = Math.hypot(v.x, v.z) * lead;
  const k = ahead > max ? (max / ahead) * lead : lead;
  return { x: view.target.x + v.x * k, z: view.target.z + v.z * k };
}
