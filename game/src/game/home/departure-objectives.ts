import type { SaveV1 } from "../contracts";
import { destOf } from "../core/deployment";
import { homeItems, qs, questOf, questStatus, taskProgress } from "../core/quests";
import { mainStory } from "../core/main-story";
import { esc } from "../story/dialogue";

export function departureObjectives(save: SaveV1, destination: string) {
  if (destOf(destination)?.map !== "ground-zero") return [];
  const current = mainStory(save).quest?.id;
  return qs(save).active.map(id => questOf(id)!).filter(q => q && (q.main || q.tutorial))
    .filter(q => destination !== "final-evacuation" || q.id === "final_escape")
    .filter(q => q.tasks.some(task => task.t !== "extract" || !task.dest || task.dest === destination))
    .sort((a, b) => Number(b.id === current) - Number(a.id === current))
    .map(q => ({ id: q.id, title: q.title, ready: questStatus(save, q.id) === "ready",
      tasks: q.tasks.flatMap((task, index) => {
        const progress = taskProgress(save, q, index, homeItems(save));
        return progress.ok ? [] : [`${task.text} · ${progress.have}/${progress.need}${"where" in task && task.where ? ` · ${task.where}` : ""}`];
      }),
    }));
}
export function departureObjectiveSummary(save: SaveV1, destination: string) {
  const goals = departureObjectives(save, destination).filter(goal => !goal.ready);
  return goals.length ? `Main Story: ${goals[0].title}${goals.length > 1 ? ` · +${goals.length - 1} objectives` : ""}` : "";
}
export function departureObjectivesHtml(save: SaveV1, destination: string) {
  const goals = departureObjectives(save, destination);
  return goals.length ? `<section class="departure-objectives"><h3>Main story objectives on this route</h3>${goals.map(goal =>
    `<details ${goal.id === mainStory(save).quest?.id ? "open" : ""}><summary>${esc(goal.title)}${goal.ready ? " · Ready to deliver at the vault" : ""}</summary>` +
    `<ul>${goal.tasks.map(task => `<li>${esc(task)}</li>`).join("")}</ul></details>`).join("")}</section>` : "";
}
