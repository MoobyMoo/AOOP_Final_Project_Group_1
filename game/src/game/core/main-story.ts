import type { SaveV1 } from "../contracts";
import { accept, grantArrivals, qs, questOf, questStatus, tutorialStep } from "./quests";

// Chapter progress comes from the existing quest ledger, including migrated saves.
// Escape-craft repair and final evacuation follow the communications chapter.
export const STORY_CHAPTERS = [
  { title: "Establish Survival", goal: "Return with the road map and deliver it to Sal." },
  { title: "Restore Communications", goal: "Gather radio parts and investigate a way off the island." },
  { title: "Prepare an Escape", goal: "Repair an escape craft." },
  { title: "Leave the Island", goal: "Complete the final evacuation." },
] as const;

export const storyChapterIndex=(done:readonly string[])=>done.includes("escape_ready")?3:done.includes("comms_restore")?2:done.includes("sal_roadmap")?1:0;
export function mainStory(save: SaveV1) {
  const s = qs(save);
  const firstDelivery = s.done.includes("sal_roadmap");
  const communicationsRestored = s.done.includes("comms_restore");
  const launchRepaired = s.done.includes("escape_ready");
  const storyComplete = s.done.includes("final_escape");
  const chapter = storyChapterIndex(s.done);
  const next = launchRepaired ? (storyComplete ? undefined : "final_escape") : communicationsRestored ? ["escape_survey", "escape_engine", "escape_fuel", "escape_navigation", "escape_ready"].find(id => !s.done.includes(id)) : firstDelivery ? ["sal_supplies", "radio_static", "comms_parts", "comms_restore"].find(id => !s.done.includes(id)) : "sal_roadmap";
  const quest = s.tutorial === "on" ? tutorialStep(save) : next ? questOf(next) ?? null : null;
  return { chapter, firstDelivery, communicationsRestored, launchRepaired, storyComplete, quest, ...STORY_CHAPTERS[chapter] };
}

/** Accept the current story job without claiming rewards or changing an explicit pin. */
export function syncMainStory(save: SaveV1) {
  const s = qs(save);
  if (save.activeRaid || s.tutorial === "new" || s.tutorial === "on") return;
  grantArrivals(save);
  if (s.done.includes("escape_survey")) {
    for (const id of ["escape_engine", "escape_fuel", "escape_navigation"]) {
      if (questStatus(save, id) === "available") accept(save, id);
    }
  }
  const quest = mainStory(save).quest;
  if (!quest || questStatus(save, quest.id) === "done") return;
  if (questStatus(save, quest.id) === "available") accept(save, quest.id);
  if (s.active.includes(quest.id) && (s.tracking!=="manual" || !s.tracked || !s.active.includes(s.tracked))) {
    s.tracked = quest.id;s.tracking="auto";
  }
}
