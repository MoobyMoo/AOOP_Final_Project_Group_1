// The test bot's boss decisions: is it prepared, has it toured enough, may it take the foreman on, and
// the foreman as a goal (code-health D, split from core/bot.ts).
import * as botBoss from "./botboss";
import { BOT_POLICY } from "./bot-policy";
import { BotObservation, BotState, Point, dead, distance } from "./bot-state";

export function bossPrepared(b: BotState, v: BotObservation): boolean {
  return (
    v.player.ammo + v.player.mag >= BOT_POLICY.boss.ammo &&
    (v.player.healing ?? 0) >= BOT_POLICY.boss.healing &&
    (v.player.hp ?? 0) >= (v.player.maxHp ?? 100) * BOT_POLICY.boss.healthFraction
  );
}
function tourComplete(b: BotState, v: BotObservation): boolean {
  const opened = v.crates.filter((crate) => crate.opened);
  return (
    !v.demo ||
    (opened.length >=
      (v.bossRoute === "unprepared" ? BOT_POLICY.boss.unpreparedContainers : BOT_POLICY.boss.containers) &&
      new Set(opened.map((crate) => crate.area).filter(Boolean)).size >= BOT_POLICY.boss.areas)
  );
}
export function bossAllowed(b: BotState, v: BotObservation): boolean {
  return (
    b.greed >= BOT_POLICY.boss.minGreed &&
    tourComplete(b, v) &&
    (v.bossRoute === "unprepared" ? !bossPrepared(b, v) : bossPrepared(b, v))
  );
}

// a prepared bot finishes the foreman fight it started (G1.5 boss pass: 60-120 s fights): the return timer waits up
// to finishFightSeconds while he is alive, engaged and near, and the bot is healthy enough with rounds left
export function midFight(b: BotState, v: BotObservation) {
  if (v.bossRoute === "unprepared" || !b.bossTactics) return false;
  const engaged = v.enemies.find((enemy) => enemy.boss && !dead(enemy) && b.engagedBosses.has(enemy.id));
  return !!engaged && botBoss.worthFinishing(v.player, engaged);
}
// the foreman as a goal: when the route allows him, or (midFight) one it already engaged even after its supplies
// dipped under the commit thresholds
export function bossReachable(b: BotState, enemy: { id: number }) {
  return (b.blocked.get(`boss:${enemy.id}`) ?? 0) <= b.now;
}
export function bossGoal(b: BotState, v: BotObservation, fighting: boolean) {
  const allowed = bossAllowed(b, v);
  const reacquire = v.bossRoute === "prepared" && v.raidT < BOT_POLICY.boss.routeReturnSeconds;
  if (!allowed && !fighting && !reacquire) return undefined;
  const inRange = (enemy: Point) => !!v.bossRoute || distance(v.player, enemy) < BOT_POLICY.boss.approachRange;
  return v.enemies.find(
    (enemy) =>
      enemy.boss &&
      !dead(enemy) &&
      inRange(enemy) &&
      bossReachable(b, enemy) &&
      (allowed ||
        (b.engagedBosses.has(enemy.id) &&
          (fighting || (reacquire && botBoss.worthFinishing(v.player, enemy, BOT_POLICY.boss.approachRange))))),
  );
}
