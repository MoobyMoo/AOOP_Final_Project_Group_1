import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { finalMission, finalTarget, FINAL_TIME_LIMIT, FINAL_DEFEND_SECONDS } from "../core/final-evacuation";
import { legacyCap } from "./glyphs";
import "./final-evacuation.css";
import { quitRaid } from "../core/raid";
import { objectiveIcon } from "./objective-art";

const OBJECTIVE = {
  activate: "Activate the launch systems", pickup: "Pick up evacuation supplies", deliver: "Carry the supplies to the dock",
  defend: "Protect the dock for 60 uncontested seconds", board: "Board the launch and leave the island",
  complete: "Evacuation complete", failed: "Evacuation failed. Return to the vault to retry.",
};
let card: HTMLElement | null = null;
let lastHtml = "";
export function renderFinalMission() {
  const run = finalMission.run;
  const parent = document.querySelector(".ui-ref.h3");
  if (G.scene !== "raid" || !parent || !run || run.raid !== G.save.activeRaid?.id) { card?.remove(); return; }
  if (!card?.isConnected) {
    card = document.createElement("aside"); card.className = "final-mission-hud";
    lastHtml = "";
    card.addEventListener("click", event => { if ((event.target as HTMLElement).closest("[data-final-abort]")) quitRaid(); });
    parent.appendChild(card);
  }
  const left = Math.max(0, Math.ceil(FINAL_TIME_LIMIT - run.elapsed));
  const target = finalTarget(run), hero = localPlayer();
  const distance = Math.round(Math.hypot(hero.pp.x - target.x, hero.pp.z - target.z));
  const stage = { activate: 1, pickup: 2, deliver: 2, defend: 3, board: 4, complete: 4, failed: 0 }[run.phase];
  const progress = run.phase === "defend" ? `<progress max="${FINAL_DEFEND_SECONDS}" value="${run.defended}"></progress><p>${Math.floor(run.defended)}/${FINAL_DEFEND_SECONDS}s secured${run.contested ? " · Dock contested" : ""}</p>` : "";
  const timeline = `<ol class="final-timeline" aria-label="Final evacuation stages">` +
    [["build", "Activate"], ["fetch", "Transport"], ["ko", "Protect"], ["extract", "Board"]].map(([icon, label], i) => {
      const done = run.phase === "complete" || stage > i + 1, current = stage === i + 1 && run.phase !== "complete";
      return `<li class="${done ? "done" : current ? "current" : "pending"}" ${current ? 'aria-current="step"' : ""}>${done ? '<span class="final-check">✓</span>' : objectiveIcon(icon)}<small>${label}</small></li>`;
    }).join("") + `</ol>`;
  const html = `<b>Final Evacuation · ${stage ? `Stage ${stage}/4` : "Failed"}</b><strong>${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}</strong>` +
    `${timeline}<p>${OBJECTIVE[run.phase]}</p>${progress}<p>Reinforcements: ${run.waves ?? 0}/3 waves</p>` + (stage ? `<small>${distance} m · Follow the mission marker${run.phase !== "defend" ? ` · ${legacyCap("E")}` : ""}</small>` : `<p>Launch repairs are retained. Loose gear follows the usual defeat rules.</p><button class="v6-btn" data-final-abort>Return to vault</button>`);
  if (lastHtml !== html) { lastHtml = html; card.innerHTML = html; }
  card.classList.toggle("urgent", left <= 60 || run.phase === "failed");
}
