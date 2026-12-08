import { chooseExtractionRoute } from "./extraction-routing";
const assert=(v:unknown,m:string)=>{if(!v)throw Error(m);},from={x:0,z:0};
const exits=[{id:"blocked",x:2,z:0},{id:"detour",x:4,z:0},{id:"clear",x:6,z:0}];
const result=chooseExtractionRoute(from,exits,e=>e.id==="blocked"?[]:e.id==="detour"?[{x:0,z:10},{x:4,z:10},e]:[e]);
assert(result?.exit.id==="clear"&&result.distance===6,"choose shortest walkable route rather than nearest straight line");
const detour=chooseExtractionRoute(from,[exits[1]],e=>[{x:0,z:5},{x:e.x,z:5},e]);
assert(detour&&detour.distance>detour.direct,"route distance includes real detours");
assert(!chooseExtractionRoute(from,exits,()=>[{x:0,z:0}]),"partial paths that never reach extraction are rejected");
console.log("PASS extraction routing: blocked exits, actual distance and partial path rejection");
