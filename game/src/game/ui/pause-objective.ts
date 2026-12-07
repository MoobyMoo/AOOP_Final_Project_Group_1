import type { SaveV1 } from "../contracts";
import { mainStory } from "../core/main-story";
import { qs } from "../core/quests";
import { questGuide, type GuideCtx } from "../story/guidance";
import { esc } from "../story/dialogue";
import { storySupplies } from "./story-supplies";

export function pauseObjectiveHtml(save: SaveV1, ctx: GuideCtx) {
  const story = mainStory(save), quest = story.quest;
  const cue = quest && qs(save).active.includes(quest.id) ? questGuide(save, quest, ctx) : null;
  const supplies = ctx.scene === "raid" ? storySupplies(save, ctx.pack).filter(supply => supply.quest.id === quest?.id) : [];
  const action = story.storyComplete ? "Continue exploring or replay the final evacuation."
    : qs(save).tutorial === "new" ? "Meet Uncle Barney to begin your survival lessons."
    : cue ? `${cue.action}${cue.count ? ` · ${cue.count.have}/${cue.count.need}` : ""}`
    : quest?.brief ?? story.goal;
  return `<section class="pause-objective" aria-label="Current main story objective">` +
    `<small>Main Story · Chapter ${story.chapter + 1}/4${story.storyComplete ? " · Completed" : ""}</small>` +
    `<b>${esc(quest?.title ?? story.title)}</b><p>${esc(action)}</p>` +
    (supplies.some(supply => supply.carried > 0) ? `<p class="where">⚠ Main story cargo aboard. Use an extraction point to recover it; leaving the raid forfeits unprotected cargo.</p>` : "") +
    (supplies.length ? `<ul class="pause-cargo" aria-label="Current main story supplies">${supplies.map(supply =>
      `<li>${esc(supply.task.noun)}<br>At home: ${supply.atHome}/${supply.task.n} · In pack: ${supply.carried}</li>`).join("")}</ul>` : "") +
    `${cue?.where ? `<p class="where">${esc(cue.where)}</p>` : ""}</section>`;
}
