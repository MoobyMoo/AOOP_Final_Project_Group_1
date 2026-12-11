// Quick slots 3-8 (Duckov ItemShortcut, C/Duckov/ItemShortcut.cs:21-57,162-276; INVENTORY_WEAPONS_PARITY B fixes 1
// and 8). A slot is bound to one stack you chose: its key uses that stack first. When that stack is gone, another stack
// of the same kind takes over; with none left the slot shows empty (no "0", Moo 2026-11-28) but keeps its binding, so
// the next one you pick up goes back to the same key. Ours still bind a heal you pick up to the first free slot, so a
// first-time player never has to; a slot cleared by hand stays clear of that kind until it is bound again. The
// bindings are saved (SaveV1.quick), so they outlast a raid and a reload.
import { G } from "../core/state";
import { HEALS } from "../combat/weapons";
import { itemType } from "../loot/instances";
import { unitIds } from "../loot/stacks";
import { localPlayer } from "../core/players";

type Bind = { type: string; unit: string | null } | null;
const SLOTS = 6;
let binds: Bind[] = new Array(SLOTS).fill(null);
/** kinds the player took off a slot by hand: no auto-binding until bound again */
const cleared = new Set<string>();

/** the last unit of a stack: using one spends the first, so the last stays with what is left of it */
const anchor = (inst: string) => {
  try {
    return unitIds(inst).at(-1) ?? null;
  } catch {
    return null;
  }
};
const holds = (inst: string, unit: string) => {
  try {
    return unitIds(inst).includes(unit);
  } catch {
    return false;
  }
};
function store() {
  G.save.quick = binds.map((b) => (b ? (b.unit ? `${b.type}|${b.unit}` : b.type) : ""));
  G.save.quickCleared=[...cleared];
}
/** the saved bindings (a raid starting, ui/hudbar.ts buildBar) */
export function loadQuick() {
  cleared.clear();for(const type of G.save.quickCleared??[])if(Object.hasOwn(HEALS,type))cleared.add(type);
  const saved = G.save.quick ?? [];
  binds = Array.from({ length: SLOTS }, (_, k) => {
    const [type, unit] = (saved[k] ?? "").split("|");
    return type && HEALS[type] ? { type, unit: unit || null } : null;
  });
}
/** a heal you carry that no slot holds goes on the first free one */
export function autoBind() {
  const pack = G.scene === "bunker" ? G.save.pack ?? [] : localPlayer().pack;
  for (const type of Object.keys(HEALS)) {
    if (cleared.has(type) || binds.some((b) => b?.type === type)) continue;
    const inst = pack.find((i) => itemType(i) === type);
    const k = binds.indexOf(null);
    if (!inst || k < 0) continue;
    binds[k] = { type, unit: anchor(inst) };
    store();
  }
}
export function restoreQuickRecommendations() {
  binds=new Array(SLOTS).fill(null);cleared.clear();store();autoBind();
}
/** the stack slot k uses now: the bound stack, else another of its kind, else null */
export function quickStack(k: number): string | null {
  const b = binds[k],
    pack = localPlayer().pack;
  if (!b) return null;
  return (b.unit ? pack.find((i) => holds(i, b.unit!)) : undefined) ?? pack.find((i) => itemType(i) === b.type) ?? null;
}
/** the kind slot k shows: null when none is left (the slot shows empty, its binding kept) */
export const quickItem = (k: number): string | null => (quickStack(k) ? binds[k]!.type : null);
export const quickBindingType = (k: number): string | null => binds[k]?.type ?? null;
/** bind the stack inst to slot k by hand (a drag, the pad's Move, a quick-slot key over it). A kind already on
 *  another slot moves here and the two slots swap */
export function setQuick(k: number, inst: string) {
  const type = itemType(inst),
    was = binds.findIndex((b) => b?.type === type);
  if (was >= 0 && was !== k) binds[was] = binds[k];
  binds[k] = { type, unit: anchor(inst) };
  cleared.delete(type);
  store();
}
/** take slot k's binding off (a right-click on the slot) */
export function clearQuick(k: number) {
  const b = binds[k];
  if (!b) return;
  cleared.add(b.type);
  binds[k] = null;
  store();
}
