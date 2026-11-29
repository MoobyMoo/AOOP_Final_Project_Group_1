// The test bot's fighting: which threats it has reacted to, the reflex dodge, the foreman's tells, picking a
// target, and the briefcase or the gun (code-health D, split from core/bot.ts).
import type { BotInput } from "../contracts";
import { BRIEFCASE, ENEMY, HEALS, KINGPIN, PLAYER } from "../combat/weapons";
import { canReload } from "../combat/trigger";
import { BOSS } from "../ai/boss";
import * as botBoss from "./botboss";
import { AI_PRESETS } from "../ai/factions";
import { BOT_POLICY } from "./bot-policy";
import { BotObservation, BotState, Point, TestBotInput, dead, distance, dodgeReach, gunRange, log } from "./bot-state";
import { route, segment } from "./bot-nav";
import { bossPrepared } from "./bot-goals";

function dodge(b: BotState, v: BotObservation, input: BotInput, enemy: BotObservation["enemies"][number]): boolean {
  if (
    v.player.rolling ||
    (v.player.stamina ?? PLAYER.stamina.max) < PLAYER.stamina.roll ||
    b.now < b.nextRoll ||
    b.now < b.nextMelee - BRIEFCASE.cycle + BRIEFCASE.wind
  )
    return false;
  const length = distance(v.player, enemy) || 1;
  const away: [number, number] = [(v.player.x - enemy.x) / length, (v.player.z - enemy.z) / length];
  const side: [number, number] = [-away[1] * b.turn, away[0] * b.turn];
  const rangedDodge = v.bossRoute === "prepared" && BOT_POLICY.boss.preparedRangedDodge;
  const rangedBoss = enemy.boss && rangedDodge && length > BOSS.swipe.reach;
  const options =
    enemy.armed || rangedBoss || enemy.kind === "wild" || enemy.kind === "sleeper"
      ? [side, away, [-side[0], -side[1]]]
      : [away, side, [-side[0], -side[1]]];
  for (const vector of options) {
    const target = { x: v.player.x + vector[0] * PLAYER.roll.dist, z: v.player.z + vector[1] * PLAYER.roll.dist };
    if (!segment(b, v, v.player, target)) continue;
    input.move = [vector[0], vector[1]];
    input.aim = [enemy.x, enemy.z];
    input.roll = true;
    b.nextRoll = b.now + PLAYER.roll.time + PLAYER.roll.skid + PLAYER.roll.cooldown;
    return true;
  }
  return false;
}
function bossEscape(b: BotState, v: BotObservation, input: TestBotInput): boolean {
  if (throughWave(b, v, input)) return true;
  const danger = botBoss.threatsToDodge(b.threatSeen, v.bossThreats ?? [], b.now, b.lag, v.player);
  if (!danger.length) return false;
  const boss = v.enemies.find((enemy) => enemy.boss && !dead(enemy));
  // If every safer heading is blocked, take any walkable way out of the incoming hit.
  const way =
    botBoss.escapeHeading(v.player, danger, boss, (to) => segment(b, v, v.player, to)) ??
    botBoss.escapeHeading(v.player, danger, boss, (to) => segment(b, v, v.player, to, false));
  if (!way) return false;
  input.move = [way.dx, way.dz];
  const hired = activeHired(b, v);
  const target = hired.length && !boss?.open ? sideTarget(b, v, hired) : boss;
  // a swing or the pound: leave at a sprint with the gun down, and keep the dash for the wave if a sprint is enough
  const urgent = botBoss.urgentTell(danger);
  let pace: number | undefined;
  if (v.player.usingItem) pace = PLAYER.speed * (1 - HEALS.smoothie.slow);
  else if ((urgent || v.player.reloading) && canSprint(v)) pace = PLAYER.sprint * botBoss.BOT_BOSS.urgent.sprintShare;
  if (target && !urgent && canShootForeman(target)) shootWhileDodging(b, v, input, target);
  if (botBoss.mustRoll(way.d, danger, pace) && canRoll(b, v)) {
    input.roll = true;
    b.nextRoll = b.now + PLAYER.roll.time + PLAYER.roll.skid + PLAYER.roll.cooldown;
  }
  if (!input.roll && !input.fire) sprintAway(v, input);
  return true;
}
function shootWhileDodging(b: BotState, v: BotObservation, input: BotInput, target: BotObservation["enemies"][number]) {
  input.aim = [target.x, target.z];
  input.aimY = target.headY;
  const me = v.player;
  if (me.mag <= 0 || me.reloading || me.usingItem || b.now < b.nextShot || !v.los(me.x, me.z, target.x, target.z))
    return;
  input.fire = true;
  b.nextShot = b.now + (v.player.gun?.interval ?? KINGPIN.interval);
  b.weapons.set(target.id, "pistol");
}
/** the pound's wave is on the bot: dash through it (it can't be out-walked). No dash ready: it takes the hit */
function throughWave(b: BotState, v: BotObservation, input: TestBotInput): boolean {
  const heading = botBoss.waveDash(v.bossThreats ?? [], v.player);
  if (!heading || !canRoll(b, v)) return false;
  input.move = heading;
  input.roll = true;
  b.nextRoll = b.now + PLAYER.roll.time + PLAYER.roll.skid + PLAYER.roll.cooldown;
  return true;
}
// mid-dodge his Hired Guns come first unless he is open: the nearest of his crew in sight and in range
export function activeHired(b: BotState, v: BotObservation) {
  return v.enemies.filter((enemy) => enemy.hiredGun && !enemy.offDuty && !dead(enemy));
}
function canSprint(v: BotObservation) {
  const { sprintStart, roll } = PLAYER.stamina;
  return !v.player.rolling && (v.player.stamina ?? 0) >= Math.max(sprintStart, roll);
}
export function sprintAway(v: BotObservation, input: TestBotInput) {
  if (canSprint(v)) input.sprint = true;
}
function breakContact(b: BotState, v: BotObservation, input: TestBotInput, boss: Point, hired: readonly Point[]) {
  // A short burst creates room to take on the crew. Rejoin the fight if the flank leads nowhere.
  const { reach, seconds } = botBoss.BOT_BOSS.breakContact;
  if (b.breakUntil === undefined && distance(v.player, boss) < reach) b.breakUntil = b.now + seconds;
  if (b.breakUntil === undefined || b.now >= b.breakUntil) return false;
  const move = botBoss.coverHeading(v.player, boss, hired, (to) => segment(b, v, v.player, to), v.los);
  if (!move) return false;
  input.move = move;
  sprintAway(v, input);
  return true;
}
function sideTarget(b: BotState, v: BotObservation, hired: BotObservation["enemies"]) {
  let best: BotObservation["enemies"][number] | undefined;
  for (const enemy of hired.length ? hired : v.enemies) {
    if (enemy.boss || enemy.offDuty || dead(enemy) || distance(v.player, enemy) > gunRange(v)) continue;
    if (!v.los(v.player.x, v.player.z, enemy.x, enemy.z)) continue;
    if (!best || distance(v.player, enemy) < distance(v.player, best)) best = enemy;
  }
  return best;
}
function canRoll(b: BotState, v: BotObservation) {
  const stamina = v.player.stamina ?? PLAYER.stamina.max;
  return !v.player.rolling && stamina >= PLAYER.stamina.roll && b.now >= b.nextRoll;
}
// the foreman's tactics (read his tells, punish stuns, aim for the head) belong to any bot that takes him on
// prepared: the prepared route, or an opportunistic engagement that met the preparation thresholds when it began.
// Unprepared stress routes and under-supplied greedy bots keep the old reflex dodge and lose, as intended
function bossSkill(b: BotState, v: BotObservation) {
  if (v.bossRoute === "prepared") return true;
  if (v.bossRoute === "unprepared") return false;
  if (b.bossTactics) return true;
  const near = v.enemies.some((enemy) => enemy.boss && !dead(enemy) && distance(v.player, enemy) < BOSS.yard);
  return bossPrepared(b, v) && near;
}
export function evadeForeman(b: BotState, v: BotObservation, input: TestBotInput) {
  return bossSkill(b, v) && bossEscape(b, v, input);
}
export function foremanUnderPressure(b: BotState, v: BotObservation) {
  if (!bossSkill(b, v)) return;
  return v.enemies.find(
    (enemy) =>
      enemy.boss &&
      !dead(enemy) &&
      !["patrol", "return"].includes(enemy.state) &&
      distance(v.player, enemy) <= gunRange(v),
  );
}
function canShootForeman(enemy: BotObservation["enemies"][number]) {
  return !enemy.boss || enemy.open || (enemy.phase === 3 && enemy.state !== "roar");
}
// who to shoot: an open foreman in reach comes first (stunned or recovering from a big move: plates loose, hits
// count BOSS.openBonus x)
function pickTarget(b: BotState, v: BotObservation, ready: BotObservation["enemies"], skill: boolean) {
  const sees = (enemy: Point) => v.los(v.player.x, v.player.z, enemy.x, enemy.z);
  const inGun = (enemy: Point) => distance(v.player, enemy) <= gunRange(v);
  const open = skill ? ready.find((c) => c.boss && c.open && inGun(c) && sees(c)) : undefined;
  return open ?? ready.find((c) => sees(c));
}
// a dry gun against the foreman: no brawling in the open; swing only in his recovery window, else keep away
function dryGunBoss(
  b: BotState,
  v: BotObservation,
  input: BotInput,
  boss: BotObservation["enemies"][number],
  range: number,
) {
  if (boss.state !== "recover" || range >= botBoss.BOT_BOSS.dryGun.swingWithin) {
    if (b.extracting && b.goal?.kind === "exit" && b.failures.has(`exit:${b.goal.id}`)) return false;
    const away = botBoss.keepRange(
      v.player,
      boss,
      (to) => segment(b, v, v.player, to),
      botBoss.BOT_BOSS.dryGun.keepOff,
    );
    if (away) input.move = away;
    return !!away;
  }
  if (range > BRIEFCASE.reach + 0.3) {
    const l = range || 1;
    input.move = [(boss.x - v.player.x) / l, (boss.z - v.player.z) / l];
  } else if (b.now >= b.nextMelee) {
    input.melee = true;
    b.nextMelee = b.now + BRIEFCASE.cycle;
    b.weapons.set(boss.id, "melee");
  }
  return true;
}
export function combat(b: BotState, v: BotObservation, input: TestBotInput): boolean {
  const skill = bossSkill(b, v);
  const hired = skill ? activeHired(b, v).filter((enemy) => distance(v.player, enemy) <= gunRange(v)) : [];
  const foreman = skill ? v.enemies.find((enemy) => enemy.boss && !dead(enemy)) : undefined;
  const ready = readyThreats(b, v, skill);
  if (reflexDodge(b, v, input, ready, skill)) return true;
  const crewTarget = hired.length
    ? pickTarget(
        b,
        v,
        ready.filter((enemy) => !enemy.boss),
        skill,
      )
    : undefined;
  if (foreman && hired.length && !crewTarget && !b.extracting && v.raidT < BOT_POLICY.boss.routeReturnSeconds) {
    if (breakContact(b, v, input, foreman, hired)) return true;
  }
  // an open foreman is worth more than his Hired Guns for as long as the window lasts
  const open = skill ? ready.find((c) => c.boss && c.open && v.los(v.player.x, v.player.z, c.x, c.z)) : undefined;
  const enemy = open ?? (hired.length ? crewTarget : pickTarget(b, v, ready, skill));
  if (!enemy || v.player.rolling) return false;
  return engage(b, v, input, enemy, skill);
}
/** the enemies close enough to matter, tracked from when the bot first saw them; the ones it has reacted to (after
 * its lag), in the order it deals with them */
function readyThreats(b: BotState, v: BotObservation, skill: boolean) {
  const tactical = v.bossRoute === "prepared";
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
    .filter((enemy) => !enemy.boss || b.greed >= BOT_POLICY.boss.minGreed)
    .filter((enemy) => enemy.kind !== "sleeper" || enemy.awake || b.greed >= BOT_POLICY.boss.minGreed);
  for (const enemy of nearby) {
    let threat = b.threats.get(enemy.id);
    if (!threat) {
      threat = { seen: b.now, windup: null };
      b.threats.set(enemy.id, threat);
    }
    if (enemy.windup && threat.windup === null) threat.windup = b.now;
    if (!enemy.windup) threat.windup = null;
  }
  for (const id of b.threats.keys()) if (!nearby.some((enemy) => enemy.id === id)) b.threats.delete(id);
  const escortFirst = skill && BOT_POLICY.boss.preparedEscortFirst;
  const ready = nearby
    .filter((enemy) => b.now - b.threats.get(enemy.id)!.seen >= b.lag)
    .sort(
      (left, right) =>
        (escortFirst
          ? Number(!!right.hiredGun) - Number(!!left.hiredGun) || Number(!!right.escort) - Number(!!left.escort)
          : 0) ||
        distance(v.player, left) - distance(v.player, right) ||
        left.id - right.id,
    );
  return ready;
}
/** dodge a wind-up the bot has seen for its reaction lag, when it is inside that attack's reach */
function reflexDodge(
  b: BotState,
  v: BotObservation,
  input: TestBotInput,
  ready: BotObservation["enemies"],
  skill: boolean,
): boolean {
  const tactical = v.bossRoute === "prepared";
  for (const enemy of ready) {
    const threat = b.threats.get(enemy.id)!;
    if (skill && enemy.boss) continue; // a prepared bot reads the foreman's tells instead (bossEscape)
    const bossReach = tactical && BOT_POLICY.boss.preparedRangedDodge ? BOSS.toss.max : BOSS.swipe.reach;
    const range = enemy.gunRange ?? (enemy.boss ? bossReach : dodgeReach[enemy.kind]);
    if (
      enemy.windup &&
      threat.windup !== null &&
      b.now - threat.windup >= b.lag &&
      distance(v.player, enemy) <= range + PLAYER.radius &&
      dodge(b, v, input, enemy)
    )
      return true;
  }
  return false;
}
/** fight the chosen enemy: the briefcase or the gun */
function engage(
  b: BotState,
  v: BotObservation,
  input: TestBotInput,
  enemy: BotObservation["enemies"][number],
  skill: boolean,
): boolean {
  const encounterBoss = enemy.boss
    ? enemy
    : enemy.escort && b.goal?.kind === "boss"
      ? v.enemies.find((candidate) => candidate.id === b.goal!.id && candidate.boss && !dead(candidate))
      : undefined;
  if (encounterBoss && !b.engagedBosses.has(encounterBoss.id)) {
    b.engagedBosses.add(encounterBoss.id);
    b.bossTactics = skill;
    log(b, v, "boss-engaged", { enemyId: encounterBoss.id, via: enemy.escort ? "escort" : "boss" });
  }
  input.aim = [enemy.x, enemy.z];
  // his head is bare: the plates take 60% off body shots from the front
  if (skill && enemy.boss) input.aimY = enemy.headY;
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
    segment(b, v, v.player, enemy);
  const recklessBoss =
    enemy.boss && v.bossRoute === "unprepared" && BOT_POLICY.boss.unpreparedMelee && !bossPrepared(b, v);
  const swingWithin = botBoss.BOT_BOSS.dryGun.swingWithin;
  const stunPunish = skill && enemy.boss && enemy.state === "stunned" && range < swingWithin;
  const dry = v.player.ammo + v.player.mag === 0;
  if (skill && enemy.boss && dry && !stunPunish) return dryGunBoss(b, v, input, enemy, range);
  if (skill && enemy.boss && bossSpacing(b, v, input, enemy, range)) return true;
  const inReach = range <= BRIEFCASE.reach + 0.3;
  const meleeTarget = !skill || (!enemy.hiredGun && (!enemy.boss || enemy.open));
  const wantsMelee = (meleeTarget && (inReach || meleeWindow || recklessBoss || stunPunish)) || dry;
  const melee = wantsMelee && (v.player.stamina ?? PLAYER.stamina.max) >= 4;
  if (melee) return meleeStep(b, v, input, enemy, range);
  return shootStep(b, v, input, enemy, range, skill);
}
/** the foreman between his moves: shoot from BOT_BOSS.spacing.keepOff u, backing off as he comes; and out of an
 *  open foreman's reach just before he is up (the window is for hitting him, its last moment for leaving) */
function bossSpacing(
  b: BotState,
  v: BotObservation,
  input: TestBotInput,
  boss: BotObservation["enemies"][number],
  range: number,
): boolean {
  const S = botBoss.BOT_BOSS.spacing;
  const waking = boss.open && (boss.wakeIn ?? 0) < S.leaveAt;
  if (boss.open && !waking) return false;
  const clear = (to: Point) => segment(b, v, v.player, to);
  const move = botBoss.keepRange(v.player, boss, clear, waking ? S.leaveTo : S.keepOff);
  if (!move) return false;
  if (!waking) shootStep(b, v, input, boss, range, true);
  input.move = move;
  if (!input.fire) sprintAway(v, input);
  return true;
}
/** swing when in reach, else close in along a clear route; false when there is no way in */
function meleeStep(
  b: BotState,
  v: BotObservation,
  input: TestBotInput,
  enemy: BotObservation["enemies"][number],
  range: number,
): boolean {
  if (range <= BRIEFCASE.reach + 0.3 && b.now >= b.nextMelee) {
    input.melee = true;
    b.nextMelee = b.now + BRIEFCASE.cycle;
    b.weapons.set(enemy.id, "melee");
  } else if (range > BRIEFCASE.reach + 0.3) {
    const points = route(b, v, enemy, 1.5);
    const point = points
      ?.filter((candidate) => distance(v.player, candidate) > 0.3 && segment(b, v, v.player, candidate))
      .at(-1);
    if (point) {
      const length = distance(v.player, point);
      input.move = [(point.x - v.player.x) / length, (point.z - v.player.z) / length];
    } else return false;
  }
  return true;
}
/** strafe an armed enemy, reload, and fire on the gun's own clock unless a shot would wake something worse */
function shootStep(
  b: BotState,
  v: BotObservation,
  input: TestBotInput,
  enemy: BotObservation["enemies"][number],
  range: number,
  skill: boolean,
): boolean {
  if (enemy.armed) {
    const side: [number, number] = [
      ((enemy.z - v.player.z) / range) * b.turn,
      (-(enemy.x - v.player.x) / range) * b.turn,
    ];
    for (const direction of [side, [-side[0], -side[1]] as [number, number]])
      if (segment(b, v, v.player, { x: v.player.x + direction[0] * 2, z: v.player.z + direction[1] * 2 })) {
        input.move = direction;
        break;
      }
  }
  if (v.player.mag === 0 && canReload({ reloading: Boolean(v.player.reloading), reserve: v.player.ammo }))
    input.reload = true;
  const sleeperVulnerable = enemy.kind !== "sleeper" || !enemy.awake || enemy.state === "stunned";
  const quiet =
    (b.greed < BOT_POLICY.boss.minGreed &&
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
        !(skill && b.engagedBosses.size && (enemy.boss || enemy.hiredGun)) &&
        ["patrol", "return"].includes(candidate.state) &&
        !dead(candidate) &&
        distance(v.player, candidate) <= (v.player.shotNoise ?? KINGPIN.noise) * AI_PRESETS.hired.hearing,
    );
  if (quiet) return false;
  if (
    v.player.mag > 0 &&
    !v.player.reloading &&
    !v.player.gun?.drawing &&
    b.now >= b.nextShot &&
    sleeperVulnerable &&
    (!skill || canShootForeman(enemy)) &&
    range <= gunRange(v)
  ) {
    input.fire = true;
    b.nextShot = b.now + (v.player.gun?.interval ?? KINGPIN.interval);
    b.weapons.set(enemy.id, "pistol");
  }
  return true;
}
