// The station plates the growing vault added (research/look/vault/PROGRESSION.md): a station's next level, the
// supply shelves, the market board, and the line at the Fence that says what "Sell everything" kept back. Markup only
// (the ui3 plate classes; vault.css for layout), data from home/facilities.ts and core/needs.ts. home/bunker.ts shows
// them and handles their buttons (data-a).
import type { SaveV1 } from "../contracts";
import { itemDef } from "../loot/tables";
import { canLevel, levelOf, pinnedPlan, stashCapacity, stashUsed, STASH_PER_SHELF, type FacilityId } from "./facilities";
import { keptBack, marketBoardHtml, matsHtml } from "./econ-ui";

const head = (title: string, sub = "") => `<header><h2>${title}</h2>${sub ? `<small>${sub}</small>` : ""}</header>`;

/** a station's next paid level: what it does and its bill (bananas and materials, have/need), paid at once, no timer.
 *  Pin it to badge its missing materials in raids */
export function levelRowHtml(sv: SaveV1, id: FacilityId) {
  const can = canLevel(sv, id), next = can.next;
  if (!next) return "";
  const key = `lv:${id}`, pinned = sv.base.pin === key, why = can.ok ? "" : `. ${can.reason}`;
  const pin = `<button class="act ghost" data-a="pin:${key}" aria-pressed="${pinned}">${pinned ? "Pinned 🔧" : "Pin"}</button>`;
  const pay = `<button class="act" data-a="facup:${id}" ${can.ok ? "" : "disabled"}>🍌 ${next.cost}</button>`;
  const what = `<small>${next.does}${why}${matsHtml(next.mats)}</small>`;
  return `<div class="row lvl3"><b>Level ${levelOf(sv, id) + 1}</b>${what}<span class="lvact">${pin}${pay}</span></div>`;
}
/** the Fence's plate: what "Sell everything" kept back for your jobs and your pinned plan, by name and count */
export function keptLineHtml(sv: SaveV1) {
  const kept = [...keptBack(sv)];
  if (!kept.length) return "";
  const counts = new Map<string, number>();
  for (const inst of kept) counts.set(itemDef(inst).name, (counts.get(itemDef(inst).name) ?? 0) + 1);
  const list = [...counts].map(([name, n]) => `${n} ${name}`).join(", ");
  return `<p class="dim kept3">Kept back for your jobs${pinnedPlan(sv) ? " and your pinned plan" : ""}: ${list}.</p>`;
}
/** E at the market board: today's movers, in the Fence's chalk */
export function marketPanelHtml() {
  const board = marketBoardHtml().replace(/<div class="mkt3">/, '<div class="mkt3 inpanel">');
  return `${head("Market board", "today's prices, in the Fence's chalk")}${board || `<p class="dim">Nothing moving today.</p>`}`;
}
/** E at the supply shelves: what they hold and their next level */
export function shelfPanelHtml(sv: SaveV1) {
  const lv = levelOf(sv, "shelf"), slots = STASH_PER_SHELF * lv;
  const now = `<div class="row"><b>Level ${lv}</b><small>${slots} stash slots on the shelves</small><em class="act num">+${slots}</em></div>`;
  const quote = `<p class="quote">"Planks, rope, optimism."</p>`;
  return `${head("Supply shelves", `${stashUsed(sv)} of ${stashCapacity(sv)} slots used`)}${quote}<div class="rows">${now}${levelRowHtml(sv, "shelf")}</div>`;
}
