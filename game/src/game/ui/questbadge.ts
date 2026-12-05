// The quest "!" on an item cell with what you own against what your jobs want (Moo, 2026-11-28: "we didnt implement
// the quest item required icon like the duckov mod"; "quest items and how many we need ... appear next to the item
// too"). The mod (QuestItemRequirementsDisplay, MODS_FINDINGS 3.1) prints owned/required on the hover card and flags
// every unfinished quest's items, so quests you never took spoil themselves; ours reads core/needs.ts, which counts
// accepted jobs only, and puts the count on the cell. Items are handed in whole when a job is turned in (no partial
// hand-ins exist), so "have" is what you own now: the stash and delivery, plus the pack you pass in a raid.
// The "!" is the vault's orange (story/marks.ts, the map's job circle): one colour for "a job wants this".
import { G } from "../core/state";
import { needsOf } from "../core/needs";
import { homeItems, questOf } from "../core/quests";
import { countItems } from "../loot/stacks";
import { itemType } from "../loot/instances";
import { GIVER } from "../story/guidance-data";

type JobNeed = { have: number; need: number; jobs: string[]; main: boolean };
/** a job as the badge and the card name it: "Dial: Flare Parts" */
export function jobLabel(id: string, title: string) {
  const giver = questOf(id)?.giver;
  return `${giver ? GIVER[giver].replace(/^the /, "The ") + ": " : ""}${title}`;
}

/** what accepted jobs want of this item, or null when none does. jobs: "Dial: Flare Parts" per job */
function jobNeed(inst: string, pack: readonly string[]): JobNeed | null {
  const n = needsOf(G.save, inst, pack);
  const quests = n.needs.filter((q) => q.source === "quest");
  if (!quests.length) return null;
  const need = quests.reduce((sum, q) => sum + q.need, 0);
  const jobs = quests.map((q) => jobLabel(q.id, q.label));
  // a job handed in on the island (the Keeper's) takes only what you carry, as its cue counts (story/guidance.ts)
  const carried = quests.every((q) => questOf(q.id)?.turnIn === "raid");
  const total = countItems(homeItems(G.save), itemType(inst)) + n.owned.pack;
  return { have: Math.min(carried ? n.owned.pack : total, need), need, jobs,
    main: quests.some(quest => questOf(quest.id)?.main || questOf(quest.id)?.tutorial) };
}

/** the badge: "!" and have/need, a done state once you own enough */
export function questBadgeHtml(inst: string, pack: readonly string[]): string {
  const j = jobNeed(inst, pack);
  if (!j) return "";
  const met = j.have >= j.need;
  const what = `${j.main ? "Main Story · " : ""}${j.jobs.join(", ")}, ${j.have}/${j.need}`;
  return (
    `<span class="qn${j.main ? " main" : ""}${met ? " met" : ""}" title="Needed for ${what}" aria-label="Needed for ${what}">` +
    `<b aria-hidden="true">${j.main ? "◆" : "!"}</b><span class="num">${j.have}/${j.need}</span></span>`
  );
}
