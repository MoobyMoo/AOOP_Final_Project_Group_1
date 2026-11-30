// The test bot's navigation: safe paths around threats, routes over the nav view, walking a route, and
// choosing the nearest goal it can reach (code-health D, split from core/bot.ts).
import type { BotInput } from "../contracts";
import { ENEMY, KINGPIN, PLAYER } from "../combat/weapons";
import { BOSS } from "../ai/boss";
import { AI_PRESETS } from "../ai/factions";
import { BOT_POLICY } from "./bot-policy";
import { BotObservation, BotState, Goal, Point, dead, distance, goalKey, setGoal } from "./bot-state";
import { bossAllowed } from "./bot-goals";
// An A* search probes thousands of cells against one observation. Capture its exclusions once.
function pathSafety(b: BotState, v: BotObservation) {
  if (b.reckless) return () => true;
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
    } else if (enemy.boss && !bossAllowed(b, v) && !b.engagedBosses.has(enemy.id)) {
      radius = Math.max(BOSS.sight, noise * BOSS.hearing) + BOT_POLICY.boss.safetyMargin;
    } else if (!enemy.boss && b.greed < BOT_POLICY.boss.minGreed && enemy.kind === "sleeper" && !enemy.awake) {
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
export function safe(b: BotState, v: BotObservation, point: Point) {
  return pathSafety(b, v)(point.x, point.z);
}
export function segment(b: BotState, v: BotObservation, from: Point, to: Point, avoidHazards = true): boolean {
  if (v.portals?.some((portal) => distance(from, portal) < 0.1 && distance(to, portal.to) < 0.1)) return true;
  const steps = Math.max(1, Math.ceil(distance(from, to) / 0.4));
  const allowed = avoidHazards && pathSafety(b, v);
  for (let index = 1; index <= steps; index++) {
    const point = { x: from.x + ((to.x - from.x) * index) / steps, z: from.z + ((to.z - from.z) * index) / steps };
    if (!v.walkable(point.x, point.z) || (allowed && !allowed(point.x, point.z))) return false;
  }
  return true;
}
function repairRoute(b: BotState, v: BotObservation, target: Point, reach = 1.1): Point[] | null {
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
    if (segment(b, v, v.player, point)) {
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
        if (!points[cursor + 1] || !segment(b, v, from, points[cursor + 1])) {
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
      if (closed.has(key(point)) || nextCost >= (costs.get(key(point)) ?? Infinity) || !segment(b, v, current, point))
        continue;
      parents.set(key(point), current);
      costs.set(key(point), nextCost);
      queue.push({ point, cost: nextCost, score: score(point, nextCost) });
    }
  }
  return null;
}
function validateRoute(b: BotState, v: BotObservation, points: Point[], target: Point, reach: number): Point[] | null {
  if (!points.length) return null;
  let from: Point = v.player;
  const checked: Point[] = [];
  for (const point of points) {
    if (segment(b, v, from, point)) {
      checked.push(point);
      from = point;
    } else {
      const repaired = repairRoute(b, { ...v, player: { ...v.player, ...from } }, point);
      if (!repaired) return null;
      checked.push(...repaired);
      from = repaired.at(-1) ?? from;
    }
  }
  if (distance(from, target) <= reach) return checked;
  if (segment(b, v, from, target)) return [...checked, target];
  const tail = repairRoute(b, { ...v, player: { ...v.player, ...from } }, target, reach);
  return tail && [...checked, ...tail];
}
function bridgeOrigins(player: Point, cells: number): Point[] {
  const start = { x: Math.floor(player.x) + 0.5, z: Math.floor(player.z) + 0.5 };
  const origins: Point[] = [];
  for (let x = -cells; x <= cells; x++)
    for (let z = -cells; z <= cells; z++) origins.push({ x: start.x + x, z: start.z + z });
  return origins.sort((left, right) => distance(player, left) - distance(player, right));
}
/** Recover only when physics has displaced the bot's centre outside walkable terrain. */
export function recoveryPosition(
  point: Point,
  onLand: (x: number, z: number) => boolean,
  hasRoom: (x: number, z: number) => boolean,
): Point | undefined {
  if (onLand(point.x, point.z)) return;
  return bridgeOrigins(point, BOT_POLICY.navigation.bridgeCells).find(({ x, z }) => onLand(x, z) && hasRoom(x, z));
}
function directRoute(b: BotState, v: BotObservation, target: Point, reach = 1.8, allowNearby = true): Point[] | null {
  if (distance(v.player, target) <= reach) return [];
  const endpoints: Point[] = [target];
  for (let index = 0; index < 8; index++) {
    const angle = (index * Math.PI) / 4;
    endpoints.push({ x: target.x + Math.cos(angle) * 1.1, z: target.z + Math.sin(angle) * 1.1 });
  }
  const allowed = pathSafety(b, v);
  // The search tries nearby starts and targets against the same collision geometry.
  const clearance = new Map<number, Map<number, boolean>>();
  const withClearance = (x: number, z: number) => {
    let column = clearance.get(x);
    if (!column) clearance.set(x, (column = new Map()));
    const cached = column.get(z);
    if (cached !== undefined) return cached;
    const clear = allowed(x, z) && v.walkable(x, z);
    column.set(z, clear);
    return clear;
  };
  let origins: Point[] | undefined;
  type FindPath = (from: Point) => Point[];
  const bridge = (findPath: FindPath, candidates: Point[]) => {
    for (const origin of candidates) {
      if (!withClearance(origin.x, origin.z)) continue;
      const points = findPath(origin);
      if (!points.length) continue;
      const connector = segment(b, v, v.player, origin) ? [origin] : repairRoute(b, v, origin, 0.2);
      if (!connector) continue;
      const checked = validateRoute(b, v, [...connector, ...points], target, reach);
      if (checked) return checked;
    }
    return null;
  };
  let bridgeWithClearance: FindPath | undefined;
  for (const endpoint of endpoints) {
    if ((endpoint !== target && !v.walkable(endpoint.x, endpoint.z)) || !allowed(endpoint.x, endpoint.z)) continue;
    const findPath = (origin: Point) =>
      v.safePath
        ? v.safePath(origin.x, origin.z, endpoint.x, endpoint.z, allowed)
        : v.path(origin.x, origin.z, endpoint.x, endpoint.z);
    const points = findPath(v.player);
    const checked = points.length
      ? validateRoute(b, v, points, target, reach)
      : bridge(findPath, (origins ??= bridgeOrigins(v.player, BOT_POLICY.navigation.bridgeCells)));
    if (checked) return checked;
    const { safePath } = v;
    if (!points.length || !safePath) continue;
    // A grid route can run too close to a solid prop for the player. Search around it if local repair failed.
    const findDetour: FindPath = (origin) => safePath(origin.x, origin.z, endpoint.x, endpoint.z, withClearance);
    const detour = findDetour(v.player);
    const checkedDetour = validateRoute(b, v, detour, target, reach);
    if (checkedDetour) return checkedDetour;
    // A narrow pocket can cut this cell off on the clearance grid or leave its first waypoint behind a wall.
    if (!bridgeWithClearance && (!detour.length || !segment(b, v, v.player, detour[0])))
      bridgeWithClearance = findDetour;
  }
  if (!bridgeWithClearance) return null;
  const fromCell = bridge(bridgeWithClearance, bridgeOrigins(v.player, BOT_POLICY.navigation.recoveryCells));
  if (fromCell || !b.extracting || !allowNearby) return fromCell;

  // The exact position can be clear even though its grid cell has no route. Try a real step into the next cell.
  const step = 2 * BOT_POLICY.navigation.repairStep;
  const cellX = Math.floor(v.player.x);
  const cellZ = Math.floor(v.player.z);
  for (let direction = 0; direction < 8; direction++) {
    const angle = (direction * Math.PI) / 4;
    const origin = { x: v.player.x + Math.cos(angle) * step, z: v.player.z + Math.sin(angle) * step };
    if (Math.floor(origin.x) === cellX && Math.floor(origin.z) === cellZ) continue;
    if (!segment(b, v, v.player, origin)) continue;
    const points = directRoute(b, { ...v, player: { ...v.player, ...origin } }, target, reach, false);
    if (points) return [origin, ...points];
  }
  return null;
}
export function route(b: BotState, v: BotObservation, target: Point, reach = 1.8): Point[] | null {
  const direct = directRoute(b, v, target, reach);
  if (direct) return direct;
  let best: Point[] | null = null,
    bestLength = Infinity;
  for (const portal of v.portals ?? []) {
    const before = directRoute(b, v, portal, 1.3);
    if (!before) continue;
    const after = directRoute(b, { ...v, player: { ...v.player, ...portal.to } }, target, reach);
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
export function choose(b: BotState, v: BotObservation, candidates: Goal[]): Goal | undefined {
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
      (left, right) => left.bound - right.bound || String(left.candidate.id).localeCompare(String(right.candidate.id)),
    );
  for (const { candidate, bound } of ordered) {
    if (bound > bestLength) break;
    const key = goalKey(candidate);
    if (Math.max(b.blocked.get(key) ?? 0, b.exitRetryAt.get(key) ?? 0) > b.now) continue;
    const points = route(b, v, candidate, candidate.kind === "pickup" ? 0.8 : 1.8);
    if (points === null) {
      b.blocked.set(key, b.now + 10);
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
export function walk(b: BotState, v: BotObservation, input: BotInput, interact = true) {
  if (!b.goal) return;
  const reach =
    b.goal.kind === "crate" || b.goal.kind === "body"
      ? 1.8
      : b.goal.kind === "pickup"
        ? 0.8
        : b.goal.kind === "break" || b.goal.kind === "door"
          ? 0.3
          : 1.3;
  if (distance(v.player, b.goal) <= reach) {
    input.interact = interact;
    return;
  }
  const next = b.waypoints[b.waypoint];
  // Losing sight of a boar can briefly reopen the short path and turn the bot back before it rounds the detour.
  const expired = b.now - b.pathAt > 1.5;
  // A portal still invalidates the route so the other mouth cannot send the bot straight back.
  if (expired && Number.isFinite(b.pathAt) && b.goal.kind === "exit" && next && segment(b, v, v.player, next))
    b.pathAt = b.now;
  if (!next || b.now - b.pathAt > 1.5) {
    const points = route(b, v, b.goal, reach);
    b.pathAt = b.now;
    if (points === null) {
      b.blocked.set(goalKey(b.goal), b.now + 10);
      setGoal(b, undefined, v.player);
      return;
    }
    b.waypoints = points;
    b.waypoint = 0;
  }
  const portal = v.portals?.find(
    (portal) =>
      distance(v.player, portal) < 1.3 &&
      b.waypoints.slice(b.waypoint).some((point) => distance(point, portal.to) < 0.1),
  );
  if (portal) {
    input.interact = true;
    b.pathAt = -Infinity;
    return;
  }
  // The final waypoint can be less than one stride away while the item is still out of reach.
  while (
    b.waypoint + 1 < b.waypoints.length &&
    distance(v.player, b.waypoints[b.waypoint]) < 0.3 &&
    segment(b, v, v.player, b.waypoints[b.waypoint + 1])
  )
    b.waypoint++;
  while (b.waypoint + 1 < b.waypoints.length && segment(b, v, v.player, b.waypoints[b.waypoint + 1])) b.waypoint++;
  const point = b.waypoints[b.waypoint];
  if (!point) return;
  const length = distance(v.player, point);
  if (length > 0) input.move = [(point.x - v.player.x) / length, (point.z - v.player.z) / length];
}
