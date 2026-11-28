// Fitting from the loot screen: an attachment onto a gun (fitFrom) or a gun into a slot (gunFrom), with the room
// checks and putting the old part back. Split from ui/loot-actions.ts (code-health C).
import { G } from "../core/state";
import { take } from "../loot/search";
import { sfx } from "../core/audio";
import { save } from "../core/save";
import { attachmentDef, SLOT_LABEL } from "../loot/attachments";
import { fit, unfit } from "../combat/gunstats";
import { gunOf } from "../combat/guns";
import { placeGun, takeGun, swapSlots, freeGunSlot } from "../combat/arsenal";
import { insertStack, unitKeys } from "../loot/stacks";
import { checkpointInventory } from "../core/raid-journal";
import { isLockerItem } from "../core/settlement";
import {
  L,
  attOf,
  entryAt,
  gk,
  home,
  isKingpin,
  itemAt,
  lootHooks,
  pack,
  packFull,
  packRoom,
  say,
  type Entry,
  type Src,
} from "./loot-state";
import { localPlayer } from "../core/players";

export { packFull, packRoom };
export const isGun = (inst: string | null | undefined) => !!gunOf(inst);
export function changed() {
  const me = localPlayer();
  if (me.useItem && !me.pack.includes(me.useItem.id)) {
    const units = new Set(unitKeys([me.useItem.id]));
    me.useItem.id = me.pack.find((inst) => unitKeys([inst]).some((unit) => units.has(unit))) ?? me.useItem.id;
  }
  checkpointInventory();
  lootHooks.changed();
  L.render();
}
/** the stash's list that holds inst (the target's items are a copy of both at home) */
const stashOf = (inst: string) => (G.save.locker.includes(inst) ? G.save.locker : G.save.reserved);
export function removeEntry(e: Entry) {
  const t = L.target;
  if (!t) return;
  if (t.kind === "stash") {
    const list = stashOf(e.item);
    list.splice(list.indexOf(e.item), 1);
    return;
  }
  if (e.slot && t.search) take(t.search, e.idx);
  const k = e.slot ? t.items.indexOf(e.item) : e.idx;
  if (k >= 0) t.items.splice(k, 1);
}
/** what's left of a target's stack after part of it was taken (null: all of it) */
export function replaceEntry(e: Entry, rest: string | null) {
  if (!rest) return removeEntry(e);
  if (L.target?.kind === "stash") {
    const list = stashOf(e.item);
    list[list.indexOf(e.item)] = rest;
    return;
  }
  const index = L.target!.items.indexOf(e.item);
  if (index >= 0) L.target!.items[index] = rest;
  if (e.slot) e.slot.item = rest;
}
/** put an item into the open container (raid) or the stash (home) */
export function putBack(inst: string) {
  const t = L.target;
  if (!t) return;
  if (t.kind === "stash") {
    insertStack(isLockerItem(inst) ? G.save.locker : G.save.reserved, inst);
    return;
  }
  if (!t.search) {
    insertStack(t.items, inst);
    return;
  }
  const visible = t.search.slots.filter((slot) => slot.revealed && !slot.taken);
  const items = visible.map((slot) => slot.item);
  insertStack(items, inst);
  for (let index = 0; index < visible.length; index++) {
    const old = t.items.indexOf(visible[index].item);
    if (old >= 0) t.items[old] = items[index];
    visible[index].item = items[index];
  }
  for (const item of items.slice(visible.length)) {
    t.items.push(item);
    t.search.slots.push({ item, revealAt: 0, revealed: true, taken: false });
  }
}
// ---------------------------------------------------------------- gun attachments
/** which gun an attachment goes on: the one asked for, else the gun in hand if it has that slot, else the other */
export function fitTarget(id: string, on?: 0 | 1): 0 | 1 | -1 {
  const me = localPlayer();
  const a = attachmentDef(id);
  if (!a) return -1;
  const has = (k: 0 | 1) => !!gunOf(G.save.guns[k]?.inst)?.slots.includes(a.slot);
  if (on !== undefined) return has(on) ? on : -1;
  const other = me.slot === 0 ? 1 : 0;
  return has(me.slot) ? me.slot : has(other) ? other : -1;
}
export function fitFrom(src: Src, on?: 0 | 1): boolean {
  const me = localPlayer();
  if (!home() && !me.alive) return false;
  const id = itemAt(src),
    a = attachmentDef(id);
  if (!id || !a) {
    say("That isn't a gun part", true);
    return false;
  }
  const k0 = fitTarget(id, on),
    k = k0 as 0 | 1;
  if (k0 < 0) {
    say(`No ${SLOT_LABEL[a.slot].toLowerCase()} slot on ${on !== undefined ? "that gun" : "either gun"}`, true);
    return false;
  }
  if (src.z === "them") {
    const e = entryAt(src.i);
    if (!e || !e.revealed) {
      say("Still searching", true);
      return false;
    }
    removeEntry(e);
    const r = fit(me, id, k);
    if (r.ok && r.old) {
      if (home()) G.save.locker.push(r.old);
      else if (!packFull()) pack().push(r.old);
      else putBack(r.old);
    }
  } else if (src.z === "pack") {
    if (me.equipping?.inst === id) return false;
    const at = pack().indexOf(id);
    pack().splice(at, 1);
    const r = fit(me, id, k);
    if (r.ok && r.old) {
      pack().splice(at, 0, r.old); // swap in place: the old part takes the new one's cell
      me.cells[src.i] = r.old;
    }
  } else if (src.z === "att") {
    // from one gun to the other
    const [from, slot] = attOf(src.s);
    if (from === k) return false;
    unfit(me, slot, from);
    const r = fit(me, id, k);
    if (r.ok && r.old) fit(me, r.old, from);
  } else return false;
  if (home()) save(G.save);
  sfx("rare", 0.6);
  L.sel = { z: "att", s: `${k}.${a.slot}` };
  changed();
  return true;
}
/** a gun into slot `on` (default: the first empty one). An occupied slot swaps: its gun goes where this one came
 *  from */
export function gunFrom(src: Src, on?: 0 | 1): boolean {
  const me = localPlayer();
  if (!home() && !me.alive) return false;
  const inst = itemAt(src);
  if (!inst || !isGun(inst)) {
    say("Only guns go there", true);
    return false;
  }
  if (src.z === "gun") return swapGuns(src, on);
  const free = freeGunSlot(),
    k0 = on ?? free,
    k = k0 as 0 | 1;
  if (k0 < 0) {
    say("Both gun slots full", true);
    return false;
  }
  if (src.z === "them") {
    const e = entryAt(src.i);
    if (!e || !e.revealed) {
      say("Still searching", true);
      return false;
    }
  }
  const old = G.save.guns[k];
  if (old && !roomToSwap(old, src)) return false;
  // take the incoming gun from where it was
  if (src.z === "pack") pack().splice(pack().indexOf(inst), 1);
  else if (src.z === "them") removeEntry(entryAt(src.i)!);
  else return false;
  const out = old ? takeGun(me, k) : null;
  placeGun(me, k, inst);
  if (out) {
    if (home()) {
      if (!isKingpin(out.inst)) G.save.locker.push(out.inst);
      G.save.locker.push(...out.atts);
    } else if (src.z === "them" && L.target) {
      putBack(out.inst);
      out.atts.forEach(putBack);
    } else pack().push(out.inst, ...out.atts);
  }
  if (home()) save(G.save);
  sfx("rare", 0.6);
  L.sel = { z: "gun", s: String(k) as "0" | "1" };
  changed();
  return true;
}
function swapGuns(src: Extract<Src, { z: "gun" }>, on?: 0 | 1) {
  const me = localPlayer();
  if (on === undefined || gk(src.s) === on) return false;
  swapSlots(me);
  if (home()) save(G.save);
  sfx("ui");
  L.sel = null;
  changed();
  return true;
}
/** can the gun in a slot make way for one coming from src */
function roomToSwap(old: { inst: string; atts: Record<string, string | null> }, src: Src) {
  if (isKingpin(old.inst) && !home()) {
    say("The Kingpin stays with you", true);
    return false;
  }
  const n = Object.values(old.atts).filter(Boolean).length;
  if (!home() && src.z === "them" && !L.target && !packRoom(1 + n)) {
    say("No room for the swapped gun", true);
    return false;
  }
  if (!home() && src.z === "pack" && !packRoom(n)) {
    say("No room in your pack", true);
    return false;
  }
  return true;
}
