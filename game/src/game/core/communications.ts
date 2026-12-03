import type { SaveV1 } from "../contracts";
import { payQuest } from "./settlement";
import { qs, questEvent } from "./quests";

export const RADIO_JOBS = ["sal_supplies", "radio_static", "comms_parts", "comms_restore"] as const;
export type RadioSettings = { carrier: number; bandwidth: number; polarity: string };
export function tuneCommunications(save: SaveV1, settings: RadioSettings): SaveV1 | null {
  if (save.activeRaid || !qs(save).active.includes("comms_restore")) return null;
  if (!qs(save).notes.includes("note_radio_service") || settings.carrier !== 7 || settings.bandwidth !== 3 || settings.polarity !== "amber") return null;
  const next = structuredClone(save);
  questEvent(next, { t: "act", act: "comms_tune" });
  return payQuest(next, "comms_restore")?.save ?? null;
}
