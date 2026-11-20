// Double or Nothing on the payout slip (code-health D, split from home/econ-ui.ts): the section's choices (game, pick,
// stake), the roll and the stamped slip.
import { countItems } from "../loot/stacks";
import { G } from "../core/state";
import { save } from "../core/save";
import { sfx } from "../core/audio";
import { sting } from "../core/music";
import { iconHtml } from "../ui/itemicon";
import { itemType } from "../loot/instances";
import { econ } from "../core/wallet";
import { CATALOG } from "./facilities";
import { haulOffer, oddsLabel, rollDouble, wagerOf, type Game } from "../core/gamble";
import { fenceRig } from "./fence-roll";
import { draw, esc, host } from "./econ-host";
import { playRoll, playRoll3d } from "./econ-roll";

// ---------------------------------------------------------------- the payout slip's economy lines
/** Sal's verdict on a wager riding on this raid, what the factory made for it, and the Double or Nothing table */
export function slipExtrasHtml(raidId: string): string {
  const e = econ(G.save),
    w = e.lastWager?.raid === raidId ? e.lastWager : null,
    def = w && wagerOf(w.id);
  const wager =
    w && def
      ? `<table class="wg"><tr><td>Sal's bet: ${esc(def.short)}</td><td>${w.won ? `won 🍌 ${w.paid}` : `lost 🍌 ${w.stake}`}</td></tr></table>`
      : "";
  const runs = e.ledger.filter((r) => r.k === "run" && r.raid === raidId);
  const factory = runs.length
    ? `<table class="fac">` +
      `${runs
        .map((r) => {
          const id = r.note?.split(" ")[0] ?? "",
            f = CATALOG.find((c) => c.id === id);
          const n = countItems(r.out ?? []);
          const cash = /\+(\d+) cash/.exec(r.note ?? "")?.[1],
            rounds = /\+(\d+) ammo/.exec(r.note ?? "")?.[1];
          return (
            `<tr><td>` +
            `${esc(f?.name ?? id)}` +
            `</td><td>` +
            `${[
              n ? `` + `${n}` + ` made` : "",
              cash ? `🍌 ` + `${cash}` : "",
              rounds ? `` + `${rounds}` + ` rounds` : "",
            ]
              .filter(Boolean)
              .join(", ")}` +
            `</td></tr>`
          );
        })
        .join("")}` +
      `</table><p class="note">On the tray. Collect at the line.</p>`
    : "";
  return `${wager || factory ? `<hr>${wager}${factory}` : ""}${donHtml(raidId)}`;
}
// ---------------------------------------------------------------- Double or Nothing (on the payout slip)
type Don = { raid: string; game: Game; pick: string; frac: number; busy: boolean };
export let don: Don | null = null;
function donHtml(raidId: string): string {
  const offer = haulOffer(G.save, raidId);
  if (!offer || !offer.items.length || offer.sold <= 0) return "";
  if (!don || don.raid !== raidId) don = { raid: raidId, game: "coin", pick: "heads", frac: 0.5, busy: false };
  return `<div class="don3" data-raid="${raidId}">${donInner()}</div>`;
}
const stakeOf = (cap: number, frac: number) => Math.max(1, Math.floor(cap * frac));
function donInner(): string {
  const d = don!,
    offer = haulOffer(G.save, d.raid),
    last = econ(G.save).lastGamble;
  if (!offer) return "";
  if (offer.rolled) {
    const r = last?.raid === d.raid ? last : null;
    return `<div class="dhead"><b>Double or Nothing</b><span>with the Fence</span></div>${r ? `<p class="dres ${r.won ? "won" : "lost"}">${r.game === "coin" ? `The coin landed ${r.landed === "edge" ? "on its edge. The house wins" : r.landed}` : `The ball landed on ${r.landed}`}. ${r.won ? `You won 🍌 ${r.payout}.` : `You lost 🍌 ${r.stake}. The Fence pockets it.`}</p><p class="dsub">He bought the haul for 🍌 ${r.sold}. One roll per raid.</p>` : `<p class="dsub">Already rolled for this raid.</p>`}`;
  }
  const cap = offer.cap,
    stake = stakeOf(cap, d.frac),
    sides = d.game === "coin" ? ["heads", "tails"] : ["red", "black"];
  const kinds = new Map<string, number>();
  for (const i of offer.items) kinds.set(itemType(i), (kinds.get(itemType(i)) ?? 0) + countItems([i]));
  return (
    `<div class="dhead"><b>Double or Nothing</b><span>with the ` +
    `Fence</span></div>
        <p class="dsub">He buys this raid's ` +
    `valuables on the spot for <b>🍌 ` +
    `${offer.sold}` +
    `</b> at today's prices. Bet some or all of it. One roll per raid, ` +
    `never your items.</p>
        <div class="ditems">` +
    `${[...kinds].map(([t, n]) => `<span>${iconHtml(t, 22)}${n > 1 ? `×${n}` : ""}</span>`).join("")}` +
    `</div>
        <div class="dgrp"><span>Game</span><button ` +
    `data-econ="don:game:coin" class="` +
    `${d.game === "coin" ? "on" : ""}` +
    `" ` +
    `${d.busy ? "disabled" : ""}` +
    `>Coin flip</button><button data-econ="don:game:wheel" class="` +
    `${d.game === "wheel" ? "on" : ""}` +
    `" ` +
    `${d.busy ? "disabled" : ""}` +
    `>Red or black</button></div>
        <div ` +
    `class="dgrp"><span>Call</span>` +
    (`` +
      `${sides
        .map(
          (s) =>
            `<button data-econ="don:pick:` +
            `${s}` +
            `" class="` +
            `${d.pick === s ? "on" : ""}` +
            ` side-` +
            `${s}` +
            `" ` +
            `${d.busy ? "disabled" : ""}` +
            `>` +
            `${s[0].toUpperCase() + s.slice(1)}` +
            `</button>`,
        )
        .join("")}`) +
    `</div>
        <div class="dgrp"><span>Stake</span>` +
    `${[
      [0.25, "A quarter"],
      [0.5, "Half"],
      [1, "All of it"],
    ]
      .map(
        ([f, l]) =>
          `<button data-econ="don:stake:` +
          `${f}` +
          `" class="` +
          `${d.frac === f ? "on" : ""}` +
          `" ` +
          `${d.busy ? "disabled" : ""}` +
          `>` +
          `${l}` +
          ` · 🍌 ` +
          `${stakeOf(cap, f as number)}` +
          `</button>`,
      )
      .join("")}` +
    `</div>
        <p class="dodds"><b>` +
    `${oddsLabel(d.game)}` +
    `</b> · ` +
    (`` +
      `${
        d.game === "coin"
          ? "the Fence's coin lands on its edge 2% of the time, and then he wins"
          : "37 pockets: 18 red, 18 black, 1 green for the Fence"
      }`) +
    ` · win pays 🍌 ` +
    `${stake * 2}` +
    `</p>
        <div class="dact"><button data-econ="don:roll" ` +
    `class="droll" ` +
    `${d.busy ? "disabled" : ""}` +
    `>Sell and roll 🍌 ` +
    `${stake}` +
    `</button><button data-econ="don:skip" class="ghost" ` +
    `${d.busy ? "disabled" : ""}` +
    `>Keep the haul</button></div>`
  );
}
export const rerenderDon = () => {
  const el = document.querySelector<HTMLElement>(".don3");
  if (el && don) el.innerHTML = donInner();
};
function stampSlip() {
  const slip = document.querySelector(".slip");
  if (!slip || slip.querySelector(".stamp.dice")) return;
  const s = document.createElement("span");
  s.className = "stamp dice";
  s.textContent = "Rolled the dice";
  slip.appendChild(s);
}
export function rollNow() {
  const d = don;
  if (!d || d.busy) return;
  const offer = haulOffer(G.save, d.raid);
  if (!offer || offer.rolled) return;
  const stake = stakeOf(offer.cap, d.frac),
    u = draw();
  const res = rollDouble(G.save, d.raid, stake, d.game, d.pick, u);
  if (!res) {
    sfx("nope");
    return;
  }
  d.busy = true;
  rerenderDon();
  Object.assign(G.save, res.save);
  save(G.save);
  host?.money();
  const outcome = () => {
    if (res.result.won) {
      sting("stingWin");
      sfx("cash");
    } else sting("stingLose");
  }; // the Fence pays out / the sad trombone
  const back = () => {
    d.busy = false;
    rerenderDon();
    stampSlip();
    host?.money();
  };
  const rig = fenceRig(host?.fence() ?? null);
  if (rig && host) playRoll3d(rig, d.game, d.pick, res.result.landed, res.pocket, res.result.won, outcome, back);
  else
    playRoll(d.game, d.pick, res.result.landed, res.pocket, res.result.won, () => {
      back();
      outcome();
    });
}
