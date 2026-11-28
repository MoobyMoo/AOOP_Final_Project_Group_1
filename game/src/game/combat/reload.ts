// The reload loop (G1.5 row 20), on Duckov's mechanism from research/duckov-re/POLISH_FINDINGS.md section 12; the
// numbers and the rules are in combat/weapons.ts (CANCEL RULE, RELOAD).
// - "mag": one timer for a top-up or an empty gun; when it completes, the whole missing amount moves from the pack's
//   stacks of the gun's caliber (loot/rounds.ts: rounds are items until they are in a gun).
// - "round": one round per perRound seconds; each completed insert is already in the gun, so a cancel keeps it (the
//   timer and the transfer are separate steps, so an interrupt can never duplicate rounds).
// State for the HUD: player.reloadT (0..1 overall progress, -1 = not reloading), player.reloadTime (seconds for this
// reload), player.mag / player.ammo (loaded / reserve). Events: onReload(fn) gets "start" | "round" | "done" | "cancel"
// | "dry" | "empty". The loop's own state (elapsed, rounds still to insert, the sound set) is hero.reloadLoop
// (combat/gun-in-hand.ts), so each player reloads on its own clock.
import { G, activeCaliber } from "../core/state";
import { drawRounds } from "../loot/rounds";
import { gunReload, gunDry } from "../core/audio";
import type { GunDef } from "./weapons";
import type { Player } from "../core/state";

/** reload-speed gain from gear or skills later (Duckov: time / (1 + gain)); 0 today */
const speedGain = () => 0;

/** start a reload if the gun is not full and the reserve has rounds; returns true if it started */
export function startReload(hero: Player, gun: GunDef): boolean {
  const R = hero.reloadLoop;
  if (hero.reloadT >= 0 || hero.mag >= hero.magSize || hero.ammo <= 0 || hero.useItem) return false;
  R.mode = gun.reloadMode;
  R.need = Math.min(hero.magSize - hero.mag, hero.ammo);
  R.inserted = 0;
  R.elapsed = 0;
  hero.reloadTime = (R.mode === "round" ? R.need * gun.perRound : gun.reload) / (1 + speedGain());
  hero.reloadT = 0;
  R.snd = gun.sound;
  gunReload(R.snd, "open"); // the class's reload sounds (core/audio.ts GUN_KITS)
  return true;
}
/** stop a reload (dash, briefcase, heal, death). "round" mode keeps the rounds already inserted */
export function cancelReload(hero: Player) {
  if (hero.reloadT < 0) return;
  hero.reloadT = -1;
}
export function updateReload(hero: Player, dt: number) {
  const R = hero.reloadLoop;
  if (hero.reloadT < 0) return;
  const before = R.elapsed;
  R.elapsed += dt;
  const T = hero.reloadTime,
    k0 = before / T,
    k1 = R.elapsed / T;
  if (R.mode === "mag") {
    if (k0 < 0.15 && k1 >= 0.15) gunReload(R.snd, "out");
    if (k0 < 0.65 && k1 >= 0.65) gunReload(R.snd, "in");
    if (k0 < 0.85 && k1 >= 0.85) gunReload(R.snd, "close");
    if (k1 >= 1) {
      const cal = activeCaliber(hero);
      hero.mag += cal ? drawRounds(hero, cal, hero.magSize - hero.mag) : 0; // from the pack's stacks
      hero.reloadT = -1;
      return;
    }
  } else {
    const per = T / Math.max(1, R.need);
    while (R.inserted < R.need && R.elapsed >= (R.inserted + 1) * per) {
      if (hero.ammo <= 0 || hero.mag >= hero.magSize) break;
      const cal = activeCaliber(hero);
      if (!cal || !drawRounds(hero, cal, 1)) break; // one round from the pack's stacks
      hero.mag++;
      R.inserted++;
      gunReload(R.snd, "round");
    }
    if (R.inserted >= R.need || hero.ammo <= 0 || hero.mag >= hero.magSize) {
      hero.reloadT = -1;
      if (R.snd.close) gunReload(R.snd, "close");
      return;
    } // a pump racks after loading
  }
  hero.reloadT = Math.min(0.999, k1);
}
/** the trigger on an empty gun: a dry click (at most one per 200 ms) and, on a fresh pull with rounds in reserve, a
 *  reload. click = this attempt should click (a fresh pull, or the first held attempt after the gun ran dry) */
export function emptyTrigger(hero: Player, gun: GunDef, click: boolean, fresh: boolean): boolean {
  const R = hero.reloadLoop;
  if (click && G.time - R.lastDry >= 0.2) {
    R.lastDry = G.time;
    gunDry(gun.sound);
  }
  if (hero.ammo > 0) return fresh && startReload(hero, gun);
  return false;
}
