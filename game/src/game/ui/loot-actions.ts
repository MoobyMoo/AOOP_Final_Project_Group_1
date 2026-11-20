// What the loot / Tab screen does with items (moved out of ui/lootview.ts, behaviour unchanged): take, put back, wear,
// take off, use a heal, fit and remove gun attachments, slot and unslot guns, drop, reorder, sort, and the drag and
// drop rules. Duckov's LootView flow (POLISH_FINDINGS 9): unknown items can't be taken, a taken gun or piece of gear
// tries an empty slot first, Ctrl splits a stack. UI v6: success needs no message (the cells show it); a refusal says
// why in a few words over the hotbar.
import { G } from "../core/state";
import { itemDef } from "../loot/tables";
import { sortPack, spawnPickup } from "../loot/raidloot";
import { take } from "../loot/search";
import { equipDef, isEquip } from "../loot/equipment";
import { collectEquipment, equipFromLocker, equipFromPack, unequip } from "../loot/equipment-actions";
import { HEALS } from "../combat/weapons";
import { cancelReload } from "../combat/reload";
import { sfx } from "../core/audio";
import { save } from "../core/save";
import { SLOT_NAME } from "./equipui";
import { attachmentDef, isAttachment, SLOT_LABEL } from "../loot/attachments";
import { fit, unfit } from "../combat/gunstats";
import { gunOf } from "../combat/guns";
import { CALIBERS, isCaliber } from "../combat/calibers";
import { placeGun, takeGun, swapSlots, freeGunSlot } from "../combat/arsenal";
import { quantity, splitStack, insertStack, canInsert, unitKeys } from "../loot/stacks";
import { itemType } from "../loot/instances";
import { checkpointInventory, consumeInstance } from "../core/raid-journal";
import { usefulConsumable } from "../core/consumables";
import {
  L,
  attOf,
  entries,
  gear,
  gk,
  home,
  isKingpin,
  itemAt,
  lootHooks,
  parse,
  same,
  say,
  stackOf,
  type Entry,
  type Src,
} from "./loot-state";
import { localPlayer } from "../core/players";

const isGun = (inst: string | null | undefined) => !!gunOf(inst);
const packFull = () => {
  const me = localPlayer();
  return me.pack.length >= me.packSlots;
};
/** room in the pack for n more items */
const packRoom = (n: number) => {
  const me = localPlayer();
  return me.pack.length + n <= me.packSlots;
};

function changed() {
  const me = localPlayer();
  if (me.useItem && !me.pack.includes(me.useItem.id)) {
    const units = new Set(unitKeys([me.useItem.id]));
    me.useItem.id = me.pack.find((inst) => unitKeys([inst]).some((unit) => units.has(unit))) ?? me.useItem.id;
  }
  checkpointInventory();
  lootHooks.changed();
  L.render();
}
function replaceEntry(e: Entry, rest: string | null) {
  if (!rest) {
    removeEntry(e);
    return;
  }
  const index = L.target!.items.indexOf(e.item);
  if (index >= 0) L.target!.items[index] = rest;
  if (e.slot) e.slot.item = rest;
}
function removeEntry(e: Entry) {
  const t = L.target;
  if (!t) return;
  if (e.slot && t.search) take(t.search, e.idx);
  const k = e.slot ? t.items.indexOf(e.item) : e.idx;
  if (k >= 0) t.items.splice(k, 1);
}
/** put an item into the open container (raid) */
function putBack(inst: string) {
  const t = L.target;
  if (!t) return;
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

// ---------------------------------------------------------------- taking and putting
/** take a revealed item from the target into the pack (or straight into the ammo pouch / onto the gun) */
export function takeFrom(i: number, opts: { half?: boolean; wear?: boolean; quiet?: boolean } = {}): boolean {
  const me = localPlayer();
  if (!home() && !me.alive) return false;
  const e = entries()[i];
  if (!e || !L.target) return false;
  if (!e.revealed) {
    if (!opts.quiet) say("Still searching", true);
    return false;
  }
  if (home()) return wearFromLocker(e, i);
  const d = itemDef(e.item);
  if (d.kind === "ammo") return takeRounds(e, opts.half);
  // "Take and fit"; a plain take packs it (Duckov never fits from a container)
  if (d.kind === "attachment" && opts.wear) return fitFrom({ z: "them", i });
  // Duckov TryPlug: an empty gun slot first
  if (d.kind === "gun" && (opts.wear || freeGunSlot() >= 0)) return gunFrom({ z: "them", i });
  if (isEquip(e.item)) {
    if (packFull()) {
      if (!opts.quiet) say("Pack full", true);
      return false;
    }
    if (equipDef(e.item)?.bound) {
      say("That stays with its owner", true);
      return false;
    }
    removeEntry(e);
    const r = collectEquipment(me, e.item);
    if (opts.wear && r === "packed") equipFromPack(me, me.pack.length - 1);
  } else if (!takeStack(e, opts)) return false;
  sfx("pick");
  if (L.sel && L.sel.z === "them") L.sel = null;
  changed();
  return true;
}
/** the locker: taking a piece means wearing it (or fitting it, or slinging a gun) */
function wearFromLocker(e: Entry, i: number) {
  const me = localPlayer();
  if (isAttachment(e.item)) return fitFrom({ z: "them", i });
  if (isGun(e.item)) return gunFrom({ z: "them", i });
  if (!equipFromLocker(me, e.idx)) {
    say("That can't be worn", true);
    return false;
  }
  me.rig?.setGear?.(G.save.gear);
  save(G.save);
  sfx("ui");
  L.sel = null;
  changed();
  return true;
}
/** rounds go straight into their caliber's reserve (Duckov caliber matching) */
function takeRounds(e: Entry, half?: boolean) {
  const me = localPlayer();
  const n = stackOf(e),
    k = half && n > 1 ? Math.floor(n / 2) : n,
    cal = itemType(e.item);
  if (isCaliber(cal)) me.reserve[cal] += k;
  const [used, remaining] = splitStack(e.item, k);
  replaceEntry(e, remaining);
  consumeInstance(used);
  sfx("pick");
  say(`+${k} ${isCaliber(cal) ? CALIBERS[cal].short : "rounds"}`);
  changed();
  return true;
}
function takeStack(e: Entry, opts: { half?: boolean; quiet?: boolean }) {
  const me = localPlayer();
  const n = quantity(e.item);
  const [moved, sourceRest] = splitStack(e.item, opts.half && n > 1 ? Math.floor(n / 2) : n);
  const rest = insertStack(me.pack, moved, me.packSlots);
  if (rest === moved) {
    if (!opts.quiet) say("Pack full", true);
    return false;
  }
  const left = [rest, sourceRest].filter((inst): inst is string => !!inst);
  const remaining: string[] = [];
  for (const inst of left) insertStack(remaining, inst);
  replaceEntry(e, remaining.shift() ?? null);
  for (const overflow of remaining) putBack(overflow);
  return true;
}
export function takeAllSearched() {
  const me = localPlayer();
  let n = 0;
  for (let guard = 0; guard < 64; guard++) {
    const list = entries(),
      i = list.findIndex(
        (e) =>
          e.revealed && (itemDef(e.item).kind === "ammo" || canInsert(me.pack, splitStack(e.item, 1)[0], me.packSlots)),
      );
    if (i < 0) break;
    if (!takeFrom(i, { quiet: true })) break;
    n++;
  }
  const left = entries().filter((e) => e.revealed).length;
  if (!n) say(left ? "Pack full" : "Nothing found yet", true);
  else if (left) say("Pack full", true);
}
function putInto(i: number, half = false): boolean {
  const me = localPlayer();
  if (!L.target || home() || !me.alive) return false;
  const inst = me.pack[i];
  if (!inst) return false;
  if (me.equipping?.inst === inst) {
    say("You're putting that on", true);
    return false;
  }
  const [moved, rest] = splitStack(inst, half && quantity(inst) > 1 ? Math.floor(quantity(inst) / 2) : quantity(inst));
  if (rest) me.pack[i] = rest;
  else me.pack.splice(i, 1);
  putBack(moved);
  sfx("pick");
  L.sel = null;
  changed();
  return true;
}
export function useHeal(id: string): boolean {
  const me = localPlayer();
  if (G.scene !== "raid" || !me.alive) return false;
  const inst = me.pack.find((item) => item === id) ?? me.pack.find((item) => itemType(item) === id);
  if (!inst || !HEALS[itemType(inst)]) {
    say("You don't have one", true);
    return false;
  }
  if (me.useItem) {
    say("Already using something", true);
    return false;
  }
  if (me.equipping) {
    say("Finish changing gear first", true);
    return false;
  }
  if (!usefulConsumable(itemType(inst), G.save.survival, me.hp, me.maxHp)) {
    say("Already full", true);
    return false;
  }
  me.useItem = { id: inst, t: 0, time: HEALS[itemType(inst)].time };
  cancelReload(me);
  sfx("ui");
  changed();
  return true;
}

// ---------------------------------------------------------------- gear
function wearFromPack(i: number): boolean {
  const me = localPlayer();
  const inst = me.pack[i];
  if (!inst || !isEquip(inst)) return false;
  if (me.equipping) {
    say("Already changing gear", true);
    return false;
  }
  if (!equipFromPack(me, i)) {
    say(me.useItem ? "Finish healing first" : "No room in your pack", true);
    return false;
  }
  sfx("ui");
  changed();
  return true;
}
function takeOff(slot: WearSlotKey): boolean {
  const me = localPlayer();
  const inst = gear()[slot];
  if (!inst) return false;
  if (!home() && equipDef(inst)?.bound) {
    say("Your own kit stays on", true);
    return false;
  }
  if (!unequip(me, slot)) {
    const why = home()
      ? "Can't take that off"
      : me.equipping
        ? "Already changing gear"
        : packFull()
          ? "No room in your pack"
          : "Can't take that off now";
    say(why, true);
    return false;
  }
  if (home()) {
    me.rig?.setGear?.(G.save.gear);
    save(G.save);
  }
  sfx("ui");
  L.sel = null;
  changed();
  return true;
}
type WearSlotKey = Extract<Src, { z: "slot" }>["s"];

// ---------------------------------------------------------------- gun attachments
/** which gun an attachment goes on: the one asked for, else the gun in hand if it has that slot, else the other */
function fitTarget(id: string, on?: 0 | 1): 0 | 1 | -1 {
  const me = localPlayer();
  const a = attachmentDef(id);
  if (!a) return -1;
  const has = (k: 0 | 1) => !!gunOf(G.save.guns[k]?.inst)?.slots.includes(a.slot);
  if (on !== undefined) return has(on) ? on : -1;
  const other = me.slot === 0 ? 1 : 0;
  return has(me.slot) ? me.slot : has(other) ? other : -1;
}
function fitFrom(src: Src, on?: 0 | 1): boolean {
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
    const e = entries()[src.i];
    if (!e || !e.revealed) {
      say("Still searching", true);
      return false;
    }
    removeEntry(e);
    const r = fit(me, id, k);
    if (r.ok && r.old) {
      if (home()) G.save.locker.push(r.old);
      else if (!packFull()) me.pack.push(r.old);
      else putBack(r.old);
    }
  } else if (src.z === "pack") {
    if (me.equipping?.inst === id) return false;
    me.pack.splice(src.i, 1);
    const r = fit(me, id, k);
    if (r.ok && r.old) me.pack.splice(src.i, 0, r.old); // swap in place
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
function unfitTo(s: string, where: "pack" | "them"): boolean {
  const me = localPlayer();
  if (!home() && !me.alive) return false;
  const [k, slot] = attOf(s),
    id = G.save.guns[k]?.atts[slot];
  if (!id) return false;
  if (home()) {
    unfit(me, slot, k);
    G.save.locker.push(id);
    save(G.save);
  } else if (where === "them" && L.target) {
    unfit(me, slot, k);
    putBack(id);
  } else {
    if (packFull()) {
      say("No room in your pack", true);
      return false;
    }
    unfit(me, slot, k);
    me.pack.push(id);
  }
  sfx("ui");
  L.sel = { z: "gun", s: String(k) as "0" | "1" };
  changed();
  return true;
}

// ---------------------------------------------------------------- guns
/** the gun in slot k leaves it: the Kingpin can only go on the rack at home; others go to the locker (home), the
 *  open container, or the pack, with their attachments (they come off with the gun) */
function gunOut(k: 0 | 1, where: "pack" | "them"): boolean {
  const me = localPlayer();
  if (!home() && !me.alive) return false;
  const gs = G.save.guns[k];
  if (!gs) return false;
  const n = Object.values(gs.atts).filter(Boolean).length;
  if (isKingpin(gs.inst)) {
    if (!home()) {
      say("The Kingpin stays with you", true);
      return false;
    }
    if (!G.save.guns[k === 0 ? 1 : 0]) {
      say("Keep one gun in a slot", true);
      return false;
    }
  }
  if (!home() && where === "pack" && !packRoom(1 + n)) {
    say("No room in your pack", true);
    return false;
  }
  const out = takeGun(me, k)!;
  if (home()) {
    if (!isKingpin(out.inst)) G.save.locker.push(out.inst);
    G.save.locker.push(...out.atts);
    save(G.save);
  } else if (where === "them" && L.target) {
    putBack(out.inst);
    out.atts.forEach(putBack);
  } else me.pack.push(out.inst, ...out.atts);
  sfx("ui");
  L.sel = null;
  changed();
  return true;
}
/** a gun into slot `on` (default: the first empty one). An occupied slot swaps: its gun goes where this one came
 *  from */
function gunFrom(src: Src, on?: 0 | 1): boolean {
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
    const e = entries()[src.i];
    if (!e || !e.revealed) {
      say("Still searching", true);
      return false;
    }
  }
  const old = G.save.guns[k];
  if (old && !roomToSwap(old, src)) return false;
  // take the incoming gun from where it was
  if (src.z === "pack") me.pack.splice(src.i, 1);
  else if (src.z === "them") {
    removeEntry(entries()[src.i]!);
    if (home()) {
      const j = G.save.locker.indexOf(inst);
      if (j >= 0) G.save.locker.splice(j, 1);
    }
  } else return false;
  const out = old ? takeGun(me, k) : null;
  placeGun(me, k, inst);
  if (out) {
    if (home()) {
      if (!isKingpin(out.inst)) G.save.locker.push(out.inst);
      G.save.locker.push(...out.atts);
    } else if (src.z === "them" && L.target) {
      putBack(out.inst);
      out.atts.forEach(putBack);
    } else me.pack.push(out.inst, ...out.atts);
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
/** home: an empty gun slot takes the Kingpin back off the rack */
function kingpinBack(k: 0 | 1): boolean {
  const me = localPlayer();
  const kp = G.save.boundWeapons?.kingpin;
  if (!home() || !kp || G.save.guns[k] || G.save.guns.some((g) => g?.inst === kp)) return false;
  placeGun(me, k, kp);
  save(G.save);
  sfx("ui");
  changed();
  return true;
}

// ---------------------------------------------------------------- the pack
function dropFromPack(i: number) {
  const me = localPlayer();
  const inst = me.pack[i];
  if (!inst || home() || !me.alive) return;
  if (me.equipping?.inst === inst) {
    say("You're putting that on", true);
    return;
  }
  me.pack.splice(i, 1);
  spawnPickup(me, inst, me.pp.clone().setY(1), 0, 1);
  sfx("pick");
  L.sel = null;
  changed();
}
function reorder(a: number, b: number) {
  const me = localPlayer();
  if (a === b || home()) return;
  if (b >= me.pack.length) {
    const [x] = me.pack.splice(a, 1);
    me.pack.push(x);
  } else [me.pack[a], me.pack[b]] = [me.pack[b], me.pack[a]];
  L.sel = null;
  sfx("ui");
  changed();
}
function splitInPack(i: number) {
  const me = localPlayer();
  const inst = me.pack[i];
  if (!inst || quantity(inst) < 2) return;
  if (packFull()) {
    say("Pack full", true);
    return;
  }
  const [moved, rest] = splitStack(inst, Math.floor(quantity(inst) / 2));
  me.pack[i] = rest!;
  me.pack.push(moved);
  changed();
}
export function sortMine() {
  const me = localPlayer();
  if (home()) {
    G.save.locker.sort((a, b) => itemDef(b).value - itemDef(a).value);
    save(G.save);
  } else sortPack(me);
  sfx("ui");
  L.sel = null;
  changed();
}

// ---------------------------------------------------------------- the obvious action, and drag and drop
/** double-click, Enter or the pad's A: the obvious thing for that item */
export function primary(src: Src) {
  const me = localPlayer();
  if (src.z === "them") return void takeFrom(src.i);
  if (src.z === "slot") return void takeOff(src.s);
  if (src.z === "fixed") return;
  if (src.z === "gun") {
    const k = gk(src.s);
    if (!G.save.guns[k]) return void kingpinBack(k);
    return void gunOut(k, L.target ? "them" : "pack");
  }
  if (src.z === "att") return void unfitTo(src.s, "pack");
  const inst = me.pack[src.i];
  if (!inst) return;
  if (isAttachment(inst)) return void fitFrom(src);
  if (isGun(inst) && !L.target) return void gunFrom(src);
  if (L.target) return void putInto(src.i);
  if (isEquip(inst)) return void wearFromPack(src.i);
  if (HEALS[itemType(inst)]) return void useHeal(inst);
}
/** the card's second actions (and the pad's): wear or fit, take half, use, drop */
export function secondary(act: string, src: Src) {
  const me = localPlayer();
  if (act === "wear") {
    if (src.z === "pack") {
      const inst = me.pack[src.i];
      if (isAttachment(inst)) fitFrom(src);
      else if (isGun(inst)) gunFrom(src);
      else wearFromPack(src.i);
    } else if (src.z === "them") takeFrom(src.i, { wear: true });
  } else if (act === "half" && src.z === "them") takeFrom(src.i, { half: true });
  else if (act === "half" && src.z === "pack") splitInPack(src.i);
  else if (act === "use" && src.z === "pack") useHeal(me.pack[src.i]);
  else if (act === "drop" && src.z === "pack") dropFromPack(src.i);
}
export type Dst = Src | { z: "themGrid" } | { z: "packGrid" };
export const parseDst = (k: string): Dst | null => (k === "themGrid" || k === "packGrid" ? { z: k } : parse(k));
const toThem = (d: Dst) => d.z === "them" || d.z === "themGrid";
const toPack = (d: Dst) => d.z === "pack" || d.z === "packGrid";
export function drop(src: Src, dst: Dst, ctrl: boolean) {
  const me = localPlayer();
  if (dst.z === "att") return void fitFrom(src, attOf(dst.s)[0]);
  if (dst.z === "gun") return void (attachmentDef(itemAt(src)) ? fitFrom(src, gk(dst.s)) : gunFrom(src, gk(dst.s)));
  if (src.z === "att") return void unfitTo(src.s, toThem(dst) ? "them" : "pack");
  if (src.z === "gun") return void gunOut(gk(src.s), toThem(dst) ? "them" : "pack");
  if (toThem(dst)) {
    if (src.z === "pack") return void putInto(src.i, ctrl);
    if (src.z === "slot" && home()) return void takeOff(src.s);
    return;
  }
  if (toPack(dst)) {
    if (src.z === "them") return void takeFrom(src.i, { half: ctrl });
    if (src.z === "pack") {
      if (ctrl && quantity(me.pack[src.i] ?? "") > 1) return void splitInPack(src.i);
      return void reorder(src.i, dst.z === "pack" ? dst.i : me.pack.length);
    }
    if (src.z === "slot") return void takeOff(src.s);
    return;
  }
  if (dst.z === "slot") {
    const d = equipDef(itemAt(src));
    if (!d) return void say("Only gear goes there", true);
    if (d.slot !== dst.s) return void say(`That goes on your ${SLOT_NAME[d.slot].toLowerCase()}`, true);
    if (src.z === "pack") return void wearFromPack(src.i);
    if (src.z === "them") return void takeFrom(src.i, { wear: true });
  }
}
/** can src be dropped on the element with this data key? (drop highlighting, the pad's Move) */
export function canDrop(src: Src, k: string): boolean {
  const dst = parseDst(k);
  if (!dst || same(src, dst as Src)) return false;
  if (dst.z === "att") {
    const a = attachmentDef(itemAt(src)),
      [g, slot] = attOf(dst.s);
    return (
      !!a &&
      a.slot === slot &&
      !!gunOf(G.save.guns[g]?.inst)?.slots.includes(slot) &&
      !(src.z === "att" && attOf(src.s)[0] === g)
    );
  }
  if (dst.z === "gun") {
    const inst = itemAt(src),
      g = gk(dst.s);
    if (attachmentDef(inst)) return src.z !== "att" && fitTarget(inst!, g) >= 0;
    return isGun(inst) && (src.z === "pack" || src.z === "them" || src.z === "gun");
  }
  if (dst.z === "fixed") return false;
  if (src.z === "att" || src.z === "gun") return toPack(dst) ? !home() : toThem(dst) && !!L.target;
  if (dst.z === "slot") {
    const d = equipDef(itemAt(src));
    return !!d && d.slot === dst.s && src.z !== "slot";
  }
  if (toThem(dst)) return !!L.target && (src.z === "pack" || (src.z === "slot" && home()));
  if (toPack(dst)) return !home() && (src.z === "them" || src.z === "pack" || src.z === "slot");
  return false;
}
