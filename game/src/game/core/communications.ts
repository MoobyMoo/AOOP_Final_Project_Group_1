import type { SaveV1 } from "../contracts";
import { payQuest } from "./settlement";
import { qs, questEvent } from "./quests";

export const RADIO_JOBS = ["sal_supplies", "radio_static", "comms_parts", "comms_restore"] as const;
export function tuneCommunications(save: SaveV1): SaveV1 | null {
  if (save.activeRaid || !qs(save).active.includes("comms_restore")) return null;
  const next = structuredClone(save);
  questEvent(next, { t: "act", act: "comms_tune" });
  return payQuest(next, "comms_restore")?.save ?? null;
}
