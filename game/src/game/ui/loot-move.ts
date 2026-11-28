// Moving an item to an exact cell (INVENTORY_WEAPONS_PARITY B, fixes 2, 3 and 5; Duckov InventoryEntry.OnDrop,
// C/Duckov.UI/InventoryEntry.cs:405-471): onto an empty cell it lands in that cell, onto a matching stack it fills that
// stack up to its cap and the rest stays where it was, onto anything else the two swap. A quantity below the whole
// stack splits it (an empty cell only). One routine for every input: a drag, a click to place, the pad's Move, the
// item menu's Split. The grids are the pack (the raid pack, or the home pack in the vault) and the open target (a
// container, a body, or the vault's stash).
import { G } from "../core/state";
import { sfx } from "../core/audio";
import { save } from "../core/save";
import { itemDef } from "../loot/items";
import { equipDef } from "../loot/equipment";
import { fromUnits, insertStack, quantity, splitStack, stackLimit, unitIds } from "../loot/stacks";
import { itemType } from "../loot/instances";
import { isLockerItem } from "../core/settlement";
import { stashCapacity, stashUsed } from "../home/facilities";
import { packCells } from "../loot/pack-cells";
import type { Cells } from "../loot/cells";
import { localPlayer } from "../core/players";
import { L, entries, home, itemAt, pack, packRoom, say, setThemCells, themCells, type Src } from "./loot-state";
import { changed, removeEntry } from "./loot-fit";

type GridSrc = Extract<Src, { z: "pack" | "them" }>;
/** one grid's list and cells, and how an item enters and leaves it */
type Grid = {
  name: string;
  cells: () => Cells;
  setCells: (c: Cells) => void;
  room: (extra: number) => boolean;
  add: (inst: string) => void;
  remove: (inst: string) => void;
  replace: (old: string, next: string) => void;
};
const packGrid = (): Grid => ({
  name: "pack",
  cells: () => packCells(localPlayer()),
  setCells: (c) => (localPlayer().cells = c),
  room: packRoom,
  add: (inst) => pack().push(inst),
  remove: (inst) => void pack().splice(pack().indexOf(inst), 1),
  replace: (old, next) => void (pack()[pack().indexOf(old)] = next),
});
/** the stash: the reserved shelf and the locker, shown as one grid; gear, guns and parts live in the locker */
const stashList = (inst: string) => (G.save.locker.includes(inst) ? G.save.locker : G.save.reserved);
const stashGrid = (): Grid => ({
  name: "stash",
  cells: themCells,
  setCells: setThemCells,
  room: (extra) => stashUsed(G.save) + extra <= stashCapacity(G.save),
  add: (inst) => void (isLockerItem(inst) ? G.save.locker : G.save.reserved).push(inst),
  remove: (inst) => {
    const list = stashList(inst);
    list.splice(list.indexOf(inst), 1);
  },
  replace: (old, next) => {
    const list = stashList(old);
    list[list.indexOf(old)] = next;
  },
});
/** a raid container or body: its live items and, with a search, its slots */
const targetGrid = (): Grid => ({
  name: "container",
  cells: themCells,
  setCells: setThemCells,
  room: () => true,
  add: (inst) => {
    const t = L.target!;
    t.items.push(inst);
    t.search?.slots.push({ item: inst, revealAt: 0, revealed: true, taken: false });
  },
  remove: (inst) => {
    const e = entries().find((q) => q.item === inst);
    if (e) removeEntry(e);
  },
  replace: (old, next) => {
    const t = L.target!,
      i = t.items.indexOf(old);
    if (i >= 0) t.items[i] = next;
    const slot = t.search?.slots.find((q) => q.item === old && !q.taken);
    if (slot) slot.item = next;
  },
});
const gridOf = (z: "pack" | "them"): Grid =>
  z === "pack" ? packGrid() : L.target?.kind === "stash" ? stashGrid() : targetGrid();
export const isGridSrc = (s: Src | { z: string }): s is GridSrc => s.z === "pack" || s.z === "them";
/** two stacks of one kind that can share a cell */
export const mergeable = (a: string, b: string) =>
  a !== b && itemType(a) === itemType(b) && stackLimit(a) > 1 && stackLimit(a) === stackLimit(b);

/** why src can't leave its cell now, or null */
function blocked(src: GridSrc, inst: string): string | null {
  const me = localPlayer();
  if (!home() && !me.alive) return "";
  if (me.equipping?.inst === inst) return "You're putting that on";
  if (src.z === "them" && !L.target) return "";
  if (equipDef(inst)?.bound && src.z === "pack" && !home()) return "That stays with you";
  return null;
}
/** move the item in grid cell src onto grid cell dst: qty units of it (default: all) */
export function moveTo(src: GridSrc, dst: GridSrc, qty?: number): boolean {
  if (src.z === dst.z && src.i === dst.i) return false;
  const inst = itemAt(src);
  if (!inst) return false;
  const why = blocked(src, inst);
  if (why !== null) return deny(why);
  // rounds still go to their caliber's reserve, whatever cell they are dropped on (the ammunition pouch, until ammo
  // takes pack cells)
  if (itemDef(inst).kind === "ammo") return false;
  const from = gridOf(src.z),
    to = gridOf(dst.z),
    n = quantity(inst),
    k = Math.max(1, Math.min(n, Math.round(qty ?? n)));
  const fc = [...from.cells()],
    tc = src.z === dst.z ? fc : [...to.cells()];
  if (tc[dst.i] && !itemAt(dst)) return deny("Still searching");
  const occ = itemAt(dst);
  const crossing = src.z !== dst.z;
  if (!occ) {
    if ((crossing || k < n) && !to.room(1)) return deny(full(to));
    const [moved, rest] = splitStack(inst, k);
    fc[src.i] = leave(from, inst, rest);
    to.add(moved);
    tc[dst.i] = moved;
  } else if (mergeable(occ, inst) && stackLimit(occ) - quantity(occ) > 0) {
    const m = Math.min(stackLimit(occ) - quantity(occ), k);
    const [moved, rest] = splitStack(inst, m);
    const merged = fromUnits(occ, [...unitIds(occ), ...unitIds(moved)]);
    to.replace(occ, merged);
    fc[src.i] = leave(from, inst, rest);
    tc[dst.i] = merged;
  } else {
    if (k < n) return deny("Split onto an empty cell");
    const back = blocked(dst, occ);
    if (back !== null) return deny(back);
    if (crossing) {
      from.remove(inst);
      to.remove(occ);
      to.add(inst);
      from.add(occ);
    }
    fc[src.i] = occ;
    tc[dst.i] = inst;
  }
  from.setCells(fc);
  if (tc !== fc) to.setCells(tc);
  done();
  return true;
}
/** what stays at the source: the rest of the stack in its cell (an over-cap rest, from old data, is cut back to the
 *  cap and the extra stacks take free cells), or nothing */
function leave(from: Grid, inst: string, rest: string | null): string | null {
  if (!rest) {
    from.remove(inst);
    return null;
  }
  const parts: string[] = [];
  insertStack(parts, rest);
  from.replace(inst, parts[0]);
  for (const extra of parts.slice(1)) from.add(extra);
  return parts[0];
}
const full = (g: Grid) => (g.name === "pack" ? "Pack full" : g.name === "stash" ? "Stash full" : "No room");
function deny(why: string) {
  if (why) say(why, true);
  else sfx("nope", 0.5);
  return false;
}
function done() {
  if (home()) save(G.save);
  sfx("pick");
  L.sel = null;
  changed();
}
