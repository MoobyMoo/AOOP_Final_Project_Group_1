// The test bot's looting: dropping goals that are gone, doors and breakable gates on the way, and picking
// the next pickup, body, supply crate or crate (code-health D, split from core/bot.ts).
import type { BotInput } from "../contracts";
import { BRIEFCASE, KINGPIN } from "../combat/weapons";
import { itemDef } from "../loot/items";
import { BOT_POLICY } from "./bot-policy";
import { BotObservation, BotState, Goal, dead, distance, log, setGoal } from "./bot-state";
import { choose, safe } from "./bot-nav";
import { bossAllowed, bossPrepared, bossGoal } from "./bot-goals";
import { RaidPlan } from "./bot-extract";

/** at a door it is heading for, open it; at a breakable gate, swing at it; true while busy there */
export function gateWork(b: BotState, v: BotObservation, input: BotInput): boolean {
  if (b.goal?.kind === "door" || b.goal?.kind === "break") {
    const gate = v.gates?.find((gate) => gate.id === b.goal!.id);
    if (!gate || gate.open) setGoal(b, undefined, v.player);
    else if (b.goal.kind === "door" && distance(v.player, gate) < 1.65) {
      input.interact = true;
      return true;
    } else if (b.goal.kind === "break" && distance(v.player, gate) < BRIEFCASE.reach + 0.2) {
      input.aim = [gate.x, gate.z];
      if (b.now >= b.nextMelee) {
        input.melee = true;
        b.nextMelee = b.now + BRIEFCASE.cycle;
      }
      return true;
    }
  }
  return false;
}
/** drop a goal that is gone (a looted crate, a taken pickup, a dead boss) and follow one that moves */
export function refreshGoal(b: BotState, v: BotObservation, incidentalBodies: boolean) {
  if (incidentalBodies && !b.extracting && (!b.goal || b.goal.kind === "crate" || b.goal.kind === "boss")) {
    const body = choose(
      b,
      v,
      (v.bodies ?? []).filter((body) => distance(v.player, body) <= 6).map((body) => ({ ...body, kind: "body" })),
    );
    if (body) setGoal(b, body, v.player);
  }
  if (b.goal?.kind === "boss") {
    const boss = v.enemies.find((enemy) => enemy.id === b.goal!.id);
    const pursuingEscort = boss?.escort && v.bossRoute === "prepared" && b.engagedBosses.size > 0;
    if (!boss || dead(boss) || (!bossAllowed(b, v) && !b.engagedBosses.has(boss.id) && !pursuingEscort)) {
      setGoal(b, undefined, v.player);
    } else {
      b.goal.x = boss.x;
      b.goal.z = boss.z;
    }
  }
  if (b.goal?.kind === "crate" && !v.crates.some((crate) => crate.id === b.goal!.id && !crate.opened))
    setGoal(b, undefined, v.player);
  if (b.goal?.kind === "body" && !v.bodies?.some((body) => body.id === b.goal!.id)) setGoal(b, undefined, v.player);
  if (b.goal?.kind === "pickup" && !v.pickups.some((pickup) => pickup.id === b.goal!.id))
    setGoal(b, undefined, v.player);
  if (b.goal?.kind === "pickup") {
    const pickup = v.pickups.find((candidate) => candidate.id === b.goal!.id);
    if (pickup) {
      b.goal.x = pickup.x;
      b.goal.z = pickup.z;
    }
  }
  if (b.goal?.kind === "arm" && v.exitArmed?.[b.goal.id]) setGoal(b, undefined, v.player);
}
/** pick the next thing to loot or fight: close pickups and bodies, the boss, supplies, the area tour, crates */
export function chooseLootGoal(b: BotState, v: BotObservation, plan: RaidPlan, incidentalBodies: boolean) {
  const { opened, doors, remainingEscort, fighting } = plan;
  if (b.extracting || (b.goal && b.goal.kind !== "exit")) return;
  const pickups: Goal[] = v.pickups
    .filter(
      (pickup) =>
        distance(v.player, pickup) <= 6 &&
        (v.player.packFree > 0 ||
          ["ammo", "key", "attachment"].includes(itemDef(pickup.item).kind) ||
          itemDef(pickup.item).value > (v.packMinValue ?? Infinity)),
    )
    .map((pickup) => ({ ...pickup, kind: "pickup" }));
  const boss = remainingEscort ?? bossGoal(b, v, fighting);
  const supply =
    v.player.ammo + v.player.mag < (b.greed >= BOT_POLICY.boss.minGreed ? BOT_POLICY.boss.ammo : KINGPIN.startAmmo) ||
    !b.resupplied
      ? choose(
          b,
          v,
          v.crates
            .filter((crate) => !crate.opened && crate.type === "ammo" && (b.resupplied || safe(b, v, crate)))
            .map((crate) => ({ ...crate, kind: "crate" })),
        )
      : undefined;
  const medical =
    b.greed >= BOT_POLICY.boss.minGreed &&
    v.bossRoute !== "unprepared" &&
    (v.player.healing ?? 0) < BOT_POLICY.boss.healing
      ? choose(
          b,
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
          b,
          v,
          v.crates
            .filter((crate) => !crate.opened && crate.area && !visited.has(crate.area))
            .map((crate) => ({ ...crate, kind: "crate" as const })),
        )
      : undefined;
  const bodies: Goal[] = incidentalBodies
    ? (v.bodies ?? []).filter((body) => distance(v.player, body) <= 6).map((body) => ({ ...body, kind: "body" }))
    : [];
  // no gun (a bonk-out lost both): the starter case beside the arrival arms it again before anything else
  const arm = v.player.unarmed
    ? choose(
        b,
        v,
        v.crates
          .filter((crate) => !crate.opened && crate.starter)
          .map((crate) => ({ ...crate, kind: "crate" as const })),
      )
    : undefined;
  const selected =
    arm ??
    choose(b, v, pickups) ??
    choose(b, v, bodies) ??
    (boss
      ? { ...boss, kind: "boss" as const }
      : (supply ??
        medical ??
        tour ??
        choose(
          b,
          v,
          v.crates.filter((crate) => !crate.opened).map((crate) => ({ ...crate, kind: "crate" })),
        ) ??
        choose(b, v, doors)));
  // a fresh detour is logged, not a return to a fight already started
  if (selected?.kind === "boss" && !b.engagedBosses.has(Number(selected.id))) {
    log(b, v, remainingEscort ? "escort-pursuit" : "boss-detour", {
      enemyId: selected.id,
      profile: v.bossRoute ?? "opportunistic",
      prepared: bossPrepared(b, v),
      ammo: v.player.ammo + v.player.mag,
      healing: v.player.healing,
      hp: v.player.hp,
      maxHp: v.player.maxHp,
      opened,
      areas: [...visited].filter(Boolean),
    });
  }
  setGoal(b, selected, v.player);
  if (!selected) b.extracting = true;
}
