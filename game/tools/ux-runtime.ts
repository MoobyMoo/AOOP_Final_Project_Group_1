export { guide } from "../src/game/story/guidance";
export { paginate } from "../src/game/story/typewriter";
export { mountDialogue, initTypewriter } from "../src/game/story/typewriter";
export { linesHtml } from "../src/game/story/dialogue";
export { jobLogHtml } from "../src/game/story/joblog";
export { QUESTS } from "../src/game/core/quests";
export { REVEAL } from "../src/game/story/typewriter";
import type { SaveV1 } from "../src/game/contracts";
import { reservedFor } from "../src/game/core/needs";
import { itemDef } from "../src/game/loot/items";

export function sellableCount(save: SaveV1): number {
  const protectedItems = reservedFor(save, ["quest", "plan"], save.reserved);
  return save.reserved.filter((item) => {
    const kind = itemDef(item).kind;
    return kind !== "key" && kind !== "lockbox" && !protectedItems.has(item);
  }).length;
}
