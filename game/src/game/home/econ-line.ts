// A factory line's panel (code-health D, split from home/econ-ui.ts): its input and output card, the tray, its tiers
// and upgrades.
import { head } from "./plate";
import { countItems, quantity } from "../loot/stacks";
import { G } from "../core/state";
import { iconHtml } from "../ui/itemicon";
import { itemDef } from "../loot/items";
import { itemType } from "../loot/instances";
import { CATALOG, matsRows, type Mats } from "./facilities";
import {
  canUpgrade,
  feedable,
  lineOf,
  lineRate,
  lineState,
  recipeText,
  trayCap,
  trayBatches,
  type LineId,
} from "./factory";
import { esc } from "./econ-host";
import { payLabel } from "../ui/paylabel";

/** a material bill against the stash, one chip per material: icon, name, have/need (short ones marked). Data only; the
 *  look is econ.css .mats3 (research/look/vault/PROGRESSION.md: show have/need clearly) */
export function matsHtml(mats: Mats, sv = G.save) {
  const rows = matsRows(sv, mats);
  if (!rows.length) return "";
  const chip = (r: { id: string; have: number; need: number }) => {
    const cls = r.have < r.need ? "m3 short" : "m3",
      name = esc(itemDef(r.id).name);
    const count = `<b class="num">${r.have}/${r.need}</b>`;
    return `<span class="${cls}" data-item="${r.id}">${iconHtml(r.id, 18)}${name} ${count}</span>`;
  };
  return `<span class="mats3">${rows.map(chip).join("")}</span>`;
}
// ---------------------------------------------------------------- the factory line panel
const chips = (rec: Record<string, number>, stash?: boolean) =>
  Object.entries(rec)
    .map(
      ([id, n]) =>
        `<span class="lchip" style="--rar:var(--rar-` +
        `${itemDef(id).rarity}` +
        `)">` +
        `${iconHtml(id, 34)}` +
        `<b class="num">×` +
        `${n}` +
        `</b><small>` +
        `${esc(itemDef(id).name)}` +
        `${stash ? ` · ` + `${countItems(G.save.reserved, id)}` + ` in stash` : ""}` +
        `</small></span>`,
    )
    .join("");
export function linePanelHtml(id: LineId) {
  const sv = G.save,
    def = lineOf(id)!,
    fac = CATALOG.find((f) => f.id === id)!,
    st = lineState(sv, id),
    rate = lineRate(st),
    up = canUpgrade(sv, id),
    r = recipeText(def);
  const feed = feedable(sv, def),
    batches = trayBatches(def, st),
    cap = trayCap(st);
  const outChips =
    chips(def.out) +
    (def.cash
      ? `<span class="lchip cash"><span class="emo">🍌</span><b ` +
        `class="num">` +
        `${def.cash}` +
        `</b><small>bananas</small></span>`
      : "") +
    (def.rounds
      ? `<span class="lchip">${iconHtml("ammo_rifle", 30)}<b class="num">×` +
        `${def.rounds.n}` +
        `</b><small>rifle rounds</small></span>`
      : "");
  const tray = st.tray.length || st.cash || st.rounds;
  const groups = new Map<string, number>();
  for (const inst of st.tray) {
    groups.set(itemType(inst), (groups.get(itemType(inst)) ?? 0) + quantity(inst));
  }
  return `${head(fac.name, `Tier ${st.tier} · ${rate} batch${rate > 1 ? "es" : ""} per raid${st.paused ? " · paused" : ""}`)}
    <div class="line3" aria-label="${esc(`${r.in} makes ${r.out}`)}"><div class="lside"><em>In, per batch</em>${chips(def.inputs, true)}</div><div class="larrow">➜</div><div class="lside"><em>Out, per batch</em>${outChips}</div></div>
    <ul class="dim lnote lfacts"><li>Runs up to ${rate} batch${rate > 1 ? "es" : ""} after each raid, home safe or bonked.</li>
      <li>Feeds on raided stash supplies. Job supplies stay untouched.</li><li>Your stash can feed ${feed} batch${feed === 1 ? "" : "es"} now.</li></ul>
    <h4>Output tray <span class="q3-dim num">${batches} of ${cap} batches</span></h4>
    ${
      tray
        ? `<div class="ltray">${[...groups].map(([t, n]) => `<span class="lchip" style="--rar:var(--rar-${itemDef(t).rarity})">${iconHtml(t, 30)}<b class="num">×${n}</b></span>`).join("")}${st.cash ? `<span class="lchip cash"><span class="emo">🍌</span><b class="num">${st.cash}</b></span>` : ""}${st.rounds ? `<span class="lchip">${iconHtml("ammo_rifle", 30)}<b class="num">×${st.rounds}</b></span>` : ""}</div>
      <div class="actions"><button data-econ="line:collect:${id}">Collect the tray</button></div>`
        : `<p class="dim lnote">Empty. Finish a raid with ${esc(r.in)} in your stash.</p>`
    }
    ${batches >= cap ? `<p class="warn3 lnote">The tray is full: the line stalls until you collect.</p>` : ""}
    <div class="rows" style="margin-top:12px">
      ${tierRowHtml(id, st, up)}
      <div class="row"><b>Staff</b><small>Nobody on the line yet. Recruits will speed it up later.</small><em class="act num">×${st.staff}</em></div>
      <div class="row"><b>${st.paused ? "Paused" : "Running"}</b><small>${st.paused ? "It keeps its tray and skips raids until you start it again" : "Pause it to keep its inputs in your stash"}</small><button class="act ghost" data-econ="line:pause:${id}">${st.paused ? "Start" : "Pause"}</button></div>
    </div>`;
}
/** a line's next tier: its rate, why it's waiting, and its bill (bananas and materials, have/need); paid at once */
function tierRowHtml(id: LineId, st: ReturnType<typeof lineState>, up: ReturnType<typeof canUpgrade>) {
  const done = `<div class="row"><b>Top tier</b><small>Runs 3 batches per raid</small><em class="act">Done</em></div>`;
  if (st.tier >= 3) return done;
  const rate = lineRate({ tier: st.tier + 1, staff: st.staff }),
    why = up.ok ? "" : `. ${esc(up.reason)}`;
  const pay = `<button class="act" data-econ="line:up:${id}" ${up.ok ? "" : "disabled"}>${payLabel("Upgrade", up.cost)}</button>`;
  const what = `<small>${rate} batches per raid${why}${matsHtml(up.mats)}</small>`;
  return `<div class="row"><b>Upgrade to tier ${st.tier + 1}</b>${what}${pay}</div>`;
}
