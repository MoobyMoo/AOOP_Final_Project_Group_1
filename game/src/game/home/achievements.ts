import type { SaveV1 } from "../contracts";
import { achievementProgress } from "../core/achievements";
import { head } from "./plate";
export type AchievementFilter = "all" | "active" | "ready" | "claimed";
export type AchievementOrder = "default" | "closest";
const stateOf = (a: {claimed:boolean;unlocked:boolean}) => a.claimed ? "claimed" : a.unlocked ? "ready" : "active";

export function achievementsLabel(save: SaveV1) {
  const ready = achievementProgress(save).filter((a) => a.unlocked && !a.claimed).length;
  return `Achievements${ready ? ` (${ready} ready)` : ""}`;
}

export function achievementsHtml(save: SaveV1, filter: AchievementFilter = "all", order: AchievementOrder = "default") {
  const progress = achievementProgress(save);
  if(order === "closest") progress.sort((a,b)=>Number(a.claimed)-Number(b.claimed) || b.progress/b.target-a.progress/a.target);
  const claimed = progress.filter((a) => a.claimed).length;
  const ready=progress.filter(a=>a.unlocked&&!a.claimed);
  return `${head("Achievements", `${claimed} of ${progress.length} rewards claimed`)}` +
    `<p class="dim">Milestones belong to this save. Each banana reward can be claimed once.</p>` +
    `<p class="dim">Bonks and crates count raids recorded after the raid history update. Other milestones use existing records.</p>` +
    `<p class="achievement-message" role="status" aria-live="polite"></p>` +
    `<label>Order<select data-achievement-order><option value="default" ${order==="default"?"selected":""}>Milestone order</option><option value="closest" ${order==="closest"?"selected":""}>Closest to completion</option></select></label>` +
    `<button class="v6-btn" data-achievement-all ${save.activeRaid||!ready.length ? "disabled" : ""}>Claim all ready rewards · ${ready.reduce((n,a)=>n+a.reward,0)} bananas</button>` +
    `<nav aria-label="Achievement status">${([['all','All'],['active','In progress'],['ready','Ready to claim'],['claimed','Claimed']] as const).map(([key,label])=>`<button class="v6-btn" data-achievement-filter="${key}" aria-pressed="${filter===key}">${label} (${key === "all" ? progress.length : progress.filter(a=>stateOf(a)===key).length})</button>`).join("")}</nav>` +
    `<div class="achievement-list">${progress.map((a) => {
      const status = a.claimed ? "Claimed" : a.unlocked ? "Ready to claim" : "In progress";
      return `<article class="achievement-card${a.claimed ? " claimed" : ""}" data-achievement="${a.id}" ${filter!=="all"&&stateOf(a)!==filter ? "hidden" : ""}>` +
        `<div><h3>${a.name}</h3><p>${a.description}</p>` +
        `<progress value="${a.progress}" max="${a.target}" aria-label="${a.name} progress"></progress>` +
        `<p class="dim">${a.progress} / ${a.target} · ${status} · Reward: ${a.reward} bananas</p></div>` +
        `<button type="button" class="v6-btn" data-achievement-claim="${a.id}" ` +
        `aria-label="${a.claimed ? "Claimed" : "Claim"} ${a.name} reward" ` +
        `${a.claimed || !a.unlocked ? "disabled" : ""}>${a.claimed ? "Claimed" : "Claim reward"}</button></article>`;
    }).join("")}</div>${filter!=="all"&&!progress.some(a=>stateOf(a)===filter) ? '<p>No achievements in this category.</p>' : ""}<button type="button" class="v6-btn" data-close>Close</button>`;
}
