// Per-participant settlement key helpers and v1 -> v2 migration (COOP_FEASIBILITY.md §6E).
// Leaf module: imports only types so core/save.ts and core/settlement.ts share it without adding cycles.
import type { RaidCheckpoint, Settlement, SettlementKey } from "../contracts";
import type { QuestPayout } from "./quests";

const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.length > 0;

export function isSettlementKey(v: unknown): v is SettlementKey {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return false;
  const raw = v as Record<string, unknown>;
  return nonEmpty(raw.sessionId) && nonEmpty(raw.profileId) && nonEmpty(raw.participationId);
}

export function settlementKeyOf(id: string, profileId = "local", partial?: Partial<SettlementKey>): SettlementKey {
  return {
    sessionId: nonEmpty(partial?.sessionId) ? partial.sessionId : id,
    profileId: nonEmpty(partial?.profileId) ? partial.profileId : profileId,
    participationId: nonEmpty(partial?.participationId) ? partial.participationId : id,
  };
}

export const activeParticipation = (active: { id: string; participation?: SettlementKey }): SettlementKey =>
  isSettlementKey(active.participation) ? { ...active.participation } : settlementKeyOf(active.id);

export function sameParticipation(
  a: SettlementKey | undefined,
  b: SettlementKey | undefined,
  aId?: string,
  bId?: string,
): boolean {
  if (isSettlementKey(a) && isSettlementKey(b)) {
    return a.sessionId === b.sessionId && a.profileId === b.profileId && a.participationId === b.participationId;
  }
  return nonEmpty(aId) && aId === bId;
}

export function migrateActiveRaid(raw: unknown, profileId: string): RaidCheckpoint {
  const next = structuredClone(raw) as RaidCheckpoint;
  if (!isSettlementKey(next.participation) && nonEmpty(next.id)) {
    next.participation = settlementKeyOf(next.id, profileId);
  }
  return next;
}

export function migrateSettlements(raw: unknown[], profileId: string): Settlement[] {
  return raw.map((entry) => {
    const next = structuredClone(entry) as Settlement;
    if (!isSettlementKey(next.participation) && nonEmpty(next.id)) {
      next.participation = settlementKeyOf(next.id, profileId);
    }
    return next;
  });
}

export function migrateQuestLedgerKeys(ledger: QuestPayout[], profileId: string): void {
  for (const record of ledger) {
    if (nonEmpty(record.raid) && !isSettlementKey(record.participation)) {
      record.participation = settlementKeyOf(record.raid, profileId);
    }
  }
}
