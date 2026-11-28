// What the hero carries and how heavy that is (Duckov's weight states: light, normal, heavy, over): the pack, worn
// gear, both guns with their parts and every round. The controller (actors/player.ts) slows a heavy hero; the HUD
// and the loot screen show the load.
import { G, type Player } from "../core/state";
import { PLAYER } from "../combat/weapons";
import { itemDef } from "../loot/items";
import { SLOTS, equipDef, gearStats } from "../loot/equipment";
import { packList } from "../loot/pack-cells";

/** kg carried: the pack (its rounds among it), worn gear, both guns with their parts and their loaded rounds */
export function carriedWeight(hero: Player) {
  let w = 0;
  const pack = packList(hero); // the home pack in the vault
  for (let i = 0; i < pack.length; i++) w += itemDef(pack[i]).weight ?? 1;
  for (let i = 0; i < SLOTS.length; i++) w += equipDef(hero.gear[SLOTS[i]])?.weight ?? 0;
  for (let i = 0; i < G.save.guns.length; i++) {
    const gs = G.save.guns[i];
    if (!gs) continue;
    w += itemDef(gs.inst).weight ?? 0;
    for (const slot in gs.atts) {
      const a = gs.atts[slot as keyof typeof gs.atts];
      if (a) w += itemDef(a).weight ?? 0;
    }
  }
  // the pack's rounds weigh as items above (0.02 kg each, loot/items.ts); the guns' loaded rounds here
  return w + (hero.loaded[0] + hero.loaded[1]) * 0.02;
}
export function weightState(hero: Player) {
  const r = hero.weight / (PLAYER.maxWeight + 4 * G.save.upgrades.pack + gearStats(hero.gear).maxWeight),
    w = PLAYER.weight;
  return r > 1 ? "over" : r > w.heavy ? "heavy" : r <= w.light ? "light" : "normal";
}
