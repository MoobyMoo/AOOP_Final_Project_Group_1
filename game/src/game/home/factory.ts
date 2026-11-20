// The vault is a factory (Progression v0.2). Production lines are facilities on the vault grid (home/facilities.ts
// CATALOG: ripen, bottler, scrappress, coupon). Each completed raid, every built line takes its inputs from the stash
// and puts what it makes on its output tray; you collect the tray at the line. No real-time timers.
//
// THE HARD RULE: the factory multiplies what you raid and never prints from nothing. Every line consumes raided items
// (no line has an empty recipe), runs only when a raid settles, makes at most MAX_BATCHES per raid however upgraded or
// staffed, and stalls when its tray is full. npm run sim ("Factory") proves it: with zero raiding the factory makes
// nothing, a stash runs dry, and a raid's value-add is capped at a share of a median raid.
//
// Duckov mechanism, ported (SYSTEMS_PORT H01-H03; the production facilities' formulas): a station has recipes of
// inputs to outputs, crafting pays then generates the output, overflow is buffered rather than lost. Duckov has no
// authored production time; ours is "one run per completed raid" (SYSTEMS_PORT H03 port spec: no real-time factory
// timer). Upgrade tiers follow Duckov's building levels (H01): each tier costs bananas and needs a net-worth title.
// Staffing is the hook for recruits (a later wave): a multiplier on the batch rate, 1 = unstaffed.
//
// Every movement is ledgered (core/wallet.ts): a run leaves a "run" entry with the consumed and made instances; a
// collection leaves "collect" (items) and "factory" (the coupon press's cash, counted toward net worth).
import type { SaveV1 } from "../contracts";
import { quantity, countItems, takeUnits, insertStack } from "../loot/stacks";
import { own } from "../loot/instances";
import { itemDef } from "../loot/tables";
import { CALIBERS } from "../combat/calibers";
import { titleReason } from "../core/networth";
import { credit, debit, econ, note, title, type LineState } from "../core/wallet";
import { has, matsOk, takeMats, type Mats } from "./facilities";
import { availableFor } from "../core/needs";
import { LINES, MAX_BATCHES, TIER_RATE, TRAY_RAIDS, type LineDef, type LineId } from "./lines";

export { LINES, MAX_BATCHES, TIER_RATE } from "./lines";
export type { LineDef, LineId } from "./lines";
export const lineOf = (id: string) => LINES.find((l) => l.id === id);
export const isLine = (id: string): id is LineId => !!lineOf(id);

export function lineState(save: SaveV1, id: LineId): LineState {
  return (econ(save).lines[id] ??= { tier: 1, staff: 1, tray: [], cash: 0, rounds: 0, runs: [] });
}
export const lineRate = (st: Pick<LineState, "tier" | "staff">) =>
  Math.min(MAX_BATCHES, Math.floor(TIER_RATE[Math.max(1, Math.min(3, st.tier)) - 1] * Math.max(1, st.staff)));
export const trayCap = (st: LineState) => lineRate(st) * TRAY_RAIDS;
/** batches waiting on the tray (items count in batches of the recipe's output) */
export function trayBatches(def: LineDef, st: LineState) {
  const per = Object.values(def.out).reduce((a, b) => a + b, 0);
  return per
    ? Math.ceil(st.tray.reduce((sum, inst) => sum + quantity(inst), 0) / per)
    : def.cash
      ? Math.ceil(st.cash / def.cash)
      : 0;
}
/** base-value margin of one batch (out - in), and the rounds it adds */
export function batchValueAdd(def: LineDef) {
  const val = (rec: Record<string, number>) => Object.entries(rec).reduce((a, [id, n]) => a + itemDef(id).value * n, 0);
  return val(def.out) + (def.cash ?? 0) - val(def.inputs);
}
/** how many batches the stash can feed now. What an accepted job or your pinned plan still counts on is kept back
 *  (core/needs.ts, the one query for "needs"; DUCKOV_PLAYER_PAIN.md F1: production never eats reserved materials) */
export function feedable(save: SaveV1, def: LineDef) {
  const available = availableFor(save, ["quest", "plan"], save.reserved);
  const free = (id: string) => countItems(available, id);
  return Math.min(...Object.entries(def.inputs).map(([id, n]) => Math.floor(free(id) / n)));
}
export type RunReport = {
  id: LineId;
  batches: number;
  made: string[];
  cash: number;
  rounds: number;
  stalled?: "inputs" | "tray" | "off";
};
/** a raid settled: run every built line once for it (core/settlement.ts settleRaid). Mutates the save it's given. */
export function runLines(save: SaveV1, raidId: string): RunReport[] {
  const out: RunReport[] = [];
  for (const def of LINES) {
    if (!has(save, def.id)) continue;
    const st = lineState(save, def.id);
    if (st.runs.includes(raidId)) continue;
    st.runs = [...st.runs, raidId].slice(-20);
    if (st.paused) {
      out.push({ id: def.id, batches: 0, made: [], cash: 0, rounds: 0, stalled: "off" });
      continue;
    }
    const room = Math.max(0, trayCap(st) - trayBatches(def, st)),
      feed = feedable(save, def);
    const batches = Math.min(lineRate(st), feed, room);
    if (batches <= 0) {
      out.push({ id: def.id, batches: 0, made: [], cash: 0, rounds: 0, stalled: room <= 0 ? "tray" : "inputs" });
      continue;
    }
    const consumed: string[] = [],
      made: string[] = [];
    for (const [id, n] of Object.entries(def.inputs)) consumed.push(...takeUnits(save.reserved, id, n * batches));
    for (const [id, n] of Object.entries(def.out)) for (let k = 0; k < n * batches; k++) made.push(own(id));
    for (const inst of made) insertStack(st.tray, inst);
    st.cash += (def.cash ?? 0) * batches;
    st.rounds += (def.rounds?.n ?? 0) * batches;
    note(save, "run", {
      raid: raidId,
      in: consumed,
      out: made,
      note:
        `` +
        `${def.id}` +
        ` x` +
        `${batches}` +
        `${def.cash ? ` +` + `${def.cash * batches}` + ` cash` : ""}` +
        `${def.rounds ? ` +` + `${def.rounds.n * batches}` + ` ` + `${def.rounds.caliber}` : ""}`,
    });
    out.push({ id: def.id, batches, made, cash: (def.cash ?? 0) * batches, rounds: (def.rounds?.n ?? 0) * batches });
  }
  return out;
}
export type Collected = { items: string[]; cash: number; rounds: number };
/** empty a line's tray: items go to delivery (into the stash while there's room), cash to the wallet, rounds to your
 *  loose ammo. Mutates; returns what moved. Collecting works for a packed-up line too (its tray waits in storage). */
export function collectLine(save: SaveV1, id: LineId, claim: (s: SaveV1) => void): Collected {
  const def = lineOf(id)!,
    st = lineState(save, id),
    items = [...st.tray],
    cash = st.cash,
    rounds = st.rounds;
  if (!items.length && !cash && !rounds) return { items, cash, rounds };
  st.tray = [];
  st.cash = 0;
  st.rounds = 0;
  (save.delivery ??= []).push(...items);
  claim(save);
  if (items.length || rounds)
    note(save, "collect", { out: items, note: `${id}${rounds ? ` +${rounds} ${def.rounds!.caliber}` : ""}` });
  if (cash) credit(save, "factory", cash, { note: id });
  if (rounds && def.rounds) save.ammo[def.rounds.caliber] += rounds;
  return { items, cash, rounds };
}
export function canUpgrade(save: SaveV1, id: LineId): { ok: boolean; reason: string; cost: number; mats: Mats } {
  const def = lineOf(id)!,
    st = lineState(save, id);
  if (st.tier >= 3) return { ok: false, reason: "Top tier", cost: 0, mats: {} };
  const cost = def.upgrade[st.tier - 1],
    mats = def.upgradeMats[st.tier - 1],
    need = def.upgradeTitle[st.tier - 1];
  if (title(save) < need) return { ok: false, reason: titleReason(need), cost, mats };
  if (save.money < cost) return { ok: false, reason: `Needs 🍌 ${cost}`, cost, mats };
  if (!matsOk(save, mats)) return { ok: false, reason: "Needs materials", cost, mats };
  return { ok: true, reason: "", cost, mats };
}
/** pay the next tier: bananas and materials in one step, or nothing */
export function upgradeLine(save: SaveV1, id: LineId): boolean {
  const can = canUpgrade(save, id);
  if (!can.ok) return false;
  const tier = lineState(save, id).tier + 1;
  if (!debit(save, "lineUpgrade", can.cost, { note: `${id} tier ${tier}` })) return false;
  const used = takeMats(save, can.mats);
  if (used.length) note(save, "lineUpgrade", { in: used, note: `${id} tier ${tier} materials` });
  lineState(save, id).tier++;
  return true;
}
/** pause / resume a line (a paused line keeps its tray and skips runs) */
export function toggleLine(save: SaveV1, id: LineId) {
  const st = lineState(save, id);
  if (st.paused) delete st.paused;
  else st.paused = true;
}
/** every instance waiting on a tray (core/settlement.ts ownedItems: tray items are owned) */
export const trayItems = (save: SaveV1) => Object.values(save.econ?.lines ?? {}).flatMap((l) => l.tray);
/** the input and output card text: "2 Banana Bunch -> 1 Premium Bunch" */
export function recipeText(def: LineDef) {
  const list = (rec: Record<string, number>) => Object.entries(rec).map(([id, n]) => `${n} ${itemDef(id).name}`);
  return {
    in: list(def.inputs).join(" + "),
    out: [
      ...list(def.out),
      ...(def.cash ? [`🍌 ${def.cash}`] : []),
      ...(def.rounds ? [`${def.rounds.n} ${CALIBERS[def.rounds.caliber].name}`] : []),
    ].join(" + "),
  };
}
