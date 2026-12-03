import type { SaveV1 } from "../contracts";
import { escapeCraft } from "../core/escape-craft";
import { qs, questStatus } from "../core/quests";
import { payQuest } from "../core/settlement";
import { esc } from "../story/dialogue";

export function escapeRepairHtml(save: SaveV1, message = "") {
  const craft = escapeCraft(save);
  return `<header><h2>Escape launch repair</h2><small>${craft.repaired ? "Seaworthy" : "Under repair"}</small></header>` +
    `<p role="status">${esc(message)}</p><p>${!craft.available ? "Restore communications to locate the launch." : !craft.surveyed ? "Return from an anchorage expedition and report your survey to Dial." : "Bring the missing assemblies back to the vault for installation."}</p>` +
    `<p>Hull survey: ${craft.surveyed ? "Completed" : "Pending"}</p>` +
    `<button class="v6-btn" data-escape-survey ${questStatus(save, "escape_survey") === "ready" && !save.activeRaid ? "" : "disabled"}>Report hull survey</button>` +
    craft.parts.map(part => `<section><h3>${esc(part.name)} · ${part.installed ? "Installed" : "Missing"}</h3><p>Source: ${esc(part.source)}</p></section>`).join("");
}
export function mountEscapeRepair(root: HTMLElement, hooks: {
  getSave: () => SaveV1; persist: (save: SaveV1) => void; refresh: (message: string) => void;
}) {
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
