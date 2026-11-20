// Wearing and fitting from the loot screen (code-health D, split from ui/loot-actions.ts): gear on and off, from the
// pack or the locker, and guns and attachments in and out of their slots.
import { G } from "../core/state";
import { equipDef, isEquip } from "../loot/equipment";
import { equipFromLocker, equipFromPack, unequip } from "../loot/equipment-actions";
import { sfx } from "../core/audio";
import { save } from "../core/save";
import { isAttachment } from "../loot/attachments";
import { unfit } from "../combat/gunstats";
import { takeGun } from "../combat/arsenal";
import { L, attOf, gear, home, isKingpin, say, type Entry, type Src } from "./loot-state";
import { localPlayer } from "../core/players";
import { changed, fitFrom, gunFrom, isGun, packFull, packRoom, putBack } from "./loot-fit";

/** the locker: taking a piece means wearing it (or fitting it, or slinging a gun) */
export function wearFromLocker(e: Entry, i: number) {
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
// ---------------------------------------------------------------- gear
export function wearFromPack(i: number): boolean {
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
export function takeOff(slot: WearSlotKey): boolean {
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
export function unfitTo(s: string, where: "pack" | "them"): boolean {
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
export function gunOut(k: 0 | 1, where: "pack" | "them"): boolean {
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
