// The economy in the vault (Progression v0.2): the title chip and the market board on the vault HUD, the factory
// line panel (input/output card, tray, upgrades), Sal's wager rows, the Fence's lockbox counter with its reveal, the
// Double or Nothing section on the payout slip with its coin and wheel, and the Performance Review plate on a
// promotion. Rules live in core/wallet.ts, core/gamble.ts, home/factory.ts, loot/lockbox.ts and loot/market.ts; this
// file is DOM only. Buttons use data-econ (one delegated listener), so a section can re-render in place.
//
// Motion: the coin and the wheel play in slow motion and the lockbox shakes before it pops, unless the player asks for
// reduced motion (prefers-reduced-motion), which shows the result at once with a short fade. Nothing auto-repeats.
// Sounds (ElevenLabs, research/audio/QUEUE.md): coinFlip / coinLand, rouletteSpin (one take with the ball's slowing
// ticks and the drop), stingWin / stingLose (the sad trombone), lockboxOpen, and stingReview for the promotion.
import { countItems, quantity } from "../loot/stacks";
import "./econ.css";
import { G } from "../core/state";
import { save } from "../core/save";
import { sfx } from "../core/audio";
import { sting } from "../core/music";
import { iconHtml } from "../ui/itemicon";
import { itemDef } from "../loot/tables";
import { itemType } from "../loot/instances";
import { TIERS, TIER_KEYS, tierQuality } from "../loot/tiers";
import { TITLES, titleName } from "../core/networth";
import { econ, lifetime, markReviewed, pendingReview, title } from "../core/wallet";
import { CATALOG, has, matsRows, type Mats } from "./facilities";
import { availableFor, reservedFor } from "../core/needs";
import {
  LINES,
  canUpgrade,
  collectLine,
  feedable,
  isLine,
  lineOf,
  lineRate,
  lineState,
  recipeText,
  toggleLine,
  trayCap,
  trayBatches,
  upgradeLine,
  type LineId,
} from "./factory";
import { arrived, unlocked } from "../core/quests";
import {
  WAGERS,
  STAKES,
  cancelWager,
  haulOffer,
  oddsLabel,
  payoutFor,
  placeWager,
  rollDouble,
  wagerOf,
  winChance,
  type Game,
} from "../core/gamble";
import { LOCKBOXES, canOpen, isLockbox, lockboxOf, oddsRows, openLockbox } from "../loot/lockbox";
import { marketMovers, marketPrice } from "../loot/market";
import { claimDelivery } from "../core/settlement";
import { portrait } from "../story/portrait";
import { npcReact } from "../story/vault";
import * as THREE from "three";
import {
  fenceRig,
  coinRoll,
  wheelRoll,
  restCoin,
  coinFace,
  ballColour,
  pocketColours,
  type FenceRig,
} from "./fence-roll";

export type EconHost = {
  reopen(station: string, uid?: number): void;
  money(): void;
  refresh(): void;
  float(text: string, fac: string, color?: string): void;
  closePanel(): void;
  showPanel(html: string, cls?: string): void;
  /** the Fence's window object (null if it isn't built) and the vault camera's close shot (home/bunker.ts camShot) */
  fence(): THREE.Object3D | null;
  cam: { w: number; focus: THREE.Vector3; dist: number; pitch: number; yaw: number | null };
};
let host: EconHost | null = null;
export const initEconUi = (h: EconHost) => {
  host = h;
};
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const fmt = (n: number) => n.toLocaleString("en-US");
/** the next roll's uniform draw: crypto, unless a test forced one (?dev window.__econ.force) */
let forced: number[] = [];
const draw = () => (forced.length ? forced.shift()! : crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296);

// ---------------------------------------------------------------- vault HUD: title chip and market board
export function titleChipHtml() {
  // the chip changes with the Performance Review, not before it (the review is the reveal)
  const t = Math.min(title(G.save), G.save.econ?.reviewed ?? 0),
    next = TITLES[t + 1],
    due = title(G.save) > t;
  return `<span class="home-title" title="Net worth: lifetime bananas earned">${esc(titleName(t))}<small class="num">🍌 ${fmt(lifetime(G.save))}${due ? " · review due" : next ? ` / ${fmt(next.at)}` : ""}</small></span>`;
}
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
/** the market board on the vault HUD, once it's built (a Market Board facility: the Fence's job pays its blueprint) */
export function marketBoardHtml() {
  if (!has(G.save, "market")) return "";
  const movers = marketMovers(G.save);
  if (!movers.length) return "";
  return `<div class="mkt3"><i class="brk tl"></i><i class="brk br"></i><header><b>Black market</b><span>today's movers</span></header>${movers
    .map((m) => {
      const pct = Math.round((m.factor - 1) * 100),
        up = pct > 0;
      return `<div class="mrow ${up ? "up" : "down"}"><span class="mi">${iconHtml(m.id, 22)}</span><span class="mn">${esc(m.name)}</span><span class="mp num">🍌 ${m.price}</span><span class="md num">${up ? "▲" : "▼"} ${Math.abs(pct)}%</span></div>`;
    })
    .join("")}<footer>Prices move after every raid. Hold loot and sell high.</footer></div>`;
}

// ---------------------------------------------------------------- the factory line panel
const head = (title: string, sub = "") => `<header><h2>${title}</h2>${sub ? `<small>${sub}</small>` : ""}</header>`;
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
      ? `<span class="lchip"><span class="emo">🔸</span><b class="num">×` +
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
        ? `<div class="ltray">${[...groups].map(([t, n]) => `<span class="lchip" style="--rar:var(--rar-${itemDef(t).rarity})">${iconHtml(t, 30)}<b class="num">×${n}</b></span>`).join("")}${st.cash ? `<span class="lchip cash"><span class="emo">🍌</span><b class="num">${st.cash}</b></span>` : ""}${st.rounds ? `<span class="lchip"><span class="emo">🔸</span><b class="num">×${st.rounds}</b></span>` : ""}</div>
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
  const pay = `<button class="act" data-econ="line:up:${id}" ${up.ok ? "" : "disabled"}>🍌 ${up.cost}</button>`;
  const what = `<small>${rate} batches per raid${why}${matsHtml(up.mats)}</small>`;
  return `<div class="row"><b>Upgrade to tier ${st.tier + 1}</b>${what}${pay}</div>`;
}

// ---------------------------------------------------------------- Sal's wagers (rows under his jobs)
export function wagerRowsHtml() {
  const sv = G.save;
  if (!arrived(sv, "sal")) return "";
  const w = econ(sv).wager,
    def = w && wagerOf(w.id),
    last = econ(sv).lastWager;
  const lastLine =
    last && last.raid === sv.settlements?.at(-1)?.id
      ? `<p class="wg3-last ${last.won ? "won" : "lost"}">Last raid: ${last.won ? `you called ${esc(wagerOf(last.id)?.short ?? "it")}. Paid 🍌 ${last.paid}.` : `${esc(wagerOf(last.id)?.short ?? "the bet")} didn't happen. Sal kept 🍌 ${last.stake}.`}</p>`
      : "";
  const riding =
    w && def
      ? `<div class="wg3-on"><b>On the books: 🍌 ${w.stake} on ${esc(def.short)}</b><small>Pays 🍌 ${payoutFor(def, w.stake)} if it happens. ${w.state === "placed" ? "The stake leaves your wallet when the pod launches." : "Riding on this raid."}</small>${w.state === "placed" ? `<button class="act ghost" data-econ="wager:cancel">Call it off</button>` : ""}</div>`
      : "";
  return `<h4>Sal's book <span class="q3-dim">Lost if bonked</span></h4>${lastLine}${riding}<div class="rows wg3">${WAGERS.filter(
    (d) => !d.unlock || unlocked(sv, d.unlock),
  )
    .map(
      (d) =>
        `<div class="row"><b>${esc(d.text)}</b><small>Pays ${d.odds}×</small><span class="wg3-st">${STAKES.map((s) => `<button class="act${w?.id === d.id && w.stake === s ? " on" : ""}" data-econ="wager:${d.id}:${s}" ${sv.money < s || w?.state === "riding" ? "disabled" : ""}>🍌 ${s}</button>`).join("")}</span></div>`,
    )
    .join("")}</div>`;
}

// ---------------------------------------------------------------- the Fence: lockboxes and today's prices
/** what "Sell everything" takes: not keys or lockboxes, and not what an accepted job or your pinned plan still counts
 *  on (core/needs.ts; DUCKOV_PLAYER_PAIN.md F1: a sale never silently eats reserved materials) */
export function sellable(sv = G.save) {
  return availableFor(sv, ["quest", "plan"], sv.reserved).filter((i) => {
    const k = itemDef(i).kind;
    return k !== "key" && k !== "lockbox";
  });
}
/** the stash items held back from a sale */
export const keptBack = (sv = G.save) => reservedFor(sv, ["quest", "plan"], sv.reserved);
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
let don: Don | null = null;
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
const rerenderDon = () => {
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
function rollNow() {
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

/** E, Esc, Enter or Space closes a result overlay (a roll, a lockbox). The press is spent here: Input.consume keeps
 *  the game from reading the same E as "close the slip" on its next step, so one press does one thing. Returns the
 *  remover */
function closeKeys(close: () => void) {
  const key = (e: KeyboardEvent) => {
    if (!["e", "escape", "enter", " "].includes(e.key.toLowerCase())) return;
    e.stopPropagation();
    e.preventDefault();
    G.input.consume(e.code);
    close();
  };
  addEventListener("keydown", key, true);
  return () => removeEventListener("keydown", key, true);
}

// ---------------------------------------------------------------- the roll at the Fence's counter (3D)
/** The slip steps aside, the camera eases down to the counter, the real coin flips or the real wheel spins (home/
 *  fence-roll.ts, the outcome already decided), a caption plate carries the call, the odds and the sweating Fence, then
 *  the camera eases back to the slip and its stamp. Reduced motion: no easing, no spin; the result pose at once. */
let rolling: { rig: FenceRig; game: Game; phase: string } | null = null;
/** the coin shot: distance, pitch (degrees) and yaw off the window's front (radians) */
const COIN_SHOT = { dist: 6.0, pitch: 24, yaw: -0.3 };
function playRoll3d(
  rig: FenceRig,
  game: Game,
  pick: string,
  side: string,
  pocket: number | undefined,
  won: boolean,
  outcome: () => void,
  done: () => void,
) {
  const cam = host!.cam,
    rm = reduced(),
    slip = document.querySelector<HTMLElement>("#ui > .panel.result");
  const label =
    game === "coin"
      ? side === "edge"
        ? "On its edge!"
        : side === "heads"
          ? "Heads"
          : "Tails"
      : side[0].toUpperCase() + side.slice(1);
  slip?.classList.add("rolling");
  const el = overlay(
    "roll3d",
    `<div class="cap3"><div class="fence3 sweat">${fenceFace()}<i class="d1"></i><i class="d2"></i><i class="d3"></i></div>
    <div><p class="call">You called <b>${pick}</b> · ${oddsLabel(game)}</p><p class="out" hidden></p></div></div>`,
  );
  const out = el.querySelector<HTMLElement>(".out")!,
    fence = el.querySelector<HTMLElement>(".fence3")!;
  // the camera's horizontal direction (home/bunker.ts: pitch 55, yaw -30 at rest): the wheel stops with the pocket
  // facing it
  const yaw = G.stage.cam.yaw,
    wpos = rig.wheel.getWorldPosition(new THREE.Vector3()),
    toward = wpos.clone().add(new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)));
  restCoin(rig);
  const roll = game === "coin" ? coinRoll(rig, side) : wheelRoll(rig, wheelSlot(side, pocket), toward);
  // the coin from the front of the window, pulled back so the Fence is in it; the wheel from the vault's own angle
  cam.focus.copy(roll.focus());
  cam.dist = game === "coin" ? COIN_SHOT.dist : 2.6;
  cam.pitch = game === "coin" ? COIN_SHOT.pitch : 52;
  cam.yaw = game === "coin" ? (host!.fence()?.rotation.y ?? 0) + COIN_SHOT.yaw : null;
  const react = (up: number, act: "none" | "wince" | "cheer" = "none", t = 0) => {
    if (game === "coin") npcReact.fence = { up, act, t };
  };
  react(0);
  rolling = { rig, game, phase: "in" };
  const ease = (k: number) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
  const tween = (secs: number, f: (k: number) => void, then: () => void) => {
    const t0 = performance.now();
    const tick = () => {
      const k = Math.min(1, (performance.now() - t0) / 1000 / secs);
      f(k);
      if (k < 1) requestAnimationFrame(tick);
      else then();
    };
    requestAnimationFrame(tick);
  };
  const reveal = () => {
    out.hidden = false;
    out.className = `out ${won ? "won" : "lost"}`;
    out.innerHTML = `${label}${label.endsWith("!") ? "" : "."} ${won ? "You win!" : "The Fence wins."}`;
    fence.classList.remove("sweat");
    fence.classList.add(won ? "sulk" : "grin");
    rolling!.phase = "result";
    outcome();
    // the Fence reacts: winces when you win, hops and throws his head back when he does (reduced motion: a held look)
    if (game === "coin" && rm) react(won ? -0.3 : 0.6);
    else if (game === "coin") {
      const t0 = performance.now(),
        act = won ? "wince" : "cheer";
      const tick = () => {
        if (!npcReact.fence) return;
        react(0, act, (performance.now() - t0) / 1000);
        requestAnimationFrame(tick);
      };
      tick();
    }
    let left = false;
    const leave = () => {
      if (left) return;
      left = true;
      offKeys();
      rolling!.phase = "out";
      const finish = () => {
        restCoin(rig);
        cam.w = 0;
        cam.yaw = null;
        delete npcReact.fence;
        el.remove();
        slip?.classList.remove("rolling");
        rolling = null;
        done();
      };
      if (rm) finish();
      else
        tween(
          0.75,
          (k) => {
            cam.w = 1 - ease(k);
          },
          finish,
        );
    };
    el.addEventListener("click", leave);
    const offKeys = closeKeys(leave);
    setTimeout(leave, rm ? 1500 : 2200);
  };
  if (rm) {
    cam.w = 1;
    roll.step(roll.duration);
    sfx(game === "coin" ? "coinLand" : "pop");
    rolling.phase = "result";
    reveal();
    return;
  }
  tween(
    0.8,
    (k) => {
      cam.w = ease(k);
    },
    () => {
      rolling!.phase = "roll";
      // the spin take carries the ball's ticks and its drop at 3.0 s
      sfx(game === "coin" ? "coinFlip" : "rouletteSpin");
      const t0 = performance.now();
      let landed = false;
      const tick = () => {
        const t = Math.min(roll.duration, (performance.now() - t0) / 1000);
        roll.step(t);
        // he watches it go up
        if (game === "coin") react(THREE.MathUtils.clamp((rig.coin.position.y - rig.rest.pos.y) / 0.45, 0, 1));
        if (!landed && t >= roll.land) {
          landed = true;
          if (game === "coin") sfx("coinLand");
        }
        if (t < roll.duration) requestAnimationFrame(tick);
        else reveal();
      };
      requestAnimationFrame(tick);
    },
  );
}

// --------------------------------------------- the roll animation (over the slip; the fallback with no Fence's window)
function overlay(cls: string, html: string) {
  const el = document.createElement("div");
  el.className = `ov3 ${cls}${reduced() ? " rm" : ""}`;
  el.innerHTML = html;
  document.getElementById("ui")!.appendChild(el);
  return el;
}
const fenceFace = () => {
  const url = portrait("fence");
  return url ? `<img src="${url}" alt="The Fence">` : `<span class="emo">🦝</span>`;
};
const WHEEL_ORDER = (() => {
  const out: string[] = [];
  for (let i = 0; i < 37; i++) out.push(i === 0 ? "green" : i % 2 ? "red" : "black");
  return out;
})();
function wheelSvg() {
  const R = 120,
    n = 37,
    seg = (2 * Math.PI) / n;
  let paths = "";
  for (let i = 0; i < n; i++) {
    const a0 = i * seg - seg / 2 - Math.PI / 2,
      a1 = a0 + seg,
      x0 = R * Math.cos(a0),
      y0 = R * Math.sin(a0),
      x1 = R * Math.cos(a1),
      y1 = R * Math.sin(a1);
    paths += `<path d="M0 0L${x0.toFixed(2)} ${y0.toFixed(2)}A${R} ${R} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}Z" fill="${{ green: "#2f9a52", red: "#c8392a", black: "#24222a" }[WHEEL_ORDER[i]]}" stroke="#c29a5b" stroke-width="1"/>`;
  }
  return `<svg class="wheel" viewBox="-130 -130 260 260" aria-hidden="true"><g class="spin">${paths}<circle r="44" fill="#3a2a22" stroke="#c29a5b" stroke-width="3"/><circle r="10" fill="#e2bf82"/></g></svg><div class="ball" aria-hidden="true"></div>`;
}
/** which visual pocket shows the result: 0 is green; red results land on odd slots, black on even ones */
const wheelSlot = (side: string, pocket = 0) =>
  side === "green"
    ? 0
    : side === "red"
      ? 2 * Math.max(1, Math.min(18, pocket)) - 1
      : 2 * Math.max(1, Math.min(18, pocket - 18));
function playRoll(game: Game, pick: string, side: string, pocket: number | undefined, won: boolean, done: () => void) {
  const label =
    game === "coin"
      ? side === "edge"
        ? "On its edge!"
        : side === "heads"
          ? "Heads"
          : "Tails"
      : side[0].toUpperCase() + side.slice(1);
  const el = overlay(
    "roll3",
    `<div class="rbox"><div class="fence3 sweat">${fenceFace()}<i class="d1"></i><i class="d2"></i><i class="d3"></i></div>
    <div class="stage3">${game === "coin" ? `<div class="coin3"><div class="face h">🍌</div><div class="face t">🏦</div><div class="rim"></div></div>` : wheelSvg()}</div>
    <p class="call">You called <b>${pick}</b> · ${oddsLabel(game)}</p><p class="out" hidden></p></div>`,
  );
  const out = el.querySelector<HTMLElement>(".out")!,
    fence = el.querySelector<HTMLElement>(".fence3")!;
  const finish = () => {
    out.hidden = false;
    out.className = `out ${won ? "won" : "lost"}`;
    out.innerHTML = `${label}${label.endsWith("!") ? "" : "."} ${won ? "You win!" : "The Fence wins."}`;
    fence.classList.remove("sweat");
    fence.classList.add(won ? "sulk" : "grin");
    const close = () => {
      el.remove();
      offKeys();
      done();
    };
    el.addEventListener("click", close);
    const offKeys = closeKeys(close);
    setTimeout(close, reduced() ? 1600 : 2600);
  };
  if (reduced()) {
    // no spin, no slow motion: the result after a short beat
    if (game === "coin")
      el.querySelector<HTMLElement>(".coin3")!.style.transform =
        side === "tails" ? "rotateX(180deg)" : side === "edge" ? "rotateX(90deg)" : "none";
    else {
      const slot = wheelSlot(side, pocket);
      el.querySelector<SVGGElement>(".spin")!.style.transform = `rotate(${(-slot * 360) / 37}deg)`;
    }
    setTimeout(finish, 350);
    return;
  }
  // slow motion: fast at first, then a long ease-out over the last second and a half (the Fence sweats)
  const T = 3.4,
    t0 = performance.now();
  const coin = el.querySelector<HTMLElement>(".coin3"),
    spin = el.querySelector<SVGGElement>(".spin");
  const endCoin = 360 * 7 + (side === "tails" ? 180 : side === "edge" ? 90 : 0);
  const endWheel = 360 * 4 - wheelSlot(side, pocket) * (360 / 37);
  sfx(game === "coin" ? "coinFlip" : "rouletteSpin"); // the spin take carries the ball's slowing ticks and the drop
  const ease = (k: number) => 1 - Math.pow(1 - k, 4);
  const step = () => {
    const k = Math.min(1, (performance.now() - t0) / 1000 / T),
      e = ease(k);
    if (coin) {
      coin.style.transform = `translateY(${(-Math.sin(Math.min(1, k * 1.25) * Math.PI) * 70).toFixed(1)}px) rotateX(${(endCoin * e).toFixed(1)}deg)`;
    }
    if (spin) {
      const ang = endWheel * e;
      spin.style.transform = `rotate(${ang.toFixed(2)}deg)`;
    }
    if (k < 1) requestAnimationFrame(step);
    else {
      if (game === "coin") sfx("coinLand");
      finish();
    }
  };
  requestAnimationFrame(step);
}

// ---------------------------------------------------------------- lockbox reveal
function openBox(inst: string) {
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

// ---------------------------------------------------------------- the Performance Review
/** a promotion waiting: show the plate once (called by the vault when no panel is open) */
export function maybeReview(): boolean {
  const t = pendingReview(G.save);
  if (t < 0 || !host) return false;
  markReviewed(G.save);
  save(G.save);
  if (G.bot) return false; // the pacing bot gets promoted quietly
  const unlocks = [
    ...CATALOG.filter((f) => f.netWorth === t).map((f) => f.name),
    ...LINES.flatMap((l) =>
      l.upgradeTitle.map((need, i) => (need === t ? `${CATALOG.find((f) => f.id === l.id)!.name} tier ${i + 2}` : "")),
    ).filter(Boolean),
  ];
  host.showPanel(
    `<header><h2>Performance Review</h2><small>Banana Bank Ltd. · Human Resources</small></header>
    <div class="perf3"><p class="pre">Effective immediately, the Monkey Businessman is promoted to</p><div class="ptitle">${esc(titleName(t))}</div><span class="pstamp">Promoted</span>
    <p class="pquote">"${esc(TITLES[t].blurb)}"</p><div class="stats"><div class="stat"><b class="num">🍌 ${fmt(lifetime(G.save))}</b><span>net worth</span></div><div class="stat"><b>${t + 1} of ${TITLES.length}</b><span>on the rich list</span></div>${TITLES[t + 1] ? `<div class="stat"><b class="num">🍌 ${fmt(TITLES[t + 1].at)}</b><span>for ${esc(TITLES[t + 1].name)}</span></div>` : ""}</div>
    ${unlocks.length ? `<h4>New on the blueprint desk</h4><ul class="punl">${unlocks.map((u) => `<li>${esc(u)}</li>`).join("")}</ul>` : ""}</div>
    <div class="actions"><button data-econ="review:close">Back to work</button></div>`,
    "review",
  );
  sting("stingReview");
  sfx("cash");
  G.stage.trauma = 0.15;
  const chip = document.querySelector(".home-title");
  if (chip) chip.outerHTML = titleChipHtml();
  return true;
}

// ---------------------------------------------------------------- actions (one delegated listener)
function act(a: string) {
  const sv = G.save,
    [k, verb, arg] = a.split(":");
  if (k === "review") {
    host?.closePanel();
    sfx("ui");
    return;
  }
  if (k === "line" && isLine(arg)) {
    if (verb === "collect") {
      const got = collectLine(sv, arg, claimDelivery);
      const units = countItems(got.items);
      save(sv);
      host?.money();
      sfx(got.cash ? "cash" : "pick");
      const goods = units ? `${units} item${units > 1 ? "s" : ""}` : "";
      const cash = got.cash ? ` 🍌 ${got.cash}` : "";
      const rounds = got.rounds ? ` ${got.rounds} rounds` : "";
      host?.float(`Collected ${goods}${cash}${rounds}`.trim(), arg, "#ffd84a");
    } else if (verb === "up") {
      if (upgradeLine(sv, arg)) {
        save(sv);
        sfx("buy");
        host?.money();
        host?.float(`Tier ${lineState(sv, arg).tier}!`, arg, "#fff3c4");
      } else sfx("nope");
    } else if (verb === "pause") {
      toggleLine(sv, arg);
      save(sv);
      sfx("ui");
    }
    host?.refresh();
    host?.reopen("line", sv.base.items.find((i) => i.def === arg)?.uid);
    return;
  }
  if (k === "wager") {
    if (verb === "cancel") {
      cancelWager(sv);
      save(sv);
      sfx("ui");
    } else {
      const r = placeWager(sv, verb, Number(arg));
      if (r.ok) {
        save(sv);
        sfx("buy");
        host?.float(`Sal: "${wagerOf(verb)!.odds} to 1. You're on."`, "sal", "#fff3c4");
      } else {
        sfx("nope");
        host?.float(r.reason, "sal", "#ffb648");
      }
    }
    host?.reopen("sal");
    return;
  }
  if (k === "box") {
    openBox(a.slice(4));
    return;
  }
  if (k === "don" && don) {
    if (verb === "game") {
      don.game = arg as Game;
      don.pick = arg === "coin" ? "heads" : "red";
      sfx("ui");
    } else if (verb === "pick") {
      don.pick = arg;
      sfx("ui");
    } else if (verb === "stake") {
      don.frac = Number(arg);
      sfx("ui");
    } else if (verb === "roll") {
      rollNow();
      return;
    } else if (verb === "skip") {
      const el = document.querySelector<HTMLElement>(".don3");
      if (el)
        el.innerHTML = `<div class="dhead"><b>Double or Nothing</b><span>with the Fence</span></div><p class="dsub">"Suit yourself. The table's open after every raid."</p>`;
      sfx("ui");
      return;
    }
    rerenderDon();
    return;
  }
}
/** tests and captures (?dev): force the next draws, read the odds */
if (typeof location !== "undefined" && new URLSearchParams(location.search).has("dev"))
  (globalThis as unknown as { __econ: object }).__econ = {
    force: (...u: number[]) => {
      forced = [...u];
    },
    winChance,
    LOCKBOXES,
    WAGERS,
    /** capture aid: hold the counter shot at time t of a coin or wheel roll landing on `side` (no roll, no ledger);
     *  null clears */
    preview: (game: Game | null, side = "heads", t = 0, act: "none" | "wince" | "cheer" = "none", actT = 0) => {
      const rig = host && fenceRig(host.fence());
      if (!rig || !host) return false;
      const cam = host.cam;
      if (!game) {
        restCoin(rig);
        cam.w = 0;
        cam.yaw = null;
        delete npcReact.fence;
        document.querySelector<HTMLElement>("#ui > .panel")?.classList.remove("rolling");
        return true;
      }
      const yaw = G.stage.cam.yaw,
        wpos = rig.wheel.getWorldPosition(new THREE.Vector3());
      restCoin(rig);
      const roll =
        game === "coin"
          ? coinRoll(rig, side)
          : wheelRoll(
              rig,
              side === "red" ? 11 : side === "black" ? 12 : 0,
              wpos.clone().add(new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw))),
            );
      roll.step(Math.min(t, roll.duration));
      cam.focus.copy(roll.focus());
      cam.w = 1;
      cam.dist = game === "coin" ? COIN_SHOT.dist : 2.6;
      cam.pitch = game === "coin" ? COIN_SHOT.pitch : 52;
      cam.yaw = game === "coin" ? (host.fence()?.rotation.y ?? 0) + COIN_SHOT.yaw : null;
      if (game === "coin")
        npcReact.fence = {
          up: act === "none" ? THREE.MathUtils.clamp((rig.coin.position.y - rig.rest.pos.y) / 0.45, 0, 1) : 0,
          act,
          t: actT,
        };
      return true;
    },
    /** test aid: frame the coin shot (distance, pitch in degrees, yaw off the window's front) */
    coinShot: (o: Partial<typeof COIN_SHOT>) => Object.assign(COIN_SHOT, o),
    /** the 3D roll's state: its phase, and what the props show (the coin's face up, the colour under the ball) */
    pockets: () => {
      const r = host && fenceRig(host.fence());
      return r ? pocketColours(r) : null;
    },
    roll: () => {
      const r = rolling ?? (host ? { rig: fenceRig(host.fence()), game: null, phase: "idle" } : null);
      return r?.rig
        ? { phase: r.phase, game: r.game, face: coinFace(r.rig), colour: ballColour(r.rig), camW: host!.cam.w }
        : null;
    },
  };

/** Clicks on any [data-econ] button in the vault go to act(). Called once by main.ts at boot, in its fixed order (it
 *  used to run when this module loaded) */
export function initEconClicks() {
  addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement | null)?.closest<HTMLElement>("[data-econ]");
    if (!b || (b as HTMLButtonElement).disabled || G.scene !== "bunker") return;
    ev.stopPropagation();
    act(b.dataset.econ!);
  });
}
