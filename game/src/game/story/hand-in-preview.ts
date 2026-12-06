import type { SaveV1 } from "../contracts";
import { homeItems, questStatus, rewardText, type QuestDef } from "../core/quests";
import { countItems } from "../loot/stacks";
import { iconHtml } from "../ui/itemicon";
import { esc } from "./dialogue";

/** A read-only preview; payQuest checks inventory again when confirmed. */
export function handInPreviewHtml(save: SaveV1, quest: QuestDef) {
  const required = new Map<string, { n: number; noun: string }>();
  for (const task of quest.tasks) if (task.t === "fetch") {
    const previous = required.get(task.item);
    required.set(task.item, { n: task.n + (previous?.n ?? 0), noun: task.noun });
  }
  const items = homeItems(save), ready = questStatus(save, quest.id) === "ready";
  return `<h2>Confirm main story delivery</h2><h3>${esc(quest.title)}</h3>` +
    `<p>These supplies will be handed over from your stash, delivery box or packed inventory.</p><ul>` +
    [...required].map(([item, { n, noun }]) => {
      const have = countItems(items, item);
      return `<li>${iconHtml(item, 32)} ${esc(noun)} · Give ${n} · Owned ${have} · ${have < n ? `Missing ${n - have}` : `Remaining ${have - n}`}</li>`;
    }).join("") + `</ul>${required.size ? "" : "<p>No supplies are consumed.</p>"}` +
    `<h3>Rewards and unlocks</h3><ul>${quest.rewards.map(r => `<li>${esc(rewardText(r))}</li>`).join("")}</ul>` +
    `<button data-a="q:confirm:${quest.id}" ${ready ? "" : "disabled"}>Confirm delivery</button> ` +
    `<button data-a="q:back:${quest.id}">Back</button>`;
}
