import { countItems } from "../loot/stacks";
import { itemType } from "../loot/instances";
import { isLargeCargo } from "../loot/large-cargo";
import { HEALS } from "../combat/weapons";
export function raidPreparationAdvice(input: { reason: string; cause?: string; carried: readonly string[]; lost: readonly string[]; calibers: readonly string[]; loaded: number }) {
  if (input.reason !== "bonked") return undefined;
  if (input.cause === "sea") return "Deep-water defeat: watch the breath meter and turn toward shore before stamina runs out. Sprint-paddling drains it faster.";
  if (input.cause === "swamp") return "Swamp defeat: use the visible paths and crossings. Check the map before entering another pool.";
  if (input.lost.some(isLargeCargo)) return "You lost a heavy engine. Plan a shorter extraction route, clear threats first and use field shelters to rest during transport.";
  if (input.calibers.length && input.loaded + input.calibers.reduce((sum, caliber) => sum + countItems(input.carried, caliber), 0) === 0)
    return "Your compatible ammunition was exhausted. Pack extra reserve magazines and disengage toward extraction before the last rounds run out.";
  if (!input.carried.some(item => (HEALS[itemType(item)]?.heal ?? 0) > 0)) return "No medical supplies remained. Pack healing before departure and use cover before treating injuries.";
  return "Review enemy approach cues and use cover to break sight. Leave a clear route back to extraction before starting another fight.";
}
