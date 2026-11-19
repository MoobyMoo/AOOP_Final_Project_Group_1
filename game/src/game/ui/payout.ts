// The end-of-raid payout slip (UI v3): direction B's appraisal receipt, kept for this one moment, in A's palette.
// A cream thermal slip with a torn edge, typed line items with rarity ticks, the haul total and a rubber stamp
// (green "Home safe", red "Bonked"). Shown by home/bunker.ts as the arrival panel (class "result").
import { itemDef } from "../loot/raidloot";
import { quantity } from "../loot/stacks";
import { iconHtml } from "./itemicon";

export type PayoutInfo = {
  raid: number; how: "bonked" | "raft" | "tunnel" | string;
  /** what bonked you, when it was not a fight */
  cause?: "sea";
  raidT: number; kills: number; crates: number; kept: string[]; lost: number; value: number; bonus: number;
  vineKey: boolean; delivery?: number;
  /** extra slip sections (main.ts): the wager result, the factory's run, Double or Nothing (home/econ-ui.ts) */
  extra?: string;
  /** the jobs this raid moved (main.ts, one line each) */
  jobs?: string;
  /** the one thing to do now (story/guidance.ts receiptLine): the ride back after a first-raid bonk, never a sale
   *  before the Fence has moved in (the audit's G9) */
  closing?: string;
};
/** the slip's headline and the line under it, by how the raid ended ("sea": drowned, actors/swim.ts) */
const ENDINGS: Record<string, [string, string]> = {
  sea: ["Swept out to sea", "The crew fished you out of the shallows and carried you home."],
  bonked: ["A temporary liquidity event.", "The crew carried you home."],
  raft: ["Rafted home", "You rafted home with the haul."],
  tunnel: ["Home by the tunnel", "Home through the Smuggler Tunnel."],
  boat: ["Rowed home", "You rowed the haul home from the cove."],
  hatch: ["Home safe", "Back through the hatch."],
};
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function payoutSlip(p: PayoutInfo) {
  const bad = p.how === "bonked";
  const homeBy = ["raft", "tunnel", "boat"].includes(p.how) ? p.how : "hatch";
  const ending = bad ? (p.cause === "sea" ? "sea" : "bonked") : homeBy;
  const [how, sub] = ENDINGS[ending];
  const mmss = `${Math.floor(p.raidT / 60)}:${String(Math.floor(p.raidT % 60)).padStart(2, "0")}`;
  // group identical items: "Coconut x2"
  const groups = new Map<string, { inst: string; n: number; value: number }>();
  for (const inst of p.kept) {
    const key = inst.split("@")[0].replace(/~[0-9]+$/, "");
    const group = groups.get(key);
    if (group) {
      group.n += quantity(inst);
      group.value += itemDef(inst).value;
    } else groups.set(key, { inst, n: quantity(inst), value: itemDef(inst).value });
  }
  const rows = [...groups.values()]
    .sort((first, second) => second.value - first.value)
    .map(({ inst, n, value }) => {
      const d = itemDef(inst);
      return (
        `<tr style="--rar:var(--rar-` +
        `${d.rarity}` +
        `)"><td><span class="r"></span>` +
        `${iconHtml(inst, 26)}` +
        `${esc(d.name)}` +
        `${n > 1 ? ` ×` + `${n}` : ""}` +
        `</td><td>` +
        `${d.kind === "key" ? "keyring" : d.kind === "lockbox" ? "sealed" : `🍌 ` + `${value}`}` +
        `</td></tr>`
      );
    })
    .join("");
  return `<div class="slip"><div class="co">Banana Bank Ltd.<small>Payout slip for raid ${p.raid}, ${mmss} on the island</small></div>
    <span class="stamp ${bad ? "" : "ok"}">${bad ? "Bonked" : "Kept"}</span><hr>
    <div class="how ${bad ? "bad" : "ok"}">${how}</div><p class="sub">${sub}</p><hr>
    <table><tr><td>Enemies bonked</td><td>${p.kills}</td></tr><tr><td>Crates opened</td><td>${p.crates}</td></tr></table><hr>
    ${p.kept.length ? `<div class="items"><table>${rows}</table></div>` : `<p class="sub">Nothing came home this time.</p>`}
    <table>${p.bonus ? `<tr><td>Raft bonus, paid now</td><td>🍌 ${p.bonus}</td></tr>` : ""}<tr class="tot"><td>Haul value</td><td>🍌 ${p.value + p.bonus}</td></tr></table>
    ${p.lost ? `<p class="lost">${p.lost} item${p.lost > 1 ? "s" : ""} stayed in your satchel where you fell. Recover it next raid.</p>` : ""}
    ${p.vineKey ? `<p class="note">The Vine Key is on your keyring. The vault opens next raid.</p>` : ""}
    ${p.delivery ? deliveryHtml(p.delivery) : ""}
    ${p.extra ?? ""}${p.jobs ?? ""}${p.closing ? `<p class="note next">${esc(p.closing)}</p>` : ""}<div class="barcode"></div></div>`;
}
/** owned items waiting in delivery: the fact, then how they arrive one click below (the audit's rewrite 10) */
function deliveryHtml(n: number) {
  const items = n === 1 ? "item is" : "items are";
  return `<p class="note">Your ${n} ${items} safe in delivery. Nothing expires.</p>` +
    `<details class="note"><summary>How they arrive</summary><p>Free stash space for automatic delivery.</p>` +
    `<p>Or build a Safe-Deposit Wall.</p></details>`;
}
