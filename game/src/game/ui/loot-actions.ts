import { targetMatches } from "./loot-target-filter";
// What the loot / Tab screen does with items (moved out of ui/lootview.ts, behaviour unchanged): take, put back, wear,
// take off, use a heal, fit and remove gun attachments, slot and unslot guns, drop, reorder, sort, and the drag and
// drop rules. Duckov's LootView flow (POLISH_FINDINGS 9): unknown items can't be taken, a taken gun or piece of gear
// tries an empty slot first, Ctrl splits a stack. UI v6: success needs no message (the cells show it); a refusal says
// why in a few words over the hotbar.
import { G } from "../core/state";
import { itemDef } from "../loot/items";
import { spawnPickup } from "../loot/raidloot";
import { sortPack } from "../loot/loot-search";
import { worth } from "../loot/pack-cells";
import { equipDef, isEquip } from "../loot/equipment";
import { collectEquipment, equipFromPack } from "../loot/equipment-actions";
import { HEALS } from "../combat/weapons";
import { cancelReload, startReload } from "../combat/reload";
import { sfx } from "../core/audio";
import { save, commitSave, writeCommittedSave } from "../core/save";
import { SLOT_NAME } from "./equipui";
import { attachmentDef, isAttachment } from "../loot/attachments";
import { gunOf } from "../combat/guns";
import { freeGunSlot, switchTo } from "../combat/arsenal";
import { quantity, splitStack, insertStack, canInsert, mergeStacks } from "../loot/stacks";
import { itemType } from "../loot/instances";
import { usefulConsumable } from "../core/consumables";
import {
  L,
  attOf,
  entries,
  entryAt,
  gk,
  home,
  itemAt,
  pack,
  parse,
  same,
  say,
  clearThemCells,
  themCells,
  type Entry,
  type Src,
} from "./loot-state";
import { localPlayer } from "../core/players";
import { clearQuick, setQuick, restoreQuickRecommendations } from "./quickslots";
import { hud } from "./hudport";
import { changed, fitFrom, fitTarget, gunFrom, isGun, packFull, putBack, removeEntry, replaceEntry } from "./loot-fit";
import { gunOut, takeOff, unfitTo, wearFromLocker, wearFromPack } from "./loot-wear";
import { isGridSrc, moveTo } from "./loot-move";
import { stashCapacity, stashUsed } from "../home/facilities";
import { isLockerItem } from "../core/settlement";
import { storySupplies } from "./story-supplies";
import { comparePackPurpose } from "../loot/pack-organize";
import { GIVER } from "../story/guidance-data";

let pendingStoryDrop: { inst: string; raid: string | undefined; until: number } | null = null;
export function restoreQuickSlots(){restoreQuickRecommendations();if(home())save(G.save);changed();say("Automatic consumable shortcuts restored.");}
function confirmStoryDrop(inst: string) {
  if (home()) return true; // Moving into your own vault never gives the supply away.
  const supply = storySupplies(G.save, pack()).find(row => row.task.item === itemType(inst));
  if (!supply) return true;
  const now = performance.now(), raid = G.save.activeRaid?.id;
  if (pendingStoryDrop?.inst === inst && pendingStoryDrop.raid === raid && pendingStoryDrop.until > now) {
    pendingStoryDrop = null;
    return true;
  }
  pendingStoryDrop = { inst, raid, until: now + 6000 };
  say(`Main story supply for ${GIVER[supply.quest.giver]}! Repeat within 6 seconds to leave it behind.`, true);
  return false;
}

// ---------------------------------------------------------------- taking and putting
/** take a revealed item from target cell i into the pack (or straight into the ammo pouch / onto the gun). From the
 *  vault's stash a piece of gear, a gun or a part goes on when its slot is free (Duckov LootView double-click: empty
 *  equipment first, then the backpack), else into the pack */
export function takeFrom(i: number, opts: { half?: boolean; wear?: boolean; quiet?: boolean } = {}): boolean {
  const me = localPlayer();
  if (!home() && !me.alive) return false;
  const e = entryAt(i);
  if (!e || !L.target) return false;
  if (!e.revealed) {
    if (!opts.quiet) say("Still searching", true);
    return false;
  }
  if (home() && (opts.wear || wearsAtOnce(e.item))) return wearFromLocker(e, i);
  if (home()) return takeStack(e, opts) ? took() : false;
  const d = itemDef(e.item);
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
  return took();
}
function took() {
  if (home()) save(G.save);
  sfx("pick");
  if (L.sel && L.sel.z === "them") L.sel = null;
  changed();
  return true;
}
/** from the stash, what double-click puts on rather than packs: gear for an empty slot, a gun for an empty gun slot,
 *  a part that fits a gun */
function wearsAtOnce(inst: string) {
  const d = equipDef(inst);
  if (d) return !d.bound && !G.save.gear[d.slot];
  if (isGun(inst)) return freeGunSlot() >= 0;
  return isAttachment(inst) && fitTarget(inst) >= 0;
}
function takeStack(e: Entry, opts: { half?: boolean; quiet?: boolean }) {
  const me = localPlayer();
  const n = quantity(e.item);
  const [moved, sourceRest] = splitStack(e.item, opts.half && n > 1 ? Math.floor(n / 2) : n);
  const rest = insertStack(pack(), moved, me.packSlots);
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
export function takeAllSearched(filtered = false) {
  const me = localPlayer();
  let n = 0;
  for (let guard = 0; guard < 64; guard++) {
    const list = entries(),
      i = list.findIndex((e) => e.revealed && (!filtered || targetMatches(e.item)) && canInsert(pack(), splitStack(e.item, 1)[0], me.packSlots));
    if (i < 0) break;
    if (!takeFrom(cellOfEntry(list[i]), { quiet: true })) break;
    n++;
  }
  const left = entries().filter((e) => e.revealed && (!filtered || targetMatches(e.item))).length;
  if (!n) say(left ? "Pack full" : "Nothing found yet", true);
  else if (left) say("Pack full", true);
}
const cellOfEntry = (e: Entry) => themCells().indexOf(e.item);
/** pack cell i into the open target (the stash at home: it fills matching stacks, then free cells, while there is
 *  room) */
function putInto(i: number, half = false, quiet = false): boolean {
  const me = localPlayer();
  if (!L.target || (!home() && !me.alive)) return false;
  const inst = itemAt({ z: "pack", i });
  if (!inst) return false;
  if (me.equipping?.inst === inst) {
    say("You're putting that on", true);
    return false;
  }
  if (!home() && !confirmStoryDrop(inst)) return false;
  const [moved, rest] = splitStack(inst, half && quantity(inst) > 1 ? Math.floor(quantity(inst) / 2) : quantity(inst));
  let back: string | null = null;
  if (home()) {
    const list = isLockerItem(moved) ? G.save.locker : G.save.reserved;
    back = insertStack(list, moved, list.length + Math.max(0, stashCapacity(G.save) - stashUsed(G.save)));
    if (back === moved) {
      if (!quiet) say("Stash full", true);
      return false;
    }
  } else putBack(moved);
  const left = [back, rest].filter((x): x is string => !!x);
  const list = pack(),
    at = list.indexOf(inst);
  if (left.length) list.splice(at, 1, ...left);
  else list.splice(at, 1);
  me.cells[i] = left[0] ?? null;
  if (home()) save(G.save);
  sfx("pick");
  L.sel = null;
  changed();
  return true;
}
/** Store all (the vault's storage screen; Duckov LootView Store All, C/Duckov.UI/LootView.cs:123-153): every pack cell
 *  but the locked ones goes to the stash while it has room */
export function storeAll() {
  const me = localPlayer();
  if (!home() || L.target?.kind !== "stash") return;
  let n = 0,
    stuck = false;
  for (let i = 0; i < me.cells.length; i++) {
    if (!me.cells[i] || me.locked.has(i)) continue;
    if (putInto(i, false, true)) n++;
    else stuck = true;
  }
  if (stuck) say("Stash full", true);
  else if (!n) say("Nothing to store", true);
}
export function useHeal(id: string): boolean {
  const me = localPlayer();
  if (G.scene !== "raid" || !me.alive) return false;
  const inst = me.pack.find((item) => item === id) ?? me.pack.find((item) => itemType(item) === id);
  if (home()) return false;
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
// ---------------------------------------------------------------- the pack
function dropFromPack(i: number) {
  const me = localPlayer();
  const inst = itemAt({ z: "pack", i });
  if (!inst || home() || !me.alive) return;
  if (me.equipping?.inst === inst) {
    say("You're putting that on", true);
    return;
  }
  if (!confirmStoryDrop(inst)) return;
  me.pack.splice(me.pack.indexOf(inst), 1);
  spawnPickup(me, inst, me.pp.clone().setY(1), 0, 1);
  sfx("pick");
  L.sel = null;
  changed();
}
/** split half of pack cell i into the first free cell */
function splitInPack(i: number) {
  const me = localPlayer();
  const inst = itemAt({ z: "pack", i });
  if (!inst || quantity(inst) < 2) return;
  const free = me.cells.findIndex((c, k) => !c && k < me.packSlots);
  if (packFull() || free < 0) {
    say("Pack full", true);
    return;
  }
  moveTo({ z: "pack", i }, { z: "pack", i: free }, Math.floor(quantity(inst) / 2));
}
/** Sort: the pack (merged, by worth, locked cells kept) */
export function sortMine(purpose: boolean | "stack" | "weight" | "efficiency" = false) {
  const efficiency=(i:string)=>itemDef(i).value/Math.max(.01,itemDef(i).weight??0);
  sortPack(localPlayer(), purpose === "efficiency" ? (a,b)=>efficiency(b)-efficiency(a)||comparePackPurpose(a,b) : purpose === "weight" ? (a,b) => (itemDef(b).weight ?? 0)-(itemDef(a).weight ?? 0) || comparePackPurpose(a,b) : purpose === "stack" ? () => 0 : purpose ? comparePackPurpose : undefined);
  if (home()) save(G.save);
  sfx("ui");
  L.sel = null;
  changed();
}
/** Sort on the stash: merged and by worth, from the top */
export function sortStash(category = false) {
  if (L.target?.kind !== "stash") return;
  const byWorth = (a: string, b: string) => worth(b) - worth(a);
  try {
    // Claim queued deliveries before ordering; the normal save path can append newly claimed stacks.
    const next=commitSave({...G.save,reserved:mergeStacks(G.save.reserved),locker:[...G.save.locker]});
    next.reserved.sort(category?comparePackPurpose:byWorth);
    next.locker.sort(category?comparePackPurpose:byWorth);
    writeCommittedSave(next);
    Object.assign(G.save,next);
  } catch { say("Could not save storage. Try again.",true);return; }
  clearThemCells();
  sfx("ui");
  L.sel = null;
  changed();
}

// ---------------------------------------------------------------- the obvious action, and drag and drop
/** double-click, Enter or the pad's A: the obvious thing for that item */
export function primary(src: Src) {
  if (src.z === "them") return void takeFrom(src.i);
  if (src.z === "slot") return void takeOff(src.s);
  if (src.z === "fixed") return;
  if (src.z === "gun") {
    const k = gk(src.s);
    if (!G.save.guns[k]) return;
    return void gunOut(k, L.target ? "them" : "pack");
  }
  if (src.z === "att") return void unfitTo(src.s, "pack");
  const inst = itemAt(src);
  if (!inst) return;
  if (isAttachment(inst)) return void fitFrom(src);
  if (isGun(inst) && !L.target) return void gunFrom(src);
  if (L.target) return void putInto(src.i);
  if (isEquip(inst)) return void wearFromPack(src.i);
  if (HEALS[itemType(inst)]) return void useHeal(inst);
}
/** the card's second actions (and the pad's): wear or fit, take half, use, drop */
export function secondary(act: string, src: Src) {
  if (act === "wear") {
    if (src.z === "pack") {
      const inst = itemAt(src);
      if (isAttachment(inst)) fitFrom(src);
      else if (isGun(inst)) gunFrom(src);
      else wearFromPack(src.i);
    } else if (src.z === "them") takeFrom(src.i, { wear: true });
  } else if (act === "half" && src.z === "them") takeFrom(src.i, { half: true });
  else if (act === "half" && src.z === "pack") splitInPack(src.i);
  else if (act === "use" && src.z === "pack") useHeal(itemAt(src) ?? "");
  else if (act === "drop" && src.z === "pack") dropFromPack(src.i);
}
export type Dst = Src | { z: "themGrid" } | { z: "packGrid" } | { z: "hot"; k: number };
export const parseDst = (k: string): Dst | null =>
  k === "themGrid" || k === "packGrid" ? { z: k } : k.startsWith("hot:") ? { z: "hot", k: +k.slice(4) } : parse(k);
/** a heal you carry can go on a quick slot (ui/hudbar.ts setQuick) */
const bindable = (src: Src) => src.z === "pack" && !!HEALS[itemType(itemAt(src) ?? "")];
const toThem = (d: Dst) => d.z === "them" || d.z === "themGrid";
const toPack = (d: Dst) => d.z === "pack" || d.z === "packGrid";
export function drop(src: Src, dst: Dst, ctrl: boolean, qty?: number) {
  if (dst.z === "hot") return void bindQuick(src, dst.k);
  // onto an exact cell of either grid: that cell (ui/loot-move.ts)
  if (isGridSrc(src) && isGridSrc(dst) && src.z === "pack" && dst.z === "them") {
    const inst = itemAt(src);
    if (inst && !confirmStoryDrop(inst)) return;
  }
  if (isGridSrc(src) && isGridSrc(dst))
    return void moveTo(src, dst, qty ?? (ctrl ? Math.floor(quantity(itemAt(src)!) / 2) || 1 : undefined));
  if (dst.z === "att") return void fitFrom(src, attOf(dst.s)[0]);
  if (dst.z === "gun" && ammoFor(src, gk(dst.s))) return void reloadFrom(gk(dst.s));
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
    if (src.z === "pack" && ctrl) return void splitInPack(src.i);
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
  if (dst.z === "hot") return bindable(src);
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
    if (ammoFor(src, g)) return true;
    return isGun(inst) && (src.z === "pack" || src.z === "them" || src.z === "gun");
  }
  if (dst.z === "fixed") return false;
  if (src.z === "att" || src.z === "gun") return toPack(dst) ? !home() : toThem(dst) && !!L.target;
  if (isGridSrc(src) && isGridSrc(dst))
    return src.z === "pack" || itemDef(itemAt(src) ?? "").kind !== "ammo" || toPack(dst);
  if (dst.z === "slot") {
    const d = equipDef(itemAt(src));
    return !!d && d.slot === dst.s && src.z !== "slot";
  }
  if (toThem(dst)) return !!L.target && (src.z === "pack" || (src.z === "slot" && home()));
  if (toPack(dst)) return src.z === "them" || src.z === "pack" || (src.z === "slot" && !home());
  return false;
}
/** rounds from the pack for gun k's caliber, in a raid (a drop onto the gun reloads it: Duckov SlotDisplay) */
function ammoFor(src: Src, k: 0 | 1) {
  const inst = itemAt(src);
  return (
    !home() &&
    src.z === "pack" &&
    !!inst &&
    itemDef(inst).kind === "ammo" &&
    gunOf(G.save.guns[k]?.inst)?.caliber === itemType(inst)
  );
}
/** ammo dropped on gun k: that gun is drawn if it isn't in hand, and it reloads from the pack */
function reloadFrom(k: 0 | 1) {
  const me = localPlayer();
  if (me.slot !== k && !switchTo(me, k)) return void say("Can't switch guns now", true);
  if (!startReload(me, me.hand.def)) return void say(me.mag >= me.magSize ? "Already full" : "Can't reload now", true);
  say("Reloading");
}
/** take quick slot k's binding off */
export function unbindQuick(k: number) {
  clearQuick(k);
  hud.pack();
  sfx("ui", 0.5);
  L.render();
}
/** put the heal at src on quick slot k (0-5 = slots 3-8) */
export function bindQuick(src: Src, k: number) {
  if (!bindable(src)) return void say("Only heals go on a quick slot", true);
  const inst = itemAt(src)!,
    id = itemType(inst);
  setQuick(k, inst);
  hud.pack(); // the HUD's quick bar redraws on a pack change only
  sfx("pick", 0.6);
  say(`${itemDef(id).name} on ${k + 3}`);
}
