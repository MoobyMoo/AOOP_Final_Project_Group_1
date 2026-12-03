// Every job's words and shape (data only; core/quests.ts holds the rules, story/guidance.ts turns a task's state into
// the one line the player reads). Split from quests.ts by CODE_STANDARDS rule 3: data apart from logic.
//
// The text contract (research/ux/NEXT_STEP_AND_TEXT_AUDIT.md, measurable rules; tools/textcheck.mjs enforces it):
//  - task text: the action, verb first, at most 8 words, no control explanations. The key goes in `key` (a keycap
//    beside the line), the count is drawn from progress, and a KO's conditions (`weapon`, `headshot`, `area`) and an
//    extract's `via` are drawn as tags beside it (story/quest-tags.ts), so the text never repeats them. Duckov's task
//    model keeps the counter and its qualifiers as separate fields too (D/Duckov.Quests.Tasks/QuestTask_KillCount.cs).
//  - a fetch task names the item as a noun phrase (`noun`); the tracker says "Extract with {noun}" while it rides in
//    your pack and "Give {giver} {deliver}" once it's home (the audit's G5: a stash condition is not an action).
//  - `where` is the place or the kind of container, `at` an authored map area (story/quest-areas.ts) for the tracked
//    task's pin. Generic materials get a source category, never a fake exact pin (the audit's quest UI spec, 4).
//  - offer, progress and done are the giver's lines: the story goes with the quest (Moo). Each line is a dialogue
//    beat of at most 20 words; story/typewriter.ts pages anything longer at sentence ends, it never cuts.
// The jobs themselves are four lists in order: quests-barney.ts, quests-jobs.ts, quests-later.ts, quests-side.ts (the
// optional jobs with conditions); their types are
// quest-types.ts (code-health D).
import type { QuestDef } from "./quest-types";
import { BARNEY_CHAIN } from "./quests-barney";
import { FIRST_JOBS } from "./quests-jobs";
import { LATER_JOBS } from "./quests-later";
import { SIDE_JOBS } from "./quests-side";
import { COMMS_QUESTS } from "./quests-comms";
import { ESCAPE_QUESTS } from "./quests-escape";

export type { KoKind, NpcId, QuestDef, RewardDef, TaskDef } from "./quest-types";

/** Barney's lines when a tutorial raid step finds you back in the vault (the audit's G1: bonked or quit mid-lesson) */
export const TUTORIAL_RECOVERY = [
  "Bonked? Happens to the best of us. Mostly to me.",
  "The pod's still free. Ride back up and finish the lesson.",
];

// ---------------------------------------------------------------- the first-hour chain (about 8 jobs)
// Sal teaches the loop (loot, extract, sell, build) and opens the plantation road; the Radio Operator opens the cove
// and the ammo press; Sal points at the boss; the Grove Keeper points at a secret.
export const QUESTS: QuestDef[] = [...BARNEY_CHAIN, ...FIRST_JOBS, ...LATER_JOBS, ...SIDE_JOBS, ...COMMS_QUESTS, ...ESCAPE_QUESTS];
