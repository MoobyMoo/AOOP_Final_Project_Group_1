import type { SaveV1 } from "../contracts";
import { qs, questStatus } from "./quests";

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
