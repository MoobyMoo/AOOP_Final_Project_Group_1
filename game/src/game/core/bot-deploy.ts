// The prepared bot opens the Express confirm first, then uses the same storage moves as Tab.
import { carriedWeight } from "../actors/carry";
import { gunOf } from "../combat/guns";
import { PLAYER } from "../combat/weapons";
import { openStash } from "../home/vault-panel";
import { gearStats } from "../loot/equipment";
import { itemType } from "../loot/instances";
import { itemDef } from "../loot/items";
import { packCells, packList } from "../loot/pack-cells";
import { countItems, quantity, stackLimit } from "../loot/stacks";
import { moveTo } from "../ui/loot-move";
import { themCells } from "../ui/loot-state";
import { closeLoot } from "../ui/lootview";
import { BOT_POLICY } from "./bot-policy";
import { G, type Player } from "./state";

const CALIBER = "ammo45";

/** Add the shopped reserve within the load and slot limits. Leave spare rounds in the stash. */
export function packPreparedAmmo(player: Player) {
  if (!G.save.guns.some((slot) => gunOf(slot?.inst)?.caliber === CALIBER)) return;
  const limit = PLAYER.maxWeight + 4 * G.save.upgrades.pack + gearStats(player.gear).maxWeight;
  const weightRoom = Math.floor((limit - carriedWeight(player)) / itemDef(`${CALIBER}~1`).weight!);
  let needed = Math.min(
    BOT_POLICY.boss.resupplyAmmo - countItems(packList(player), CALIBER),
    countItems(G.save.reserved, CALIBER),
    weightRoom,
  );
  if (needed <= 0) return;

  openStash();
  try {
    while (needed > 0) {
      const stash = themCells();
      const from = stash.findIndex((inst) => inst && itemType(inst) === CALIBER);
      const pack = packCells(player);
      const matching = pack.findIndex(
        (inst) => inst && itemType(inst) === CALIBER && quantity(inst) < stackLimit(inst),
      );
      const to = matching >= 0 ? matching : pack.indexOf(null);
      if (from < 0 || to < 0) break;

      const source = stash[from]!;
      const room = stackLimit(source) - (pack[to] ? quantity(pack[to]) : 0);
      const rounds = Math.min(needed, room, quantity(source));
      if (!moveTo({ z: "them", i: from }, { z: "pack", i: to }, rounds)) break;
      needed -= rounds;
    }
  } finally {
    closeLoot();
  }
}
