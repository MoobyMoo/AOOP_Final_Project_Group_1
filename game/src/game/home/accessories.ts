import type { SaveV1 } from "../contracts";
import { ACCESSORY_REWARDS, sanitizeAccessoryClaims } from "../core/accessories";
import { itemDef } from "../loot/items";
import { iconHtml } from "../ui/itemicon";
import { head } from "./plate";

export function accessoriesHtml(save: SaveV1) {
  const claimed = new Set(sanitizeAccessoryClaims(save.accessoryClaims));
  return `${head("Extraction rewards", `${save.stats.extracts} successful extractions`)}` +
    `<p>Earn eyewear by returning home. Claim each reward once, then equip it from the locker. These items follow the normal equipment loss rules.</p>` +
    `<p data-accessory-status role="status"></p>` + ACCESSORY_REWARDS.map((reward) =>
      `<article class="achievement-card"><div>${iconHtml(reward.id, 48)}<h3>${itemDef(reward.id).name}</h3>` +
      `<p>${Math.min(save.stats.extracts, reward.extracts)} / ${reward.extracts} successful extractions</p></div>` +
      `<button class="v6-btn" data-accessory-claim="${reward.id}" ${claimed.has(reward.id) || save.stats.extracts < reward.extracts ? "disabled" : ""}>` +
      `${claimed.has(reward.id) ? "Claimed" : "Claim eyewear"}</button></article>`).join("") +
    `<button class="v6-btn" data-close>Close</button>`;
}
