// What the hero carries and how heavy that is (Duckov's weight states: light, normal, heavy, over): the pack, worn
// gear, both guns with their parts and every round. The controller (actors/player.ts) slows a heavy hero; the HUD
// and the loot screen show the load.
import { G, type Player } from "../core/state";
import { PLAYER } from "../combat/weapons";
import { itemDef } from "../loot/tables";
import { SLOTS, equipDef, gearStats } from "../loot/equipment";

/** kg carried: the pack, worn gear, both guns with their parts, and every round (0.02 kg each, loaded or loose) */
export function carriedWeight(hero: Player) {
  let w =
    hero.pack.reduce((a, id) => a + (itemDef(id).weight ?? 1), 0) +
    SLOTS.reduce((total, slot) => total + (equipDef(hero.gear[slot])?.weight ?? 0), 0);
  for (const gs of G.save.guns)
    if (gs) {
      w += itemDef(gs.inst).weight ?? 0;
      for (const a of Object.values(gs.atts)) if (a) w += itemDef(a).weight ?? 0;
    }
  const rounds = Object.values(hero.reserve).reduce((a, b) => a + b, 0) + hero.loaded[0] + hero.loaded[1];
  return w + rounds * 0.02;
}
export function weightState(hero: Player) {
  const r = hero.weight / (PLAYER.maxWeight + 4 * G.save.upgrades.pack + gearStats(hero.gear).maxWeight),
    w = PLAYER.weight;
  return r > 1 ? "over" : r > w.heavy ? "heavy" : r <= w.light ? "light" : "normal";
}
