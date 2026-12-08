import type { SaveV1 } from "../contracts";
import { destOf } from "../core/deployment";
import { departureProfile } from "../core/departure-profile";
import { qs, questOf, taskProgress } from "../core/quests";
import { CONTAINER_SOCKETS } from "../world/map/grove";
import { CONTAINERS } from "../loot/containers";
import { questArea } from "../story/quest-areas";
import { iconHtml } from "../ui/itemicon";
import { esc } from "../story/dialogue";
import "./destination-comparison.css";
export function destinationComparison(save: SaveV1, id: string) {
  const d=destOf(id)!;const profile=departureProfile(save,id);
  const near=(p:{x:number;z:number})=>Math.hypot(p.x-d.preview.x,p.z-d.preview.z)<=d.preview.r*1.5;
  const nearby=qs(save).active.flatMap(key=>{const q=questOf(key);return q&&(q.main||q.tutorial)&&q.tasks.some((t,i)=>{
    if(taskProgress(save,q,i).ok)return false;
    if(t.t==="extract"&&t.dest===id)return true;
    const area=questArea(t.at);return area&&near(area);
  })?[q.title]:[];});
  const pools=CONTAINER_SOCKETS.filter(near).map(s=>CONTAINERS[s.type].pool), weights=new Map<string,number>();
  for(const pool of pools)for(const [item,weight] of Object.entries(pool))weights.set(item,(weights.get(item)??0)+weight);
  const examples=[...weights].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([item])=>item);
  return {danger:id==="final-evacuation"?"Final battle":id==="plantation"?"Guarded":id==="cove"?"Coastal risk":"Roaming attackers",
    medical:profile.medical,magazines:profile.magazines,nearby,examples};
}
export function destinationComparisonHtml(save: SaveV1,id:string) {
  const c=destinationComparison(save,id);
  return `<span class="dest-compare"><span>⚔ ${c.danger} <small>♡ ${c.medical} medical · ▤ ${c.magazines} magazines recommended</small></span>`+
    `<span class="dest-resource-examples" title="Examples from nearby container pools; not guaranteed drops">📦 ${c.examples.map(item=>iconHtml(item,26)).join("")||"Mission supplies"}</span>`+
    `<small>◆ ${c.nearby.length?esc(c.nearby[0])+(c.nearby.length>1?` · +${c.nearby.length-1} nearby objectives`:""):"Explore onward to reach other story objectives"}</small>`+
    `<small>↗ ${id==="final-evacuation"?"Complete dock defense, then board":"Check open exits after landing · boat needs an oar; tunnel costs 1 rope"}</small></span>`;
}
