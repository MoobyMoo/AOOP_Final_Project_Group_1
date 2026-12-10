import type { SaveV1 } from "../contracts";
import { itemType } from "../loot/instances";
import { credit } from "./wallet";

type Metric = "raids" | "extracts" | "kills" | "crates" | "haul" | "types";
type Achievement = {
  id: string;
  name: string;
  description: string;
  metric: Metric;
  target: number;
  reward: number;
};
export const ACHIEVEMENTS: readonly Achievement[] = [
  { id: "first_raid", name: "First Day", description: "Finish your first raid.", metric: "raids", target: 1, reward: 25 },
  { id: "first_extract", name: "Home Safe", description: "Extract successfully once.", metric: "extracts", target: 1, reward: 50 },
  { id: "extract_five", name: "Regular Commuter", description: "Extract successfully 5 times.", metric: "extracts", target: 5, reward: 150 },
  { id: "extract_twenty", name: "Return on Investment", description: "Extract successfully 20 times.", metric: "extracts", target: 20, reward: 400 },
  { id: "bonks_ten", name: "Making an Impression", description: "Record 10 enemy bonks across your raids.", metric: "kills", target: 10, reward: 100 },
  { id: "bonks_fifty", name: "Hostile Takeover", description: "Record 50 enemy bonks across your raids.", metric: "kills", target: 50, reward: 250 },
  { id: "crates_ten", name: "Open for Business", description: "Record 10 opened crates across your raids.", metric: "crates", target: 10, reward: 75 },
  { id: "crates_fifty", name: "Supply Chain", description: "Record 50 opened crates across your raids.", metric: "crates", target: 50, reward: 200 },
  { id: "haul_500", name: "A Good Quarter", description: "Bring home a haul worth 500 bananas in one raid.", metric: "haul", target: 500, reward: 150 },
  { id: "collector_ten", name: "Diversified Portfolio", description: "Bring home 10 different item types across your raids.", metric: "types", target: 10, reward: 100 },
];
const ids = new Set(ACHIEVEMENTS.map((a) => a.id));
const count = (value: number | undefined) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0;

export function sanitizeAchievementClaims(raw: unknown): string[] {
  return Array.isArray(raw)
    ? [...new Set(raw.filter((id): id is string => typeof id === "string" && ids.has(id)))]
    : [];
}

/** Read historical progress without modifying the save or awarding anything merely by opening a menu. */
export function achievementProgress(save: SaveV1) {
  const records = save.settlements ?? [];
  const metrics: Record<Metric, number> = {
    raids: count(save.raids),
    extracts: count(save.stats.extracts),
    kills: records.reduce((n, r) => n + count(r.report?.kills), 0),
    crates: records.reduce((n, r) => n + count(r.report?.crates), 0),
    haul: records.reduce((best, r) => Math.max(best, count(r.value)), 0),
    types: new Set(records.flatMap((r) => r.kept.map(itemType))).size,
  };
  const claims = new Set(sanitizeAchievementClaims(save.achievementClaims));
  return ACHIEVEMENTS.map((a) => ({
    ...a,
    progress: Math.min(a.target, metrics[a.metric]),
    unlocked: metrics[a.metric] >= a.target,
    claimed: claims.has(a.id),
  }));
}

/** Returns a new save ready for commitSave. A failed or duplicate claim never changes its input. */
export function claimAchievement(save: SaveV1, id: string): SaveV1 | null {
  const achievement = achievementProgress(save).find((a) => a.id === id);
  if (!achievement?.unlocked || achievement.claimed || save.activeRaid) return null;
  const next = structuredClone(save);
  next.achievementClaims = [...sanitizeAchievementClaims(next.achievementClaims), id];
  credit(next, "achievement", achievement.reward, { note: id });
  return next;
}
export function claimAllAchievements(save: SaveV1): SaveV1 | null {
  if(save.activeRaid) return null;
  const ready=achievementProgress(save).filter(a=>a.unlocked&&!a.claimed);if(!ready.length)return null;
  let next=save;
  for(const a of ready){const claimed=claimAchievement(next,a.id);if(!claimed)return null;next=claimed;}
  return next;
}
