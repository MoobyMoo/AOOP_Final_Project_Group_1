import { G } from "./state";
import { localPlayer } from "./players";
import { requestCompanionInteraction, setCompanionPresence, companionReaction } from "./pet-interactions";
import type { SaveV1 } from "../contracts";
const assert=(v:unknown,m:string)=>{if(!v)throw Error(m);};
const original=performance.now.bind(performance);let now=1000;Object.defineProperty(performance,"now",{value:()=>now,configurable:true});
try {
  G.scene="bunker";G.save={pets:{active:"fox",companions:[{species:"fox",name:"Pip",xp:80,hunger:90}],eggs:[]}} as unknown as SaveV1;
  const hero=localPlayer();hero.alive=true;hero.pp.set(0,0,0);setCompanionPresence({species:"fox",x:10,z:0});
  const before=JSON.stringify(G.save.pets);
  assert(requestCompanionInteraction("pet").includes("closer")&&!companionReaction("fox"),"petting requires the actual companion to be nearby");
  assert(requestCompanionInteraction("call").includes("coming")&&companionReaction("fox")?.kind==="call","calling works at a distance");
  now+=1000;setCompanionPresence({species:"fox",x:1,z:0});
  assert(requestCompanionInteraction("pet").includes("attention")&&companionReaction("fox")?.kind==="pet","nearby petting produces a happy reaction");
  now+=1000;requestCompanionInteraction("rest");assert(companionReaction("fox")?.kind==="rest","brief rest has its own state");
  now+=5000;assert(!companionReaction("fox"),"brief interactions expire instead of permanently disabling follow");
  assert(JSON.stringify(G.save.pets)===before,"affection never consumes supplies grants XP or changes ownership");
  assert(requestCompanionInteraction("pet","owl").includes("Take"),"a different unselected companion cannot react");
} finally {Object.defineProperty(performance,"now",{value:original,configurable:true});}
console.log("PASS pet proximity, calling, affection, timed rest and unchanged saved resources");
