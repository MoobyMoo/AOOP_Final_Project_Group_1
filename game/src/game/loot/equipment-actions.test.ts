import { G, V, type Enemy } from "../core/state";
import { migrate } from "../core/save";
import { BOUND_KIT, gearStats, repairCost } from "./equipment";
import {
  collectEquipment,
  drainEquipmentEvents,
  equipFromLocker,
  equipFromPack,
  heardEnemies,
  interruptEquip,
  loseWornEquipment,
  protectPlayerHit,
  refreshEquipment,
  repair,
  repairAll,
  restoreBoundKit,
  sellEquip,
  stash,
  unequip,
  updateEquipment,
} from "./equipment-actions";
import { localPlayer } from "../core/players";

let checks = 0;
function assert(ok: boolean, message: string) {
  checks++;
  if (!ok) throw new Error(message);
}
function resetState() {
  const me = localPlayer();
  G.save = migrate(null);
  me.gear = { ...BOUND_KIT };
  me.pack = [];
  G.scene = "raid";
  me.alive = true;
  me.rollT = -1;
  me.useItem = null;
  me.zipping = null;
  me.equipping = null;
  me.equipmentEvents = [];
  refreshEquipment(me);
}
resetState();
assert(localPlayer().packSlots === 10, "the player's authored base starts at ten pack slots");
assert(
  collectEquipment(localPlayer(), "hardhat#73") === "packed" && localPlayer().gear.head === "bowler",
  "pickup does not replace bound gear",
);
assert(equipFromPack(localPlayer(), 0), "start a pack equip");
updateEquipment(localPlayer(), 0.99);
assert(localPlayer().gear.head === "bowler" && localPlayer().pack.length === 1, "one second equip, no early mutation");
interruptEquip(localPlayer());
updateEquipment(localPlayer(), 2);
assert(
  localPlayer().pack[0] === "hardhat#73" && localPlayer().gear.head === "bowler",
  "interruption conserves item and starter",
);
assert(equipFromPack(localPlayer(), 0), "retry equip");
updateEquipment(localPlayer(), 1);
assert(
  localPlayer().gear.head === "hardhat#73" && localPlayer().pack.length === 0 && G.save.locker.includes("bowler"),
  "bound replacement returns home",
);
localPlayer().pack = ["pot_helmet#37"];
assert(equipFromPack(localPlayer(), 0), "swap non-bound gear");
updateEquipment(localPlayer(), 1);
assert(
  localPlayer().gear.head === "pot_helmet#37" && localPlayer().pack[0] === "hardhat#73",
  "swap preserves both conditions",
);
localPlayer().pack = ["leaf_vest"];
assert(equipFromPack(localPlayer(), 0), "start body equip");
assert(
  protectPlayerHit(localPlayer(), 12, false) === 12 &&
    localPlayer().equipping === null &&
    localPlayer().pack[0] === "leaf_vest",
  "hit interrupts before equipment change",
);
localPlayer().gear = { ...BOUND_KIT, head: "hardhat#1", face: "goggles#1", body: "warden_vest#1" };
const headArmor = gearStats(localPlayer().gear).headArmor;
assert(
  protectPlayerHit(localPlayer(), 18, true) === Math.round((18 * 2) / (headArmor + 2)),
  "critical uses combined head armor before breaking",
);
assert(
  localPlayer().gear.head === "hardhat#0" &&
    localPlayer().gear.face === "goggles#0" &&
    localPlayer().gear.body === "warden_vest#1",
  "critical wears both protective head pieces only",
);
assert(
  drainEquipmentEvents(localPlayer()).some((event) => event.message === "Helmet cracked!"),
  "HUD break event",
);
assert(
  protectPlayerHit(localPlayer(), 18, false) === 5 && localPlayer().gear.body === "warden_vest#0",
  "body armor protects breaking hit",
);
assert(protectPlayerHit(localPlayer(), 18, false) === 18, "broken body no longer protects");
resetState();
localPlayer().gear.ears = null;
assert(collectEquipment(localPlayer(), "walkman") === "equipping", "empty slot auto-equip uses the same timer");
updateEquipment(localPlayer(), 1);
assert(localPlayer().gear.ears === "walkman" && localPlayer().pack.length === 0, "empty slot equipment completes");
localPlayer().gear.back = "bigpack";
refreshEquipment(localPlayer());
localPlayer().pack = Array(11).fill("banana");
assert(
  localPlayer().packSlots === 20 && !unequip(localPlayer(), "back"),
  "capacity-reducing unequip cannot delete overflow",
);
localPlayer().pack = [];
assert(unequip(localPlayer(), "back"), "unequip non-bound backpack");
updateEquipment(localPlayer(), 1);
assert(
  localPlayer().pack[0] === "bigpack" && localPlayer().gear.back === null && localPlayer().packSlots === 10,
  "unequip occupies one pack slot",
);
resetState();
localPlayer().gear.head = "hardhat#42";
const lost = loseWornEquipment(localPlayer());
assert(
  lost.length === 1 &&
    lost[0] === "hardhat#42" &&
    localPlayer().gear.face === "shades" &&
    localPlayer().gear.body === "suit",
  "death transfers found worn gear and retains bound pieces",
);
G.save.locker.push("bowler");
restoreBoundKit(localPlayer());
assert(
  localPlayer().gear.head === "bowler" && !G.save.locker.includes("bowler"),
  "home starter restored without duplication",
);
assert(
  !equipFromLocker(localPlayer(), 0) &&
    !repair(localPlayer(), "face") &&
    !stash(localPlayer(), 0) &&
    sellEquip(0) === 0 &&
    repairAll(localPlayer()) === 0,
  "home APIs reject raid calls",
);
G.scene = "bunker";
G.save.gear = { ...localPlayer().gear };
G.save.locker = ["hardhat#50", "hardhat#50"];
assert(
  equipFromLocker(localPlayer(), 1) && G.save.gear.head === "hardhat#50" && G.save.locker.includes("hardhat#50"),
  "locker indices distinguish identical instances",
);
G.save.money = 0;
assert(!repair(localPlayer(), "head") && G.save.gear.head === "hardhat#50", "unaffordable repair is atomic");
G.save.money = 100;
const cost = repairCost("hardhat#50");
assert(
  repair(localPlayer(), "head") && G.save.money === 100 - cost && G.save.gear.head === "hardhat",
  "slot repair deducts exact cost",
);
const saleIndex = G.save.locker.indexOf("hardhat#50"),
  beforeSale = G.save.money;
assert(sellEquip(saleIndex) === 30 && G.save.money === beforeSale + 30, "condition-scaled sale");
const boundIndex = G.save.locker.indexOf("bowler"),
  count = G.save.locker.length;
assert(sellEquip(boundIndex) === 0 && G.save.locker.length === count, "bound starter cannot be sold");
localPlayer().pack = ["leaf_vest#60"];
assert(
  stash(localPlayer(), 0) && !localPlayer().pack.length && G.save.locker.includes("leaf_vest#60"),
  "stash moves instance into locker",
);
G.save.money = 0;
assert(
  repairAll(localPlayer()) === 0 && G.save.locker.includes("leaf_vest#60"),
  "repair-all checks total affordability",
);
G.save.money = 1000;
assert(
  repairAll(localPlayer()) === repairCost("leaf_vest#60") && G.save.locker.includes("leaf_vest"),
  "repair-all includes locker",
);
assert(
  unequip(localPlayer(), "body") && G.save.gear.body === null && migrate(G.save).gear.body === null,
  "empty modern body slot survives migration",
);
G.scene = "raid";
localPlayer().gear.ears = "walkman";
localPlayer().pp = V(0, 0);
G.enemies = [
  { id: 1, p: V(17, 0), vel: V(1, 0), down: false },
  { id: 2, p: V(19, 0), vel: V(1, 0), down: false },
  { id: 3, p: V(1, 0), vel: V(0, 0), down: false },
  { id: 4, p: V(1, 0), vel: V(1, 0), down: true },
] as Enemy[];
assert(
  heardEnemies(localPlayer()).length === 1 && heardEnemies(localPlayer())[0].id === 1,
  "hearing reports only moving living enemies in range",
);
G.scene = "bunker";
assert(!heardEnemies(localPlayer()).length, "no stale hearing markers at home");
resetState();
localPlayer().gear.head = "bowler@worn";
G.save.locker = ["bowler@stored"];
localPlayer().pack = ["hardhat#73@found"];
assert(equipFromPack(localPlayer(), 0), "equip over identified legacy bound duplicate");
updateEquipment(localPlayer(), 1);
assert(
  G.save.locker.includes("bowler@worn") && G.save.locker.includes("bowler@stored"),
  "distinct bound instances return home without type deduplication",
);
resetState();
console.log(`Equipment actions self-test: PASS (${checks} checks)`);
