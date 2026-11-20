// The Fence's economy rows (code-health D, split from home/econ-ui.ts): what he will buy (sellable: what a job or a
// pinned plan keeps back stays), his cells with today's price, and the lockbox counter with its odds and its reveal.
import { quantity } from "../loot/stacks";
import { G } from "../core/state";
import { save } from "../core/save";
import { sfx } from "../core/audio";
import { sting } from "../core/music";
import { iconHtml } from "../ui/itemicon";
import { itemDef } from "../loot/items";
import { itemType } from "../loot/instances";
import { TIERS, TIER_KEYS, tierQuality } from "../loot/tiers";
import { availableFor } from "../core/needs";
import { canOpen, isLockbox, lockboxOf, oddsRows, openLockbox } from "../loot/lockbox";
import { marketPrice } from "../loot/market";
import { draw, esc, host, reduced } from "./econ-host";
import { closeKeys, overlay } from "./econ-roll";

// ---------------------------------------------------------------- the Fence: lockboxes and today's prices
/** what "Sell everything" takes: not keys or lockboxes, and not what an accepted job or your pinned plan still counts
 *  on (core/needs.ts; DUCKOV_PLAYER_PAIN.md F1: a sale never silently eats reserved materials) */
export function sellable(sv = G.save) {
  return availableFor(sv, ["quest", "plan"], sv.reserved).filter((i) => {
    const k = itemDef(i).kind;
    return k !== "key" && k !== "lockbox";
  });
}
export function fenceCell(inst: string) {
  const d = itemDef(inst),
    p = marketPrice(G.save, inst),
    moved = p !== d.value;
  return (
    `<div class="cell` +
    `${moved ? (p > d.value ? " mup" : " mdown") : ""}` +
    `" style="--rar:var(--rar-` +
    `${d.rarity}` +
    `)" title="` +
    `${esc(d.name)}` +
    `${quantity(inst) > 1 ? ` ×` + `${quantity(inst)}` : ""}` +
    `${moved ? ` (base ` + `${d.value}` + `)` : ""}` +
    `">` +
    `${iconHtml(inst, 54)}` +
    `<span class="v">` +
    `${quantity(inst) > 1 ? `×` + `${quantity(inst)}` + ` · ` : ""}` +
    `${p}` +
    `</span></div>`
  );
}
function oddsTableHtml(type: string) {
  const box = lockboxOf(type);
  if (!box) return "";
  return `<span class="odds3">${oddsRows(box)
    .map((r) => `<span style="--c:${r.color}"><i></i>${r.name} <b class="num">${r.pct}%</b></span>`)
    .join("")}</span>`;
}
export function lockboxRowsHtml() {
  const sv = G.save,
    boxes = [...sv.reserved, ...(sv.delivery ?? [])].filter(isLockbox);
  if (!boxes.length) return "";
  return `<h4 style="margin:16px 20px 8px">Sealed lockboxes <span class="q3-dim">the Fence opens them for a fee · odds printed on the box</span></h4><div class="rows">${boxes
    .map((inst) => {
      const box = lockboxOf(itemType(inst))!,
        can = canOpen(sv, inst);
      return `<div class="row lb3"><b>${iconHtml(inst, 26)} ${esc(box.name)}</b><small>${oddsTableHtml(box.id)}</small><button class="act" data-econ="box:${inst}" ${can.ok ? "" : "disabled"} title="${esc(can.reason)}">Open · 🍌 ${box.fee}</button></div>`;
    })
    .join("")}</div>`;
}
// ---------------------------------------------------------------- lockbox reveal
export function openBox(inst: string) {
  const res = openLockbox(G.save, inst, draw(), draw());
  if (!res) {
    sfx("nope");
    return;
  }
  Object.assign(G.save, res.save);
  save(G.save);
  host?.money();
  const prize = itemDef(res.prize),
    q = tierQuality(prize.rarity),
    tier = TIERS[TIER_KEYS[q]];
  const el = overlay(
    "box3",
    `<div class="rbox"><div class="lbx shake">${iconHtml(inst, 96)}</div><div class="prize" hidden style="--c:${tier.color}">${iconHtml(res.prize, 96)}<b>${esc(prize.name)}</b><span>${tier.name} · worth 🍌 ${prize.value}</span></div>
    <p class="call">${esc(lockboxOf(itemType(inst))!.name)} · fee 🍌 ${res.fee}</p>${oddsTableHtml(itemType(inst))}</div>`,
  );
  sfx("crateTick");
  const reveal = () => {
    el.querySelector<HTMLElement>(".lbx")!.hidden = true;
    el.querySelector<HTMLElement>(".prize")!.hidden = false;
    sfx("lockboxOpen");
    if (q >= 4) {
      sfx("rare");
      sting("stingRare");
    }
    const close = () => {
      el.remove();
      offKeys();
      host?.reopen("sell");
    };
    el.addEventListener("click", close);
    const offKeys = closeKeys(close);
  };
  setTimeout(reveal, reduced() ? 250 : 1300);
}
