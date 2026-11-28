// TWO GUN SLOTS AND THE BRIEFCASE (Moo 2026-11-15: "Duckov has two weapon slots, we should too"). Duckov's model,
// recovered in research/duckov-re/POLISH_FINDINGS.md 17 "Weapon slots and classes":
//  - three weapon slots: gun 1 (key 1), gun 2 (key 2), melee (V). Either gun slot takes any gun class.
//  - pressing the held slot's key does nothing; the wheel cycles 1 -> 2 (Duckov: Left/Right arrows, or the wheel when
//    its ScrollWheelBehaviour option is "Weapon"; Moo asked for the wheel). Ours skips melee in the cycle: our V is an
//    instant briefcase swing over the gun, not a held weapon (G1 design), so there is nothing to hold.
//  - a draw takes the gun's `draw` (0.15 s for the Kingpin, Duckov's holdStadyTime; longer for long guns): the new gun
//    cannot fire until then; scatter resets on draw.
//  - switching is allowed when idle or reloading only (CanEditInventory): melee, dash, healing and equipping block it.
//    A switch cancels the reload and loses its progress; single-round inserts already done stay in the gun.
//  - each gun keeps its own loaded rounds (Duckov stores them on the gun item): player.loaded[slot].
//  - pickup fills the first empty gun slot (1, then 2), then the pack; it never swaps the gun in hand.
// Rounds are pack stacks (loot/rounds.ts); a gun's loaded rounds are a count. A gun leaving its slot unloads into the
// pack, and guns come home unloaded: their rounds become stash stacks (loot/rounds-home.ts).
import { G } from "../core/state";
import { GUNS, gunId } from "./guns";
import { CALIBER_IDS, noRounds, type Caliber } from "./calibers";
import { cancelReload } from "./reload";
import { refreshGun, gunDefOf } from "./gunstats";
import { resetHandling } from "./handling";
import { EMPTY_GUN } from "../loot/attachments";
import { sfx } from "../core/audio";
import { drawRounds, returnRounds } from "../loot/rounds";
import type { GunSlot, GunView } from "../contracts";
import type { Player } from "../core/state";

/** seconds after a draw before the gun in hand is live: the gun's own `draw` (Duckov ItemAgentHolder.holdStadyTime
 *  is 0.15 for every gun; the Kingpin keeps it) */
export const drawTime = (hero: Player) => hero.hand.arm.draw;
/** the view factory (main.ts sets it once the gun models are loaded; tests leave it null) */
export const arsenalHooks = {
  createView: null as null | ((id: string) => GunView),
  changed: null as null | (() => void),
};
/** put the model of the gun in hand on the right hand (or hide it for an empty slot) */
export function mountActiveGun(hero: Player) {
  const gs = G.save?.guns?.[hero.slot],
    id = gunId(gs?.inst) ?? "";
  if (hero.rig && arsenalHooks.createView) {
    if (id && id !== hero.gunViewId) {
      const old = hero.gun;
      const view = arsenalHooks.createView(id);
      if (old?.root.parent) old.root.parent.remove(old.root);
      hero.rig.sockets.handR.add(view.root);
      hero.gun = view;
      hero.gunViewId = id;
    }
    if (hero.gun) hero.gun.root.visible = !!id && G.scene === "raid";
  }
  refreshGun(hero);
}
/** can the player switch now (Duckov CanEditInventory: only idle or reloading) */
const canSwitch = (hero: Player) => hero.alive && hero.meleeT < 0 && hero.rollT < 0 && !hero.useItem && !hero.equipping;
/** draw the gun in slot k. Returns false if it is already in hand, empty, or switching is blocked */
export function switchTo(hero: Player, k: 0 | 1): boolean {
  if (k === hero.slot || !G.save.guns[k] || !canSwitch(hero)) return false;
  cancelReload(hero); // Duckov: the reload clock lives on the old hand agent; its progress is lost
  hero.slot = k;
  hero.drawT = 0;
  hero.burstLeft = 0;
  hero.fireCd = Math.max(hero.fireCd, 0);
  mountActiveGun(hero);
  resetHandling(hero);
  sfx("slide");
  arsenalHooks.changed?.();
  return true;
}
/** the wheel: the other gun slot, if it holds a gun */
export function cycleGun(hero: Player, dir: 1 | -1): boolean {
  void dir;
  return switchTo(hero, hero.slot === 0 ? 1 : 0);
}
/** is the gun in hand still being drawn */
export const drawing = (hero: Player) => hero.drawT < drawTime(hero);

/** a fresh, empty gun slot for an instance */
const slotFor = (inst: string): GunSlot => ({ inst, atts: { ...EMPTY_GUN } });
/** the first empty gun slot (Duckov TryPlug emptyOnly: primary, then secondary), or -1 */
export const freeGunSlot = (): -1 | 0 | 1 => (!G.save.guns[0] ? 0 : !G.save.guns[1] ? 1 : -1);
/** a found gun goes into the first empty slot, empty of rounds (ours: guns spawn unloaded, so no round appears
 *  without a source in the ledger). Returns the slot, or -1 when both are full (the caller packs it) */
export function equipFound(hero: Player, inst: string): -1 | 0 | 1 {
  const free = freeGunSlot();
  if (free === -1) return -1;
  placeGun(hero, free, inst);
  return free;
}
/** unload slot k: its rounds go back to the pack as a stack (loot/rounds.ts); returns the rounds moved */
export function unloadSlot(hero: Player, k: 0 | 1): number {
  const def = gunDefOf(G.save.guns[k]?.inst),
    n = hero.loaded[k];
  hero.loaded[k] = 0;
  if (!def || n <= 0) return 0;
  return returnRounds(hero, def.caliber, n);
}
/** take the gun out of slot k (the caller puts the gun and the returned attachments somewhere). Its rounds go to the
 *  reserve, its attachments come off with it (ours: a gun outside a slot carries no parts; Duckov keeps them on) */
export function takeGun(hero: Player, k: 0 | 1): { inst: string; atts: string[] } | null {
  const gs = G.save.guns[k];
  if (!gs) return null;
  if (k === hero.slot) cancelReload(hero);
  unloadSlot(hero, k);
  const atts = Object.values(gs.atts).filter((a): a is string => !!a);
  G.save.guns[k] = null;
  if (k === hero.slot && G.save.guns[k === 0 ? 1 : 0]) {
    hero.slot = k === 0 ? 1 : 0;
    hero.drawT = 0;
  }
  mountActiveGun(hero);
  arsenalHooks.changed?.();
  return { inst: gs.inst, atts };
}
/** put a gun instance into slot k (must be empty) */
export function placeGun(hero: Player, k: 0 | 1, inst: string) {
  if (G.save.guns[k]) throw new Error("gun slot occupied");
  G.save.guns[k] = slotFor(inst);
  hero.loaded[k] = 0;
  if (!G.save.guns[hero.slot] || k === hero.slot) {
    hero.slot = k;
    hero.drawT = 0;
  }
  mountActiveGun(hero);
  arsenalHooks.changed?.();
}
/** swap the two slots' contents (the Tab screen's drag from one gun slot to the other) */
export function swapSlots(hero: Player) {
  cancelReload(hero);
  const g = G.save.guns;
  [g[0], g[1]] = [g[1], g[0]];
  [hero.loaded[0], hero.loaded[1]] = [hero.loaded[1], hero.loaded[0]];
  hero.slot = hero.slot === 0 ? 1 : 0; // the gun in hand stays in hand
  mountActiveGun(hero);
  arsenalHooks.changed?.();
}
/** raid start, once the raid owns the loadout (core/raid.ts): load each gun from the pack's stacks of its caliber */
export function loadForRaid(hero: Player) {
  for (const k of [0, 1] as const) {
    hero.loaded[k] = 0;
    const def = gunDefOf(G.save.guns[k]?.inst);
    if (!def) continue;
    hero.slot = k;
    refreshGun(hero); // the slot's real capacity with its attachments
    hero.loaded[k] = drawRounds(hero, def.caliber, hero.magSize);
  }
  hero.slot = G.save.guns[0] ? 0 : G.save.guns[1] ? 1 : 0;
  hero.drawT = 9;
  hero.burstLeft = 0;
}
/** the rounds held as a count, per caliber: only what is loaded in the two guns (the pack's rounds are items, which
 *  the settlement checkpoint counts with the pack) */
export function fillHeldRounds(hero: Player, out: Record<Caliber, number>): Record<Caliber, number> {
  for (let i = 0; i < CALIBER_IDS.length; i++) out[CALIBER_IDS[i]] = 0;
  for (let k = 0; k < 2; k++) {
    const def = gunDefOf(G.save.guns[k]?.inst);
    if (def) out[def.caliber] += hero.loaded[k];
  }
  return out;
}
export function heldRounds(hero: Player): Record<Caliber, number> {
  return fillHeldRounds(hero, noRounds());
}
// the tools' handle; dev/legacy-g.ts adds the gun moves and state() bound to the local player
(globalThis as unknown as { __arsenal: object }).__arsenal = {
  defs: () => GUNS,
};
