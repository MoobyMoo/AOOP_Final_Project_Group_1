import { G } from "./state";
import { localPlayer } from "./players";
import { activePet, type PetSpecies } from "./pets";
export type CompanionAction="pet"|"call"|"rest";
let presence:{species:PetSpecies;x:number;z:number}|null=null;
let reaction:{kind:CompanionAction;species:PetSpecies;until:number}|null=null;
let result="",resultUntil=0,nextAt=0;
export const setCompanionPresence=(value:typeof presence)=>{presence=value;};
export const companionReaction=(species:PetSpecies)=>reaction?.species===species&&performance.now()<reaction.until?reaction:null;
export const companionInteractionResult=()=>performance.now()<resultUntil?result:"";
export function requestCompanionInteraction(kind:CompanionAction,species?:string) {
  const pet=activePet(G.save),hero=localPlayer(),now=performance.now();
  const say=(text:string)=>{result=text;resultUntil=now+4000;return text;};
  if(!["pet","call","rest"].includes(kind))return say("Unknown companion action.");
  if(!pet||species&&pet.species!==species||!presence||presence.species!==pet.species)return say("Take this companion along first.");
  if(!["raid","bunker"].includes(G.scene)||!hero.alive)return say("Your companion cannot interact right now.");
  if(kind==="pet"&&Math.hypot(presence.x-hero.pp.x,presence.z-hero.pp.z)>2.4)return say("Call your companion closer before petting it.");
  if(now<nextAt)return say("Give your companion a moment.");
  nextAt=now+800;reaction={kind,species:pet.species,until:now+(kind==="pet"?2600:4000)};
  return say(kind==="pet"?"♥ Your companion enjoys the attention.":kind==="call"?"Your companion is coming closer.":"Your companion is taking a brief rest. It will follow if you move away.");
}
