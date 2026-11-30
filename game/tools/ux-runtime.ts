export { guide } from "../src/game/story/guidance";
export { paginate } from "../src/game/story/typewriter";
export { mountDialogue, initTypewriter } from "../src/game/story/typewriter";
export { linesHtml } from "../src/game/story/dialogue";
export { jobLogHtml } from "../src/game/story/joblog";
export { QUESTS } from "../src/game/core/quests";
export { REVEAL } from "../src/game/story/typewriter";
import type { SaveV1 } from "../src/game/contracts";
import { availableFor } from "../src/game/core/needs";
import { itemDef } from "../src/game/loot/items";

export function sellableCount(save: SaveV1): number {
  return availableFor(save, ["quest", "plan"], save.reserved).filter((item) => {
    const kind = itemDef(item).kind;
    return kind !== "ammo" && kind !== "key" && kind !== "lockbox";
  }).length;
}
