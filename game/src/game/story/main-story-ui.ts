import type { SaveV1 } from "../contracts";
import { mainStory, STORY_CHAPTERS } from "../core/main-story";
import { destOf } from "../core/deployment";
import { homeItems, qs, questOf, questStatus, rewardText, taskProgress, trackedQuest } from "../core/quests";
import { countItems } from "../loot/stacks";
import { esc } from "./dialogue";
import "./main-story.css";
import { communicationClues } from "./comms-clues";
import { escapeCraft } from "../core/escape-craft";
import { questGuide } from "./guidance";
import { objectiveIcon } from "../ui/objective-art";
import { iconHtml } from "../ui/itemicon";
import { supplySourcesHtml } from "./supply-sources";
import { expeditionRouteHtml } from "./expedition-route";
export function mainStorySummaryHtml(save: SaveV1) {
  const story = mainStory(save);
  return `<small>Main Story · Chapter ${story.chapter + 1}/4</small><b>${esc(story.title)}</b>`;
}

export function mainStoryCardHtml(save: SaveV1) {
  const story = mainStory(save);
  const q = story.quest;
  const st = q ? questStatus(save, q.id) : "locked";
  const active = !!q && qs(save).active.includes(q.id);
  const progress = q && active ? q.tasks.map((_, i) => taskProgress(save, q, i, homeItems(save))) : [];
  const percent = progress.length ? Math.round(progress.reduce((sum, p) => sum + p.have / Math.max(1, p.need), 0) / progress.length * 100) : story.storyComplete ? 100 : 0;
  const objectives = q && active ? `<div class="story-objectives">${q.tasks.map((task, i) => `<div class="story-objective ${progress[i].ok ? "complete" : ""}">` +
    `${task.t === "fetch" ? iconHtml(task.item, 32) : objectiveIcon(task.t)}<span>${esc(task.text)}<small>${progress[i].ok ? "✓ Complete" : `${progress[i].have}/${progress[i].need}`}</small></span></div>`).join("")}</div>` : "";
  const action = story.storyComplete ? "Island escape completed. Explore freely, finish side jobs or replay the final evacuation."
    : qs(save).tutorial === "new" ? "Meet Uncle Barney and complete his survival lessons."
    : q && st !== "done" ? (st === "ready" ? "Speak to your quest giver to deliver." : q.brief)
    : story.launchRepaired ? "The launch is seaworthy. Review the final mission briefing at Escape launch."
    : "Communications restored. Survey Smuggler's Anchorage. An escape craft will need an engine, fuel and navigation.";
  const materials = q && qs(save).active.includes(q.id) ? q.tasks.flatMap((task, i) => {
    if (task.t !== "fetch") return [];
    const progress = taskProgress(save, q, i, homeItems(save));
    const remaining = Math.max(0, progress.need - progress.have);
    return [`<li>${esc(task.noun)} · <b class="num">${progress.have}/${progress.need}</b>` +
      ` · ${remaining ? `${remaining} missing` : "Collected"}</li>`];
  }) : [];
  return `<small>Main Story · Chapter ${story.chapter + 1}/4</small><b>${esc(story.title)}</b>` +
    `<div class="story-card-state">${objectiveIcon(st === "ready" ? "reward" : "visit")}<span>${story.storyComplete ? "Completed" : st === "ready" ? "Ready to deliver" : "Current objective"}</span><b>${percent}%</b></div>` +
    `<progress class="story-card-progress" value="${percent}" max="100" aria-label="Main story objective progress"></progress>` +
    `<p>${esc(action)}</p>${objectives}${q && active ? supplySourcesHtml(save, q) : ""}` +
    (q && active ? `<details class="story-card-rewards"><summary>${objectiveIcon("reward")}Rewards and unlocks</summary>${q.rewards.map(r => `<p>${r.t === "item" ? iconHtml(r.item, 24) : objectiveIcon("reward")}${esc(rewardText(r))}</p>`).join("")}</details>` : "") +
    `${materials.length ? `<details><summary>Supply counts</summary><ul class="story-materials">${materials.join("")}</ul></details>` : ""}` +
    `<button class="v6-btn" type="button" data-story-jobs>View objectives</button>` +
    `<small class="story-tracking-mode">Tracking: ${qs(save).tracking==="manual"?"your selected job":"automatic Main Story"}</small>` +
    (q && qs(save).active.includes(q.id) && (qs(save).tracking==="manual"||trackedQuest(save)?.id !== q.id) ? `<button class="v6-btn" type="button" data-story-auto>Resume automatic Main Story</button>` : "") +
    (story.storyComplete ? `<button class="v6-btn" type="button" data-story-souvenir>🏆 Escape journal</button><button class="v6-btn" type="button" data-story-explore>Continue exploring</button>` : "");
}

export function storyChaptersHtml(save: SaveV1) {
  const story = mainStory(save);
  const icons = ["build", "note", "fetch", "extract"];
  return `<details class="story-chapters" open><summary>Island escape · Chapter ${story.chapter + 1}/4</summary><ol class="story-route">` +
    STORY_CHAPTERS.map((chapter, i) => {
      const done = story.storyComplete || i < story.chapter, current = !done && i === story.chapter;
      return `<li class="${done ? "done" : current ? "current" : "locked"}" ${current ? 'aria-current="step"' : ""}><span class="story-route-node">${done ? "✓" : objectiveIcon(icons[i])}</span>` +
        `<div><b>${i + 1}. ${esc(chapter.title)}</b><small>${done ? "Completed" : current ? "Current chapter" : "Locked · finish the previous chapter"}</small><p>${esc(chapter.goal)}</p></div></li>`;
    }).join("") + `</ol></details>`;
}

export function storyDepartureHtml(save: SaveV1, destination: string) {
  if (mainStory(save).storyComplete) return `<p class="story-departure"><b>${destination === "final-evacuation" ? "Final evacuation replay" : "Postgame exploration"}</b> · Your completed story and repaired launch are retained.</p>`;
  const q = mainStory(save).quest;
  if (!q || questStatus(save, q.id) === "done") {
    if (mainStory(save).launchRepaired) return `<p class="story-departure"><b>Main Story</b> · Launch repaired. Review the final mission briefing and prepare your combat supplies.</p>`;
    return mainStory(save).communicationsRestored ? `<p class="story-departure"><b>Main Story</b> · Communications restored. ${destination === "anchorage" ? "Survey the anchorage for an escape craft." : "The anchorage route is now available on the departure board."}</p>` : "";
  }
  const relevant = destOf(destination)?.map === "ground-zero";
  const text = q.tutorial || q.id === "escape_survey" || q.id === "escape_ready" ? q.brief
    : questStatus(save, q.id) === "ready" ? "Your objective is ready. Deliver it at the vault."
    : relevant ? `${q.title}: ${q.brief} Extract with the supplies, then deliver at the vault.`
      : "Your current main story supplies are on Exile Beach and the Old Plantation routes.";
  const clues = relevant ? communicationClues(save) : [];
  return `<p class="story-departure"><b>Main Story</b> · ${esc(text)}</p>` +
    (clues.length ? `<ul>${clues.map(clue => `<li>${esc(clue.label)}</li>`).join("")}</ul>` : "");
}

/** Settlement.kept is authoritative, including pouch recoveries after a failed raid. */
export function storySettlementHtml(save: SaveV1, kept: readonly string[], lost: readonly string[] = []) {
  const story = mainStory(save);
  const lines: string[] = [];
  const craft = escapeCraft(save);
  if (craft.available) lines.push(`Escape launch: ${craft.parts.filter(part => part.installed).length}/3 assemblies permanently installed.`);
  for (const id of qs(save).active) {
    const q = questOf(id);
    if (!q?.main) continue;
    q.tasks.forEach((task, i) => {
      if (task.t !== "fetch") return;
      const recovered = countItems(kept, task.item);
      const leftBehind = countItems(lost, task.item);
      if (recovered) {
        const progress = taskProgress(save, q, i, homeItems(save));
        lines.push(`${task.noun}: recovered ${recovered} · ready at home ${progress.have}/${progress.need}`);
      }
      if (leftBehind) lines.push(`${task.noun}: ${leftBehind} not recovered. Check your map for lost gear on the next expedition.`);
    });
    if (questStatus(save, id) === "ready") {
      const unlocks = q.rewards.filter((r) => r.t === "unlock").map(rewardText);
      lines.push(`${q.title}: deliver at the vault${unlocks.length ? ` to unlock ${unlocks.join(", ")}` : ""}.`);
    }
  }
  const next = story.storyComplete ? "Island escape completed. Continue exploring or replay the final evacuation."
    : qs(save).tutorial === "new" ? "Meet Uncle Barney to begin your survival lessons."
    : story.quest && qs(save).active.includes(story.quest.id)
      ? questGuide(save, story.quest, { scene: "home", pack: [], sellable: 0 }).action
      : story.quest?.brief ?? story.goal;
  return expeditionRouteHtml(save, kept, lost) + `<details class="story-settlement-detail"><summary>Main story supply details</summary><p class="q3-sum"><b>Main Story · Chapter ${story.chapter + 1}/4: ${esc(story.title)}</b></p>` +
    lines.map((line) => `<p class="q3-sum">${esc(line)}</p>`).join("") +
    `</details><p class="q3-sum story-next"><b>Next main story step</b><br>${esc(next)}</p>`;
}
