// The test bot's raid step: reload and heal, doors, the fight, then loot or the way out (code-health D, split
// from core/bot.ts).
import type { BotInput } from "../contracts";
import { HEALS, KINGPIN, PLAYER } from "../combat/weapons";
import { canReload } from "../combat/trigger";
import { BOT_POLICY } from "./bot-policy";
import { BotObservation, BotState, TestBotInput, dead, distance, gunRange } from "./bot-state";
import { segment, walk } from "./bot-nav";
import { bossPrepared } from "./bot-goals";
import { activeHired, combat, evadeForeman, foremanUnderPressure, sprintAway } from "./bot-combat";
import { coverHeading, keepRange, serviceWindow } from "./botboss";
import { headForExit, raidPlan } from "./bot-extract";
import { chooseLootGoal, gateWork, refreshGoal } from "./bot-loot";
export function raid(b: BotState, v: BotObservation, input: TestBotInput) {
  if (b.ended) return;
  if (evadeForeman(b, v, input)) return;
  const boss = foremanUnderPressure(b, v);
  if (boss ? serviceInFight(b, v, input, boss) : healOrReload(b, v, input)) return;
  if (gateWork(b, v, input)) return;
  if (combat(b, v, input)) return;
  if (v.searching) return;
  const incidentalBodies =
    !v.bossRoute || (v.bossRoute === "prepared" && !bossPrepared(b, v) && b.engagedBosses.size === 0);
  refreshGoal(b, v, incidentalBodies);
  const plan = raidPlan(b, v, input);
  chooseLootGoal(b, v, plan, incidentalBodies);
  if (b.extracting && b.goal?.kind !== "exit" && b.goal?.kind !== "arm" && headForExit(b, v, input, plan.doors)) return;
  walk(b, v, input);
  afterWalk(v, input);
}
/** Reload on the move between attacks. Take medicine once there is time to finish the slower action. */
function serviceInFight(b: BotState, v: BotObservation, input: TestBotInput, boss: BotObservation["enemies"][number]) {
  const me = v.player;
  if (me.rolling) return true;
  const { heal, time } = me.healItem ?? HEALS.smoothie;
  const hp = me.hp ?? PLAYER.hp;
  const needsHeal = heal > 0 && b.smoothies > 0 && b.now >= b.nextHeal && (me.maxHp ?? PLAYER.hp) - hp >= heal;
  const mayReload = canReload({ reloading: me.reloading, usingItem: !!me.usingItem, reserve: me.ammo });
  const needsReload = mayReload && (me.mag === 0 || (me.mag <= 2 && !boss.open));
  const window = serviceWindow(me, boss, v.bossThreats ?? []);
  const clear = (to: { x: number; z: number }) => segment(b, v, me, to);
  const hired = activeHired(b, v);
  const gunHasSight = hired.some(
    (gun) => distance(me, gun) <= (gun.gunRange ?? gunRange(v)) && v.los(me.x, me.z, gun.x, gun.z),
  );
  if (!me.usingItem && !me.reloading && needsHeal && window >= time && (!gunHasSight || hp < heal)) {
    input.heal = true;
    b.smoothies--;
    b.nextHeal = b.now + 2.5;
  } else if (needsReload && window >= (me.gun?.reloadSeconds ?? KINGPIN.reload)) {
    input.reload = true;
  }
  const lookingForRoom = (needsReload && me.mag === 0) || (needsHeal && hp < heal);
  if (!me.usingItem && !me.reloading && !input.heal && !input.reload && !lookingForRoom) return false;
  if (me.usingItem || input.heal || (lookingForRoom && gunHasSight)) {
    input.move = coverHeading(me, boss, hired, clear, v.los) ?? input.move;
  } else {
    input.move = keepRange(me, boss, clear, lookingForRoom ? 11 : 6.5) ?? input.move;
  }
  if (!me.usingItem && !input.heal) sprintAway(v, input);
  return true;
}
/** the reload and heal reflexes; true while a heal is in hand (the bot only sidesteps) */
function healOrReload(b: BotState, v: BotObservation, input: BotInput): boolean {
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
  const opening = tactical && activeHired(b, v).length > 0;
  const healingFraction = opening
    ? 1 - HEALS.smoothie.heal / (v.player.maxHp ?? PLAYER.hp)
    : tactical
      ? healingThreat
        ? BOT_POLICY.boss.combatHealingFraction
        : BOT_POLICY.boss.healthFraction
      : 0.5;
  if (
    canReload({
      reloading: Boolean(v.player.reloading),
      usingItem: Boolean(v.player.usingItem),
      rolling: Boolean(v.player.rolling),
      reserve: v.player.ammo,
    }) &&
    (v.player.mag === 0 ||
      (v.player.mag <= 2 && !v.enemies.some((enemy) => !dead(enemy) && distance(v.player, enemy) <= gunRange(v))))
  )
    input.reload = true;
  if (
    (v.player.hp !== undefined ? v.player.hp <= v.player.maxHp! * healingFraction : v.player.hearts <= 1) &&
    !v.player.usingItem &&
    b.smoothies > 0 &&
    b.now >= b.nextHeal
  ) {
    input.heal = true;
    b.smoothies--;
    b.nextHeal = b.now + 2.5;
  }
  if (v.player.usingItem || input.heal) {
    if (healingThreat) {
      const length = distance(v.player, healingThreat) || 1;
      const away: [number, number] = [(v.player.x - healingThreat.x) / length, (v.player.z - healingThreat.z) / length];
      const side: [number, number] = [-away[1] * b.turn, away[0] * b.turn];
      for (const vector of [side, away, [-side[0], -side[1]]])
        if (
          segment(b, v, v.player, {
            x: v.player.x + vector[0] * PLAYER.roll.dist,
            z: v.player.z + vector[1] * PLAYER.roll.dist,
          })
        ) {
          input.move = [vector[0], vector[1]];
          break;
        }
    }
    return true;
  }
  return false;
}
/** after walking: reload a dry gun, or draw the other one when this one is out of rounds */
function afterWalk(v: BotObservation, input: BotInput) {
  if (
    !input.fire &&
    !input.melee &&
    !input.interact &&
    v.player.mag === 0 &&
    canReload({ reloading: Boolean(v.player.reloading), reserve: v.player.ammo })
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
