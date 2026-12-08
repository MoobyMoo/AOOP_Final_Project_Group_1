import type { SaveV1 } from "../contracts";
import { repairIllustration, animateRepairDelivery } from "./repair-illustration";
import { RADIO_JOBS, tuneCommunications } from "../core/communications";
import { qs, questOf, questStatus, taskProgress } from "../core/quests";
import { payQuest } from "../core/settlement";
import { esc } from "../story/dialogue";

export function radioRepairHtml(save: SaveV1, message = "") {
  const online = qs(save).done.includes("comms_restore");
  return `<header><h2>Communications repair</h2><small>${online ? "Online" : "Offline"}</small></header>` +
    repairIllustration(save,"radio") +
    `<p>Deliver supplies to the vault, investigate the plantation, then tune the radio.</p>` +
    (online ? `<p>The rescue channel reports a repairable launch at Smuggler's Anchorage. Prepare an engine, fuel and navigation.</p><button class="v6-btn" data-radio-reply>Hear rescue reply</button>` : "") +
    `<p role="status">${esc(message)}</p>` + RADIO_JOBS.map(id => {
      const q = questOf(id)!;
      const st = questStatus(save, id);
      const tasks = q.tasks.map((task, i) => {
        const progress = taskProgress(save, q, i);
        return `<p>${esc(task.text)} · ${progress.have}/${progress.need}</p>`;
      }).join("");
      return `<section><h3>${esc(q.title)} · ${esc(st)}</h3>${tasks}` +
        (id !== "comms_restore" ? `<button class="v6-btn" data-radio-deliver="${id}" ${st === "ready" ? "" : "disabled"}>Deliver to ${q.giver === "sal" ? "Sal" : "Dial"}</button>` : "") + `</section>`;
    }).join("") + `<fieldset ${online ? "disabled" : ""}><legend>Transmitter tuning</legend>` +
    `<p>${qs(save).notes.includes("note_radio_service") ? "Service log: carrier 7 · bandwidth 3 · AMBER polarity." : "Find and read the watchtower service log for the correct settings."}</p>` +
    `<label>Carrier <select data-radio-carrier>${Array.from({ length: 9 }, (_, i) => `<option>${i + 1}</option>`).join("")}</select></label> ` +
    `<label>Bandwidth <select data-radio-bandwidth>${Array.from({ length: 9 }, (_, i) => `<option>${i + 1}</option>`).join("")}</select></label> ` +
    `<label>Polarity <select data-radio-polarity><option value="blue">Blue</option><option value="amber">Amber</option><option value="red">Red</option></select></label>` +
    `</fieldset><button class="v6-btn pri" data-radio-tune ${!save.activeRaid && qs(save).active.includes("comms_restore") && qs(save).notes.includes("note_radio_service") ? "" : "disabled"}>Tune transmitter</button>`;
}

export function mountRadioRepair(root: HTMLElement, hooks: {
  getSave: () => SaveV1; persist: (save: SaveV1) => void; refresh: (message: string) => void;
  onReply: () => void;
}) {
  const act = (operation: () => SaveV1 | null) => {
    try {
      const before=[...qs(hooks.getSave()).done], wasOnline = before.includes("comms_restore");
      const next = operation();
      if (!next) return hooks.refresh("Static. Check your objectives and the settings in the tower service log. No installed parts were lost.");
      hooks.persist(next);
      if (!wasOnline && qs(next).done.includes("comms_restore")) { hooks.onReply(); return; }
      hooks.refresh(qs(next).done.includes("comms_restore") ? "Signal received. The radio is online." : "Delivery saved permanently.");
      animateRepairDelivery("radio",before,qs(next).done);
    } catch { hooks.refresh("Could not save the repair. Your previous progress is retained."); }
  };
  root.querySelector<HTMLButtonElement>("[data-radio-reply]")?.addEventListener("click", hooks.onReply);
  root.querySelector<HTMLButtonElement>("[data-radio-tune]")!.onclick = () => act(() => tuneCommunications(hooks.getSave(), {
    carrier: Number(root.querySelector<HTMLSelectElement>("[data-radio-carrier]")!.value),
    bandwidth: Number(root.querySelector<HTMLSelectElement>("[data-radio-bandwidth]")!.value),
    polarity: root.querySelector<HTMLSelectElement>("[data-radio-polarity]")!.value,
  }));
  root.querySelectorAll<HTMLButtonElement>("[data-radio-deliver]").forEach(button => {
    button.onclick = () => act(() => payQuest(hooks.getSave(), button.dataset.radioDeliver!)?.save ?? null);
  });
}
