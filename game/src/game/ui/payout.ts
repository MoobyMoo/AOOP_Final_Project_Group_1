// The end-of-raid payout slip in UI v6 (BUILD_PLAN phase 2): one navy panel on the dimmed vault, the way home as the
// big title, three numbers (time, bonks, crates), the haul as rows (rarity tick, icon, short name, count, value) and
// its total, then only the lines that matter this time (raft bonus, what you lost, deliveries, Sal's bet, the factory,
// Double or Nothing, jobs moved, the one thing to do now). Shown by home/bunker.ts as the arrival panel (class "result
// v6"); home/econ-ui.ts finds .slip for Double or Nothing's stamp.
import { itemDef } from "../loot/items";
import { countItems, quantity } from "../loot/stacks";
import { itemType } from "../loot/instances";
import { QUESTS } from "../core/quests";
import { shortName } from "../loot/shortnames";
import { iconHtml } from "./itemicon";
import { padButton } from "./glyphs";
import "./payout6.css";
import { raidDamageHtml } from "./raid-damage";

export type PayoutInfo = {
  raid: number;
  how: "bonked" | "raft" | "tunnel" | string;
  /** what bonked you, when it was not a fight */
  cause?: "sea" | "swamp";
  preparationTip?: string;
  damage?: { source: string; amount: number }[];
  defeatCause?: string;
  raidT: number;
  kills: number;
  crates: number;
  kept: string[];
  lost: number;
  /** what a bonk-out left where you fell (DESIGN "Getting bonked out"), and the place's name */
  lostItems?: string[];
  lostAt?: string;
  /** Barney's one line the first time you are bonked out (Duckov's death debrief, TUTORIAL_FINDINGS Heart7) */
  debrief?: string;
  value: number;
  bonus: number;
  delivery?: number;
  /** extra slip sections (main.ts): the wager result, the factory's run, Double or Nothing (home/econ-ui.ts) */
  extra?: string;
  /** the jobs this raid moved (main.ts, one line each) */
  jobs?: string;
  /** the one thing to do now (story/guidance.ts receiptLine): the ride back after a first-raid bonk, never a sale
   *  before the Fence has moved in (the audit's G9) */
  closing?: string;
};
/** the slip's title by how the raid ended ("sea": drowned, actors/swim.ts) */
const ENDINGS: Record<string, string> = {
  evacuation: "Left the island",
  sea: "Swept out to sea",
  swamp: "Sank in the mangrove",
  bonked: "A temporary liquidity event",
  raft: "Rafted home",
  tunnel: "Home by the tunnel",
  boat: "Rowed home",
  hatch: "Home safe",
  tube: "Expressed home",
};
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const TIME =
  `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="8" fill="none" stroke="currentColor" ` +
  `stroke-width="2.4"/><path d="M12 9v4l3 2M9 2.5h6" fill="none" stroke="currentColor" stroke-width="2.4" ` +
  `stroke-linecap="round"/></svg>`;
const BONK =
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2l2.4 5.6 6-.9-3.8 4.8 ` +
  `3.8 4.8-6-.9L12 21l-2.4-5.6-6 .9 3.8-4.8L3.6 6.7l6 .9z"/></svg>`;
const CRATE =
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 7l9-4 9 4v10l-9 4-9-4zm2 ` +
  `1.6v7.1l6 2.7v-7.1zm14 0l-6 2.7v7.1l6-2.7zM12 5.2L6.4 7.6 12 10l5.6-2.4z"/></svg>`;

export function payoutSlip(p: PayoutInfo) {
  const bad = p.how === "bonked";
  const homeBy = ["raft", "tunnel", "boat", "tube", "evacuation"].includes(p.how) ? p.how : "hatch";
  const title = ENDINGS[bad ? (p.cause ?? "bonked") : homeBy];
  const mmss = `${Math.floor(p.raidT / 60)}:${String(Math.floor(p.raidT % 60)).padStart(2, "0")}`;
  const stats =
    `<div class="nums"><span>${TIME}<b class="num">${mmss}</b></span><span>${BONK}<b class="num">${p.kills}</b>` +
    `<small>bonked</small></span><span>${CRATE}<b class="num">${p.crates}</b><small>crates</small></span></div>`;
  const storyTypes = new Set(QUESTS.filter(q => q.main || q.tutorial).flatMap(q => q.tasks.flatMap(t => t.t === "fetch" ? [t.item] : [])));
  const story = p.kept.filter(inst => storyTypes.has(itemType(inst)));
  const ordinary = p.kept.filter(inst => !storyTypes.has(itemType(inst)));
  const section = (label: string, items: string[], open = false) => items.length ? `<details class="haul-group" ${open ? "open" : ""}><summary class="v6-strip">${label}<small class="num">${countItems(items)}</small></summary><div class="rows">${rowsHtml(items)}</div></details>` : "";
  const haul = p.kept.length
    ? section("◆ Main story supplies", story, true) + section("Other recovered items", ordinary)
    : `<div class="v6-strip">Haul</div><p class="none">Nothing came home</p>`;
  const total = `<div class="total"><span>Value</span><b class="num">🍌 ${p.value + p.bonus}</b></div>`;
  // a bonk-out: what you lost, and where it lies (the map marks it next raid)
  const lost = p.lostItems?.length
    ? `<details class="haul-group"><summary class="v6-strip lost">Left where you fell${p.lostAt ? ` · ${esc(p.lostAt)}` : ""}` +
      `<small class="num">${countItems(p.lostItems)}</small></summary><div class="rows lost">${rowsHtml(p.lostItems)}</div>` +
      `<p class="lostnote">It waits there for your next raid, marked on the map. Bonked again first, it's gone.</p></details>`
    : "";
  const debrief = p.debrief ? `<p class="debrief"><b>Barney</b> ${esc(p.debrief)}</p>` : "";
  const notes = [
    p.bonus ? `Raft bonus 🍌 ${p.bonus}, paid now` : "",
    p.lost && !p.lostItems?.length ? `${p.lost} item${p.lost > 1 ? "s" : ""} in your satchel where you fell` : "",
    p.delivery ? `${p.delivery} item${p.delivery > 1 ? "s" : ""} in delivery: free stash space` : "",
  ]
    .filter(Boolean)
    .map((t) => `<p class="${t.includes("satchel") ? "bad" : ""}">${esc(t)}</p>`)
    .join("");
  const next = p.closing ? `<p class="next">${esc(p.closing)}</p>` : "";
  return (
    `<div class="scrim"></div><div class="ui-ref"><div class="v6-panel slip slip6 ${bad ? "bad" : "ok"}">` +
    `<h2 class="how">${esc(title)}</h2>${stats}${haul}${total}${lost}${debrief}${bad ? raidDamageHtml(p.damage,p.defeatCause) : ""}` +
    `${notes ? `<div class="notes">${notes}</div>` : ""}` +
    `${p.extra ? `<div class="extra">${p.extra}</div>` : ""}${p.jobs ? `<div class="jobs">${p.jobs}</div>` : ""}${p.preparationTip ? `<p class="next"><b>Next expedition preparation</b><br>${esc(p.preparationTip)}</p>` : ""}${next}` +
    `<div class="btnrow">${p.jobs ? `<button class="v6-btn" data-result-jobs>View objectives</button>` : ""}` +
    `<button class="v6-btn pri" data-close>${padButton(0)}Continue</button></div></div></div>`
  );
}
/** identical items grouped ("Coconut ×2"), the most valuable first */
function rowsHtml(kept: string[]) {
  const groups = new Map<string, { inst: string; n: number; value: number }>();
  for (const inst of kept) {
    const key = inst.split("@")[0].replace(/~[0-9]+$/, "");
    const group = groups.get(key);
    if (group) {
      group.n += quantity(inst);
      group.value += itemDef(inst).value;
    } else groups.set(key, { inst, n: quantity(inst), value: itemDef(inst).value });
  }
  return [...groups.values()]
    .sort((a, b) => b.value - a.value)
    .map(({ inst, n, value }) => {
      const d = itemDef(inst);
      const worth = d.kind === "key" ? "Keyring" : d.kind === "lockbox" ? "Sealed" : `🍌 ${value}`;
      return (
        `<div class="row" style="--rar:var(--rar-${d.rarity})"><i class="r"></i>${iconHtml(inst, 32)}` +
        `<span class="nm">${esc(shortName(inst))}${n > 1 ? ` <small class="num">×${n}</small>` : ""}</span>` +
        `<span class="v num">${worth}</span></div>`
      );
    })
    .join("");
}
