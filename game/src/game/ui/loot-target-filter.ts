import { itemDef } from "../loot/items";
import { L } from "./loot-state";
/** Called only for revealed entries; hidden contents never participate in search. */
export function targetMatches(inst:string){const d=itemDef(inst);return `${d.name} ${d.kind}`.toLocaleLowerCase("en").includes(L.targetQuery.trim().toLocaleLowerCase("en"));}
