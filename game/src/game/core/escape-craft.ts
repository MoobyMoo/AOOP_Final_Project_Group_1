import type { SaveV1 } from "../contracts";
import { qs, questEvent, questStatus } from "./quests";
import { payQuest } from "./settlement";

export const ESCAPE_PARTS = [
  { id: "engine", quest: "escape_engine", name: "Marine Engine", source: "the foreman's loading yard" },
  { id: "fuel", quest: "escape_fuel", name: "Sealed Fuel Tank", source: "the ferry's engine stores" },
  { id: "navigation", quest: "escape_navigation", name: "Navigation Unit", source: "the watchtower" },
] as const;
export function escapeCraft(save: SaveV1) {
  const s = qs(save);
  return {
    available: s.done.includes("comms_restore"), surveyed: s.done.includes("escape_survey"),
    repaired: s.done.includes("escape_ready"),
    parts: ESCAPE_PARTS.map(part => ({ ...part, status: questStatus(save, part.quest), installed: s.done.includes(part.quest) })),
  };
}
/** Install one assembly through the same atomic item/quest ledger as NPC hand-ins. */
export function installEscapePart(save: SaveV1, id: string): SaveV1 | null {
  const part = ESCAPE_PARTS.find(part => part.id === id);
  if (!part || save.activeRaid || !escapeCraft(save).surveyed) return null;
  return payQuest(save, part.quest)?.save ?? null;
}
export function escapeReadiness(save: SaveV1) {
  const craft = escapeCraft(save);
  return [{ id: "hull", name: "Hull surveyed", ready: craft.surveyed },
    ...craft.parts.map(part => ({ id: part.id, name: `${part.name} installed`, ready: part.installed }))];
}
export function finishEscapeRepair(save: SaveV1): SaveV1 | null {
  if (save.activeRaid || !qs(save).active.includes("escape_ready") || !escapeReadiness(save).every(row => row.ready)) return null;
  const next = structuredClone(save);
  questEvent(next, { t: "act", act: "escape_seaworthy" });
  return payQuest(next, "escape_ready")?.save ?? null;
}
