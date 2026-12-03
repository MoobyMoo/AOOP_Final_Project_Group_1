import type { SaveV1 } from "../contracts";
import { homeItems, qs, questOf, taskProgress } from "../core/quests";
import type { Mark } from "../ui/mapdata";
import { questArea } from "./quest-areas";

/** Authored search regions, hidden once the clue is read or a component is carried. */
export function communicationClues(save: SaveV1, pack: readonly string[] = []): Mark[] {
  const out: Mark[] = [];
  const items = [...homeItems(save), ...pack];
  for (const id of ["comms_parts", "comms_restore"]) {
    if (!qs(save).active.includes(id)) continue;
    const quest = questOf(id)!;
    quest.tasks.forEach((task, index) => {
      const area = questArea(task.at);
      if (!area || taskProgress(save, quest, index, items).ok) return;
      out.push({ ...area, id: `comms-clue-${id}-${index}`, kind: "job", name: task.text,
        label: `${task.text}${"where" in task && task.where ? ` · ${task.where}` : ""} · search area`,
        quiet: qs(save).tracked !== id });
    });
  }
  return out;
}
