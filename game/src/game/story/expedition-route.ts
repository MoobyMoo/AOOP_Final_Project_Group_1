import type { SaveV1 } from "../contracts";
import { QUESTS, qs, questStatus } from "../core/quests";
import { mainStory } from "../core/main-story";
import { escapeCraft } from "../core/escape-craft";
import { countItems } from "../loot/stacks";
import { itemType } from "../loot/instances";
import { esc } from "./dialogue";
import { GIVER } from "./guidance-data";

/** Kept/lost come from this settlement; repair and unlocks are explicitly cumulative. */
export function expeditionRouteHtml(save: SaveV1, kept: readonly string[], lost: readonly string[]) {
  const types = new Set(QUESTS.filter(q => q.main || q.tutorial).flatMap(q => q.tasks.flatMap(t => t.t === "fetch" ? [t.item] : [])));
  const recovered = countItems(kept.filter(inst => types.has(itemType(inst))));
  const missing = countItems(lost.filter(inst => types.has(itemType(inst))));
  const ready = QUESTS.filter(q => q.main && qs(save).active.includes(q.id) && questStatus(save, q.id) === "ready");
  const story = mainStory(save), craft = escapeCraft(save), installed = craft.parts.filter(p => p.installed).length;
  const routes = qs(save).unlocks.filter(key => key.startsWith("dest:")).length;
  const steps = [
    { icon: "📦", name: "Recover", value: `${recovered} story supplies`, text: `${missing ? `${missing} left behind · ` : ""}This expedition`, done: recovered > 0 },
    { icon: "🤝", name: "Deliver", value: ready.length ? `${ready.length} jobs ready` : "Continue gathering", text: ready.length ? [...new Set(ready.map(q => GIVER[q.giver]))].join(" / ") : "Keep supplies for your story jobs", done: ready.length > 0 },
    { icon: "⚙", name: "Repair", value: `${installed}/3 assemblies`, text: "Permanently installed", done: craft.repaired },
    { icon: "🗺", name: "Unlock", value: `${routes} story routes`, text: "Unlocked so far", done: routes > 0 },
    { icon: "⛵", name: "Escape", value: story.storyComplete ? "Island escaped" : `Chapter ${story.chapter + 1}/4`, text: story.storyComplete ? "Free exploration available" : story.title, done: story.storyComplete },
  ];
  return `<section class="expedition-route" aria-label="Expedition main story progress"><h3>◆ Your route off the island</h3><ol>${steps.map(s => `<li class="${s.done ? "secured" : "pending"}"><span aria-hidden="true">${s.icon}</span><b>${s.name}</b><strong>${esc(s.value)}</strong><small>${esc(s.text)}</small></li>`).join("")}</ol></section>`;
}
