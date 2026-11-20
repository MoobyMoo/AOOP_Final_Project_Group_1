// The test bot's foreman tactics (G1.5 boss pass; core/bot.ts calls these): read his tells after the bot's reaction
// lag and step out of the attack's area, circle him while he is guarded, keep a dry gun out of his reach, and only
// brawl with his monkeys when it's safe. The bot reads the telegraph state (ai/bossfight.ts bossThreats), never the
// visuals, as the lead asked when the ground decals went (BOSS_FINDINGS 1.8). Pure helpers: no bot state lives here.
import { inAttackArea, type BossAttack } from "../ai/boss";
import { PLAYER } from "../combat/weapons";

type Point = { x: number; z: number };
/** one live tell: the attack, where he stands and faces, where it lands, and seconds until it does */
export type BossThreat = { attack: BossAttack; at: Point; yaw: number; target: Point; left: number };

/** the bot's foreman numbers. Reaction comes from the bot's own lag (Duckov's 0.2-0.3 s, BOSS_FINDINGS 1.4) */
export const BOT_BOSS = {
  escape: {
    /** how far past an area's edge still counts as standing in it, and the margin when probing a way out */
    pad: 0.35,
    probePad: 0.45,
    /** headings tried, the probe step and the furthest it looks */
    headings: 16,
    step: 0.25,
    reach: 6,
    /** a way out that ends within nearBoss u of his body costs nearBossCost u extra */
    nearBoss: 3,
    nearBossCost: 2,
    /** walking out at this share of full speed; dash when that would land later than the hit (less the slack) */
    walkShare: 0.6,
    rollSlack: 0.08,
  },
  guarded: {
    /** further than this, or heading home: get on with the raid */
    ignoreFrom: 14,
    /** back straight off inside backOff u, otherwise orbit at orbit u (bait his charge), pulling in or out by pull */
    backOff: 5,
    orbit: 7,
    pull: 0.3,
    /** the orbit direction flips every flipEvery s; a step lookAhead u out must be clear or it turns back */
    flipEvery: 2.5,
    lookAhead: 1.5,
  },
  breakContact: { reach: 14, seconds: 1.5 },
  /** his monkeys: briefcase work only within reach u, rooted after a throw, the bot above minHealth, no tell up */
  escort: { reach: 4, minHealth: 0.6 },
  /** a dry gun: swing only within swingWithin u of a stunned or recovering foreman, else keep keepOff u away */
  dryGun: { swingWithin: 4, keepOff: 6, lookAhead: 2 },
  /** a prepared bot finishes a fight it started while he is within near u and it is above minHealth with rounds */
  midFight: { near: 20, minHealth: 0.4 },
} as const;

const E = BOT_BOSS.escape;
const probe = { x: 0, z: 0 };
const way = { dx: 0, dz: 0, d: 0 };
const live = new Set<string>();
const danger: BossThreat[] = [];

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const keyOf = (t: BossThreat) => `${t.attack}:${t.target.x.toFixed(1)}:${t.target.z.toFixed(1)}`;
const inArea = (t: BossThreat, p: Point, pad: number) => inAttackArea(t.attack, t.at, t.yaw, t.target, p, pad);

/** the tells the bot has watched for at least `lag` s that cover where it stands. `seen` keeps first-seen times
 *  across frames; the returned list is reused, so read it before the next call */
export function threatsToDodge(
  seen: Map<string, number>,
  list: readonly BossThreat[],
  now: number,
  lag: number,
  me: Point,
): readonly BossThreat[] {
  live.clear();
  danger.length = 0;
  for (const t of list) {
    const k = keyOf(t);
    live.add(k);
    if (!seen.has(k)) seen.set(k, now);
  }
  for (const k of seen.keys()) if (!live.has(k)) seen.delete(k);
  for (const t of list) {
    if (now - seen.get(keyOf(t))! >= lag && inArea(t, me, E.pad)) danger.push(t);
  }
  return danger;
}

/** the shortest clear way out of every danger area, shying away from his body; null if none is clear within reach.
 *  The result is reused between calls */
export function escapeHeading(
  me: Point,
  threats: readonly BossThreat[],
  boss: Point | undefined,
  clear: (to: Point) => boolean,
) {
  let best = Infinity;
  for (let i = 0; i < E.headings; i++) {
    const a = (i / E.headings) * Math.PI * 2;
    const dx = Math.sin(a);
    const dz = Math.cos(a);
    const d = clearDistance(me, dx, dz, threats);
    if (d >= E.reach) continue;
    probe.x = me.x + dx * d;
    probe.z = me.z + dz * d;
    if (!clear(probe)) continue;
    const score = d + (boss && distance(probe, boss) < E.nearBoss ? E.nearBossCost : 0);
    if (score >= best) continue;
    best = score;
    way.dx = dx;
    way.dz = dz;
    way.d = d;
  }
  return best < Infinity ? way : null;
}
function clearDistance(me: Point, dx: number, dz: number, threats: readonly BossThreat[]) {
  let d = E.step;
  while (d < E.reach && covered(me.x + dx * d, me.z + dz * d, threats)) d += E.step;
  return d;
}
function covered(x: number, z: number, threats: readonly BossThreat[]) {
  probe.x = x;
  probe.z = z;
  for (const t of threats) if (inArea(t, probe, E.probePad)) return true;
  return false;
}

/** walking `d` u out at the bot's careful pace would not beat the soonest landing: dash (its i-frames cover it) */
export function mustRoll(d: number, threats: readonly BossThreat[]) {
  let soonest = Infinity;
  for (const t of threats) soonest = Math.min(soonest, t.left);
  return d / (PLAYER.speed * E.walkShare) > soonest - E.rollSlack;
}

/** a guarded foreman (0.3x damage): hold fire and keep moving. Back off inside backOff, else orbit him; the move, or
 *  null when he is far off or heading home */
export function guardedCircle(
  me: Point,
  boss: Point & { state: string },
  now: number,
  clear: (to: Point) => boolean,
): [number, number] | null {
  const g = BOT_BOSS.guarded;
  const d = distance(me, boss);
  if (d >= g.ignoreFrom || boss.state === "return" || boss.state === "patrol") return null;
  const ax = (me.x - boss.x) / (d || 1);
  const az = (me.z - boss.z) / (d || 1);
  const spin = Math.floor(now / g.flipEvery) % 2 ? 1 : -1;
  const pull = (g.orbit - d) * g.pull;
  const wx = d < g.backOff ? ax : -az * spin + ax * pull;
  const wz = d < g.backOff ? az : ax * spin + az * pull;
  const l = Math.hypot(wx, wz) || 1;
  probe.x = me.x + (wx / l) * g.lookAhead;
  probe.z = me.z + (wz / l) * g.lookAhead;
  if (clear(probe)) return [wx / l, wz / l];
  return coverHeading(me, boss, [], clear, () => true);
}

/** Prefer a clear flank that breaks sight to the most guns and opens space from the Foreman. */
export function coverHeading(
  me: Point,
  boss: Point,
  hired: readonly Point[],
  clear: (to: Point) => boolean,
  los: (x: number, z: number, tx: number, tz: number) => boolean,
): [number, number] | null {
  const current = distance(me, boss);
  let best = -Infinity;
  let heading: [number, number] | null = null;
  for (const reach of [E.reach, BOT_BOSS.guarded.lookAhead]) {
    for (let i = 0; i < E.headings; i++) {
      const angle = (i * Math.PI * 2) / E.headings;
      const dx = Math.cos(angle);
      const dz = Math.sin(angle);
      probe.x = me.x + dx * reach;
      probe.z = me.z + dz * reach;
      if (!clear(probe)) continue;
      const gain = distance(probe, boss) - current;
      const covered = [boss, ...hired].filter((enemy) => !los(probe.x, probe.z, enemy.x, enemy.z)).length;
      const score = covered * E.reach * 2 + gain;
      if (score <= best) continue;
      best = score;
      heading = [dx, dz];
    }
  }
  return heading;
}

/** a dry gun backing off him: the move away, or null when it is already keepOff away or the way back is blocked */
export function dryGunRetreat(me: Point, boss: Point, clear: (to: Point) => boolean): [number, number] | null {
  const g = BOT_BOSS.dryGun;
  const d = distance(me, boss);
  if (d >= g.keepOff) return null;
  const ax = (me.x - boss.x) / d;
  const az = (me.z - boss.z) / d;
  probe.x = me.x + ax * g.lookAhead;
  probe.z = me.z + az * g.lookAhead;
  return clear(probe) ? [ax, az] : null;
}

type Health = { hp?: number; maxHp?: number };
const healthShare = (me: Health) => (me.hp ?? 100) / (me.maxHp ?? 100);

/** one of his monkeys is safe briefcase work: rooted after a throw, close, the bot healthy and no tell up */
export function escortMeleeSafe(me: Point & Health, escort: Point & { state: string }, tells: number) {
  const c = BOT_BOSS.escort;
  const rooted = escort.state === "rooted" || escort.state === "throwing";
  return tells === 0 && rooted && distance(me, escort) <= c.reach && healthShare(me) > c.minHealth;
}

/** a fight worth finishing: he is near and the bot is healthy enough with rounds left */
export function worthFinishing(
  me: Point & Health & { ammo: number; mag: number },
  boss: Point,
  range: number = BOT_BOSS.midFight.near,
) {
  const m = BOT_BOSS.midFight;
  return distance(me, boss) < range && healthShare(me) > m.minHealth && me.ammo + me.mag > 0;
}
