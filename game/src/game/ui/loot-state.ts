// The loot / Tab screen's shared state (ui/lootview.ts owns the screen; loot-actions.ts, loot-html.ts and loot-card.ts
// read and change this). One screen is open at a time, so this is one module-level object.
import { G } from "../core/state";
import { sfx } from "../core/audio";
import { quantity } from "../loot/stacks";
import type { SearchSession, SearchSlot } from "../loot/search";
import type { AttSlot, WearSlot } from "../contracts";
import { localPlayer } from "../core/players";

export type LootTarget = {
  /** the title over the right panel: "Ammo tin", "Peel Gang bandit" */
  name: string;
  /** the live contents; the view splices taken items out and pushes put-back items in */
  items: string[];
  /** per-item reveal (loot/search.ts); null = everything is already known */
  search: SearchSession | null;
  kind?: "container" | "body" | "locker";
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
  readsAs: (_type: string): string | null => null,
  changed: () => {},
  note: null as null | ((type: string) => string),
  read: (_inst: string) => {},
};
export const L = {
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
export const isKingpin = (inst: string | null | undefined) => !!inst && inst === G.save.boundWeapons?.kingpin;

/** what the target holds, in cell order (taken search slots drop out) */
export function entries(): Entry[] {
  const t = L.target;
  if (!t) return [];
  if (home() && t.kind === "locker") t.items = G.save.locker;
  if (t.search) {
    return t.search.slots
      .map((slot, idx) => ({ item: slot.item, revealed: slot.revealed, idx, slot, taken: slot.taken }))
      .filter((e) => !e.taken);
  }
  return t.items.map((item, idx) => ({ item, revealed: true, idx }));
}
export const stackOf = (e: Entry) => quantity(e.item);
/** the item in a cell, or null (an unsearched target cell reads as empty) */
export function itemAt(src: Src | null): string | null {
  const me = localPlayer();
  if (!src) return null;
  if (src.z === "pack") return (home() ? undefined : me.pack[src.i]) ?? null;
  if (src.z === "slot") return gear()[src.s] ?? null;
  if (src.z === "fixed") return "briefcase";
  if (src.z === "gun") return G.save.guns[gk(src.s)]?.inst ?? null;
  if (src.z === "att") {
    const [k, slot] = attOf(src.s);
    return G.save.guns[k]?.atts[slot] ?? null;
  }
  const e = entries()[src.i];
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
