import { migrate } from "../core/save";
import { inventoryFill } from "./inventory-metrics";
import { own, withCount } from "./instances";

const save = migrate(null);
save.reserved = [withCount(own("banana"), 5)];
save.locker = [own("hardhat")];
save.delivery = [own("plank")];
const fill = inventoryFill([withCount(own("banana"), 5), own("bandage")], 10, save);
if (fill.packUsed !== 2 || fill.packCapacity !== 10) {
  throw new Error("pack fill measures occupied slots, not stack units or pouch-protected units");
}
if (fill.stashUsed !== 2 || fill.deliverySlots !== 1 || fill.stashCapacity < fill.stashUsed) {
  throw new Error("stash fill includes gear, and reports delivery overflow separately");
}
if (inventoryFill([], 12, save).packUsed !== 0) {
  throw new Error("inventory metrics read the supplied player inventory");
}
console.log("Inventory fill self-test: PASS (3 checks)");
