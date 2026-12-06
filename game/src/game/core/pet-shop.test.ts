import { migrate } from "./save";
import { identifySave, validateOwnership } from "./settlement";
import { buyPetFood, petFoodOffer } from "./pet-shop";
import { FOODS } from "./survival-data";
import { own } from "../loot/instances";
import { countItems, unitKeys } from "../loot/stacks";
import { stashCapacity, stashUsed } from "../home/facilities";

function assert(ok: unknown, message: string): asserts ok { if (!ok) throw new Error(message); }
const fresh = () => { const save = identifySave(migrate(null)); save.money = 500; return save; };
{
  const save = fresh(), before = JSON.stringify(save), keys = unitKeys(save.reserved);
  assert(petFoodOffer(save, "coconut").ok, "Available food should be purchasable");
  assert(JSON.stringify(save) === before, "Offer preview must leave the save unchanged");
  const next = buyPetFood(save, "coconut"); assert(next, "Purchase should succeed");
  assert(next.money === save.money - FOODS.coconut.price, "Charge the existing food price exactly once");
  assert(countItems(next.reserved, "coconut") === countItems(save.reserved, "coconut") + 1, "Add one serving to the stash");
  const afterKeys = unitKeys(next.reserved);
  assert(keys.every(key => afterKeys.includes(key)) && afterKeys.length === keys.length + 1, "Keep existing item identities and add one new unit");
  const receipt = next.econ!.ledger.at(-1)!;
  assert(receipt.note === "food:coconut" && receipt.n === -FOODS.coconut.price && unitKeys(receipt.in ?? []).length === 1, "Receipt must identify the paid item");
  assert(JSON.stringify(save) === before, "Purchasing must return a new save without modifying the source");
  validateOwnership(next);
}
{
  const save = fresh(); save.reserved = []; save.locker = [];
  while (stashUsed(save) < stashCapacity(save)) save.reserved.push(own("road_map"));
  const before = JSON.stringify(save);
  assert(!petFoodOffer(save, "banana").ok && buyPetFood(save, "banana") === null, "A full stash must refuse new food");
  assert(JSON.stringify(save) === before, "A full-stash refusal must not charge money or move items");
  save.reserved[0] = own("banana");
  const merged = buyPetFood(save, "banana"); assert(merged, "Allow food to merge into an existing stack when all slots are occupied");
  assert(stashUsed(merged) === stashCapacity(save) && countItems(merged.reserved, "banana") === 2, "Stack merge must not create an extra slot");
  validateOwnership(merged);
}
{
  const save = fresh(); save.money = 0;
  const before = JSON.stringify(save);
  assert(buyPetFood(save, "smoothie") === null && JSON.stringify(save) === before, "Insufficient funds must leave everything unchanged");
  save.money = 500;
  assert(buyPetFood(save, "bandage") === null && buyPetFood(save, "__proto__") === null, "Reject items outside the pet food catalog");
  const inRaid = { ...save, activeRaid: { id: "test" } } as typeof save;
  assert(buyPetFood(inRaid, "banana") === null, "Purchases are available at home only");
}
console.log("PASS pet food purchase: price, exact item provenance and receipt, immutable source, full-stash refusal, stack merging, funds, catalog and raid guards");
