// The HUD's vitals (code-health D, split from ui/hud.ts): health, ammo, the pack, the weapon slots, the quick bar
// and the carried load.
import { drawAmmo, drawHealth, drawLoad, drawQuick, drawWeapons } from "./hudbar";
import { localPlayer } from "../core/players";
import { hs } from "./hud-state";

/** the gun slots and the ammo block over the gun in hand (ui/hudbar.ts) */
export function hudWeapons() {
  if (hs.bar && drawWeapons(hs.bar)) hs.lastRl = ""; // the reload strip lives in the slot just redrawn
}
export function hudHealth() {
  const me = localPlayer();
  if (!hs.bar) return;
  drawHealth(hs.bar, me.hp, me.maxHp);
  if (hs.lastHp >= 0 && me.hp < hs.lastHp) {
    // a hit shakes the capsule (restart the animation)
    hs.bar.hp.classList.remove("shake");
    void hs.bar.hp.offsetWidth;
    hs.bar.hp.classList.add("shake");
  }
  hs.lastHp = me.hp;
}
export function hudAmmo() {
  if (!hs.bar) return;
  hudWeapons();
  drawAmmo(hs.bar);
}
export function hudPack() {
  hudBar();
}
/** quick slots 3-8 and the weight chip */
export function hudBar() {
  if (!hs.bar) return;
  drawQuick(hs.bar);
  drawLoad(hs.bar);
}
export function hudLoad() {
  if (hs.bar) drawLoad(hs.bar);
}
