import { advanceFinalMission, finalWaveTarget, FINAL_SITES, FINAL_DEFEND_SECONDS, type FinalRun } from "./final-evacuation";
import { FINAL_PROOF } from "./final-evacuation";
import { migrate } from "./save";
import { beginRaid, identifySave, settleRaid } from "./settlement";
import { qs } from "./quests";
import { escapeCraft } from "./escape-craft";
import { finalClearStats } from "./final-completion";
import { mainStory } from "./main-story";
let checks = 0;
function assert(value: unknown, text: string): asserts value { checks++; if (!value) throw new Error(text); }
const run = (): FinalRun => ({ raid: "final-test", phase: "activate", elapsed: 0, defended: 0 });
{
  const mission = run();
  const act = (site: { x: number; z: number }, dt = .1, threats = 0) => advanceFinalMission(mission, dt, { ...site, alive: true, interact: true, threats });
  act({ x: 0, z: 0 }); assert(mission.phase === "activate", "remote interaction cannot activate launch");
  act(FINAL_SITES.activate); assert(String(mission.phase) === "pickup", "activation enables supply pickup");
  act(FINAL_SITES.dock); assert(String(mission.phase) === "pickup", "supplies must be picked up before loading");
  act(FINAL_SITES.pickup); assert(String(mission.phase) === "deliver", "pickup starts transport");
  act(FINAL_SITES.dock); assert(String(mission.phase) === "defend", "loading starts dock protection");
  act(FINAL_SITES.dock, 5, 1); assert(mission.defended === 0, "nearby enemies contest protection");
  act(FINAL_SITES.dock, FINAL_DEFEND_SECONDS); assert(String(mission.phase) === "board", "protecting the dock opens boarding");
  act(FINAL_SITES.dock, .1, 1); assert(String(mission.phase) === "board", "contested boarding is refused");
  act(FINAL_SITES.dock); assert(String(mission.phase) === "complete", "boarding completes the operation");
}
{
  const mission = run(); mission.phase = "defend";
  const player = { ...FINAL_SITES.dock, alive: true, interact: false, threats: 0, canAct: false };
  advanceFinalMission(mission, 5, player);
  assert(mission.elapsed === 5 && mission.defended === 0, "sleeping cannot advance defense or stop the deadline");
  advanceFinalMission(mission, 5, { ...player, canAct: true, threats: 1 });
  assert(mission.contested && mission.defended === 0, "contested defense is visible without granting progress");
  advanceFinalMission(mission, 290, player);
  assert(String(mission.phase) === "failed", "deadline expires even without interaction");
}
{
  const mission = run();
  assert(finalWaveTarget(mission) === 0, "reinforcements wait for launch activation");
  mission.phase = "deliver"; assert(finalWaveTarget(mission) === 1, "transport triggers the first wave");
  mission.phase = "defend"; assert(finalWaveTarget(mission) === 2, "loading triggers the second wave");
  mission.defended = 30; assert(finalWaveTarget(mission) === 3, "defense triggers the final wave");
  mission.phase = "failed"; assert(finalWaveTarget(mission) === 0, "failed runs cannot spawn more waves");
}
{
  const save = identifySave(migrate(null));
  qs(save).done.push("escape_ready"); qs(save).unlocks.push("npc:radio");
  const raid = beginRaid(save, "final-attempt", [], save.gear);
  raid.activeRaid!.feats = ["final:deployment", "final:activated"];
  let refused = false;
  try { settleRaid(raid, "evacuation", 2); } catch { refused = true; }
  assert(refused, "ordinary final deployment cannot forge a completed evacuation");
  const failed = settleRaid(raid, "bonked", 2);
  assert(failed.settlements!.at(-1)!.finalMission?.outcome === "failed", "death records a failed final attempt");
  assert(escapeCraft(migrate(failed)).repaired, "failed attempts retain repaired launch across reloads");
  const aborted = settleRaid(raid, "hatch", 2);
  assert(aborted.settlements!.at(-1)!.finalMission?.outcome === "aborted", "ordinary extraction does not clear the final mission");
  raid.activeRaid!.feats = [...FINAL_PROOF];
  const success = settleRaid(raid, "evacuation", 2);
  assert(success.settlements!.at(-1)!.finalMission?.outcome === "escaped", "all mission stages permit final evacuation");
  assert(mainStory(success).storyComplete && qs(success).unlocks.includes("story:escaped"), "successful settlement atomically records story completion");
  assert(qs(success).ledger.filter(row => row.quest === "final_escape").length === 1, "ending reward has one quest payout record");
  assert(finalClearStats(migrate(success)).count === 1, "completion records survive reload");
  const repeat = beginRaid(success, "final-replay", [], success.gear); repeat.activeRaid!.feats = [...FINAL_PROOF];
  const replayed = settleRaid(repeat, "evacuation", 2);
  assert(finalClearStats(replayed).count === 2 && qs(replayed).ledger.filter(row => row.quest === "final_escape").length === 1, "replayed ending records a clear without paying story rewards again");
  const exploring = settleRaid(beginRaid(success, "postgame-exploration", [], success.gear), "hatch", 2);
  assert(mainStory(exploring).storyComplete && escapeCraft(exploring).repaired, "ordinary exploration preserves story completion and repairs");
  assert(!exploring.settlements!.at(-1)!.finalMission && finalClearStats(exploring).count === 1, "postgame raids are not mistaken for final mission replays");
  const timeout = run(); advanceFinalMission(timeout, 300, { ...FINAL_SITES.activate, alive: true, interact: false, threats: 0 });
  assert(timeout.phase === "failed" && run().phase === "activate", "retry starts a fresh operation after timeout");
}
console.log(`Final evacuation: ${checks} checks passed`);
