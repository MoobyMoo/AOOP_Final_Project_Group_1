import type { SaveV1 } from "../contracts";
import { challengeDay, dailyChallenges, dailyResetAt } from "../core/daily-challenges";
import { head } from "./plate";
import { objectiveIcon } from "../ui/objective-art";
import { iconHtml } from "../ui/itemicon";
import "./daily-challenges.css";

export type DailyFilter = "all" | "active" | "ready" | "claimed";
export function mountDailyReset(root: HTMLElement, refresh: () => void) {
  const day = challengeDay();
  const tick = () => {
    if (!root.isConnected) { clearInterval(timer); return; }
    if (challengeDay() !== day) { clearInterval(timer); refresh(); return; }
    const seconds = Math.max(0,Math.ceil((dailyResetAt()-Date.now())/1000));
    const label = root.querySelector("[data-daily-reset]");
    if (label) label.textContent = `◷ Resets in ${String(Math.floor(seconds/3600)).padStart(2,"0")}:${String(Math.floor(seconds/60)%60).padStart(2,"0")}:${String(seconds%60).padStart(2,"0")} · Taipei midnight`;
  };
  const timer = setInterval(tick,1000); tick();
}
export function dailyChallengesHtml(save: SaveV1, filter: DailyFilter = "all") {
  const goals = dailyChallenges(save), earned = goals.filter(goal => goal.claimed).length;
  const icons: Record<string, string> = { extract: 'extract', crates: 'fetch', bonks: 'ko', haul: 'reward' };
  return head('Daily challenges', challengeDay()) + '<p>Progress counts completed raids today and resets at midnight in Taipei.</p><p data-daily-reset></p>' +
    '<div class="daily-summary">' + objectiveIcon('act') + '<b>' + earned + '/' + goals.length + ' rewards claimed</b></div>' + `<button class="v6-btn" data-daily-all ${save.activeRaid || !goals.some(g => g.ready && !g.claimed) ? "disabled" : ""}>Claim all ready rewards (${goals.filter(g=>g.ready&&!g.claimed).reduce((n,g)=>n+g.reward,0)} bananas)</button><p data-daily-status role="status"></p>` +
    '<nav class="daily-filters" aria-label="Daily challenge status">' + ([['all','All'],['active','In progress'],['ready','Ready to claim'],['claimed','Claimed']] as const).map(([key,label]) => '<button class="v6-btn" data-daily-filter="' + key + '" aria-pressed="' + (filter === key) + '">' + label + '</button>').join('') + '</nav>' +
    '<div class="daily-grid">' + goals.map(goal => {
      const status = goal.claimed ? 'claimed' : goal.ready ? 'ready' : 'active';
      const label = goal.claimed ? '✓ Claimed' : goal.ready ? 'Ready to claim' : 'In progress';
      return '<article class="daily-card ' + status + '" data-daily-state="' + status + '" ' + (filter !== 'all' && filter !== status ? 'hidden' : '') + '><div class="daily-symbol">' + objectiveIcon(icons[goal.id]) + '</div><span class="daily-state">' + label + '</span>' +
        '<h3>' + goal.name + '</h3><p>' + goal.text + '</p><div class="daily-count"><b>' + goal.progress + '/' + goal.target + '</b><span>' + Math.round(goal.progress / goal.target * 100) + '%</span></div>' +
        '<progress value="' + goal.progress + '" max="' + goal.target + '" aria-label="' + goal.name + ' progress"></progress>' +
        '<div class="daily-reward">' + iconHtml('banana', 32) + '<b>' + goal.reward + '</b> bananas</div>' +
        '<button type="button" class="v6-btn" data-daily-claim="' + goal.key + '" ' + (!goal.ready || goal.claimed ? 'disabled' : '') + '>' + (goal.claimed ? 'Claimed' : 'Claim reward') + '</button></article>';
    }).join('') + '</div><p data-daily-empty ' + (filter === 'all' || goals.some(goal => (goal.claimed ? 'claimed' : goal.ready ? 'ready' : 'active') === filter) ? 'hidden' : '') + '>No challenges in this category.</p><button type="button" class="v6-btn" data-close>Close</button>';
}
