// Every accepted job with a place, on the M map and the minimap (Moo, 2026-11-28: "maybe quest stuff will appear on the
// map as exclamation marks like duckov the mod too so players actually know where to go and what to explore"). The
// mod (ShowQuestsAreaOnMap, MODS_FINDINGS 3.2) rings every active quest's unfinished task location, falling back to a
// 10 u circle when it finds none; ours draws only areas the data names (story/quest-areas.ts) and never guesses. Only
// jobs you accepted show (no spoilers). The tracked job, or Barney's current step, is the bright "!" (the old G7 mark);
// every other accepted job is a quieter one. Each says its job and next step on hover.
import type { SaveV1 } from "../contracts";
import { qs, questOf } from "../core/quests";
import type { Mark } from "../ui/mapdata";
import { guide, questGuide, type GuideCtx } from "./guidance";
import { questArea } from "./quest-areas";
import { communicationClues } from "./comms-clues";
import { finalMission, finalTarget } from "../core/final-evacuation";

/** the "!" marks for a raid: the tracked one first (the HUD's waypoint reads the first), then the rest by job order.
 *  inside: whether a point is on the playable map (the demo slice) */
export function jobMarks(save: SaveV1, ctx: GuideCtx, inside: (x: number, z: number) => boolean): Mark[] {
  const out: Mark[] = [];
  const run = finalMission.run;
  if (run && run.raid === save.activeRaid?.id && !["complete", "failed"].includes(run.phase)) {
    out.push({ ...finalTarget(run), r: run.phase === "defend" ? 10 : 3, kind: "job", id: "final-objective", name: "Final evacuation", label: `Final evacuation · ${run.phase}` });
  }
  const g = guide(save, ctx);
  const cue = g.purpose.startsWith("quest:") || g.purpose.startsWith("ready:") ? questArea(g.area) : null;
  if (cue && inside(cue.x, cue.z))
    out.push({ ...cue, id: `job-${g.purpose}`, kind: "job", label: `${g.title}: ${g.action}`, name: g.title });
  // the cue's own job is drawn above; Barney's steps are only ever the cue
  const cued = cue ? g.purpose.split(":")[1] : null;
  const s = qs(save);
  for (const id of s.active) {
    const q = questOf(id);
    if (!q || q.tutorial || s.done.includes(id) || id === cued) continue;
    const j = questGuide(save, q, ctx);
    const a = questArea(j.area);
    if (!a || !inside(a.x, a.z)) continue;
    out.push({ ...a, id: `job-${id}`, kind: "job", label: `${q.title}: ${j.action}`, name: q.title, quiet: true });
  }
  for (const clue of communicationClues(save, ctx.pack)) {
    if (inside(clue.x, clue.z) && !out.some(mark => mark.x === clue.x && mark.z === clue.z)) out.push(clue);
  }
  return out;
}
