import type { SaveV1 } from "../contracts";
import { mainStory } from "../core/main-story";
import { qs } from "../core/quests";
import { questGuide, type GuideCtx } from "../story/guidance";
import { esc } from "../story/dialogue";

export function pauseObjectiveHtml(save: SaveV1, ctx: GuideCtx) {
  const story = mainStory(save), quest = story.quest;
  const cue = quest && qs(save).active.includes(quest.id) ? questGuide(save, quest, ctx) : null;
  const action = story.storyComplete ? "Continue exploring or replay the final evacuation."
    : qs(save).tutorial === "new" ? "Meet Uncle Barney to begin your survival lessons."
    : cue ? `${cue.action}${cue.count ? ` · ${cue.count.have}/${cue.count.need}` : ""}`
    : quest?.brief ?? story.goal;
  return `<section class="pause-objective" aria-label="Current main story objective">` +
    `<small>Main Story · Chapter ${story.chapter + 1}/4${story.storyComplete ? " · Completed" : ""}</small>` +
    `<b>${esc(quest?.title ?? story.title)}</b><p>${esc(action)}</p>` +
    `${cue?.where ? `<p class="where">${esc(cue.where)}</p>` : ""}</section>`;
}
