import type { BotInput, BotView, SaveV1 } from "../contracts";
import type { ExitId } from "../world/extraction";
import { BRIEFCASE, ENEMY, HEALS, KINGPIN, PLAYER } from "../combat/weapons";
import { AMMO_BUNDLE } from "../combat/calibers";
import { PRICES, itemDef, mulberry32 } from "../loot/tables";
import { BOSS } from "../ai/boss";
import * as botBoss from "./botboss";
import { AI_PRESETS } from "../ai/factions";
import type { ContainerType } from "../loot/containers";
import type { LootTiming } from "../loot/search";

type Point = { x: number; z: number };
type Weapon = "pistol" | "melee" | "unknown";
/** the range of the gun in hand (the Kingpin's when the view does not say) */
const gunRange = (v: { player: { gun?: { range: number } } }) => v.player.gun?.range ?? KINGPIN.range;
export type BotObservation = Omit<BotView, "exits" | "enemies" | "crates"> & {
  enemies: (BotView["enemies"][number] & {
    boss?: boolean;
    escort?: boolean;
    armed?: boolean;
    elite?: boolean;
    gunRange?: number;
    /** the foreman's head height (core/botdrive.ts): the bot aims there */
    headY?: number;
    /** the foreman takes 0.3x damage right now (supervising or raging) */
    guarded?: boolean;
    supervising?: boolean;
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
  exits: { id: ExitId; x: number; z: number; open?: boolean }[];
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
    shotNoise?: number;
    /** the gun in hand (combat/gunstats.ts GUN) and the other slot (combat/arsenal.ts): the bot fires at the gun's
     *  own interval and range, and draws the other gun when the one in hand is dry */
    gun?: {
      slot: 0 | 1;
      interval: number;
      range: number;
      drawing: boolean;
      other: { slot: 0 | 1; rounds: number } | null;
    };
  };
  raidId?: number;
  homePanelOpen?: boolean;
  searching?: boolean;
  extracting?: boolean;
  exitArmed?: Record<string, boolean | undefined>;
  upgrades?: SaveV1["upgrades"];
  outcome?: { type: "extract"; exit: ExitId; value: number; raidT: number } | { type: "bonk-out"; raidT?: number };
  combatEvents?: {
    serial: number;
    type: "shot" | "kill";
    enemyId?: number;
    weapon: "pistol" | "melee" | "environment";
    raidT?: number;
  }[];
};
export const botTelemetry: {
  raidId: number;
  outcome?: BotObservation["outcome"];
  combatEvents: NonNullable<BotObservation["combatEvents"]>;
} = { raidId: 0, combatEvents: [] };
let combatSerial = 0;
export function recordBotCombat(
  type: "shot" | "kill",
  weapon: "pistol" | "melee" | "environment",
  raidT: number,
  enemyId?: number,
) {
  botTelemetry.combatEvents.push({ serial: ++combatSerial, type, weapon, raidT, enemyId });
}
type Goal = Point & {
  kind: "crate" | "pickup" | "exit" | "arm" | "station" | "break" | "door" | "boss" | "body";
  id: string | number;
};
export type TestBotInput = BotInput & { sprint?: boolean };
type Snapshot = {
  scene: BotView["scene"];
  player: BotObservation["player"];
  raidT: number;
  lootTiming?: LootTiming;
  enemies: BotView["enemies"];
  crates: BotView["crates"];
  pickups: BotView["pickups"];
  exits: BotObservation["exits"];
};
const distance = (left: Point, right: Point) => Math.hypot(left.x - right.x, left.z - right.z);
/** how far each kind's wind-up reaches (the reflex dodge triggers inside it) */
const dodgeReach: Record<string, number> = {
  wild: ENEMY.wild.rangMax,
  bandit: ENEMY.bandit.reach,
  brute: ENEMY.brute.slam,
  sleeper: ENEMY.sleeper.charge,
};
const goalKey = (goal: Goal) =>
  `${goal.kind}:${goal.id}${["arm", "break", "door"].includes(goal.kind) ? `:${goal.x}:${goal.z}` : ""}`;
const dead = (enemy: BotView["enemies"][number]) => enemy.hp <= 0 || ["defeat", "dead"].includes(enemy.state);
export const BOT_POLICY = {
  supplies: { ordinaryHealing: HEALS.smoothie.heal, preparedHealing: 80, preparedRounds: 96 },
  demo: { baseContainers: 8, containersPerGreed: 8, returnSeconds: 165 },
  full: { baseContainers: 3, containersPerGreed: 9, returnSeconds: 270 },
  // G1.5 boss pass: an 800 HP plated foreman takes about 130-170 Kingpin rounds, so the bot commits at 112 rounds
  // and shops to 168 (was 64 and 96); it may stretch the return timer finishFightSeconds to end a fight it started
  boss: {
    minGreed: 0.75,
    ammo: 112,
    resupplyAmmo: 168,
    healing: 60,
    healthFraction: 0.8,
    combatHealingFraction: 0.4,
    containers: 8,
    areas: 3,
    unpreparedContainers: 8,
    unpreparedMelee: true,
    preparedEscortFirst: true,
    preparedRangedDodge: true,
    approachRange: 40,
    safetyMargin: 2,
    finishFightSeconds: 60,
    routeReturnSeconds: 240,
  },
  melee: { approachRange: 9, mobileWildRange: 8, stamina: 20 },
  navigation: { repairStep: 0.125, repairNodes: 6000, bridgeCells: 3 },
} as const;

type SupplyStock = { rounds: number; healing: number; money: number; freeSlots: number };
type SupplyPrices = { ammo8: number; smoothie: number };
type SupplyAction = "buyAmmo" | "buySmoothie";

/** @public tools/botrun.mjs calls it from a bundle of this module */
export function preparedResupply(stock: SupplyStock, prices: SupplyPrices): SupplyAction[] {
  const plan: ("buyAmmo" | "buySmoothie")[] = [];
  let money = stock.money;
  let healing = stock.healing;
  let rounds = stock.rounds;
  let space = stock.freeSlots;
  while (
    healing < BOT_POLICY.supplies.preparedHealing &&
    space > 0 &&
    prices.smoothie > 0 &&
    money >= prices.smoothie
  ) {
    plan.push("buySmoothie");
    healing += HEALS.smoothie.heal;
    space--;
    money -= prices.smoothie;
  }
  while (rounds < BOT_POLICY.boss.resupplyAmmo && prices.ammo8 > 0 && money >= prices.ammo8) {
    plan.push("buyAmmo");
    rounds += AMMO_BUNDLE.rounds;
    money -= prices.ammo8;
  }
  return plan;
}

export function botResupply(stock: SupplyStock, prices: SupplyPrices, profile: string | null): SupplyAction[] {
  if (profile === "prepared") return preparedResupply(stock, prices);
  if (profile === "unprepared") return [];
  const needsMedicine = stock.healing < BOT_POLICY.supplies.ordinaryHealing;
  const canBuy = stock.freeSlots > 0 && prices.smoothie > 0 && stock.money >= prices.smoothie;
  return needsMedicine && canBuy ? ["buySmoothie"] : [];
}

export function createBot(opts: { greed: number; reactionLag: number; seed: number }): {
  tick(v: BotObservation, dt: number): BotInput;
  events: object[];
} {
  const greed = Number.isFinite(opts.greed) ? Math.max(0, Math.min(1, opts.greed)) : 0.5;
  const lag = Number.isFinite(opts.reactionLag) ? Math.max(0, opts.reactionLag) : 0.25;
  const rng = mulberry32(opts.seed);
  const turn = rng() < 0.5 ? -1 : 1;
  const events: object[] = [];
  const levels = { mag: 0, pack: 0, heart: 0 };
  const threats = new Map<number, { seen: number; windup: number | null }>();
  const weapons = new Map<number, Weapon>();
  const blocked = new Map<string, number>();
  const failures = new Map<string, number>();
  const combatSeen = new Set<number>();
  const engagedBosses = new Set<number>();
  let now = 0,
    previous: Snapshot | undefined,
    goal: Goal | undefined;
  let waypoints: Point[] = [],
    waypoint = 0,
    pathAt = -Infinity;
  let anchor: Point | undefined,
    progressAt = 0;
  let extracting = false,
    ended = false,
    boughtHome = false,
    soldHome = false,
    resupplied = false;
  let homeWait = 0,
    smoothies = 0,
    nextHeal = 0,
    nextShot = 0,
    nextMelee = 0,
    nextRoll = 0;

  function log(v: BotObservation, type: string, fields: object = {}) {
    events.push({ type, t: v.t, raidT: v.raidT, raid: v.raidId ?? v.raids, ...fields });
  }

  function setGoal(value: Goal | undefined, player: Point) {
    if (goal && value && goalKey(goal) === goalKey(value)) return;
    goal = value;
    waypoints = [];
    waypoint = 0;
    pathAt = -Infinity;
    anchor = { x: player.x, z: player.z };
    progressAt = now;
    events.push({
      type: "route-goal",
      t: now,
      goal: value && goalKey(value),
      x: player.x,
      z: player.z,
      target: value && { x: value.x, z: value.z },
    });
  }

  function bossPrepared(v: BotObservation): boolean {
    return (
      v.player.ammo + v.player.mag >= BOT_POLICY.boss.ammo &&
      (v.player.healing ?? 0) >= BOT_POLICY.boss.healing &&
      (v.player.hp ?? 0) >= (v.player.maxHp ?? 100) * BOT_POLICY.boss.healthFraction
    );
  }

  function tourComplete(v: BotObservation): boolean {
    const opened = v.crates.filter((crate) => crate.opened);
    return (
      !v.demo ||
      (opened.length >=
        (v.bossRoute === "unprepared" ? BOT_POLICY.boss.unpreparedContainers : BOT_POLICY.boss.containers) &&
        new Set(opened.map((crate) => crate.area).filter(Boolean)).size >= BOT_POLICY.boss.areas)
    );
  }

  function bossAllowed(v: BotObservation): boolean {
    return (
      greed >= BOT_POLICY.boss.minGreed &&
      tourComplete(v) &&
      (v.bossRoute === "unprepared" ? !bossPrepared(v) : bossPrepared(v))
    );
  }

  // An A* search probes thousands of cells against one observation. Capture its exclusions once.
  function pathSafety(v: BotObservation) {
    const hazards: { enemy: Point; radius: number; from: number }[] = [];
    for (const boar of v.boars ?? []) {
      hazards.push({ enemy: boar, radius: boar.notice, from: distance(v.player, boar) });
    }
    for (const enemy of v.enemies) {
      if (dead(enemy)) continue;
      let radius: number;
      let from = distance(v.player, enemy);
      const noise = v.player.shotNoise ?? KINGPIN.noise;
      if (enemy.elite && ["patrol", "return"].includes(enemy.state)) {
        radius = Math.max(AI_PRESETS.hired.sight, noise * AI_PRESETS.hired.hearing) + BOT_POLICY.boss.safetyMargin;
      } else if (enemy.boss && !bossAllowed(v) && !engagedBosses.has(enemy.id)) {
        radius = Math.max(BOSS.sight, noise * BOSS.hearing) + BOT_POLICY.boss.safetyMargin;
      } else if (!enemy.boss && greed < BOT_POLICY.boss.minGreed && enemy.kind === "sleeper" && !enemy.awake) {
        radius = ENEMY.sleeper.wake + PLAYER.radius + 0.5;
        from = Infinity;
      } else continue;
      hazards.push({ enemy, radius, from });
    }
    return (x: number, z: number) => {
      for (const { enemy, radius, from } of hazards) {
        const dx = x - enemy.x,
          dz = z - enemy.z;
        if (Math.abs(dx) > radius || Math.abs(dz) > radius) continue;
        const d = Math.hypot(dx, dz);
        if (d <= radius && d < from) return false;
      }
      return true;
    };
  }

  function safe(v: BotObservation, point: Point) {
    return pathSafety(v)(point.x, point.z);
  }

  function segment(v: BotObservation, from: Point, to: Point): boolean {
    if (v.portals?.some((portal) => distance(from, portal) < 0.1 && distance(to, portal.to) < 0.1)) return true;
    const steps = Math.max(1, Math.ceil(distance(from, to) / 0.4));
    const allowed = pathSafety(v);
    for (let index = 1; index <= steps; index++) {
      const point = { x: from.x + ((to.x - from.x) * index) / steps, z: from.z + ((to.z - from.z) * index) / steps };
      if (!v.walkable(point.x, point.z) || !allowed(point.x, point.z)) return false;
    }
    return true;
  }

  function repairRoute(v: BotObservation, target: Point, reach = 1.1): Point[] | null {
    const key = (point: Point) => `${point.x},${point.z}`;
    const step = BOT_POLICY.navigation.repairStep;
    const start = { x: v.player.x, z: v.player.z };
    const score = (point: Point, cost: number) =>
      cost + (Math.abs(point.x - target.x) + Math.abs(point.z - target.z)) * 1.001;
    const queue: { point: Point; cost: number; score: number }[] = [],
      parents = new Map<string, Point | null>(),
      costs = new Map<string, number>(),
      closed = new Set<string>();
    for (const [offsetX, offsetZ] of [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const point = { x: start.x + offsetX * step, z: start.z + offsetZ * step };
      const cost = distance(v.player, point);
      if (segment(v, v.player, point)) {
        queue.push({ point, cost, score: score(point, cost) });
        parents.set(key(point), null);
        costs.set(key(point), cost);
      }
    }
    for (let expanded = 0; queue.length && expanded < BOT_POLICY.navigation.repairNodes; expanded++) {
      let best = 0;
      for (let index = 1; index < queue.length; index++) if (queue[index].score < queue[best].score) best = index;
      const { point: current, cost } = queue.splice(best, 1)[0];
      if (closed.has(key(current))) continue;
      closed.add(key(current));
      if (distance(current, target) <= reach) {
        const points: Point[] = [];
        let point: Point | null = current;
        while (point) {
          points.push(point);
          point = parents.get(key(point)) ?? null;
        }
        points.reverse();
        const simplified: Point[] = [];
        let from: Point = v.player;
        for (let cursor = 0; cursor < points.length; cursor++) {
          if (!points[cursor + 1] || !segment(v, from, points[cursor + 1])) {
            simplified.push(points[cursor]);
            from = points[cursor];
          }
        }
        return simplified;
      }
      for (const [offsetX, offsetZ] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const point = { x: current.x + offsetX * step, z: current.z + offsetZ * step },
          nextCost = cost + step;
        if (closed.has(key(point)) || nextCost >= (costs.get(key(point)) ?? Infinity) || !segment(v, current, point))
          continue;
        parents.set(key(point), current);
        costs.set(key(point), nextCost);
        queue.push({ point, cost: nextCost, score: score(point, nextCost) });
      }
    }
    return null;
  }

  function directRoute(v: BotObservation, target: Point, reach = 1.8): Point[] | null {
    if (distance(v.player, target) <= reach) return [];
    const endpoints: Point[] = [target];
    for (let index = 0; index < 8; index++) {
      const angle = (index * Math.PI) / 4;
      endpoints.push({ x: target.x + Math.cos(angle) * 1.1, z: target.z + Math.sin(angle) * 1.1 });
    }
    const allowed = pathSafety(v);
    for (const endpoint of endpoints) {
      if ((endpoint !== target && !v.walkable(endpoint.x, endpoint.z)) || !allowed(endpoint.x, endpoint.z)) continue;
      const findPath = (origin: Point) =>
        v.safePath
          ? v.safePath(origin.x, origin.z, endpoint.x, endpoint.z, allowed)
          : v.path(origin.x, origin.z, endpoint.x, endpoint.z);
      let points = findPath(v.player);
      if (!points.length) {
        const start = { x: Math.floor(v.player.x) + 0.5, z: Math.floor(v.player.z) + 0.5 };
        const origins: Point[] = [];
        for (let offsetX = -BOT_POLICY.navigation.bridgeCells; offsetX <= BOT_POLICY.navigation.bridgeCells; offsetX++)
          for (
            let offsetZ = -BOT_POLICY.navigation.bridgeCells;
            offsetZ <= BOT_POLICY.navigation.bridgeCells;
            offsetZ++
          )
            origins.push({ x: start.x + offsetX, z: start.z + offsetZ });
        origins.sort((left, right) => distance(v.player, left) - distance(v.player, right));
        for (const origin of origins) {
          if (!v.walkable(origin.x, origin.z) || !safe(v, origin)) continue;
          const bridged = findPath(origin);
          if (!bridged.length) continue;
          const connector = segment(v, v.player, origin) ? [origin] : repairRoute(v, origin, 0.2);
          if (connector) {
            points = [...connector, ...bridged];
            break;
          }
        }
      }
      if (!points.length) continue;
      let from: Point = v.player,
        valid = true;
      const checked: Point[] = [];
      for (const point of points) {
        if (segment(v, from, point)) {
          checked.push(point);
          from = point;
        } else {
          const repaired = repairRoute({ ...v, player: { ...v.player, ...from } }, point);
          if (!repaired) {
            valid = false;
            break;
          }
          checked.push(...repaired);
          from = repaired.at(-1) ?? from;
        }
      }
      if (valid && distance(from, target) <= reach) return checked;
      if (valid && segment(v, from, target)) return [...checked, target];
      if (valid) {
        const tail = repairRoute({ ...v, player: { ...v.player, ...from } }, target, reach);
        if (tail) return [...checked, ...tail];
      }
    }
    return null;
  }

  function route(v: BotObservation, target: Point, reach = 1.8): Point[] | null {
    const direct = directRoute(v, target, reach);
    if (direct) return direct;
    let best: Point[] | null = null,
      bestLength = Infinity;
    for (const portal of v.portals ?? []) {
      const before = directRoute(v, portal, 1.3);
      if (!before) continue;
      const after = directRoute({ ...v, player: { ...v.player, ...portal.to } }, target, reach);
      if (!after) continue;
      const points = [...before, { x: portal.x, z: portal.z }, portal.to, ...after];
      let length = 0,
        from: Point = v.player;
      for (const point of points) {
        if (!v.portals?.some((entry) => distance(from, entry) < 0.1 && distance(point, entry.to) < 0.1))
          length += distance(from, point);
        from = point;
      }
      if (length < bestLength) {
        best = points;
        bestLength = length;
      }
    }
    return best;
  }

  function choose(v: BotObservation, candidates: Goal[]): Goal | undefined {
    let best: Goal | undefined,
      bestLength = Infinity;
    const lowerBound = (target: Point) =>
      Math.max(
        0,
        Math.min(
          distance(v.player, target),
          ...(v.portals ?? []).map((portal) => distance(v.player, portal) + distance(portal.to, target)),
        ) - 1.8,
      );
    const ordered = candidates
      .map((candidate) => ({ candidate, bound: lowerBound(candidate) }))
      .sort(
        (left, right) =>
          left.bound - right.bound || String(left.candidate.id).localeCompare(String(right.candidate.id)),
      );
    for (const { candidate, bound } of ordered) {
      if (bound > bestLength) break;
      if ((blocked.get(goalKey(candidate)) ?? 0) > now) continue;
      const points = route(v, candidate, candidate.kind === "pickup" ? 0.8 : 1.8);
      if (points === null) {
        blocked.set(goalKey(candidate), now + 10);
        continue;
      }
      let from: Point = v.player,
        length = 0;
      for (const point of points) {
        if (!v.portals?.some((portal) => distance(from, portal) < 0.1 && distance(point, portal.to) < 0.1))
          length += distance(from, point);
        from = point;
      }
      if (length < bestLength) {
        best = candidate;
        bestLength = length;
      }
    }
    return best;
  }

  function walk(v: BotObservation, input: BotInput, interact = true) {
    if (!goal) return;
    const reach =
      goal.kind === "crate" || goal.kind === "body"
        ? 1.8
        : goal.kind === "pickup"
          ? 0.8
          : goal.kind === "break" || goal.kind === "door"
            ? 0.3
            : 1.3;
    if (distance(v.player, goal) <= reach) {
      input.interact = interact;
      return;
    }
    if (now - pathAt > 1.5 || waypoint >= waypoints.length) {
      const points = route(v, goal, reach);
      pathAt = now;
      if (points === null) {
        blocked.set(goalKey(goal), now + 10);
        setGoal(undefined, v.player);
        return;
      }
      waypoints = points;
      waypoint = 0;
    }
    const portal = v.portals?.find(
      (portal) =>
        distance(v.player, portal) < 1.3 && waypoints.slice(waypoint).some((point) => distance(point, portal.to) < 0.1),
    );
    if (portal) {
      input.interact = true;
      pathAt = -Infinity;
      return;
    }
    // The final waypoint can be less than one stride away while the item is still out of reach.
    while (
      waypoint + 1 < waypoints.length &&
      distance(v.player, waypoints[waypoint]) < 0.3 &&
      segment(v, v.player, waypoints[waypoint + 1])
    )
      waypoint++;
    while (waypoint + 1 < waypoints.length && segment(v, v.player, waypoints[waypoint + 1])) waypoint++;
    const point = waypoints[waypoint];
    if (!point) return;
    const length = distance(v.player, point);
    if (length > 0) input.move = [(point.x - v.player.x) / length, (point.z - v.player.z) / length];
  }

  function finish(v: BotObservation, snapshot: Snapshot, bonk: boolean) {
    if (ended) return;
    ended = true;
    if (bonk)
      log(v, "bonk-out", {
        raidT: v.outcome?.raidT ?? snapshot.raidT,
        value: snapshot.player.packValue,
        inferred: v.outcome?.type !== "bonk-out",
      });
    else {
      const exit =
        v.outcome?.type === "extract"
          ? v.outcome.exit
          : goal?.kind === "exit"
            ? goal.id
            : snapshot.exits.reduce<BotObservation["exits"][number] | undefined>(
                (best, candidate) =>
                  !best || distance(snapshot.player, candidate) < distance(snapshot.player, best) ? candidate : best,
                undefined,
              )?.id;
      log(v, "extract", {
        exit: exit ?? "unknown",
        raidT: v.outcome?.type === "extract" ? v.outcome.raidT : snapshot.raidT,
        value: v.outcome?.type === "extract" ? v.outcome.value : snapshot.player.packValue,
        inferred: v.outcome?.type !== "extract",
      });
    }
    log(v, "ammo-at-end", {
      ammo: snapshot.player.ammo + snapshot.player.mag,
      reserve: snapshot.player.ammo,
      loaded: snapshot.player.mag,
    });
    if (snapshot.lootTiming) log(v, "loot-timing", snapshot.lootTiming);
  }

  function observe(v: BotObservation) {
    if (v.scene === "raid" && previous?.scene !== "raid") {
      threats.clear();
      weapons.clear();
      failures.clear();
      blocked.clear();
      combatSeen.clear();
      engagedBosses.clear();
      bossTactics = false;
      breakUntil = undefined;
      extracting = false;
      ended = false;
      smoothies = 0;
      resupplied = false;
      nextShot = nextMelee = nextRoll = nextHeal = 0;
      setGoal(undefined, v.player);
    }
    if (previous?.scene === "raid") {
      if (v.scene !== "raid") {
        const bonk = v.outcome
          ? v.outcome.type === "bonk-out"
          : previous.player.hearts <= 0 || !previous.exits.some((exit) => distance(previous!.player, exit) <= 1.75);
        finish(v, previous, bonk);
      } else {
        const ammoGained = v.player.ammo + v.player.mag - previous.player.ammo - previous.player.mag;
        if (ammoGained > 0) {
          resupplied = true;
          log(v, "ammo-collected", { rounds: ammoGained });
        }
        if ((v.player.hp ?? v.player.hearts) < (previous.player.hp ?? previous.player.hearts))
          log(v, "hurt", {
            hp: v.player.hp === undefined ? undefined : previous.player.hp! - v.player.hp,
            hearts: previous.player.hearts - v.player.hearts,
          });
        if (v.player.rolling && !previous.player.rolling) log(v, "roll");
        for (const crate of v.crates) {
          if (crate.opened && previous.crates.some((before) => before.id === crate.id && !before.opened))
            log(v, "crate-opened", { id: crate.id, tier: crate.tier });
        }
        if (v.combatEvents === undefined) {
          if (v.player.mag < previous.player.mag)
            log(v, "shot", { count: previous.player.mag - v.player.mag, weapon: "pistol", inferred: true });
          for (const enemy of previous.enemies) {
            const current = v.enemies.find((candidate) => candidate.id === enemy.id);
            if (!dead(enemy) && (!current || dead(current)))
              log(v, "kill", {
                id: enemy.id,
                kind: enemy.kind,
                weapon: weapons.get(enemy.id) ?? "unknown",
                inferred: true,
              });
          }
        }
        for (const pickup of previous.pickups) {
          if (
            itemDef(pickup.item).kind === "heal" &&
            distance(previous.player, pickup) <= 1.5 &&
            !v.pickups.some((current) => current.id === pickup.id)
          )
            smoothies++;
        }
      }
    }
    for (const event of v.combatEvents ?? []) {
      if (combatSeen.has(event.serial)) continue;
      combatSeen.add(event.serial);
      log(v, event.type, {
        id: event.enemyId,
        weapon: event.weapon,
        raidT: event.raidT ?? v.raidT,
        count: event.type === "shot" ? 1 : undefined,
        inferred: false,
      });
    }
    if (v.scene === "bunker" && previous?.scene !== "bunker") {
      boughtHome = false;
      soldHome = false;
      homeWait = now;
      setGoal(undefined, v.player);
    }
    if (v.upgrades) Object.assign(levels, v.upgrades);
    if (v.player.smoothies !== undefined) smoothies = Math.max(0, v.player.smoothies);
    if (v.scene === "raid" && v.outcome) {
      finish(
        v,
        {
          scene: v.scene,
          player: { ...v.player },
          raidT: v.raidT,
          lootTiming: v.lootTiming,
          enemies: [],
          crates: [],
          pickups: [],
          exits: v.exits,
        },
        v.player.hearts <= 0 || v.outcome?.type === "bonk-out",
      );
    }
  }

  function bunker(v: BotObservation, input: BotInput) {
    if (v.homePanelOpen) {
      input.ui = "leave";
      return;
    }
    if (v.homePanelOpen !== undefined) {
      if (!soldHome) {
        soldHome = true;
        input.interact = true;
        return;
      }
      if (!boughtHome) {
        const upgrade = (Object.keys(levels) as (keyof typeof levels)[])
          .map((id) => ({ id, price: PRICES.upgrades[id][levels[id]] }))
          .filter((candidate) => candidate.price !== undefined && candidate.price <= v.money)
          .sort((left, right) => left.price - right.price)[0];
        boughtHome = true;
        if (upgrade) {
          input.buy = upgrade.id;
          return;
        }
      }
      input.ui = "start";
      return;
    }
    if (!soldHome && v.player.packValue > 0) {
      const station = v.stations.find((candidate) => candidate.id === "sell");
      if (station && now - homeWait < 8) {
        setGoal({ ...station, kind: "station" }, v.player);
        walk(v, input);
        return;
      }
    }
    soldHome = true;
    if (!boughtHome) {
      const upgrades = (Object.keys(PRICES.upgrades) as (keyof typeof levels)[])
        .map((id) => ({ id, price: PRICES.upgrades[id][levels[id]] }))
        .filter((upgrade) => upgrade.price !== undefined && upgrade.price <= v.money)
        .sort((left, right) => left.price - right.price || left.id.localeCompare(right.id));
      const upgrade = upgrades[0];
      const station = v.stations.find((candidate) => candidate.id === "bench");
      if (upgrade && station && (blocked.get(`station:${station.id}`) ?? 0) <= now) {
        setGoal({ ...station, kind: "station" }, v.player);
        walk(v, input);
        if (input.interact) {
          input.buy = upgrade.id;
          boughtHome = true;
        }
        return;
      }
      boughtHome = true;
    }
    const ladder = v.stations.find((station) => station.id === "ladder");
    if (ladder) {
      setGoal({ ...ladder, kind: "station" }, v.player);
      walk(v, input);
    }
  }

  function dodge(v: BotObservation, input: BotInput, enemy: BotObservation["enemies"][number]): boolean {
    if (
      v.player.rolling ||
      (v.player.stamina ?? PLAYER.stamina.max) < PLAYER.stamina.roll ||
      now < nextRoll ||
      now < nextMelee - BRIEFCASE.cycle + BRIEFCASE.wind
    )
      return false;
    const length = distance(v.player, enemy) || 1;
    const away: [number, number] = [(v.player.x - enemy.x) / length, (v.player.z - enemy.z) / length];
    const side: [number, number] = [-away[1] * turn, away[0] * turn];
    const rangedDodge = v.bossRoute === "prepared" && BOT_POLICY.boss.preparedRangedDodge;
    const rangedBoss = enemy.boss && rangedDodge && length > BOSS.swipe.reach;
    const options =
      enemy.armed || rangedBoss || enemy.kind === "wild" || enemy.kind === "sleeper"
        ? [side, away, [-side[0], -side[1]]]
        : [away, side, [-side[0], -side[1]]];
    for (const vector of options) {
      const target = { x: v.player.x + vector[0] * PLAYER.roll.dist, z: v.player.z + vector[1] * PLAYER.roll.dist };
      if (!segment(v, v.player, target)) continue;
      input.move = [vector[0], vector[1]];
      input.aim = [enemy.x, enemy.z];
      input.roll = true;
      nextRoll = now + PLAYER.roll.time + PLAYER.roll.skid + PLAYER.roll.cooldown;
      return true;
    }
    return false;
  }

  // The foreman's tells (G1.5 boss pass, core/botboss.ts): a prepared bot reads the telegraph state like a player
  // reads his pose, after its reaction lag. It walks out of the area by the shortest clear line, dashes when walking
  // would not make it in time (the dash's i-frames cover the hit) and keeps shooting while it moves.
  const threatSeen = new Map<string, number>();
  let bossTactics = false;
  let breakUntil: number | undefined;
  function bossEscape(v: BotObservation, input: TestBotInput): boolean {
    const danger = botBoss.threatsToDodge(threatSeen, v.bossThreats ?? [], now, lag, v.player);
    if (!danger.length) return false;
    const boss = v.enemies.find((enemy) => enemy.boss && !dead(enemy));
    const way = botBoss.escapeHeading(v.player, danger, boss, (to) => segment(v, v.player, to));
    if (!way) return false;
    input.move = [way.dx, way.dz];
    const hired = activeHired(v);
    const target = boss?.guarded || hired.length ? sideTarget(v, hired) : boss;
    if (target) shootWhileDodging(v, input, target);
    if (botBoss.mustRoll(way.d, danger) && canRoll(v)) {
      input.roll = true;
      nextRoll = now + PLAYER.roll.time + PLAYER.roll.skid + PLAYER.roll.cooldown;
    }
    if (!input.roll && !input.fire) sprintAway(v, input);
    return true;
  }
  function shootWhileDodging(v: BotObservation, input: BotInput, target: BotObservation["enemies"][number]) {
    input.aim = [target.x, target.z];
    input.aimY = target.headY;
    if (v.player.mag <= 0 || now < nextShot || !v.los(v.player.x, v.player.z, target.x, target.z)) return;
    input.fire = true;
    nextShot = now + (v.player.gun?.interval ?? KINGPIN.interval);
    weapons.set(target.id, "pistol");
  }
  // a guarded foreman (0.3x) is not worth rounds mid-dodge: the nearest of his crew in sight and in range instead
  function activeHired(v: BotObservation) {
    return v.enemies.filter((enemy) => enemy.hiredGun && !enemy.offDuty && !dead(enemy));
  }
  function sprintAway(v: BotObservation, input: TestBotInput) {
    // The input goes through the player controller, with enough stamina held back for a dodge.
    const { sprintStart, roll } = PLAYER.stamina;
    if ((v.player.stamina ?? 0) >= Math.max(sprintStart, roll) && !v.player.rolling) input.sprint = true;
  }
  function breakContact(v: BotObservation, input: TestBotInput, boss: Point, hired: readonly Point[]) {
    // A short burst creates room to take on the crew. Rejoin the fight if the flank leads nowhere.
    const { reach, seconds } = botBoss.BOT_BOSS.breakContact;
    if (breakUntil === undefined && distance(v.player, boss) < reach) breakUntil = now + seconds;
    if (breakUntil === undefined || now >= breakUntil) return false;
    const move = botBoss.coverHeading(v.player, boss, hired, (to) => segment(v, v.player, to), v.los);
    if (!move) return false;
    input.move = move;
    sprintAway(v, input);
    return true;
  }
  function sideTarget(v: BotObservation, hired: BotObservation["enemies"]) {
    let best: BotObservation["enemies"][number] | undefined;
    for (const enemy of hired.length ? hired : v.enemies) {
      if (enemy.boss || enemy.offDuty || dead(enemy) || distance(v.player, enemy) > gunRange(v)) continue;
      if (!v.los(v.player.x, v.player.z, enemy.x, enemy.z)) continue;
      if (!best || distance(v.player, enemy) < distance(v.player, best)) best = enemy;
    }
    return best;
  }
  function canRoll(v: BotObservation) {
    const stamina = v.player.stamina ?? PLAYER.stamina.max;
    return !v.player.rolling && stamina >= PLAYER.stamina.roll && now >= nextRoll;
  }
  // the foreman's tactics (read his tells, punish stuns, aim for the head) belong to any bot that takes him on
  // prepared: the prepared route, or an opportunistic engagement that met the preparation thresholds when it began.
  // Unprepared stress routes and under-supplied greedy bots keep the old reflex dodge and lose, as intended
  function bossSkill(v: BotObservation) {
    if (v.bossRoute === "prepared") return true;
    if (v.bossRoute === "unprepared") return false;
    if (bossTactics) return true;
    const near = v.enemies.some((enemy) => enemy.boss && !dead(enemy) && distance(v.player, enemy) < BOSS.yard);
    return bossPrepared(v) && near;
  }
  // who to shoot: a stunned foreman in reach comes first (the punish window: plates off, hits 1.1x); a guarded one
  // (0.3x) is not worth the rounds while anything else is in sight
  function pickTarget(v: BotObservation, ready: BotObservation["enemies"], skill: boolean) {
    const sees = (enemy: Point) => v.los(v.player.x, v.player.z, enemy.x, enemy.z);
    const inGun = (enemy: Point) => distance(v.player, enemy) <= gunRange(v);
    const stunned = skill ? ready.find((c) => c.boss && c.state === "stunned" && inGun(c) && sees(c)) : undefined;
    if (stunned) return stunned;
    const othersUp = skill && ready.some((other) => !other.boss && sees(other));
    return ready.find((c) => sees(c) && !(othersUp && c.guarded));
  }
  // a dry gun against the foreman: no brawling in the open; swing only in his recovery window, else keep away
  function dryGunBoss(v: BotObservation, input: BotInput, boss: BotObservation["enemies"][number], range: number) {
    if (boss.state !== "recover" || range >= botBoss.BOT_BOSS.dryGun.swingWithin) {
      const away = botBoss.dryGunRetreat(v.player, boss, (to) => segment(v, v.player, to));
      if (away) input.move = away;
      return !!away;
    }
    if (range > BRIEFCASE.reach + 0.3) {
      const l = range || 1;
      input.move = [(boss.x - v.player.x) / l, (boss.z - v.player.z) / l];
    } else if (now >= nextMelee) {
      input.melee = true;
      nextMelee = now + BRIEFCASE.cycle;
      weapons.set(boss.id, "melee");
    }
    return true;
  }

  // a prepared bot finishes the foreman fight it started (G1.5 boss pass: 60-120 s fights): the return timer waits up
  // to finishFightSeconds while he is alive, engaged and near, and the bot is healthy enough with rounds left
  function midFight(v: BotObservation) {
    if (v.bossRoute === "unprepared" || !bossTactics) return false;
    const engaged = v.enemies.find((enemy) => enemy.boss && !dead(enemy) && engagedBosses.has(enemy.id));
    return !!engaged && botBoss.worthFinishing(v.player, engaged);
  }
  // the foreman as a goal: when the route allows him, or (midFight) one it already engaged even after its supplies
  // dipped under the commit thresholds
  function bossReachable(enemy: { id: number }) {
    return (blocked.get(`boss:${enemy.id}`) ?? 0) <= now;
  }

  function bossGoal(v: BotObservation, fighting: boolean) {
    const allowed = bossAllowed(v);
    const reacquire = v.bossRoute === "prepared" && v.raidT < BOT_POLICY.boss.routeReturnSeconds;
    if (!allowed && !fighting && !reacquire) return undefined;
    const inRange = (enemy: Point) => !!v.bossRoute || distance(v.player, enemy) < BOT_POLICY.boss.approachRange;
    return v.enemies.find(
      (enemy) =>
        enemy.boss &&
        !dead(enemy) &&
        inRange(enemy) &&
        bossReachable(enemy) &&
        (allowed ||
          (engagedBosses.has(enemy.id) &&
            (fighting || (reacquire && botBoss.worthFinishing(v.player, enemy, BOT_POLICY.boss.approachRange))))),
    );
  }

  function combat(v: BotObservation, input: TestBotInput): boolean {
    const tactical = v.bossRoute === "prepared";
    const skill = bossSkill(v);
    if (skill && bossEscape(v, input)) return true;
    const hired = skill ? activeHired(v).filter((enemy) => distance(v.player, enemy) <= gunRange(v)) : [];
    const foreman = skill ? v.enemies.find((enemy) => enemy.boss && !dead(enemy)) : undefined;
    const nearby = v.enemies
      .filter(
        (enemy) =>
          !enemy.offDuty &&
          !dead(enemy) &&
          distance(v.player, enemy) <=
            Math.max(
              9,
              enemy.armed || enemy.boss || (tactical && (enemy.escort || enemy.windup || enemy.state === "throwing"))
                ? gunRange(v)
                : enemy.kind === "sleeper" && enemy.awake
                  ? ENEMY.sleeper.charge
                  : 0,
            ),
      )
      .filter((enemy) => !enemy.elite || enemy.hiredGun || !["patrol", "return"].includes(enemy.state))
      .filter((enemy) => !enemy.boss || greed >= BOT_POLICY.boss.minGreed)
      .filter((enemy) => enemy.kind !== "sleeper" || enemy.awake || greed >= BOT_POLICY.boss.minGreed);
    for (const enemy of nearby) {
      let threat = threats.get(enemy.id);
      if (!threat) {
        threat = { seen: now, windup: null };
        threats.set(enemy.id, threat);
      }
      if (enemy.windup && threat.windup === null) threat.windup = now;
      if (!enemy.windup) threat.windup = null;
    }
    for (const id of threats.keys()) if (!nearby.some((enemy) => enemy.id === id)) threats.delete(id);
    const escortFirst = skill && BOT_POLICY.boss.preparedEscortFirst;
    const ready = nearby
      .filter((enemy) => now - threats.get(enemy.id)!.seen >= lag)
      .sort(
        (left, right) =>
          (escortFirst
            ? Number(!!right.hiredGun) - Number(!!left.hiredGun) || Number(!!right.escort) - Number(!!left.escort)
            : 0) ||
          distance(v.player, left) - distance(v.player, right) ||
          left.id - right.id,
      );
    for (const enemy of ready) {
      const threat = threats.get(enemy.id)!;
      if (skill && enemy.boss) continue; // a prepared bot reads the foreman's tells instead (bossEscape)
      const bossReach = tactical && BOT_POLICY.boss.preparedRangedDodge ? BOSS.toss.max : BOSS.swipe.reach;
      const range = enemy.gunRange ?? (enemy.boss ? bossReach : dodgeReach[enemy.kind]);
      if (
        enemy.windup &&
        threat.windup !== null &&
        now - threat.windup >= lag &&
        distance(v.player, enemy) <= range + PLAYER.radius &&
        dodge(v, input, enemy)
      )
        return true;
    }
    const crewTarget = hired.length
      ? pickTarget(
          v,
          ready.filter((enemy) => !enemy.boss),
          skill,
        )
      : undefined;
    if (
      foreman &&
      (hired.length || foreman.supervising) &&
      !crewTarget &&
      !extracting &&
      v.raidT < BOT_POLICY.boss.routeReturnSeconds
    ) {
      if (breakContact(v, input, foreman, hired)) return true;
    }
    const enemy = hired.length ? crewTarget : pickTarget(v, ready, skill);
    if (!enemy || v.player.rolling) return false;
    const encounterBoss = enemy.boss
      ? enemy
      : enemy.escort && goal?.kind === "boss"
        ? v.enemies.find((candidate) => candidate.id === goal!.id && candidate.boss && !dead(candidate))
        : undefined;
    if (encounterBoss && !engagedBosses.has(encounterBoss.id)) {
      engagedBosses.add(encounterBoss.id);
      bossTactics = skill;
      log(v, "boss-engaged", { enemyId: encounterBoss.id, via: enemy.escort ? "escort" : "boss" });
    }
    input.aim = [enemy.x, enemy.z];
    // his head is bare: the plates take 60% off body shots from the front
    if (skill && enemy.boss) input.aimY = enemy.headY;
    if (skill && enemy.boss && enemy.guarded) {
      const move = botBoss.guardedCircle(v.player, enemy, now, (to) => segment(v, v.player, to));
      if (move) input.move = move;
      return !!move;
    }
    const range = distance(v.player, enemy);
    if (enemy.kind === "sleeper" && enemy.state !== "stunned") return false;
    // the foreman's monkeys are briefcase work for a prepared bot, carefully (the rounds are for him)
    const tells = v.bossThreats?.length ?? 0;
    const ordinary = !enemy.boss && (!enemy.escort || (skill && botBoss.escortMeleeSafe(v.player, enemy, tells)));
    const meleeWindow =
      ordinary &&
      (!enemy.armed || enemy.state === "reload" || range < 1.5) &&
      range <= BOT_POLICY.melee.approachRange &&
      (enemy.kind === "bandit" ||
        (enemy.kind === "wild" &&
          (range <= BOT_POLICY.melee.mobileWildRange || ["rooted", "throwing"].includes(enemy.state)))) &&
      (v.player.stamina ?? PLAYER.stamina.max) >= BOT_POLICY.melee.stamina &&
      segment(v, v.player, enemy);
    const recklessBoss =
      enemy.boss && v.bossRoute === "unprepared" && BOT_POLICY.boss.unpreparedMelee && !bossPrepared(v);
    const swingWithin = botBoss.BOT_BOSS.dryGun.swingWithin;
    const stunPunish = skill && enemy.boss && enemy.state === "stunned" && range < swingWithin;
    const dry = v.player.ammo + v.player.mag === 0;
    if (skill && enemy.boss && dry && !stunPunish) return dryGunBoss(v, input, enemy, range);
    const inReach = range <= BRIEFCASE.reach + 0.3;
    const wantsMelee = ((!skill || !enemy.hiredGun) && (inReach || meleeWindow || recklessBoss || stunPunish)) || dry;
    const melee = wantsMelee && (v.player.stamina ?? PLAYER.stamina.max) >= 4;
    if (melee) {
      if (range <= BRIEFCASE.reach + 0.3 && now >= nextMelee) {
        input.melee = true;
        nextMelee = now + BRIEFCASE.cycle;
        weapons.set(enemy.id, "melee");
      } else if (range > BRIEFCASE.reach + 0.3) {
        const points = route(v, enemy, 1.5);
        const point = points
          ?.filter((candidate) => distance(v.player, candidate) > 0.3 && segment(v, v.player, candidate))
          .at(-1);
        if (point) {
          const length = distance(v.player, point);
          input.move = [(point.x - v.player.x) / length, (point.z - v.player.z) / length];
        } else return false;
      }
    } else {
      if (enemy.armed) {
        const side: [number, number] = [
          ((enemy.z - v.player.z) / range) * turn,
          (-(enemy.x - v.player.x) / range) * turn,
        ];
        for (const direction of [side, [-side[0], -side[1]] as [number, number]])
          if (segment(v, v.player, { x: v.player.x + direction[0] * 2, z: v.player.z + direction[1] * 2 })) {
            input.move = direction;
            break;
          }
      }
      if (v.player.mag === 0 && v.player.ammo > 0 && !v.player.reloading) input.reload = true;
      const sleeperVulnerable = enemy.kind !== "sleeper" || !enemy.awake || enemy.state === "stunned";
      const quiet =
        (greed < BOT_POLICY.boss.minGreed &&
          v.enemies.some(
            (candidate) =>
              candidate.kind === "sleeper" &&
              !candidate.awake &&
              !dead(candidate) &&
              distance(v.player, candidate) <= KINGPIN.noise,
          )) ||
        v.enemies.some(
          (candidate) =>
            candidate.elite &&
            !candidate.hiredGun &&
            !candidate.offDuty &&
            !(skill && engagedBosses.size && (enemy.boss || enemy.hiredGun)) &&
            ["patrol", "return"].includes(candidate.state) &&
            !dead(candidate) &&
            distance(v.player, candidate) <= (v.player.shotNoise ?? KINGPIN.noise) * AI_PRESETS.hired.hearing,
        );
      if (quiet) return false;
      if (
        v.player.mag > 0 &&
        !v.player.reloading &&
        !v.player.gun?.drawing &&
        now >= nextShot &&
        sleeperVulnerable &&
        !quiet &&
        range <= gunRange(v)
      ) {
        input.fire = true;
        nextShot = now + (v.player.gun?.interval ?? KINGPIN.interval);
        weapons.set(enemy.id, "pistol");
      }
    }
    return true;
  }

  function raid(v: BotObservation, input: BotInput) {
    if (ended) return;
    const tactical = v.bossRoute === "prepared";
    const healingThreat = v.enemies
      .filter(
        (enemy) =>
          (tactical || enemy.armed) &&
          !dead(enemy) &&
          distance(v.player, enemy) <= gunRange(v) &&
          v.los(v.player.x, v.player.z, enemy.x, enemy.z),
      )
      .sort((left, right) => distance(v.player, left) - distance(v.player, right))[0];
    const opening =
      tactical &&
      (activeHired(v).length > 0 ||
        v.enemies.some((enemy) => enemy.supervising && distance(v.player, enemy) < BOSS.yard));
    const healingFraction = opening
      ? 1 - HEALS.smoothie.heal / (v.player.maxHp ?? PLAYER.hp)
      : tactical
        ? healingThreat
          ? BOT_POLICY.boss.combatHealingFraction
          : BOT_POLICY.boss.healthFraction
        : 0.5;
    if (
      !v.player.reloading &&
      v.player.ammo > 0 &&
      !v.player.usingItem &&
      !v.player.rolling &&
      (v.player.mag === 0 ||
        (v.player.mag <= 2 && !v.enemies.some((enemy) => !dead(enemy) && distance(v.player, enemy) <= gunRange(v))))
    )
      input.reload = true;
    if (
      (v.player.hp !== undefined ? v.player.hp <= v.player.maxHp! * healingFraction : v.player.hearts <= 1) &&
      !v.player.usingItem &&
      smoothies > 0 &&
      now >= nextHeal
    ) {
      input.heal = true;
      smoothies--;
      nextHeal = now + 2.5;
    }
    if (v.player.usingItem || input.heal) {
      if (healingThreat) {
        const length = distance(v.player, healingThreat) || 1;
        const away: [number, number] = [
          (v.player.x - healingThreat.x) / length,
          (v.player.z - healingThreat.z) / length,
        ];
        const side: [number, number] = [-away[1] * turn, away[0] * turn];
        for (const vector of [side, away, [-side[0], -side[1]]])
          if (
            segment(v, v.player, {
              x: v.player.x + vector[0] * PLAYER.roll.dist,
              z: v.player.z + vector[1] * PLAYER.roll.dist,
            })
          ) {
            input.move = [vector[0], vector[1]];
            break;
          }
      }
      return;
    }
    if (goal?.kind === "door" || goal?.kind === "break") {
      const gate = v.gates?.find((gate) => gate.id === goal!.id);
      if (!gate || gate.open) setGoal(undefined, v.player);
      else if (goal.kind === "door" && distance(v.player, gate) < 1.65) {
        input.interact = true;
        return;
      } else if (goal.kind === "break" && distance(v.player, gate) < BRIEFCASE.reach + 0.2) {
        input.aim = [gate.x, gate.z];
        if (now >= nextMelee) {
          input.melee = true;
          nextMelee = now + BRIEFCASE.cycle;
        }
        return;
      }
    }
    if (combat(v, input)) return;
    if (v.searching) return;
    const incidentalBodies =
      !v.bossRoute || (v.bossRoute === "prepared" && !bossPrepared(v) && engagedBosses.size === 0);
    if (incidentalBodies && !extracting && (!goal || goal.kind === "crate" || goal.kind === "boss")) {
      const body = choose(
        v,
        (v.bodies ?? []).filter((body) => distance(v.player, body) <= 6).map((body) => ({ ...body, kind: "body" })),
      );
      if (body) setGoal(body, v.player);
    }
    if (goal?.kind === "boss") {
      const boss = v.enemies.find((enemy) => enemy.id === goal!.id);
      const pursuingEscort = boss?.escort && v.bossRoute === "prepared" && engagedBosses.size > 0;
      if (!boss || dead(boss) || (!bossAllowed(v) && !engagedBosses.has(boss.id) && !pursuingEscort)) {
        setGoal(undefined, v.player);
      } else {
        goal.x = boss.x;
        goal.z = boss.z;
      }
    }
    if (goal?.kind === "crate" && !v.crates.some((crate) => crate.id === goal!.id && !crate.opened))
      setGoal(undefined, v.player);
    if (goal?.kind === "body" && !v.bodies?.some((body) => body.id === goal!.id)) setGoal(undefined, v.player);
    if (goal?.kind === "pickup" && !v.pickups.some((pickup) => pickup.id === goal!.id)) setGoal(undefined, v.player);
    if (goal?.kind === "pickup") {
      const pickup = v.pickups.find((candidate) => candidate.id === goal!.id);
      if (pickup) {
        goal.x = pickup.x;
        goal.z = pickup.z;
      }
    }
    if (goal?.kind === "arm" && v.exitArmed?.[goal.id]) setGoal(undefined, v.player);
    const opened = v.crates.filter((crate) => crate.opened).length;
    const doors: Goal[] = (v.gates ?? [])
      .filter((gate) => !gate.open && gate.usable && !gate.breakable && distance(v.player, gate) < 12)
      .flatMap((gate) =>
        [-1, 1].map((side) => ({
          ...gate,
          x: gate.x + gate.nx * side * 1.3,
          z: gate.z + gate.nz * side * 1.3,
          kind: "door" as const,
        })),
      );
    const pacing = v.demo ? BOT_POLICY.demo : BOT_POLICY.full;
    const liveBoss = v.enemies.some((enemy) => enemy.boss && !dead(enemy));
    const remainingEscort =
      v.bossRoute === "prepared" && engagedBosses.size > 0 && !liveBoss
        ? v.enemies.find((enemy) => enemy.escort && !dead(enemy) && bossReachable(enemy))
        : undefined;
    const bossObjective = !!v.bossRoute && greed >= BOT_POLICY.boss.minGreed && (liveBoss || !!remainingEscort);
    const fighting = midFight(v);
    const bossReturn = BOT_POLICY.boss.routeReturnSeconds + (fighting ? BOT_POLICY.boss.finishFightSeconds : 0);
    const lootQuota = pacing.baseContainers + Math.round(greed * pacing.containersPerGreed);
    const lootedEnough = !bossObjective && opened >= lootQuota;
    const late = v.raidT >= (bossObjective ? bossReturn : pacing.returnSeconds);
    const spent = v.player.hearts <= 1 && smoothies === 0 && !input.heal && v.bossRoute !== "unprepared";
    if (lootedEnough || late || spent) extracting = true;
    if (!extracting) {
      if (!goal || goal.kind === "exit") {
        const pickups: Goal[] = v.pickups
          .filter(
            (pickup) =>
              distance(v.player, pickup) <= 6 &&
              (v.player.packFree > 0 ||
                ["ammo", "key", "attachment"].includes(itemDef(pickup.item).kind) ||
                itemDef(pickup.item).value > (v.packMinValue ?? Infinity)),
          )
          .map((pickup) => ({ ...pickup, kind: "pickup" }));
        const boss = remainingEscort ?? bossGoal(v, fighting);
        const supply =
          v.player.ammo + v.player.mag <
            (greed >= BOT_POLICY.boss.minGreed ? BOT_POLICY.boss.ammo : KINGPIN.startAmmo) || !resupplied
            ? choose(
                v,
                v.crates
                  .filter((crate) => !crate.opened && crate.type === "ammo" && (resupplied || safe(v, crate)))
                  .map((crate) => ({ ...crate, kind: "crate" })),
              )
            : undefined;
        const medical =
          greed >= BOT_POLICY.boss.minGreed &&
          v.bossRoute !== "unprepared" &&
          (v.player.healing ?? 0) < BOT_POLICY.boss.healing
            ? choose(
                v,
                v.crates
                  .filter((crate) => !crate.opened && (crate.type === "medical" || crate.type === "medcabinet"))
                  .map((crate) => ({ ...crate, kind: "crate" as const })),
              )
            : undefined;
        const visited = new Set(v.crates.filter((crate) => crate.opened).map((crate) => crate.area));
        const tour =
          v.demo && (!v.bossRoute || visited.size < BOT_POLICY.boss.areas)
            ? choose(
                v,
                v.crates
                  .filter((crate) => !crate.opened && crate.area && !visited.has(crate.area))
                  .map((crate) => ({ ...crate, kind: "crate" as const })),
              )
            : undefined;
        const bodies: Goal[] = incidentalBodies
          ? (v.bodies ?? []).filter((body) => distance(v.player, body) <= 6).map((body) => ({ ...body, kind: "body" }))
          : [];
        const selected =
          choose(v, pickups) ??
          choose(v, bodies) ??
          (boss
            ? { ...boss, kind: "boss" as const }
            : (supply ??
              medical ??
              tour ??
              choose(
                v,
                v.crates.filter((crate) => !crate.opened).map((crate) => ({ ...crate, kind: "crate" })),
              ) ??
              choose(v, doors)));
        // a fresh detour is logged, not a return to a fight already started
        if (selected?.kind === "boss" && !engagedBosses.has(Number(selected.id))) {
          log(v, remainingEscort ? "escort-pursuit" : "boss-detour", {
            enemyId: selected.id,
            profile: v.bossRoute ?? "opportunistic",
            prepared: bossPrepared(v),
            ammo: v.player.ammo + v.player.mag,
            healing: v.player.healing,
            hp: v.player.hp,
            maxHp: v.player.maxHp,
            opened,
            areas: [...visited].filter(Boolean),
          });
        }
        setGoal(selected, v.player);
        if (!selected) extracting = true;
      }
    }
    if (extracting && goal?.kind !== "exit" && goal?.kind !== "arm") {
      // the demo slice (G1.5-13) shuts the raft and the tunnel: the greedy bot rows the cove boat home, and the middle
      // bot takes it every other raid, so a campaign tests both of the slice's exits
      const raftOpen = v.exits.some((exit) => exit.id === "raft" && exit.open !== false),
        raid = v.raidId ?? v.raids;
      const slice = !raftOpen && v.exits.some((exit) => exit.id === "boat" && exit.open !== false);
      const preferred =
        greed >= 0.65 && v.player.hearts > 1
          ? slice
            ? "boat"
            : raid % 3 === 2
              ? "tunnel"
              : "raft"
          : slice && greed >= 0.45 && raid % 2 === 1
            ? "boat"
            : "hatch";
      const tunnel = v.exits.find((exit) => exit.id === "tunnel");
      if (preferred === "tunnel" && tunnel?.open === false) {
        const rubble = v.gates?.find((gate) => gate.id === "grotto-rubble" && !gate.open);
        if (rubble) {
          const sides: Goal[] = [-1, 1].map((side) => ({
            ...rubble,
            x: rubble.x + rubble.nx * side * 1.5,
            z: rubble.z + rubble.nz * side * 1.5,
            kind: "break",
          }));
          const target = choose(v, sides);
          if (target) {
            setGoal(target, v.player);
            walk(v, input, false);
            return;
          }
        }
      }
      const exits: Goal[] = v.exits.filter((exit) => exit.open !== false).map((exit) => ({ ...exit, kind: "exit" }));
      const exit =
        choose(
          v,
          exits.filter((exit) => exit.id === preferred),
        ) ?? choose(v, exits);
      if (exit && v.exitArmed?.[exit.id] === false) {
        const arming: Goal[] = Array.from({ length: 8 }, (_, index) => ({
          kind: "arm",
          id: exit.id,
          x: exit.x + Math.cos((index * Math.PI) / 4) * 10,
          z: exit.z + Math.sin((index * Math.PI) / 4) * 10,
        }));
        setGoal(choose(v, arming), v.player);
      } else setGoal(exit ?? choose(v, doors), v.player);
    }
    walk(v, input);
    if (
      !input.fire &&
      !input.melee &&
      !input.interact &&
      v.player.mag === 0 &&
      v.player.ammo > 0 &&
      !v.player.reloading
    )
      input.reload = true;
    // two gun slots: the gun in hand is dry (no loaded rounds, none of its caliber left) and the other has some: draw
    // it
    const other = v.player.gun?.other;
    if (
      other &&
      other.rounds > 0 &&
      v.player.mag === 0 &&
      v.player.ammo === 0 &&
      !v.player.reloading &&
      !input.melee &&
      !v.player.rolling
    ) {
      input.swap = other.slot === 0 ? 1 : 2;
      input.reload = false;
    }
  }

  function watchdog(v: BotObservation, input: BotInput) {
    if (v.scene !== "raid" || v.searching || v.extracting) {
      progressAt = now;
      return;
    }
    if (
      goal?.kind === "break" &&
      input.aim &&
      v.gates?.some((gate) => gate.id === goal!.id && !gate.open && distance(v.player, gate) < BRIEFCASE.reach + 0.2)
    ) {
      progressAt = now;
      return;
    }
    if (!goal) {
      anchor = undefined;
      return;
    }
    if (!anchor || distance(anchor, v.player) >= 0.5) {
      anchor = { x: v.player.x, z: v.player.z };
      progressAt = now;
    }
    if (now - progressAt < 4) return;
    const key = goalKey(goal),
      attempts = (failures.get(key) ?? 0) + 1;
    failures.set(key, attempts);
    log(v, "stuck", {
      goal: key,
      x: v.player.x,
      z: v.player.z,
      seconds: now - progressAt,
      action: attempts === 1 ? "repath" : "drop",
      waypoints: waypoints.slice(waypoint, waypoint + 3),
    });
    waypoints = [];
    waypoint = 0;
    pathAt = -Infinity;
    progressAt = now;
    if (attempts > 1) {
      blocked.set(key, now + 20);
      setGoal(undefined, v.player);
    }
    input.move = [0, 0];
  }

  return {
    events,
    tick(v, dt) {
      now += Number.isFinite(dt) && dt > 0 ? dt : 0;
      const input: TestBotInput = { move: [0, 0] };
      observe(v);
      if (v.scene === "creator") input.ui = "start";
      else if (v.scene === "summary") input.ui = "leave";
      else if (v.scene === "bunker") bunker(v, input);
      else raid(v, input);
      watchdog(v, input);
      previous = {
        scene: v.scene,
        player: { ...v.player },
        raidT: v.raidT,
        lootTiming: v.lootTiming && { ...v.lootTiming },
        enemies: v.enemies.map((enemy) => ({ ...enemy })),
        crates: v.crates.map((crate) => ({ ...crate })),
        pickups: v.pickups.map((pickup) => ({ ...pickup })),
        exits: v.exits.map((exit) => ({ ...exit })),
      };
      return input;
    },
  };
}
