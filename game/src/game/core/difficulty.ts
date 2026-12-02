export const DIFFICULTIES = {
  easy: { id: "easy", name: "Easy", incoming: 0.7, outgoing: 1.2, bonus: 0, text: "Take 30% less combat damage and deal 20% more damage." },
  normal: { id: "normal", name: "Normal", incoming: 1, outgoing: 1, bonus: 0, text: "Standard combat balance and extraction rewards." },
  hard: { id: "hard", name: "Hard", incoming: 1.35, outgoing: 0.85, bonus: 0.15, text: "Take 35% more combat damage, deal 15% less damage, and earn a 15% haul bonus on extraction." },
} as const;
export type Difficulty = keyof typeof DIFFICULTIES;
export const isDifficulty = (value: unknown): value is Difficulty => typeof value === "string" && Object.hasOwn(DIFFICULTIES, value);
export let raidDifficulty: typeof DIFFICULTIES[Difficulty] = DIFFICULTIES.normal;
export function beginDifficulty(value: unknown, solo: boolean) {
  raidDifficulty = DIFFICULTIES[solo && isDifficulty(value) ? value : "normal"];
}
