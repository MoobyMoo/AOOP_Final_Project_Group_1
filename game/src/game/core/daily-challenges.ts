import type { SaveV1 } from "../contracts";
import { credit } from "./wallet";

const OBJECTIVES = [
  { id: "extract", name: "Return Ticket", text: "Extract successfully twice today.", target: 2, reward: 100 },
  { id: "crates", name: "Supply Run", text: "Open 8 crates across today's raids.", target: 8, reward: 75 },
  { id: "bonks", name: "Clear the Route", text: "Bonk 12 enemies across today's raids.", target: 12, reward: 120 },
  { id: "haul", name: "Daily Revenue", text: "Retain items worth 600 bananas across today's raids.", target: 600, reward: 150 },
] as const;
export const challengeDay = (date = new Date()) => Number.isFinite(date.getTime()) ? new Date(date.getTime()+8*3600000).toISOString().slice(0,10) : "";
export const dailyResetAt = (date = new Date()) => Date.parse(`${challengeDay(date)}T00:00:00+08:00`)+86400000;
export function sanitizeDailyClaims(raw: unknown): string[] {
  return Array.isArray(raw) ? [...new Set(raw.filter((value): value is string => typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}:(extract|crates|bonks|haul)$/.test(value)))].slice(-120) : [];
}
export function dailyChallenges(save: SaveV1, now = new Date()) {
  const day = challengeDay(now);
  const dayIndex = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86400000);
  const records = (save.settlements ?? []).filter((r) => r.report && challengeDay(new Date(r.report.finishedAt)) === day);
  const stats = {
    extract: records.filter((r) => !["bonked", "quit", "reload"].includes(r.reason)).length,
    crates: records.reduce((n, r) => n + (r.report?.crates ?? 0), 0),
    bonks: records.reduce((n, r) => n + (r.report?.kills ?? 0), 0),
    haul: records.reduce((n, r) => n + r.value, 0),
  };
  const claims = new Set(sanitizeDailyClaims(save.dailyClaims));
  return [OBJECTIVES[dayIndex % 4], OBJECTIVES[(dayIndex + 1) % 4]].map((goal) => ({
    ...goal, key: `${day}:${goal.id}`, progress: Math.min(goal.target, stats[goal.id]),
    ready: stats[goal.id] >= goal.target, claimed: claims.has(`${day}:${goal.id}`),
  }));
}
export function claimDailyChallenge(save: SaveV1, key: string) {
  const goal = dailyChallenges(save).find((entry) => entry.key === key);
  if (!goal?.ready || goal.claimed || save.activeRaid) return null;
  const next = structuredClone(save);
  next.dailyClaims = [...sanitizeDailyClaims(save.dailyClaims), key].slice(-120);
  credit(next, "challenge", goal.reward, { note: key });
  return next;
}
export function claimAllDailyChallenges(save: SaveV1) {
  if (save.activeRaid) return null;
  const keys = dailyChallenges(save).filter(g => g.ready && !g.claimed).map(g => g.key);
  if (!keys.length) return null;
  let next = save;
  for (const key of keys) {
    const claimed = claimDailyChallenge(next,key);
    if (!claimed) return null;
    next = claimed;
  }
  return next;
}
