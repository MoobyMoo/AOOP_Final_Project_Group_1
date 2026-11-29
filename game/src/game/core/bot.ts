// The test bot (Sol's pacing bot, G1): each tick it reads a BotView and answers with the input a player would
// give. This file is its loop and its log; its state is core/bot-state.ts, and its steps are bot-raid (the raid),
// bot-combat, bot-loot, bot-extract, bot-nav, bot-goals and bot-home (the vault).
import type { BotInput } from "../contracts";
import { BRIEFCASE } from "../combat/weapons";
import { itemDef } from "../loot/items";
import {
  BotObservation,
  BotState,
  Snapshot,
  TestBotInput,
  dead,
  distance,
  goalKey,
  log,
  setGoal,
  createBotState,
} from "./bot-state";
import { raid } from "./bot-raid";
import { bunker } from "./bot-home";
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

export function createBot(opts: { greed: number; reactionLag: number; seed: number }): {
  tick(v: BotObservation, dt: number): BotInput;
  events: object[];
} {
  const b = createBotState(opts);
  return {
    events: b.events,
    tick(v, dt) {
      b.now += Number.isFinite(dt) && dt > 0 ? dt : 0;
      const input: TestBotInput = { move: [0, 0] };
      observe(b, v);
      if (v.scene === "creator") input.ui = "start";
      else if (v.scene === "summary") input.ui = "leave";
      else if (v.scene === "bunker") bunker(b, v, input);
      else raid(b, v, input);
      watchdog(b, v, input);
      b.previous = {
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

function finish(b: BotState, v: BotObservation, snapshot: Snapshot, bonk: boolean) {
  if (b.ended) return;
  b.ended = true;
  if (bonk)
    log(b, v, "bonk-out", {
      raidT: v.outcome?.raidT ?? snapshot.raidT,
      value: snapshot.player.packValue,
      inferred: v.outcome?.type !== "bonk-out",
    });
  else {
    const exit =
      v.outcome?.type === "extract"
        ? v.outcome.exit
        : b.goal?.kind === "exit"
          ? b.goal.id
          : snapshot.exits.reduce<BotObservation["exits"][number] | undefined>(
              (best, candidate) =>
                !best || distance(snapshot.player, candidate) < distance(snapshot.player, best) ? candidate : best,
              undefined,
            )?.id;
    log(b, v, "extract", {
      exit: exit ?? "unknown",
      raidT: v.outcome?.type === "extract" ? v.outcome.raidT : snapshot.raidT,
      value: v.outcome?.type === "extract" ? v.outcome.value : snapshot.player.packValue,
      inferred: v.outcome?.type !== "extract",
    });
  }
  log(b, v, "ammo-at-end", {
    ammo: snapshot.player.ammo + snapshot.player.mag,
    reserve: snapshot.player.ammo,
    loaded: snapshot.player.mag,
  });
  if (snapshot.lootTiming) log(b, v, "loot-timing", snapshot.lootTiming);
}

function observe(b: BotState, v: BotObservation) {
  if (v.scene === "raid" && b.previous?.scene !== "raid") {
    b.threats.clear();
    b.weapons.clear();
    b.failures.clear();
    b.blocked.clear();
    b.exitRetryAt.clear();
    b.combatSeen.clear();
    b.engagedBosses.clear();
    b.bossTactics = false;
    b.breakUntil = undefined;
    b.reckless = false;
    b.extracting = false;
    b.ended = false;
    b.smoothies = 0;
    b.resupplied = false;
    b.nextShot = b.nextMelee = b.nextRoll = b.nextHeal = 0;
    setGoal(b, undefined, v.player);
  }
  if (b.previous?.scene === "raid") {
    if (v.scene !== "raid") {
      const bonk = v.outcome
        ? v.outcome.type === "bonk-out"
        : b.previous.player.hearts <= 0 || !b.previous.exits.some((exit) => distance(b.previous!.player, exit) <= 1.75);
      finish(b, v, b.previous, bonk);
    } else {
      const ammoGained = v.player.ammo + v.player.mag - b.previous.player.ammo - b.previous.player.mag;
      if (ammoGained > 0) {
        b.resupplied = true;
        log(b, v, "ammo-collected", { rounds: ammoGained });
      }
      if ((v.player.hp ?? v.player.hearts) < (b.previous.player.hp ?? b.previous.player.hearts))
        log(b, v, "hurt", {
          hp: v.player.hp === undefined ? undefined : b.previous.player.hp! - v.player.hp,
          hearts: b.previous.player.hearts - v.player.hearts,
        });
      if (v.player.rolling && !b.previous.player.rolling) log(b, v, "roll");
      for (const crate of v.crates) {
        if (crate.opened && b.previous.crates.some((before) => before.id === crate.id && !before.opened))
          log(b, v, "crate-opened", { id: crate.id, tier: crate.tier });
      }
      if (v.combatEvents === undefined) {
        if (v.player.mag < b.previous.player.mag)
          log(b, v, "shot", { count: b.previous.player.mag - v.player.mag, weapon: "pistol", inferred: true });
        for (const enemy of b.previous.enemies) {
          const current = v.enemies.find((candidate) => candidate.id === enemy.id);
          if (!dead(enemy) && (!current || dead(current)))
            log(b, v, "kill", {
              id: enemy.id,
              kind: enemy.kind,
              weapon: b.weapons.get(enemy.id) ?? "unknown",
              inferred: true,
            });
        }
      }
      for (const pickup of b.previous.pickups) {
        if (
          itemDef(pickup.item).kind === "heal" &&
          distance(b.previous.player, pickup) <= 1.5 &&
          !v.pickups.some((current) => current.id === pickup.id)
        )
          b.smoothies++;
      }
    }
  }
  for (const event of v.combatEvents ?? []) {
    if (b.combatSeen.has(event.serial)) continue;
    b.combatSeen.add(event.serial);
    log(b, v, event.type, {
      id: event.enemyId,
      weapon: event.weapon,
      raidT: event.raidT ?? v.raidT,
      count: event.type === "shot" ? 1 : undefined,
      inferred: false,
    });
  }
  if (v.scene === "bunker" && b.previous?.scene !== "bunker") {
    b.boughtHome = false;
    b.soldHome = false;
    b.homeWait = b.now;
    setGoal(b, undefined, v.player);
  }
  if (v.upgrades) Object.assign(b.levels, v.upgrades);
  if (v.player.smoothies !== undefined) b.smoothies = Math.max(0, v.player.smoothies);
  if (v.scene === "raid" && v.outcome) {
    finish(
      b,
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

function watchdog(b: BotState, v: BotObservation, input: BotInput) {
  if (v.scene !== "raid" || v.searching || v.extracting) {
    b.progressAt = b.now;
    return;
  }
  if (
    b.goal?.kind === "break" &&
    input.aim &&
    v.gates?.some((gate) => gate.id === b.goal!.id && !gate.open && distance(v.player, gate) < BRIEFCASE.reach + 0.2)
  ) {
    b.progressAt = b.now;
    return;
  }
  if (!b.goal) {
    b.anchor = undefined;
    return;
  }
  if (!b.anchor || distance(b.anchor, v.player) >= 0.5) {
    b.anchor = { x: v.player.x, z: v.player.z };
    b.progressAt = b.now;
  }
  if (b.now - b.progressAt < 4) return;
  const key = goalKey(b.goal),
    attempts = (b.failures.get(key) ?? 0) + 1;
  b.failures.set(key, attempts);
  log(b, v, "stuck", {
    goal: key,
    x: v.player.x,
    z: v.player.z,
    seconds: b.now - b.progressAt,
    action: attempts === 1 ? "repath" : "drop",
    waypoints: b.waypoints.slice(b.waypoint, b.waypoint + 3),
  });
  b.waypoints = [];
  b.waypoint = 0;
  b.pathAt = -Infinity;
  b.progressAt = b.now;
  if (attempts > 1) {
    // Extraction may have only one reachable goal. Retry it before the stationary deadline.
    if (b.goal.kind === "exit" || b.goal.kind === "arm") b.exitRetryAt.set(key, b.now + 4);
    else b.blocked.set(key, b.now + 20);
    setGoal(b, undefined, v.player);
  }
  input.move = [0, 0];
}
