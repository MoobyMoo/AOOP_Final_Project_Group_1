export type IncomingDamage = { amount: number; source: string; awayX: number; awayZ: number; time: number };
const entries: IncomingDamage[] = [];
export function clearDamageLog() { entries.length = 0; }
export function noteIncomingDamage(entry: IncomingDamage) {
  if (entry.amount <= 0) return;
  entries.push(entry);
  if (entries.length > 8) entries.shift();
}
export const recentIncomingDamage = (time: number) => entries.filter((entry) => time - entry.time <= 10 && time >= entry.time);
