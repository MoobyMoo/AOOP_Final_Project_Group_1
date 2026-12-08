import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { exits } from "../world/props-live";
import { exitStatus } from "../world/props";
import { bodyPath } from "../world/grid-body";
import { navState, syncPassCache } from "../world/grid-core";
import { UNDER_X } from "../world/layout";
import { chooseExtractionRoute } from "../core/extraction-routing";
import type { MapImage } from "./mapbake";
export const extractionRoute = {active:false,revision:0,points:[] as {x:number;z:number}[],under:false,text:"",target:""};
let at=0,source="",raid="";
export function planExtractionRoute(target="") {
  const hero=localPlayer();syncPassCache();
  extractionRoute.active=true;extractionRoute.target=target;
  extractionRoute.under=hero.pp.x>UNDER_X;
  const available=exits.filter(e=>exitStatus(e).open&&(e.x>UNDER_X)===extractionRoute.under&&(!target||e.id===target));
  const result=chooseExtractionRoute(hero.pp,available,e=>bodyPath(hero.pp.x,hero.pp.z,e.x,e.z,12000,.35));
  extractionRoute.points=result?[{x:hero.pp.x,z:hero.pp.z},...result.points]:[];
  extractionRoute.text=result?`↗ ${result.exit.id.replaceAll("-"," ")} · Route ${Math.ceil(result.distance)} m · Straight line ${Math.ceil(result.direct)} m`:
    available.length?"No walkable route found. Clear a door or obstacle, or choose another extraction.":"No usable extraction on this floor. Check requirements or travel through a level link.";
  const selected=target?exits.find(e=>e.id===target):null;
  if(selected&&!result)extractionRoute.text=(selected.x>UNDER_X)!==extractionRoute.under?"Selected extraction is on another floor. Use a level link first.":
    !exitStatus(selected).open?`Selected extraction unavailable: ${exitStatus(selected).reason}. Choose another exit.`:extractionRoute.text;
  extractionRoute.revision++;source="";at=performance.now()+1000;raid=G.save.activeRaid?.id??"";
  return result?.exit??null;
}
export function refreshExtractionRoute() {
  if(!extractionRoute.active)return;
  if((G.save.activeRaid?.id??"")!==raid||G.scene!=="raid"){clearExtractionRoute();return;}
  if(performance.now()<at)return;at=performance.now()+1000;
  syncPassCache();const p=localPlayer().pp;
  const key=`${Math.round(p.x/3)}:${Math.round(p.z/3)}:${navState.navVer}:${exits.filter(e=>exitStatus(e).open).map(e=>e.id).join()}`;
  if(key!==source){planExtractionRoute(extractionRoute.target);source=key;}
}
export function clearExtractionRoute(){extractionRoute.active=false;extractionRoute.points=[];extractionRoute.text="";extractionRoute.revision++;}
export function extractionRouteSvg(m:MapImage,level:"surface"|"under") {
  if(!extractionRoute.active||extractionRoute.under!==(level==="under"))return "";
  const points=extractionRoute.points.map(p=>`${((p.x-m.minX)*m.ppu).toFixed(1)},${((p.z-m.minZ)*m.ppu).toFixed(1)}`).join(" ");
  return `<polyline class="extraction-route-line" points="${points}" fill="none" stroke="#d4ec95" stroke-width="3" stroke-dasharray="7 5" vector-effect="non-scaling-stroke"/>`;
}
