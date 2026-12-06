import type { SaveV1 } from "../contracts";
import { challengeDay, dailyChallenges } from "../core/daily-challenges";
import { head } from "./plate";
import { objectiveIcon } from "../ui/objective-art";
import { iconHtml } from "../ui/itemicon";
import "./daily-challenges.css";

export function dailyChallengesHtml(save: SaveV1) {
  const goals = dailyChallenges(save), earned = goals.filter(goal => goal.claimed).length;
  const icons: Record<string, string> = { extract: 'extract', crates: 'fetch', bonks: 'ko', haul: 'reward' };
  return head('Daily challenges', challengeDay()) + '<p>Progress counts completed raids today and resets at local midnight.</p>' +
    '<div class="daily-summary">' + objectiveIcon('act') + '<b>' + earned + '/' + goals.length + ' rewards claimed</b></div><p data-daily-status role="status"></p>' +
    '<div class="daily-grid">' + goals.map(goal => {
      const status = goal.claimed ? 'claimed' : goal.ready ? 'ready' : 'active';
      const label = goal.claimed ? '✓ Claimed' : goal.ready ? 'Ready to claim' : 'In progress';
      return '<article class="daily-card ' + status + '"><div class="daily-symbol">' + objectiveIcon(icons[goal.id]) + '</div><span class="daily-state">' + label + '</span>' +
        '<h3>' + goal.name + '</h3><p>' + goal.text + '</p><div class="daily-count"><b>' + goal.progress + '/' + goal.target + '</b><span>' + Math.round(goal.progress / goal.target * 100) + '%</span></div>' +
        '<progress value="' + goal.progress + '" max="' + goal.target + '" aria-label="' + goal.name + ' progress"></progress>' +
        '<div class="daily-reward">' + iconHtml('banana', 32) + '<b>' + goal.reward + '</b> bananas</div>' +
        '<button type="button" class="v6-btn" data-daily-claim="' + goal.key + '" ' + (!goal.ready || goal.claimed ? 'disabled' : '') + '>' + (goal.claimed ? 'Claimed' : 'Claim reward') + '</button></article>';
    }).join('') + '</div><button type="button" class="v6-btn" data-close>Close</button>';
}
