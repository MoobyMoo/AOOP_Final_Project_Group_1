import { migrate } from "../core/save";
import { ownedItems, beginRaid, settleRaid, identifySave, claimDelivery } from "../core/settlement";
import { own } from "../loot/instances";
import { unitKeys } from "../loot/stacks";
import { stashCapacity } from "./facilities";

let checks = 0;
function check(ok: boolean, message: string) {
  checks++;
  if (!ok) throw new Error(message);
}

const player = migrate(null);
check(stashCapacity(player) === 32, "new vault has the H04 32-slot source default");
player.base.items.push({ uid: 1, def: "shelf", x: -8, z: 4, r: 0 });
check(stashCapacity(player) === 62, "first shelf adds 30 rather than eight slots");
player.base.levels = { shelf: 2 };
check(stashCapacity(player) === 92, "second shelf level adds another 30 slots");
player.base.levels.shelf = 3;
check(stashCapacity(player) === 122, "third shelf level adds another 30 slots");
player.base.items.push({ uid: 2, def: "stash", x: -4, z: 4, r: 0 });
check(stashCapacity(player) === 172, "first safe-deposit wall adds 50 slots");
player.base.items.push({ uid: 3, def: "stash", x: 0, z: 4, r: 0 });
check(stashCapacity(player) === 222, "second safe-deposit wall adds 50 slots");
player.quests!.unlocks.push("stash:trust");
check(stashCapacity(player) === 228, "the existing quest shelf remains a separate six-slot reward");
check(stashCapacity(migrate(null)) === 32, "storage upgrades remain per save, not shared across players");

const legacy = identifySave(migrate(null));
legacy.locker = Array.from({ length: 24 }, () => own("hardhat#37"));
legacy.delivery = Array.from({ length: 8 }, () => own("pot_helmet#61"));
const identities = unitKeys(ownedItems(legacy)).sort().join();
const expanded = identifySave(migrate(legacy));
claimDelivery(expanded);
check(expanded.locker.length === 32 && !expanded.delivery?.length, "expanded legacy storage claims incoming gear");
check(unitKeys(ownedItems(expanded)).sort().join() === identities, "legacy expansion preserves every owned unit");

const loot = Array.from({ length: 27 }, () => own("oar"));
const home = identifySave(migrate(null));
const raid = beginRaid(home, "large-pack-pouch", loot, home.gear);
const bonked = settleRaid(raid, "bonked", 2);
check(bonked.settlements!.at(-1)!.kept.length === 2, "a bigger backpack still protects only two pouch slots");
// the 25 oars outside the pouch, plus the Kingpin: a bonk-out now loses the guns too (2026-11-29 death rule)
check(
  bonked.satchel?.items.filter((i) => i.startsWith("oar")).length === 25 &&
    bonked.satchel.items.length === 25 + home.guns.filter(Boolean).length,
  "the remaining bigger-pack haul goes to the recoverable satchel, with the guns",
);
console.log(`Storage capacity self-test: PASS (${checks} checks)`);
