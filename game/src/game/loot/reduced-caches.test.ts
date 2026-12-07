import { rollContainer } from "./containers";
import { supplyCacheLoot } from "./supply-cache-loot";
import { seedEnemyInventory, type LootEnemy } from "./bodies";
import { countItems } from "./stacks";
import { gunOf } from "../combat/guns";
import { CALIBERS } from "../combat/calibers";
const assert = (ok: unknown, message: string) => { if (!ok) throw new Error(message); };
for (const roll of [0, .25, .5, .75, .999999]) {
  for (const kind of ["supply", "medical"] as const) {
    const items = supplyCacheLoot(kind, () => roll);
    assert(items.length === 1, "A random cache should provide one item rather than three bundled rewards");
    if (items[0].startsWith("ammo45")) assert(countItems(items, "ammo45") === 6, "A random ammo top-up must be limited to six rounds");
  }
  for (const type of ["weapon", "food", "parts", "trash", "sack"] as const) {
    const items = rollContainer(type, () => roll);
    assert(items.length >= 1 && items.length <= 2, "Ordinary resource crates must remain useful but contain at most two rolls");
  }
  for (const type of ["medical", "lunchbox", "toolbox", "medcabinet", "jacket"] as const)
    assert(rollContainer(type, () => roll).length === 1, "Small supply containers should give one roll");
  const ammo = rollContainer("ammo", () => roll);
  assert(ammo.length >= 2 && ammo.length <= 3, "Ammo tins should no longer grant six or seven stacks");
}
const enemy: LootEnemy = { kind: "bandit", down: false, carry: [], stolen: [] };
seedEnemyInventory(enemy, () => .5, { weapon: "kingpin45", pockets: ["firstaid", "brass_compass"] });
assert(countItems(enemy.carry, "kingpin45") === 1 && countItems(enemy.carry, "firstaid") === 1 && countItems(enemy.carry, "brass_compass") === 1, "Enemy weapon and pockets must remain intact");
const gun = gunOf("kingpin45")!;
assert(countItems(enemy.carry, gun.caliber) === gun.mag + CALIBERS[gun.caliber].stack, "Enemy carried ammunition must keep its original quantity");
console.log("PASS reduced caches: single random top-ups, smaller ordinary boxes and ammo tins, unchanged enemy weapon medical valuables and ammunition");
