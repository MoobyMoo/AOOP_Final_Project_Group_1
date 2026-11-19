import type { SaveV1 } from "../contracts";
import { stashCapacity, stashUsed } from "../home/facilities";

export function inventoryFill(pack: readonly string[], packCapacity: number, save: SaveV1) {
  return {
    packUsed: pack.length,
    packCapacity,
    stashUsed: stashUsed(save),
    stashCapacity: stashCapacity(save),
    deliverySlots: save.delivery?.length ?? 0,
  };
}
