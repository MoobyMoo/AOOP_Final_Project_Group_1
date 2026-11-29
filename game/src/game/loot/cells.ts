// Cell positions over a compact item list. Duckov's Inventory addresses numbered positions even when they are empty
// (research/duckov-re/INVENTORY_WEAPONS_PARITY.md B, I/Inventory.cs:374-443): an item stays in the cell you put it in,
// using or taking one leaves a hole, and only an explicit Sort repacks. Our lists (a player's pack, the stash, a
// container) stay compact, because ownership, saves, settlement and the bot read them as plain lists; this overlay
// only says which cell each item sits in. Pure functions: the callers keep the cells (core/state.ts Player.cells for
// the pack, ui/loot-grid.ts for the stash and containers).
import { unitIds } from "./stacks";

export type Cells = (string | null)[];

const unitsOf = (inst: string): readonly string[] => {
  try {
    return unitIds(inst);
  } catch {
    return [inst]; // an unowned string (a test fixture) matches only itself
  }
};

/** Bring cells up to date with the live list. An item keeps its cell. A cell whose stack changed outside the grid (one
 *  unit used, units merged into it by a pickup) goes to the live stack that shares a unit with it. Items new to the
 *  grid take the first free cells in list order, so an untouched list has cell i = items[i]. The result has at least n
 *  cells, more only if the list holds more items than that. */
export function reconcile(prev: readonly (string | null)[], items: readonly string[], n: number): Cells {
  const out: Cells = new Array(Math.max(0, n)).fill(null);
  const live = new Set(items),
    placed = new Set<string>();
  const changed: number[] = [],
    late: string[] = [];
  for (let i = 0; i < prev.length; i++) {
    const s = prev[i];
    if (!s) continue;
    if (!live.has(s)) changed.push(i);
    else if (placed.has(s)) continue;
    else if (i < out.length) {
      out[i] = s;
      placed.add(s);
    } else late.push(s); // the grid shrank (a smaller bag): re-placed below in the first free cells
  }
  if (changed.length) {
    const byUnit = new Map<string, string>();
    for (const inst of items) if (!placed.has(inst)) for (const u of unitsOf(inst)) byUnit.set(u, inst);
    for (const i of changed) {
      if (i >= out.length || out[i]) continue;
      const heir = unitsOf(prev[i]!)
        .map((u) => byUnit.get(u))
        .find((inst) => inst && !placed.has(inst));
      if (!heir) continue;
      out[i] = heir;
      placed.add(heir);
    }
  }
  const rest = [...late.filter((s) => !placed.has(s)), ...items.filter((s) => !placed.has(s) && !late.includes(s))];
  let free = 0;
  for (const inst of rest) {
    if (placed.has(inst)) continue;
    while (free < out.length && out[free]) free++;
    if (free < out.length) out[free] = inst;
    else out.push(inst);
    placed.add(inst);
  }
  return out;
}
/** Sort: the unlocked cells take `sorted` in order from the top; a locked cell keeps its item (Duckov Inventory.Sort
 *  skips locked indexes, I/Inventory.cs:201-270). `sorted` must not contain the locked cells' items */
export function sortInto(
  cells: readonly (string | null)[],
  sorted: readonly string[],
  n: number,
  locked: ReadonlySet<number>,
) {
  const out: Cells = new Array(Math.max(n, cells.length)).fill(null);
  for (const i of locked) if (cells[i]) out[i] = cells[i];
  let at = 0;
  for (const inst of sorted) {
    while (at < out.length && (out[at] || locked.has(at))) at++;
    if (at < out.length) out[at] = inst;
    else out.push(inst);
  }
  return out;
}
