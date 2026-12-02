import type { SaveV1 } from "../contracts";
import { challengeDay, dailyChallenges } from "../core/daily-challenges";
import { head } from "./plate";

export function dailyChallengesHtml(save: SaveV1) {
  return `${head("Daily challenges", challengeDay())}<p>Two rotating objectives. Progress counts completed raids today and resets at local midnight.</p>` +
    `<p data-daily-status role="status"></p><div class="achievement-list">${dailyChallenges(save).map((goal) =>
      `<article class="achievement-card"><div><h3>${goal.name}</h3><p>${goal.text}</p>` +
      `<progress value="${goal.progress}" max="${goal.target}" aria-label="${goal.name} progress"></progress>` +
      `<p>${goal.progress} / ${goal.target} · Reward: ${goal.reward} bananas</p></div>` +
      `<button type="button" class="v6-btn" data-daily-claim="${goal.key}" ${!goal.ready || goal.claimed ? "disabled" : ""}>` +
      `${goal.claimed ? "Claimed" : "Claim reward"}</button></article>`).join("")}</div>` +
    `<button type="button" class="v6-btn" data-close>Close</button>`;
}
