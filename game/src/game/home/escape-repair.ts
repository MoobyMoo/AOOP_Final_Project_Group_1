import type { SaveV1 } from "../contracts";
import { escapeCraft, installEscapePart } from "../core/escape-craft";
import { qs, questOf, questStatus, taskProgress } from "../core/quests";
import { payQuest } from "../core/settlement";
import { esc } from "../story/dialogue";

export function escapeRepairHtml(save: SaveV1, message = "") {
  const craft = escapeCraft(save);
  return `<header><h2>Escape launch repair</h2><small>${craft.repaired ? "Seaworthy" : "Under repair"}</small></header>` +
    `<p role="status">${esc(message)}</p><p>${!craft.available ? "Restore communications to locate the launch." : !craft.surveyed ? "Return from an anchorage expedition and report your survey to Dial." : "Bring the missing assemblies back to the vault for installation."}</p>` +
    `<p>Hull survey: ${craft.surveyed ? "Completed" : "Pending"}</p>` +
    `<button class="v6-btn" data-escape-survey ${questStatus(save, "escape_survey") === "ready" && !save.activeRaid ? "" : "disabled"}>Report hull survey</button>` +
    `<p>Installed assemblies: ${craft.parts.filter(part => part.installed).length}/3. Delivered assemblies stay installed after failed raids.</p>` +
    craft.parts.map(part => {
      const quest = questOf(part.quest)!;
      const tasks = quest.tasks.map((task, i) => {
        const progress = taskProgress(save, quest, i);
        return `<p>${esc(task.text)} · ${progress.have}/${progress.need}</p>`;
      }).join("");
      return `<section><h3>${esc(part.name)} · ${part.installed ? "Installed permanently" : "Missing"}</h3><p>Source: ${esc(part.source)}</p>` +
        tasks + `<button class="v6-btn" data-escape-install="${part.id}" ${part.status === "ready" && !save.activeRaid ? "" : "disabled"}>Install ${esc(part.name)}</button></section>`;
    }).join("");
}
export function mountEscapeRepair(root: HTMLElement, hooks: {
  getSave: () => SaveV1; persist: (save: SaveV1) => void; refresh: (message: string) => void;
}) {
  root.querySelectorAll<HTMLButtonElement>("[data-escape-install]").forEach(button => {
    button.onclick = () => {
      try {
        const next = installEscapePart(hooks.getSave(), button.dataset.escapeInstall!);
        if (!next) return hooks.refresh("Bring the assembly home and finish its challenge before installation.");
        hooks.persist(next); hooks.refresh("Assembly installed permanently. Other assemblies can be delivered on later expeditions.");
      } catch { hooks.refresh("Could not save the installation. The assembly was not consumed."); }
    };
  });
  root.querySelector<HTMLButtonElement>("[data-escape-survey]")!.onclick = () => {
    try {
      const save = hooks.getSave();
      if (save.activeRaid || !qs(save).done.includes("comms_restore")) return;
      const result = payQuest(save, "escape_survey");
      if (!result) return hooks.refresh("Complete an anchorage expedition first.");
      hooks.persist(result.save); hooks.refresh("Hull survey recorded. The launch repair plan is saved.");
    } catch { hooks.refresh("Could not save the survey. Please try again."); }
  };
}
