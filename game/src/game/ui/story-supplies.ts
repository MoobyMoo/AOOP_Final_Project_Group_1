import type { SaveV1 } from "../contracts";
import { homeItems, qs, questOf } from "../core/quests";
import { countItems } from "../loot/stacks";
import { itemType } from "../loot/instances";
import { esc } from "../story/dialogue";

export function storySupplies(save: SaveV1, pack: readonly string[]) {
  const home = homeItems(save);
  return qs(save).active.flatMap(id => {
    const quest = questOf(id);
    if (!quest || (!quest.main && !quest.tutorial) || qs(save).done.includes(id)) return [];
    return quest.tasks.flatMap(task => task.t !== "fetch" ? [] : [{
      quest, task, carried: countItems(pack, task.item), atHome: countItems(home, task.item),
    }]);
  });
}

export function storySuppliesHtml(save: SaveV1, pack: readonly string[], raid: boolean) {
  const rows = storySupplies(save, pack);
  if (!rows.length) return "";
  const wanted = new Set(rows.map(row => row.task.item));
  const carried = countItems(pack.filter(item => wanted.has(itemType(item))));
  return `<details class="lv-story"><summary>◆ Main story supplies · ${carried} carried</summary><ul>` +
    rows.map(row => `<li><b>${esc(row.task.noun)}</b> · ${esc(row.quest.title)}<br>` +
      `${raid ? "At home" : "Owned"}: ${row.atHome}/${row.task.n} · ${raid ? "Carried" : "Packed"}: ${row.carried}</li>`).join("") +
    `</ul></details>`;
}

export const storySuppliesKey = (save: SaveV1) => JSON.stringify([
  save.quests, save.reserved, save.locker, save.delivery, save.pack,
]);
