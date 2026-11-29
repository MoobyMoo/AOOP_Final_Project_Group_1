// The test bot's foreman tactics (G1.5 boss pass; core/bot.ts calls these): read his tells after the bot's reaction
// lag and step out of the attack's area, dash through the pound's wave, keep a dry gun out of his reach, and only
// brawl with his monkeys when it's safe. The bot reads the telegraph state (ai/bossfight.ts bossThreats), never the
// visuals, as the lead asked when the ground decals went (BOSS_FINDINGS 1.8). Pure helpers: no bot state lives here.
import { BOSS, inAttackArea, type BossAttack } from "../ai/boss";
import { PLAYER } from "../combat/weapons";

type Point = { x: number; z: number };
/** one live tell: the attack, where he stands and faces, where it lands, and seconds until it does. A wave (the
 *  pound's wall of dust) carries how far its front has come from `at` */
export type BossThreat = {
  attack: BossAttack | "wave";
  at: Point;
  yaw: number;
  target: Point;
  left: number;
  r?: number;
  /** the feed's own name for a tell it lists under two shapes (ai/bossfight.ts forehandDue) */
  key?: string;
};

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
  /** the pound's wave can't be out-walked: dash at it once its front is this close (s). Dashing into it the front
   *  passes in under 0.25 s from here, inside the dash's 0.34 s of protection; a narrower window (0.16) was missed
   *  between two bot ticks at the gates' 4x speed (the wave was 35% of the campaign bot's damage) */
  wave: { dashAt: 0.3 },
  /** between his moves the bot keeps `keepOff` u off him (his backhand starts at 2.7 u; a bot that stood and shot
   *  took 35 to 40% of its damage from swipes), stepping back along a way `lookAhead` u clear, or round him when
   *  its back is to something. An open foreman is left `leaveAt` s before he is up, to `leaveTo` u */
  spacing: { keepOff: 6.5, lookAhead: 2, leaveAt: 0.6, leaveTo: 5.5 },
  /** the attacks whose answer is to be somewhere else at once: the bot sprints from these and holds its fire, and
   *  dashes only if even a sprint (at `sprintShare` of full speed, for the turn) would be too late. That keeps the
   *  dash for the pound's wave, which nothing else answers */
  urgent: { attacks: ["swipe", "swipe2", "slam", "leap"] as readonly string[], sprintShare: 0.85 },
  /** looking for cover: the short probe when the long one finds nothing */
  cover: { lookAhead: 1.5 },
  breakContact: { reach: 14, seconds: 1.5 },
  /** his monkeys: briefcase work only within reach u, rooted after a throw, the bot above minHealth, no tell up */
  escort: { reach: 4, minHealth: 0.6 },
  /** a dry gun: swing only within swingWithin u of a stunned or recovering foreman, else keep keepOff u away */
  dryGun: { swingWithin: 4, keepOff: 6 },
  /** a prepared bot finishes a fight it started while he is within near u and it is above minHealth with rounds */
  midFight: { near: 20, minHealth: 0.4 },
} as const;

const E = BOT_BOSS.escape;
const probe = { x: 0, z: 0 };
const way = { dx: 0, dz: 0, d: 0 };
const live = new Set<string>();
const danger: BossThreat[] = [];

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const keyOf = (t: BossThreat) => t.key ?? `${t.attack}:${t.target.x.toFixed(1)}:${t.target.z.toFixed(1)}`;
/** a wave has no area to walk out of (waveDash answers it); every other tell has one */
const inArea = (t: BossThreat, p: Point, pad: number) =>
  t.attack !== "wave" && inAttackArea(t.attack, t.at, t.yaw, t.target, p, pad);

/** the pound's wave is about to reach the bot: the heading to dash (straight at where it started, through the wall),
 *  or null when no wave is due. The feed only lists a wave while the bot is in its way (ai/bossfight.ts bossThreats) */
export function waveDash(list: readonly BossThreat[], me: Point): [number, number] | null {
  for (const t of list) {
    if (t.attack !== "wave" || t.left > BOT_BOSS.wave.dashAt) continue;
    const d = distance(me, t.at) || 1;
    return [(t.at.x - me.x) / d, (t.at.z - me.z) / d];
  }
  return null;
}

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

/** going `d` u out at `speed` (the bot's careful walk unless told) would not beat the soonest landing: dash (its
 *  i-frames cover it) */
export function mustRoll(d: number, threats: readonly BossThreat[], speed = PLAYER.speed * E.walkShare) {
  let soonest = Infinity;
  for (const t of threats) soonest = Math.min(soonest, t.left);
  return d / speed > soonest - E.rollSlack;
}
/** one of these tells is answered by being somewhere else at once (BOT_BOSS.urgent) */
export const urgentTell = (threats: readonly BossThreat[]) =>
  threats.some((t) => BOT_BOSS.urgent.attacks.includes(t.attack));
/** stepping off him to `keepOff` u: straight back if that way is clear, else round him to either side; null when
 *  the bot is already far enough or boxed in */
export function keepRange(
  me: Point,
  boss: Point,
  clear: (to: Point) => boolean,
  keepOff: number = BOT_BOSS.spacing.keepOff,
): [number, number] | null {
  const d = distance(me, boss);
  if (d >= keepOff || d === 0) return null;
  const ax = (me.x - boss.x) / d;
  const az = (me.z - boss.z) / d;
  for (const step of [BOT_BOSS.spacing.lookAhead, 1, 0.25]) {
    for (const turn of SPACING_TURNS) {
      const dx = ax * Math.cos(turn) - az * Math.sin(turn);
      const dz = az * Math.cos(turn) + ax * Math.sin(turn);
      probe.x = me.x + dx * step;
      probe.z = me.z + dz * step;
      if (clear(probe)) return [dx, dz];
    }
  }
  return null;
}
/** straight back, then 50 and 90 degrees to either side */
const SPACING_TURNS = [0, 0.87, -0.87, Math.PI / 2, -Math.PI / 2] as const;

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
  for (const reach of [E.reach, BOT_BOSS.cover.lookAhead]) {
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

/** Time to work with before a live tell reaches this spot or the Foreman closes to swinging range. */
export function serviceWindow(
  me: Point,
  boss: Point & { phase?: 1 | 2 | 3; wakeIn?: number },
  threats: readonly BossThreat[],
) {
  const phase = (boss.phase ?? 1) - 1;
  const closeIn = Math.max(0, distance(me, boss) - BOSS.swipe.start) / BOSS.speed[phase];
  let seconds = (boss.wakeIn ?? 0) + closeIn + BOSS.swipe.windup[phase];
  for (const tell of threats)
    if (tell.attack === "wave" || inArea(tell, me, E.pad)) seconds = Math.min(seconds, tell.left);
  return seconds;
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
