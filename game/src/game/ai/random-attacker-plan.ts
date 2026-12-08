import type { Difficulty } from "../core/difficulty";
export const ATTACKER_RULES = {
  easy: { first: [55, 80], interval: [100, 135], count: [1, 2], alive: 4 },
  normal: { first: [40, 65], interval: [70, 100], count: [2, 3], alive: 6 },
  hard: { first: [30, 50], interval: [50, 75], count: [3, 4], alive: 8 },
} as const;
export const MAX_ROAMING_ATTACKERS = 24;
export function explorationPressure(elapsed: number) {
  return elapsed >= 600 ? { level: 3, label: "High", interval: .7, extra: 1, next: null } :
    elapsed >= 300 ? { level: 2, label: "Rising", interval: .85, extra: 0, next: 600 } :
    { level: 1, label: "Low", interval: 1, extra: 0, next: 300 };
}
export function attackerDelay(difficulty: Difficulty, rng: () => number, first = false, elapsed = 0) {
  const [min, max] = ATTACKER_RULES[difficulty][first ? "first" : "interval"];
  const pressure = first ? 1 : explorationPressure(elapsed).interval;
  return (min + rng() * (max - min)) * pressure;
}
export const attackerRecoveryRemaining = (now: number, lastCombat: number) => Math.max(0, 18 - (now - lastCombat));
export function attackerWaveSize(difficulty: Difficulty, rng: () => number, alive: number, total: number, elapsed = 0) {
  const rules = ATTACKER_RULES[difficulty], [min, max] = rules.count;
  return Math.max(0, Math.min(min + Math.floor(rng() * (max - min + 1)) + explorationPressure(elapsed).extra, rules.alive - alive, MAX_ROAMING_ATTACKERS - total));
}
export function attackerPointSeparated(point: { x: number; z: number }, players: readonly { x: number; z: number }[], chosen: readonly { x: number; z: number }[]) {
  return players.every(player => Math.hypot(point.x - player.x, point.z - player.z) >= 20) &&
    chosen.every(other => Math.hypot(point.x - other.x, point.z - other.z) >= 3);
}
