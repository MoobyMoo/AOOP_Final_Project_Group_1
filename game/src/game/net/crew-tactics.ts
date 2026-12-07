import { G } from "../core/state";
import { QUESTS } from "../core/quests";
import { localPlayer } from "../core/players";
import { countItems } from "../loot/stacks";
import { isLargeCargo } from "../loot/large-cargo";
export type CrewPing = { id: number; kind: "help" | "rally"; x: number; z: number };
export type CrewReport = { seed: number; items: { type: string; count: number }[]; cargo: boolean; ping?: CrewPing };
const types = new Set(QUESTS.filter(q => q.main || q.tutorial).flatMap(q => q.tasks.flatMap(t => t.t === "fetch" ? [t.item] : [])));
let report: CrewReport | null = null, received = 0, pingAt = 0;
export function parseCrewReport(raw: unknown, seed: number): CrewReport | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as CrewReport;
  if (r.seed !== seed || typeof r.cargo !== "boolean" || !Array.isArray(r.items) || r.items.length > 32) return null;
  if (r.items.some(i => !i || !types.has(i.type) || !Number.isSafeInteger(i.count) || i.count < 1 || i.count > 999)) return null;
  if (new Set(r.items.map(i => i.type)).size !== r.items.length) return null;
  if (r.ping && (!Number.isSafeInteger(r.ping.id) || r.ping.id < 1 || !["help", "rally"].includes(r.ping.kind) || !Number.isFinite(r.ping.x) || !Number.isFinite(r.ping.z) || Math.abs(r.ping.x) > 1000 || Math.abs(r.ping.z) > 1000)) return null;
  return r;
}
export function ownCrewReport(ping?: CrewPing): CrewReport {
  const hero = localPlayer();
  return { seed: G.seed, items: [...types].flatMap(type => { const count = countItems(hero.pack, type); return count ? [{ type, count }] : []; }), cargo: hero.pack.some(isLargeCargo), ...(ping ? { ping } : {}) };
}
export function receiveCrewReport(raw: unknown) {
  const next = parseCrewReport(raw, G.seed);
  if (!next || G.scene !== "raid") return;
  if (next.ping?.id !== report?.ping?.id) pingAt = performance.now();
  report = next; received = performance.now();
}
export function remoteCrewReport() { return report?.seed === G.seed && performance.now() - received < 3500 ? report : null; }
export function crewPingMark() {
  const ping = remoteCrewReport()?.ping;
  return ping && performance.now() - pingAt < 15000 ? [{ id: "crew-ping", kind: "crew" as const, x: ping.x, z: ping.z,
    label: ping.kind === "help" ? "Partner needs help here" : "Partner rally point", name: ping.kind === "help" ? "Help" : "Rally" }] : [];
}
export function clearCrewTactics() { report = null; received = pingAt = 0; }
