// The test bot's shared shapes: what it observes, its goals and its state (core/bot.ts plays).
// Split from bot.ts (code-health D): the bot's closure became the BotState object, and its steps became modules.
import { mulberry32 } from "../loot/tables";
import type { BotInput, BotView, SaveV1 } from "../contracts";
import type { ExitKind } from "../world/extraction";
import { ENEMY, KINGPIN } from "../combat/weapons";
import * as botBoss from "./botboss";
import type { ContainerType } from "../loot/containers";
import type { LootTiming } from "../loot/search";

export type Point = { x: number; z: number };
type Weapon = "pistol" | "melee" | "unknown";
/** the range of the gun in hand (the Kingpin's when the view does not say) */
export const gunRange = (v: { player: { gun?: { range: number } } }) => v.player.gun?.range ?? KINGPIN.range;
export type BotObservation = Omit<BotView, "exits" | "enemies" | "crates"> & {
  enemies: (BotView["enemies"][number] & {
    boss?: boolean;
    escort?: boolean;
    armed?: boolean;
    elite?: boolean;
    gunRange?: number;
    /** the foreman's head height (core/botdrive.ts): the bot aims there */
    headY?: number;
    /** the foreman is open right now (stunned, or recovering from a big move): hits count extra */
    open?: boolean;
    /** seconds until an open foreman is up again (his stun or his recovery running out) */
    wakeIn?: number;
    phase?: 1 | 2 | 3;
    hiredGun?: boolean;
    offDuty?: boolean;
  })[];
  /** the foreman's live tells and seconds until each lands (ai/bossfight.ts bossThreats): the telegraph state, which
   *  the pose, sound and dust show on screen */
  bossThreats?: botBoss.BossThreat[];
  crates: (BotView["crates"][number] & { type?: ContainerType; area?: string })[];
  bodies?: (Point & { id: number })[];
  boars?: (Point & { notice: number })[];
  demo?: boolean;
  bossRoute?: "prepared" | "unprepared";
  lootTiming?: LootTiming;
  exits: { id: string; kind: ExitKind; x: number; z: number; open?: boolean }[];
  portals?: (Point & { id: string; to: Point })[];
  gates?: (Point & { id: string; open: boolean; breakable: boolean; usable: boolean; nx: number; nz: number })[];
  safePath?: (fx: number, fz: number, tx: number, tz: number, allow: (x: number, z: number) => boolean) => Point[];
  packMinValue?: number;
  player: BotView["player"] & {
    smoothies?: number;
    healing?: number;
    hp?: number;
    maxHp?: number;
    stamina?: number;
    usingItem?: boolean;
    healItem?: { heal: number; time: number };
    shotNoise?: number;
    /** the gun in hand (combat/gunstats.ts GUN) and the other slot (combat/arsenal.ts): the bot fires at the gun's
     *  own interval and range, and draws the other gun when the one in hand is dry */
    gun?: {
      slot: 0 | 1;
      interval: number;
      range: number;
      drawing: boolean;
      reloadSeconds?: number;
      other: { slot: 0 | 1; rounds: number } | null;
    };
  };
  raidId?: number;
  homePanelOpen?: boolean;
  searching?: boolean;
  extracting?: boolean;
  exitArmed?: Record<string, boolean | undefined>;
  upgrades?: SaveV1["upgrades"];
  outcome?: { type: "extract"; exit: ExitKind; value: number; raidT: number } | { type: "bonk-out"; raidT?: number };
  combatEvents?: {
    serial: number;
    type: "shot" | "kill";
    enemyId?: number;
    weapon: "pistol" | "melee" | "environment";
    raidT?: number;
  }[];
};
export type Goal = Point & {
  kind: "crate" | "pickup" | "exit" | "arm" | "station" | "break" | "door" | "boss" | "body";
  id: string | number;
};
export type TestBotInput = BotInput & { sprint?: boolean };
export type Snapshot = {
  scene: BotView["scene"];
  player: BotObservation["player"];
  raidT: number;
  lootTiming?: LootTiming;
  enemies: BotView["enemies"];
  crates: BotView["crates"];
  pickups: BotView["pickups"];
  exits: BotObservation["exits"];
};
export const distance = (left: Point, right: Point) => Math.hypot(left.x - right.x, left.z - right.z);
/** how far each kind's wind-up reaches (the reflex dodge triggers inside it) */
export const dodgeReach: Record<string, number> = {
  wild: ENEMY.wild.rangMax,
  bandit: ENEMY.bandit.reach,
  brute: ENEMY.brute.slam,
  sleeper: ENEMY.sleeper.charge,
};
export const goalKey = (goal: Goal) =>
  `${goal.kind}:${goal.id}${["arm", "break", "door"].includes(goal.kind) ? `:${goal.x}:${goal.z}` : ""}`;
export const dead = (enemy: BotView["enemies"][number]) => enemy.hp <= 0 || ["defeat", "dead"].includes(enemy.state);
/** createBot's state: what used to be its closure's variables */
/** everything the bot remembers between ticks (createBotState makes a fresh one) */
export interface BotState {
  /** 0-1: how much it loots before leaving, and whether it takes the boss on (BOT_POLICY.boss.minGreed) */
  greed: number;
  /** seconds before it reacts to a new threat or a wind-up */
  lag: number;
  /** its own seeded stream; the first draw picks `turn` */
  rng: () => number;
  /** which side it strafes and sidesteps to */
  turn: 1 | -1;
  /** the campaign log the bot tools read */
  events: object[];
  /** vault upgrade levels, from the view */
  levels: { mag: number; pack: number; heart: number };
  // the fight: when each threat was first seen and its wind-up started; how each kill was made; goals it gave up on
  // (until a time) and how often each failed; combat events already logged; bosses it has engaged
  threats: Map<number, { seen: number; windup: number | null }>;
  weapons: Map<number, Weapon>;
  blocked: Map<string, number>;
  exitRetryAt: Map<string, number>;
  failures: Map<string, number>;
  combatSeen: Set<number>;
  engagedBosses: Set<number>;
  /** the bot's clock (the sum of tick dts) and last tick's view */
  now: number;
  previous: Snapshot | undefined;
  // where it is going and the route there (core/bot-nav.ts)
  goal: Goal | undefined;
  waypoints: Point[];
  waypoint: number;
  pathAt: number;
  /** the watchdog: where it last made progress, and when */
  anchor: Point | undefined;
  progressAt: number;
  // this raid and this vault visit
  extracting: boolean;
  ended: boolean;
  boughtHome: boolean;
  soldHome: boolean;
  resupplied: boolean;
  homeWait: number;
  smoothies: number;
  /** cooldowns: the earliest `now` for the next heal, shot, swing and dash */
  nextHeal: number;
  nextShot: number;
  nextMelee: number;
  nextRoll: number;
  // The foreman's tells (G1.5 boss pass, core/botboss.ts): a prepared bot reads the telegraph state like a player
  // reads his pose, after its reaction lag. It walks out of the area by the shortest clear line, dashes when walking
  // would not make it in time (the dash's i-frames cover the hit) and keeps shooting while it moves.
  threatSeen: Map<string, number>;
  bossTactics: boolean;
  breakUntil: number | undefined;
  /** this raid's way home is only open past a hazard it would rather avoid: it routes through (core/bot-extract.ts) */
  reckless: boolean;
}
export function log(b: BotState, v: BotObservation, type: string, fields: object = {}) {
  b.events.push({ type, t: v.t, raidT: v.raidT, raid: v.raidId ?? v.raids, ...fields });
}
export function setGoal(b: BotState, value: Goal | undefined, player: Point) {
  if (b.goal && value && goalKey(b.goal) === goalKey(value)) return;
  b.goal = value;
  b.waypoints = [];
  b.waypoint = 0;
  b.pathAt = -Infinity;
  b.anchor = { x: player.x, z: player.z };
  b.progressAt = b.now;
  b.events.push({
    type: "route-goal",
    t: b.now,
    goal: value && goalKey(value),
    x: player.x,
    z: player.z,
    target: value && { x: value.x, z: value.z },
  });
}

/** a fresh bot: greed and reaction lag clamped, its own seeded stream (the first draw picks its strafe side) */
export function createBotState(opts: { greed: number; reactionLag: number; seed: number }): BotState {
  const rng = mulberry32(opts.seed);
  return {
    greed: Number.isFinite(opts.greed) ? Math.max(0, Math.min(1, opts.greed)) : 0.5,
    lag: Number.isFinite(opts.reactionLag) ? Math.max(0, opts.reactionLag) : 0.25,
    rng,
    turn: rng() < 0.5 ? -1 : 1,
    events: [],
    levels: { mag: 0, pack: 0, heart: 0 },
    threats: new Map(),
    weapons: new Map(),
    blocked: new Map(),
    exitRetryAt: new Map(),
    failures: new Map(),
    combatSeen: new Set(),
    engagedBosses: new Set(),
    now: 0,
    previous: undefined,
    goal: undefined,
    waypoints: [],
    waypoint: 0,
    pathAt: -Infinity,
    anchor: undefined,
    progressAt: 0,
    extracting: false,
    ended: false,
    boughtHome: false,
    soldHome: false,
    resupplied: false,
    homeWait: 0,
    smoothies: 0,
    nextHeal: 0,
    nextShot: 0,
    nextMelee: 0,
    nextRoll: 0,
    threatSeen: new Map(),
    bossTactics: false,
    breakUntil: undefined,
    reckless: false,
  };
}
