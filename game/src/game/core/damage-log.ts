export type IncomingDamage = { amount: number; source: string; awayX: number; awayZ: number; time: number };
const entries: IncomingDamage[] = [];
const totals = new Map<string, number>();
export function clearDamageLog() { entries.length = 0; totals.clear(); }
export function noteIncomingDamage(entry: IncomingDamage) {
  if (entry.amount <= 0) return;
  totals.set(entry.source, (totals.get(entry.source) ?? 0) + entry.amount);
  entries.push(entry);
  if (entries.length > 8) entries.shift();
}
export const recentIncomingDamage = (time: number) => entries.filter((entry) => time - entry.time <= 10 && time >= entry.time);
export const raidDamageSummary = () => [...totals].map(([source, amount]) => ({ source, amount: Math.round(amount * 10) / 10 })).sort((a,b) => b.amount - a.amount);
export const lastDamageSource = () => entries.at(-1)?.source;
