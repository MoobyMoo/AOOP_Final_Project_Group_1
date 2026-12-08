import type { SaveV1 } from "../contracts";
import { repairIllustration, animateRepairDelivery } from "./repair-illustration";
import { escapeCraft, escapeReadiness, finishEscapeRepair, installEscapePart } from "../core/escape-craft";
import { qs, questOf, questStatus, taskProgress } from "../core/quests";
import { payQuest } from "../core/settlement";
import { esc } from "../story/dialogue";
import { finalClearStats } from "../core/final-completion";

export function escapeRepairHtml(save: SaveV1, message = "") {
  const craft = escapeCraft(save);
  const cleared = qs(save).done.includes("final_escape"), stats = finalClearStats(save);
  const postgame = cleared ? `<section><h3>Island escape completed</h3><p>Your character, equipment, repairs and side jobs remain available for continued exploration.</p>` +
    `<p>Successful escapes: ${stats.count} · Best time: ${stats.bestSeconds === null ? "Not recorded" : `${Math.floor(stats.bestSeconds / 60)}:${String(Math.floor(stats.bestSeconds % 60)).padStart(2, "0")}`}</p>` +
    `<button class="v6-btn pri" data-a="dests">Continue exploring</button><button class="v6-btn" data-escape-ending>Revisit the ending</button>` +
    `<details><summary>Escape records</summary>${stats.clears.slice(-10).reverse().map(record => `<p>${Math.floor(record.elapsed / 60)}m ${Math.floor(record.elapsed % 60)}s · ${esc(record.report?.difficulty ?? "Recorded escape")}</p>`).join("")}</details></section>` : "";
  return `<header><h2>Escape launch repair</h2><small>${craft.repaired ? "Seaworthy" : "Under repair"}</small></header>` +
    repairIllustration(save,"launch") +
    postgame +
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
    }).join("") + `<h3>Final departure checklist</h3><ul>${escapeReadiness(save).map(row => `<li>${row.ready ? "✓" : "○"} ${esc(row.name)}</li>`).join("")}</ul>` +
    `<p>Prepare healing supplies, ammunition and a clear return route before your final departure.</p>` +
    `<button class="v6-btn pri" data-escape-check ${!craft.repaired && !save.activeRaid && qs(save).active.includes("escape_ready") && escapeReadiness(save).every(row => row.ready) ? "" : "disabled"}>Run seaworthiness check</button>` +
    (craft.repaired ? `<p>Seaworthiness check passed. Your repaired launch is permanently retained.</p><button class="v6-btn" data-escape-briefing>Review final mission briefing</button><button class="v6-btn pri" data-a="dest:final-evacuation">${cleared ? "Replay final evacuation" : "Begin final evacuation"}</button>` : "");
}
export function mountEscapeRepair(root: HTMLElement, hooks: {
  getSave: () => SaveV1; persist: (save: SaveV1) => void; refresh: (message: string) => void;
  onReady: () => void;
  onEnding: () => void;
}) {
  root.querySelector<HTMLButtonElement>("[data-escape-ending]")?.addEventListener("click", hooks.onEnding);
  root.querySelector<HTMLButtonElement>("[data-escape-briefing]")?.addEventListener("click", hooks.onReady);
  root.querySelector<HTMLButtonElement>("[data-escape-check]")!.onclick = () => {
    try {
      const next = finishEscapeRepair(hooks.getSave());
      if (!next) return hooks.refresh("Finish the hull survey and install all three assemblies first.");
      hooks.persist(next); hooks.onReady();
    } catch { hooks.refresh("Could not save the seaworthiness check. Your installed assemblies are retained."); }
  };
  root.querySelectorAll<HTMLButtonElement>("[data-escape-install]").forEach(button => {
    button.onclick = () => {
      try {
        const before=[...qs(hooks.getSave()).done];
        const next = installEscapePart(hooks.getSave(), button.dataset.escapeInstall!);
        if (!next) return hooks.refresh("Bring the assembly home and finish its challenge before installation.");
        hooks.persist(next); hooks.refresh("Assembly installed permanently. Other assemblies can be delivered on later expeditions.");
        animateRepairDelivery("launch",before,qs(next).done);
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
      animateRepairDelivery("launch",qs(save).done,qs(result.save).done);
    } catch { hooks.refresh("Could not save the survey. Please try again."); }
  };
}
