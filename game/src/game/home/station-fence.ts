// The Fence's counter (code-health D, split from home/bunker.ts): what you can sell at today's prices, what a job or
// a pinned plan keeps back, lockboxes and spare gear from the locker.
import { attachmentDef } from "../loot/attachments";
import { countItems, extractUnits, unitKeys } from "../loot/stacks";
import { G } from "../core/state";
import { sfx } from "../core/audio";
import { save } from "../core/save";
import { floatText, burst } from "../../fx";
import { iconHtml } from "../ui/itemicon";
import { itemDef } from "../loot/items";
import { equipDef } from "../loot/equipment";
import { sellEquip } from "../loot/equipment-actions";
import { keptLineHtml } from "./vaultpanels";
import { arrived } from "../core/quests";
import { afterSale } from "../story/vault";
import { dialogueHtml } from "../story/dialogue";
import { credit } from "../core/wallet";
import { marketPrice } from "../loot/market";
import { lockboxRowsHtml, fenceCell, sellable } from "./econ-fence";
import { tutorialAct } from "../story/tutorial";
import { vault } from "./vault-port";
import { stations } from "./bunker-state";
import { atFac } from "./vault-room";
import { closePanel, money } from "./vault-panel";

/** the Fence's counter: what you can sell at today's prices, what a job or your pinned plan kept back (the pain
 *  research: no silent sale of needed materials, DUCKOV_PLAYER_PAIN.md F1), lockboxes and spare gear */
export function sellHtml(sv: typeof G.save) {
  const items = sellable(sv),
    v = items.reduce((a, i) => a + marketPrice(sv, i), 0);
  const total = `<div class="total"><span>Stash value at today's prices</span><b>🍌 ${v}</b></div>`;
  const sell = `<div class="actions"><button data-a="sellAll">Sell spare loot for 🍌 ${v}</button></div>`;
  const none = `<p class="dim">Nothing to sell. Go get some loot.</p>`;
  const grid = items.length ? `<div class="grid">${items.map(fenceCell).join("")}</div>${total}${sell}` : none;
  const extras = keptLineHtml(sv) + lockboxRowsHtml() + gearSaleHtml();
  return `${fenceHead(`${countItems(items)} items in your stash`)}${grid}${extras}`;
}
/** the Fence's window: his dialogue head (portrait, name, a line keyed to your progress) over the sell counter */
const fenceHead = (sub: string) =>
  dialogueHtml("fence", G.save, { lines: undefined }).replace(
    /<header>[\s\S]*?<\/header>/,
    `<header><h2>The Fence</h2><small>${sub}</small></header>`,
  );
function gearSaleHtml() {
  const rows = G.save.locker
    .map((inst, i) => ({ inst, i, d: equipDef(inst), a: attachmentDef(inst) }))
    .filter((r) => (r.d && !r.d.bound) || r.a);
  if (!rows.length) return "";
  return `<h4 style="margin:16px 0 8px">Spare gear from your locker</h4><div class="rows">${rows
    .map(({ inst, i }) => {
      const d = itemDef(inst);
      return `<div class="row"><b>${iconHtml(inst, 26)} ${d.name}</b><small>${detailsLine(inst)}</small><button class="act" data-a="sellGear:${i}">🍌 ${d.value}</button></div>`;
    })
    .join("")}</div>`;
}
const detailsLine = (inst: string) => {
  const c = /#(\d+)/.exec(inst);
  return c ? `Condition ${c[1]}%: worth less when worn` : "Like new";
};
/** the Fence's counter: sell all spare loot, or one piece of spare gear */
export function fenceAct(a: string): boolean {
  const sv = G.save;
  if (a === "sellAll") {
    if (!arrived(sv, "fence")) {
      sfx("nope");
      return true;
    } // nobody to sell to until the Fence moves in (first extraction)
    const items = sellable(sv);
    const v = items.reduce((x, i) => x + marketPrice(sv, i), 0);
    extractUnits(sv.reserved, new Set(unitKeys(items)));
    let shown = 0;
    const start = sv.money;
    credit(sv, "sale", v, { in: items });
    save(sv);
    if (items.length) tutorialAct("sell");
    afterSale(v); // Barney's "Cash Is King"; the Fence and the tick (story/vault.ts)
    const tick = () => {
      shown = Math.min(v, shown + Math.max(1, Math.ceil(v / 30)));
      const el = document.querySelector(".home-money b");
      if (el) el.textContent = String(start + shown);
      sfx("cash");
      if (shown < v) setTimeout(tick, 33);
      else money();
    };
    tick();
    closePanel();
    burst(atFac("fence", 1.4), 20, "#ffd84a", 1);
    floatText(`+🍌 ${v}`, atFac("fence"), "#ffd84a", 30);
    return true;
  }
  if (a.startsWith("sellGear:")) {
    const got = sellEquip(+a.slice(9));
    if (got > 0) {
      sfx("cash");
      money();
      floatText(`+🍌 ${got}`, atFac("fence"), "#ffd84a", 26);
    } else sfx("nope");
    const st = stations.find((q) => q.id === "sell");
    if (st) vault.open(st);
    return true;
  }
  return false;
}
