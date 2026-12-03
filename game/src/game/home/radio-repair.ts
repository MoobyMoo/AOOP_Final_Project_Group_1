import type { SaveV1 } from "../contracts";
import { RADIO_JOBS, tuneCommunications } from "../core/communications";
import { qs, questOf, questStatus, taskProgress } from "../core/quests";
import { payQuest } from "../core/settlement";
import { esc } from "../story/dialogue";

export function radioRepairHtml(save: SaveV1, message = "") {
  const online = qs(save).done.includes("comms_restore");
  return `<header><h2>Communications repair</h2><small>${online ? "Online" : "Offline"}</small></header>` +
    `<p>Deliver supplies to the vault, investigate the plantation, then tune the radio.</p>` +
    `<p role="status">${esc(message)}</p>` + RADIO_JOBS.map(id => {
      const q = questOf(id)!;
      const st = questStatus(save, id);
      const tasks = q.tasks.map((task, i) => {
        const progress = taskProgress(save, q, i);
        return `<p>${esc(task.text)} · ${progress.have}/${progress.need}</p>`;
      }).join("");
      return `<section><h3>${esc(q.title)} · ${esc(st)}</h3>${tasks}` +
        (id !== "comms_restore" ? `<button class="v6-btn" data-radio-deliver="${id}" ${st === "ready" ? "" : "disabled"}>Deliver to ${q.giver === "sal" ? "Sal" : "Dial"}</button>` : "") + `</section>`;
    }).join("") + `<button class="v6-btn pri" data-radio-tune ${!save.activeRaid && qs(save).active.includes("comms_restore") ? "" : "disabled"}>Tune transmitter</button>`;
}

export function mountRadioRepair(root: HTMLElement, hooks: {
  getSave: () => SaveV1; persist: (save: SaveV1) => void; refresh: (message: string) => void;
}) {
  const act = (operation: () => SaveV1 | null) => {
    try {
      const next = operation();
      if (!next) return hooks.refresh("Complete the required objectives first.");
      hooks.persist(next);
      hooks.refresh(qs(next).done.includes("comms_restore") ? "Signal received. The radio is online." : "Delivery saved permanently.");
    } catch { hooks.refresh("Could not save the repair. Your previous progress is retained."); }
  };
  root.querySelector<HTMLButtonElement>("[data-radio-tune]")!.onclick = () => act(() => tuneCommunications(hooks.getSave()));
  root.querySelectorAll<HTMLButtonElement>("[data-radio-deliver]").forEach(button => {
    button.onclick = () => act(() => payQuest(hooks.getSave(), button.dataset.radioDeliver!)?.save ?? null);
  });
}
