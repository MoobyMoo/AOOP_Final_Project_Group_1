// The test bot's way out: when a raid has given it enough (the loot quota, the clock, its health) and which
// exit it heads for (code-health D, split from core/bot.ts).
import type { BotInput } from "../contracts";
import { BOT_POLICY } from "./bot-policy";
import { BotObservation, BotState, Goal, dead, distance, goalKey, log, setGoal } from "./bot-state";
import { choose, walk } from "./bot-nav";
import { bossReachable, midFight } from "./bot-goals";

export type RaidPlan = {
  opened: number;
  doors: Goal[];
  remainingEscort: BotObservation["enemies"][number] | undefined;
  fighting: boolean;
};
/** what the raid looks like this tick, and whether it is time to leave (sets b.extracting) */
export function raidPlan(b: BotState, v: BotObservation, input: BotInput): RaidPlan {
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
    v.bossRoute === "prepared" && b.engagedBosses.size > 0 && !liveBoss
      ? v.enemies.find((enemy) => enemy.escort && !dead(enemy) && bossReachable(b, enemy))
      : undefined;
  const bossObjective = !!v.bossRoute && b.greed >= BOT_POLICY.boss.minGreed && (liveBoss || !!remainingEscort);
  const fighting = midFight(b, v);
  const bossReturn = BOT_POLICY.boss.routeReturnSeconds + (fighting ? BOT_POLICY.boss.finishFightSeconds : 0);
  const lootQuota = pacing.baseContainers + Math.round(b.greed * pacing.containersPerGreed);
  const lootedEnough = !bossObjective && opened >= lootQuota;
  const late = v.raidT >= (bossObjective ? bossReturn : pacing.returnSeconds);
  const spent = v.player.hearts <= 1 && b.smoothies === 0 && !input.heal && v.bossRoute !== "unprepared";
  if (lootedEnough || late || spent) b.extracting = true;
  return { opened, doors, remainingEscort, fighting };
}
/** a free way home that opened this raid: the hatch or a return tube (world/map/exit-sites.ts), whichever is
 *  nearest */
const freeHome = (exit: { kind: string }) => exit.kind === "hatch" || exit.kind === "tube";
/** head for the way out this bot prefers (breaking the tunnel rubble or arming an exit first); true when it
 * already walked this tick */
export function headForExit(b: BotState, v: BotObservation, input: BotInput, doors: Goal[]): boolean {
  // the demo slice (G1.5-13) shuts the raft and the tunnel: the greedy bot rows the cove boat home, and the middle
  // bot takes it every other raid, so a campaign tests both kinds of the slice's exits. The rest go home by the
  // nearest free exit this raid opened
  const raftOpen = v.exits.some((exit) => exit.id === "raft" && exit.open !== false),
    raidNo = v.raidId ?? v.raids;
  const slice = !raftOpen && v.exits.some((exit) => exit.id === "boat" && exit.open !== false);
  const preferred =
    b.greed >= 0.65 && v.player.hearts > 1
      ? slice
        ? "boat"
        : raidNo % 3 === 2
          ? "tunnel"
          : "raft"
      : slice && b.greed >= 0.45 && raidNo % 2 === 1
        ? "boat"
        : "home";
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
      const target = choose(b, v, sides);
      if (target) {
        setGoal(b, target, v.player);
        walk(b, v, input, false);
        return true;
      }
    }
  }
  const exits: Goal[] = v.exits
    .filter((exit) => exit.open !== false)
    .map((exit) => ({ ...exit, kind: "exit" as const }))
    .filter((exit) => (b.exitRetryAt.get(goalKey(exit)) ?? 0) <= b.now);
  const pick = () =>
    choose(
      b,
      v,
      exits.filter((exit) => (preferred === "home" ? freeHome(exit) : exit.id === preferred)),
    ) ?? choose(b, v, exits);
  let exit = pick();
  // every way home this raid opened lies past a hazard it would rather go round (a hired gun's patrol filling a
  // corridor): a player would run it, so the bot does too, for the rest of the raid
  if (!exit && exits.length && !b.reckless) {
    b.reckless = true;
    b.blocked.clear();
    log(b, v, "reckless-exit", { exits: exits.map((candidate) => candidate.id) });
    exit = pick();
  }
  if (exit && v.exitArmed?.[exit.id] === false) {
    const arming: Goal[] = Array.from({ length: 8 }, (_, index) => ({
      kind: "arm",
      id: exit.id,
      x: exit.x + Math.cos((index * Math.PI) / 4) * 10,
      z: exit.z + Math.sin((index * Math.PI) / 4) * 10,
    }));
    setGoal(b, choose(b, v, arming), v.player);
  } else setGoal(b, exit ?? choose(b, v, doors), v.player);
  return false;
}
