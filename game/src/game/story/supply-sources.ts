import type { SaveV1 } from "../contracts";
import { homeItems, taskProgress, type QuestDef } from "../core/quests";
import { CONTAINERS } from "../loot/containers";
import { iconHtml } from "../ui/itemicon";
import { esc } from "./dialogue";
export function supplySourcesHtml(save: SaveV1, quest: QuestDef, carried: readonly string[] = []) {
  const items = quest.turnIn === "raid" ? carried : [...homeItems(save), ...carried];
  const rows = quest.tasks.flatMap((task, i) => {
    if (task.t !== "fetch") return [];
    const progress = taskProgress(save, quest, i, items);
    if (progress.ok) return [];
    const source = task.where ?? Object.values(CONTAINERS).filter(container => Object.hasOwn(container.pool, task.item)).map(container => container.label).slice(0, 3).join(", ");
    const kind = /body|defeated/i.test(source) ? "Enemy drop" : source ? "Search source" : "Investigation";
    return [`<div class="story-source-row">${iconHtml(task.item, 30)}<span><b>${esc(task.noun)} · Missing ${progress.need - progress.have}</b><small>${kind}: ${esc(source || "Follow this objective's marked investigation area")}</small></span></div>`];
  });
  return rows.length ? `<details class="story-supply-sources"><summary>📦 Where to find missing supplies</summary>${rows.join("")}</details>` : "";
}
