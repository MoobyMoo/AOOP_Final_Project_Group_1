import type { SaveV1 } from "../contracts";
import { achievementProgress } from "../core/achievements";
import { head } from "./plate";

export function achievementsLabel(save: SaveV1) {
  const ready = achievementProgress(save).filter((a) => a.unlocked && !a.claimed).length;
  return `Achievements${ready ? ` (${ready} ready)` : ""}`;
}

export function achievementsHtml(save: SaveV1) {
  const progress = achievementProgress(save);
  const claimed = progress.filter((a) => a.claimed).length;
  return `${head("Achievements", `${claimed} of ${progress.length} rewards claimed`)}` +
    `<p class="dim">Milestones belong to this save. Each banana reward can be claimed once.</p>` +
    `<p class="dim">Bonks and crates count raids recorded after the raid history update. Other milestones use existing records.</p>` +
    `<p class="achievement-message" role="status" aria-live="polite"></p>` +
    `<div class="achievement-list">${progress.map((a) => {
      const status = a.claimed ? "Claimed" : a.unlocked ? "Ready to claim" : "In progress";
      return `<article class="achievement-card${a.claimed ? " claimed" : ""}" data-achievement="${a.id}">` +
        `<div><h3>${a.name}</h3><p>${a.description}</p>` +
        `<progress value="${a.progress}" max="${a.target}" aria-label="${a.name} progress"></progress>` +
        `<p class="dim">${a.progress} / ${a.target} · ${status} · Reward: ${a.reward} bananas</p></div>` +
        `<button type="button" class="v6-btn" data-achievement-claim="${a.id}" ` +
        `aria-label="${a.claimed ? "Claimed" : "Claim"} ${a.name} reward" ` +
        `${a.claimed || !a.unlocked ? "disabled" : ""}>${a.claimed ? "Claimed" : "Claim reward"}</button></article>`;
    }).join("")}</div><button type="button" class="v6-btn" data-close>Close</button>`;
}
