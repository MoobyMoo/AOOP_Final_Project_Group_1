import type { SaveV1 } from "../contracts";
import { qs, questOf, questStatus } from "../core/quests";
import { iconHtml } from "../ui/itemicon";
import { GIVER } from "../story/guidance-data";
import { esc } from "../story/dialogue";
export function readyStoryDeliveries(save: SaveV1) {
  if(save.activeRaid)return [];
  return qs(save).active.flatMap(id=>{
    const q=questOf(id);return q?.main&&q.turnIn==="home"&&questStatus(save,id)==="ready"?[q]:[];
  });
}
export function storyDeliveryChipHtml(save: SaveV1) {
  const count=readyStoryDeliveries(save).length;
  return `<button type="button" class="home-delivery-chip" data-ready-deliveries ${count?"":"hidden"} title="Preview ready main story deliveries" aria-label="${count} main story deliveries ready"><span aria-hidden="true">🤝</span><b>${count}</b></button>`;
}
export function readyDeliveriesHtml(save: SaveV1) {
  return '<header><h2>Ready main story deliveries</h2></header><p>Choose an objective to preview supplies, remaining stock and unlocks before confirming.</p>'+
    readyStoryDeliveries(save).map(q=>{
      const task=q.tasks.find(t=>t.t==="fetch");
      return `<button class="v6-btn story-delivery-row" data-a="q:turnin:${q.id}">${task?.t==="fetch"?iconHtml(task.item,40):"🤝"}<span><b>${esc(q.title)}</b><small>Deliver to ${GIVER[q.giver]} · Preview first</small></span></button>`;
    }).join("")+'<button class="v6-btn" data-close>Close</button>';
}
