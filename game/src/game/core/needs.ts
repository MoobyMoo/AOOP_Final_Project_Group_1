// One source of truth for "needs" (DUCKOV_PLAYER_PAIN.md #1 and F1; G1_5_BRIEF row 57): which accepted job, pinned
// station plan or running factory line needs an item, how many, and how many you own (stash, delivery and pack). The
// Fence's "Sell everything" keeps back what jobs and the plan count on, the factory never feeds on it, and the loot
// screen's badges (the quest "!" and the plan wrench, MODS_FINDINGS 1-2) read the same answer.
//
// No spoilers: only accepted jobs count, never ones on offer or still locked. Quest needs and the planned station are
// separate sources, so the UI can show them apart. Everything reads one save: needs are per player.
import type { SaveV1 } from "../contracts";
import { itemType } from "../loot/instances";
import { countItems, takeUnits } from "../loot/stacks";
import { qs, questOf } from "./quests";
import { econ } from "./wallet";
import { has, pinnedPlan } from "../home/facilities";
import { defOf } from "../home/facilities-place";
import { LINES } from "../home/lines";

export type NeedSource = "quest" | "plan" | "line";
export type Need = {
  source: NeedSource;
  /** the quest id, the plan key ("bench", "lv:bench") or the line id */
  id: string;
  /** a player-facing name: the job's title, the plan's name, the line's name */
  label: string;
  item: string;
  need: number;
};
export type Owned = { stash: number; pack: number; total: number };

/** the accepted, unpaid jobs' fetch tasks: their full counts (you keep them until you hand them in) */
function questNeeds(save: SaveV1): Need[] {
  const out: Need[] = [];
  for (const id of qs(save).active) {
    const q = questOf(id);
    if (!q) continue;
    for (const t of q.tasks) {
      if (t.t === "fetch") out.push({ source: "quest", id, label: q.title, item: t.item, need: t.n });
    }
  }
  return out;
}
/** the pinned station plan's whole bill (never pinned for you) */
function planNeeds(save: SaveV1): Need[] {
  const p = pinnedPlan(save);
  if (!p) return [];
  const need = (item: string, n: number): Need => ({ source: "plan", id: p.key, label: p.name, item, need: n });
  return Object.entries(p.mats).map(([item, n]) => need(item, n));
}
/** each built, running line's next batch (it feeds after your next raid) */
function lineNeeds(save: SaveV1): Need[] {
  const out: Need[] = [];
  for (const def of LINES) {
    if (!has(save, def.id) || econ(save).lines[def.id]?.paused) continue;
    const label = defOf(def.id)?.name ?? def.id;
    for (const [item, need] of Object.entries(def.inputs)) out.push({ source: "line", id: def.id, label, item, need });
  }
  return out;
}
/** every need on this save, in source order: jobs, the plan, the lines */
export function allNeeds(save: SaveV1): Need[] {
  return [...questNeeds(save), ...planNeeds(save), ...lineNeeds(save)];
}
/** how many of an item type you own: the stash and delivery at home, plus a pack if you pass one (in a raid) */
export function owned(save: SaveV1, item: string, pack: readonly string[] = []): Owned {
  const stash = countItems(save.reserved, item) + countItems(save.delivery ?? [], item);
  const inPack = countItems(pack, item);
  return { stash, pack: inPack, total: stash + inPack };
}
/** one item's needs and what you own of it: what a tooltip or a badge shows */
export function needsOf(save: SaveV1, item: string, pack: readonly string[] = []) {
  const needs = allNeeds(save).filter((n) => n.item === itemType(item));
  return { item: itemType(item), needs, owned: owned(save, itemType(item), pack) };
}
/** item type -> how many more each source still needs beyond what you own (only the short ones) */
export function shortfall(save: SaveV1, sources: readonly NeedSource[], pack: readonly string[] = []) {
  const want = new Map<string, number>(),
    out: Record<string, number> = {};
  for (const n of allNeeds(save)) if (sources.includes(n.source)) want.set(n.item, (want.get(n.item) ?? 0) + n.need);
  for (const [item, need] of want) {
    const short = need - owned(save, item, pack).total;
    if (short > 0) out[item] = short;
  }
  return out;
}
/** the instances in `items` held back for these sources: per item type, up to the summed need */
function partitionNeeds(save: SaveV1, sources: readonly NeedSource[], items: readonly string[]) {
  const want = new Map<string, number>();
  const free = [...items];
  const kept: string[] = [];
  for (const need of allNeeds(save)) {
    if (!sources.includes(need.source)) continue;
    want.set(need.item, (want.get(need.item) ?? 0) + need.need);
  }
  for (const [item, need] of want) {
    kept.push(...takeUnits(free, item, Math.min(need, countItems(free, item))));
  }
  return { kept, free };
}
export function reservedFor(save: SaveV1, sources: readonly NeedSource[], items: readonly string[]): Set<string> {
  return new Set(partitionNeeds(save, sources, items).kept);
}
export function availableFor(save: SaveV1, sources: readonly NeedSource[], items: readonly string[]): string[] {
  return partitionNeeds(save, sources, items).free;
}
