import type { SaveV1 } from "../contracts";
import { ACCESSORY_REWARDS, sanitizeAccessoryClaims } from "../core/accessories";
import { itemDef } from "../loot/items";
import { iconHtml } from "../ui/itemicon";
import { head } from "./plate";
import { countItems } from "../loot/stacks";
export function accessoryLocation(save: SaveV1, item: string) {
  const locations: [string,string[]][] = [["Locker",save.locker],["Stash",save.reserved],["Delivery",save.delivery ?? []],["Pack",save.activeRaid?.pack ?? save.pack ?? []],["Worn",Object.values(save.activeRaid?.gear ?? save.gear).filter((i): i is string=>!!i)],["Recovery satchel",save.satchel?.items ?? []]];
  return locations.flatMap(([label,items])=>{const count=countItems(items,item);return count ? [`${label} ×${count}`] : [];}).join(" · ");
}

export function accessoriesHtml(save: SaveV1) {
  const claimed = new Set(sanitizeAccessoryClaims(save.accessoryClaims));
  const next = ACCESSORY_REWARDS.find(r=>!claimed.has(r.id));
  const milestone = next ? `<section class="accessory-next">${iconHtml(next.id,48)}<h3>Next reward: ${itemDef(next.id).name}</h3><progress max="${next.extracts}" value="${Math.min(save.stats.extracts,next.extracts)}" aria-label="Next extraction reward"></progress><p>${save.stats.extracts>=next.extracts ? "✓ Ready to claim" : `${next.extracts-save.stats.extracts} more successful extractions needed`}</p></section>` : '<p>✓ Every extraction reward has been claimed.</p>';
  return `${head("Extraction rewards", `${save.stats.extracts} successful extractions`)}` +
    `<p>Earn eyewear by returning home. Claim each reward once, then equip it from the locker. These items follow the normal equipment loss rules.</p>` +
    milestone + `<p data-accessory-status role="status"></p>` + ACCESSORY_REWARDS.map((reward) =>
      `<article class="achievement-card"><div>${iconHtml(reward.id, 48)}<h3>${itemDef(reward.id).name}</h3>` +
      `<p>${Math.min(save.stats.extracts, reward.extracts)} / ${reward.extracts} successful extractions</p><small>${accessoryLocation(save,reward.id) || (claimed.has(reward.id) ? "Previously claimed; no copy is currently held. This one-time reward cannot be claimed again." : "Claim to receive this reward.")}</small></div>` +
      `<button class="v6-btn" data-accessory-claim="${reward.id}" ${claimed.has(reward.id) || save.stats.extracts < reward.extracts ? "disabled" : ""}>` +
      `${claimed.has(reward.id) ? "Claimed" : "Claim eyewear"}</button></article>`).join("") +
    `<button class="v6-btn" data-close>Close</button>`;
}
