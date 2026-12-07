import { migrate } from "./save";
import { identifySave, validateOwnership } from "./settlement";
import { buyPetFood, petFoodOffer } from "./pet-shop";
import { PET_FOOD, feedPet } from "./pets";
import { own } from "../loot/instances";
import { countItems, unitKeys } from "../loot/stacks";
import { stashCapacity, stashUsed } from "../home/facilities";
import { FOODS } from "./survival-data";
import { HEALS } from "../combat/weapons";

function assert(ok: unknown, message: string): asserts ok { if (!ok) throw new Error(message); }
const fresh = () => { const save = identifySave(migrate(null)); save.money = 500; return save; };
{
  const save = fresh(), before = JSON.stringify(save), keys = unitKeys(save.reserved);
  assert(petFoodOffer(save, "pet_biscuit").ok, "Available food should be purchasable");
  assert(JSON.stringify(save) === before, "Offer preview must leave the save unchanged");
  const next = buyPetFood(save, "pet_biscuit"); assert(next, "Purchase should succeed");
  assert(next.money === save.money - PET_FOOD.pet_biscuit.price, "Charge the existing food price exactly once");
  assert(countItems(next.reserved, "pet_biscuit") === countItems(save.reserved, "pet_biscuit") + 1, "Add one serving to the stash");
  const afterKeys = unitKeys(next.reserved);
  assert(keys.every(key => afterKeys.includes(key)) && afterKeys.length === keys.length + 1, "Keep existing item identities and add one new unit");
  const receipt = next.econ!.ledger.at(-1)!;
  assert(receipt.note === "food:pet_biscuit" && receipt.n === -PET_FOOD.pet_biscuit.price && unitKeys(receipt.in ?? []).length === 1, "Receipt must identify the paid item");
  assert(JSON.stringify(save) === before, "Purchasing must return a new save without modifying the source");
  validateOwnership(next);
}
{
  const save = fresh(); save.reserved = []; save.locker = [];
  while (stashUsed(save) < stashCapacity(save)) save.reserved.push(own("road_map"));
  const before = JSON.stringify(save);
  assert(!petFoodOffer(save, "pet_kibble").ok && buyPetFood(save, "pet_kibble") === null, "A full stash must refuse new food");
  assert(JSON.stringify(save) === before, "A full-stash refusal must not charge money or move items");
  save.reserved[0] = own("pet_kibble");
  const merged = buyPetFood(save, "pet_kibble"); assert(merged, "Allow food to merge into an existing stack when all slots are occupied");
  assert(stashUsed(merged) === stashCapacity(save) && countItems(merged.reserved, "pet_kibble") === 2, "Stack merge must not create an extra slot");
  validateOwnership(merged);
}
{
  const save = fresh(); save.money = 0;
  const before = JSON.stringify(save);
  assert(buyPetFood(save, "pet_feast") === null && JSON.stringify(save) === before, "Insufficient funds must leave everything unchanged");
  save.money = 500;
  assert(buyPetFood(save, "bandage") === null && buyPetFood(save, "__proto__") === null, "Reject items outside the pet food catalog");
  const inRaid = { ...save, activeRaid: { id: "test" } } as typeof save;
  assert(buyPetFood(inRaid, "pet_kibble") === null, "Purchases are available at home only");
}
console.log("PASS pet food purchase: price, exact item provenance and receipt, immutable source, full-stash refusal, stack merging, funds, catalog and raid guards");
{
  const save = fresh();
  save.pets = { companions: [{ species: "fox", name: "Fox", hunger: 50, xp: 0 }], eggs: [], active: "fox" };
  save.reserved.push(own("banana"), own("coconut"));
  const before = JSON.stringify(save);
  for (const food of ["banana", "coconut", "sunset_mango", "smoothie"]) {
    assert(feedPet(save, "fox", food) === null && buyPetFood(save, food) === null, "Character food must not be sold or fed as pet food");
  }
  assert(JSON.stringify(save) === before, "Rejected character food must keep original inventory and companion state");
  for (const type of Object.keys(PET_FOOD)) assert(!FOODS[type] && !HEALS[type], "Pet meals cannot restore player health or survival meters");
  const bought = buyPetFood(save, "pet_kibble"); assert(bought, "Buy dedicated companion food");
  const fed = feedPet(bought, "fox", "pet_kibble"); assert(fed, "Feed purchased companion food");
  assert(fed.pets!.companions[0].hunger === 70 && fed.pets!.companions[0].xp === 6, "Apply dedicated meal benefits once");
  assert(countItems(fed.reserved, "pet_kibble") === 0 && countItems(fed.reserved, "banana") === countItems(save.reserved, "banana"), "Consume only companion food");
  validateOwnership(fed);
  assert(countItems(migrate(fed).reserved, "coconut") === countItems(save.reserved, "coconut"), "Old character food must survive save loading unchanged");
}
