// The loot / Tab screen's shared state (ui/lootview.ts owns the screen; loot-actions.ts, loot-html.ts and loot-card.ts
// read and change this). One screen is open at a time, so this is one module-level object.
import { G } from "../core/state";
import { sfx } from "../core/audio";
import { quantity } from "../loot/stacks";
import type { SearchSession, SearchSlot } from "../loot/search";
import type { AttSlot, WearSlot } from "../contracts";
import { localPlayer } from "../core/players";
import { reconcile, type Cells } from "../loot/cells";
import { packAt, packCells, packList } from "../loot/pack-cells";
import { stashCapacity } from "../home/facilities";

export type LootTarget = {
  /** the title over the right panel: "Ammo tin", "Peel Gang bandit" */
  name: string;
  /** the live contents; the view splices taken items out and pushes put-back items in */
  items: string[];
  /** per-item reveal (loot/search.ts); null = everything is already known */
  search: SearchSession | null;
  /** stash: the vault's storage screen (home/vault-panel.ts openStash): the reserved shelf and locker as one grid */
  kind?: "container" | "body" | "stash";
  /** a second line under the title ("Knocked out"); kept for callers, not shown (UI v6: the title says enough) */
  sub?: string;
  /** false closes the screen (you walked away) */
  near?: () => boolean;
  onClose?: () => void;
  /** extra buttons for the target panel (the locker's "Change your look") */
  actions?: { label: string; run: () => void }[];
};
/** gun:k = gun slot k (0 = key 1); att = "k.slot" (an attachment slot on gun k) */
export type Src =
  | { z: "pack"; i: number }
  | { z: "slot"; s: WearSlot }
  | { z: "fixed"; s: "case" }
  | { z: "gun"; s: "0" | "1" }
  | { z: "them"; i: number }
  | { z: "att"; s: string };
export type Entry = { item: string; revealed: boolean; idx: number; slot?: SearchSlot };

/** hooks other modules fill. changed: after any move (hud.ts refreshes the HUD). note: a lore note's paper for the
 *  card; read: a note was clicked (story/raid.ts counts it for jobs); readsAs: an item with writing on it */
export const lootHooks = {
  petCare: null as null | (() => void),
  readsAs: (_type: string): string | null => null,
  changed: () => {},
  note: null as null | ((type: string) => string),
  read: (_inst: string) => {},
  /** the vault's pack screen (home/vault-panel.ts openStash): Tab and the menu bar's Pack tab open it at home */
  homePack: null as null | (() => void),
};
export const L = {
  targetQuery: "",
  targetStory: false,
  targetRare: false,
  packQuery: "",
  packFilter: "all" as "all" | "pets" | "story" | "supplies" | "ammo",
  /** redraw what changed (ui/lootview.ts sets it) */
  render: () => {},
  root: null as HTMLDivElement | null,
  target: null as LootTarget | null,
  /** the cell whose card is pinned (clicked, or focused with the pad or keys) */
  sel: null as Src | null,
  /** the cell under the mouse (its card shows while nothing is pinned) */
  hover: null as Src | null,
  /** the pad's Move: the item picked up, waiting for A on where it goes */
  moving: null as Src | null,
  msgT: 0,
};
/** search slots that revealed this frame (their cells pop) */
export const popped = new Set<SearchSlot>();

export const home = () => G.scene === "bunker";
/** the pack the left panel shows: the raid pack, or the home pack in the vault (loot/pack-cells.ts) */
export const pack = () => packList(localPlayer());
/** the pack's cells now (loot/pack-cells.ts) */
export const packCellsOf = () => packCells(localPlayer());
export const packFull = () => pack().length >= localPlayer().packSlots;
/** room in the pack for n more items */
export const packRoom = (n: number) => pack().length + n <= localPlayer().packSlots;
export const gear = () => {
  const me = localPlayer();
  return home() ? G.save.gear : me.gear;
};
export const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
export const gk = (s: string): 0 | 1 => (s === "1" ? 1 : 0);
export const attOf = (s: string): [0 | 1, AttSlot] => {
  const [k, slot] = s.split(".");
  return [gk(k), slot as AttSlot];
};

/** what the target holds, as a compact list (taken search slots drop out); themCells says which cell each sits in */
export function entries(): Entry[] {
  const t = L.target;
  if (!t) return [];
  if (t.kind === "stash") t.items = [...G.save.reserved, ...G.save.locker];
  if (t.search) {
    return t.search.slots
      .map((slot, idx) => ({ item: slot.item, revealed: slot.revealed, idx, slot, taken: slot.taken }))
      .filter((e) => !e.taken);
  }
  return t.items.map((item, idx) => ({ item, revealed: true, idx }));
}
export const stackOf = (e: Entry) => quantity(e.item);

// ---------------------------------------------------------------- the target's cells (loot/cells.ts)
/** each target's cell layout, kept while the raid (or the vault visit) lasts: a crate's by its search session, the
 *  stash's under one key */
const themStore = new WeakMap<object, { sig: string; cells: Cells }>();
const STASH = {};
const themKey = (t: LootTarget): object => (t.kind === "stash" ? STASH : (t.search ?? t.items));
/** a container's grid: whole rows of five, as tall as its last used cell, always with a free cell to drop into */
function gridSize(t: LootTarget, prev: Cells, count: number) {
  if (t.kind === "stash") return Math.max(stashCapacity(G.save), count);
  let last = -1;
  for (let i = 0; i < prev.length; i++) if (prev[i]) last = i;
  return Math.max(5, Math.ceil(Math.max(count + 1, last + 1) / 5) * 5);
}
/** the target's cells, up to date with what it holds */
export function themCells(): Cells {
  const t = L.target;
  if (!t) return [];
  const list = entries().map((e) => e.item),
    k = themKey(t),
    had = themStore.get(k),
    sig = list.join(",");
  if (had && had.sig === sig) return had.cells;
  const prev = had?.cells ?? [];
  const cells = reconcile(prev, list, gridSize(t, prev, list.length));
  themStore.set(k, { sig, cells });
  return cells;
}
/** a move placed items by hand: these are the target's cells now */
export function setThemCells(cells: Cells) {
  const t = L.target;
  if (!t) return;
  themStore.set(themKey(t), {
    sig: entries()
      .map((e) => e.item)
      .join(","),
    cells,
  });
}
/** forget the target's layout (after a Sort): its cells follow the list again */
export function clearThemCells() {
  if (L.target) themStore.delete(themKey(L.target));
}
/** the target's entry in cell i */
export function entryAt(i: number): Entry | undefined {
  const inst = themCells()[i];
  return inst ? entries().find((e) => e.item === inst) : undefined;
}
/** the item in a cell, or null (an unsearched target cell reads as empty) */
export function itemAt(src: Src | null): string | null {
  const me = localPlayer();
  if (!src) return null;
  if (src.z === "pack") return packAt(me, src.i);
  if (src.z === "slot") return gear()[src.s] ?? null;
  if (src.z === "fixed") return "briefcase";
  if (src.z === "gun") return G.save.guns[gk(src.s)]?.inst ?? null;
  if (src.z === "att") {
    const [k, slot] = attOf(src.s);
    return G.save.guns[k]?.atts[slot] ?? null;
  }
  const e = entryAt(src.i);
  return e && e.revealed ? e.item : null;
}
export const same = (a: Src | null, b: Src | null) =>
  !!a &&
  !!b &&
  a.z === b.z &&
  ("i" in a ? a.i === (b as { i: number }).i : (a as { s: string }).s === (b as { s: string }).s);
export const key = (s: Src) => s.z + ":" + ("i" in s ? s.i : s.s);
export const parse = (k: string | undefined): Src | null => {
  if (!k) return null;
  const [z, v] = k.split(":");
  return z === "pack" || z === "them" ? ({ z, i: +v } as Src) : ({ z, s: v } as Src);
};
/** a short line over the hotbar: what went wrong (bad) or what just happened */
export function say(t: string, bad = false) {
  if (bad) sfx("nope");
  const m = L.root?.querySelector<HTMLElement>(".lv-msg");
  if (!m) return;
  m.textContent = t;
  m.classList.toggle("bad", bad);
  m.style.opacity = "1";
  L.msgT = 2.6;
}
