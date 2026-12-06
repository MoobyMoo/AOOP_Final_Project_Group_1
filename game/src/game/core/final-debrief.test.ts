import { migrate } from "./save";
import { beginRaid, identifySave, settleRaid } from "./settlement";
import { qs } from "./quests";
import { FINAL_PROOF } from "./final-evacuation";
const assert = (ok: unknown, message: string) => { if (!ok) throw new Error(message); };
function attempt(feats: string[]) {
  const save = identifySave(migrate(null));
  qs(save).done.push("escape_ready"); qs(save).unlocks.push("npc:radio");
  const raid = beginRaid(save, "debrief-test", [], save.gear);
  raid.activeRaid!.feats = feats;
  return raid;
}
const timeout = settleRaid(attempt(["final:deployment", "final:activated", "final:picked-up", "final:failed", "final:timeout"]), "quit", 2);
const timedRecord = migrate(timeout).settlements!.at(-1)!.finalMission!;
assert(timedRecord.cause === "timeout" && timedRecord.lastStep === "deliver", "Timeouts must retain the actual unfinished objective across reload");
const defeated = settleRaid(attempt(["final:deployment", "final:activated", "final:loaded"]), "bonked", 2).settlements!.at(-1)!.finalMission!;
assert(defeated.cause === "defeated" && defeated.lastStep === "defend", "Defeat must retain its dock-defense objective");
const aborted = settleRaid(attempt(["final:deployment"]), "hatch", 2).settlements!.at(-1)!.finalMission!;
assert(aborted.cause === "interrupted" && aborted.outcome === "aborted", "Ordinary extraction must record an interrupted mission");
const cleared = settleRaid(attempt([...FINAL_PROOF]), "evacuation", 2).settlements!.at(-1)!.finalMission!;
assert(cleared.outcome === "escaped" && cleared.cause === undefined, "A successful evacuation must not acquire a failure cause");
console.log("PASS final debrief: timeout, defeat, interrupted attempt, reload and successful clear without failure cause");
