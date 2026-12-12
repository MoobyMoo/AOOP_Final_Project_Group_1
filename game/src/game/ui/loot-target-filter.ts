import { itemDef } from "../loot/items";
import { L } from "./loot-state";
import { G } from "../core/state";
import { itemType } from "../loot/instances";
import { storySupplies } from "./story-supplies";
/** Called only for revealed entries; hidden contents never participate in search. */
export function targetMatches(inst:string){
  const d=itemDef(inst);
  return (!L.targetRare || ["rare","epic","legendary"].includes(d.rarity)) && (!L.targetStory || storySupplies(G.save,[]).some(row=>row.task.item===itemType(inst))) &&
    `${d.name} ${d.kind}`.toLocaleLowerCase("en").includes(L.targetQuery.trim().toLocaleLowerCase("en"));
}
