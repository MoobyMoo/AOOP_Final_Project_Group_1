import type { SaveV1 } from "../contracts";
import { currentSaveSlot } from "../core/save-slots";
import { sfx } from "../core/audio";
import { qs } from "../core/quests";
import "./story-milestone.css";

type Milestone = "radio" | "launch" | "escape";
export function milestoneSceneHtml(kind: Milestone) {
  const sea = '<path d="M0 125q25-12 50 0t50 0t50 0t50 0t50 0t50 0v45H0" fill="#487f92"/><circle cx="260" cy="35" r="20" fill="#f7d389"/>';
  const boat = '<g class="milestone-boat"><path d="M85 112h140l-22 26H111z" fill="#cfad71" stroke="#e9dec3" stroke-width="3"/><path d="M130 110V78h47v32" fill="#294955"/><path d="M175 78V38l38 27h-38" fill="#faf0ce"/></g>';
  const radio = '<path d="M65 133 110 35l45 98m-70-40h50m-59 21h69m-35-79V18" fill="none" stroke="#d3bf8d" stroke-width="5"/><g class="milestone-signal" fill="none" stroke="#a9efb2" stroke-width="5"><path d="M135 28q25 25 0 50m15-65q40 40 0 80m15-95q55 55 0 110"/></g><rect x="185" y="100" width="72" height="40" rx="6" fill="#254451"/><circle cx="242" cy="120" r="6" fill="#a9efb2"/>';
  return `<svg class="milestone-scene milestone-${kind}" viewBox="0 0 300 170" role="img" aria-label="${kind === "radio" ? "Restored transmitter sends a signal" : kind === "launch" ? "Repaired launch passes its engine check" : "Launch sails away from the island"}"><rect width="300" height="170" rx="12" fill="#203e51"/>${sea}${kind === "radio" ? radio : boat}${kind === "escape" ? '<path d="M0 118 28 78l40 40z" fill="#789574"/>' : ""}</svg>`;
}
let scope = -1, done: Set<string> | null = null, card: HTMLElement | null = null, timer: ReturnType<typeof setTimeout> | null = null;
/** Compare committed quest progress; opening an old save never replays a completion. */
export function observeStoryMilestones(save: SaveV1) {
  const current = new Set(qs(save).done), slot = currentSaveSlot;
  if (!done || scope !== slot) { done = current; scope = slot; card?.remove(); return; }
  const kind = current.has("escape_ready") && !done.has("escape_ready") ? "launch" : current.has("comms_restore") && !done.has("comms_restore") ? "radio" : null;
  done = current;
  if (!kind) return;
  card?.remove(); if (timer) clearTimeout(timer);
  card = document.createElement("aside"); card.className = "story-milestone"; card.setAttribute("role", "status");
  card.innerHTML = `<button type="button" aria-label="Dismiss completion scene">×</button>${milestoneSceneHtml(kind)}<b>${kind === "radio" ? "Communications restored" : "Launch ready for departure"}</b><p>${kind === "radio" ? "Power restored → Signal sent → Escape route received" : "Engine tested → Navigation online → Final mission unlocked"}</p>`;
  document.getElementById("ui")?.appendChild(card);
  card.querySelector("button")!.onclick = () => card?.remove();
  sfx("rare"); const shown = card; timer = setTimeout(() => shown.remove(), 6500);
}
