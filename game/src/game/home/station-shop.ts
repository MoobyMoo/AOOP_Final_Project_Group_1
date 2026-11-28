// Sal's shop (code-health D, split from home/bunker.ts): his rows under his jobs (food, ammo, heals, and stock that
// grows with jobs), buying, and the vault's supplies (eating and drinking before a raid). PRICES are the economy sim's
// (loot/tables.ts PRICES; gate: a median first raid buys one upgrade, all three take 4 raids).
import { roundsAtHome } from "../loot/rounds-home";
import { suppliesHtml, buyFood } from "./supplies";
import { usefulConsumable, completeUse } from "../core/consumables";
import { FOODS } from "../core/survival-data";
import { AMMO_BUNDLE } from "../combat/calibers";
import { itemType, own } from "../loot/instances";
import { G } from "../core/state";
import { sfx } from "../core/audio";
import { save } from "../core/save";
import { floatText } from "../../fx";
import { PRICES as LOOT_PRICES } from "../loot/tables";
import { itemDef } from "../loot/items";
import { stashCapacity, stashUsed } from "./facilities";
import { unlocked } from "../core/quests";
import { debit } from "../core/wallet";
import { isLockerItem } from "../core/settlement";
import { localPlayer } from "../core/players";
import { vault } from "./vault-port";
import { stations, room } from "./bunker-state";
import { atFac } from "./vault-room";
import { money, showPanel } from "./vault-panel";
import { iconHtml } from "../ui/itemicon";
import { payLabel } from "../ui/paylabel";

// prices from Sol's economy sim (loot/tables.ts PRICES; gate: a median first raid buys one upgrade, all three take 4
// raids)
export const PRICES = {
  mag: LOOT_PRICES.upgrades.mag,
  pack: LOOT_PRICES.upgrades.pack,
  heart: LOOT_PRICES.upgrades.heart,
  ammo8: LOOT_PRICES.ammo8,
  bandage: LOOT_PRICES.bandage,
  smoothie: LOOT_PRICES.smoothie,
};
/** Sal's shop rows (under his jobs once he's moved in). Stock grows with his and the Radio Operator's jobs
 *  (SYSTEMS_PORT E01: quest-unlocked stock): first-aid kits, then hard hats */
const STOCK = [
  {
    key: "stock:firstaid",
    item: "firstaid",
    price: 60,
    name: "Jungle first-aid kit",
    small: "Heals a lot. Dial told me to stock it",
  },
  {
    key: "stock:hardhat",
    item: "hardhat",
    price: 90,
    name: "Hard hat",
    small: "Head armor 1.5. Lifted off the foreman's payroll",
  },
  // G1.5 row 51: parts and guns earned through jobs (priced above what the Fence pays: no buy-and-flip)
  {
    key: "stock:att_sight_holo",
    item: "att_sight_holo",
    price: shopPrice("att_sight_holo"),
    name: "Banana Dot Sight",
    small: "A red-dot sight. The Rum Runners trade them for flares",
  },
  {
    key: "stock:att_muzzle_comp",
    item: "att_muzzle_comp",
    price: shopPrice("att_muzzle_comp"),
    name: "Peel Compensator",
    small: "Less kick. Off Knucklebark's armoury",
  },
  {
    key: "stock:peel_sprayer",
    item: "peel_sprayer",
    price: shopPrice("peel_sprayer"),
    name: "Peel Sprayer",
    small: "The Peel Gang's SMG. Dial heard where they keep the spares",
  },
  {
    key: "stock:hostile_takeover",
    item: "hostile_takeover",
    price: shopPrice("hostile_takeover"),
    name: "Hostile Takeover (blueprint)",
    small: "Sal's gunsmith makes one to order. Heavy, loud, on-brand",
  },
];
function shopPrice(id: string) {
  return Math.max(40, Math.round((itemDef(id).value * 1.5) / 10) * 10 + 20);
}
/** Sal's shop: ammo, heals and his stock (a full stash refuses what takes a slot) */
export function shopAct(a: string): boolean {
  const sv = G.save;
  const buy = (cost: number, grow: number, f: () => void) => {
    if (sv.money < cost) {
      sfx("nope");
      return;
    }
    if (grow && stashUsed(sv) + grow > stashCapacity(sv)) {
      sfx("nope");
      floatText("Stash full", atFac("sal"), "#ffb648", 24);
      return;
    }
    if (!debit(sv, "shop", cost)) {
      sfx("nope");
      return;
    }
    f();
    save(sv);
    sfx("buy");
    money();
    const st = stations.find((s) => s.id === "sal");
    if (st) vault.open(st);
  };
  if (a === "buyAmmo") {
    buy(PRICES.ammo8, 0, () => {
      sv.ammo[AMMO_BUNDLE.caliber] += AMMO_BUNDLE.rounds;
    });
    return true;
  }
  if (a === "buyBandage") {
    buy(PRICES.bandage, 1, () => {
      sv.reserved.push("bandage");
    });
    return true;
  }
  if (a === "buySmoothie") {
    buy(PRICES.smoothie, 1, () => {
      sv.reserved.push("smoothie");
    });
    return true;
  }
  if (a.startsWith("buyStock:")) {
    const r = STOCK.find((q) => q.item === a.slice(9));
    if (r && unlocked(sv, r.key))
      buy(r.price, 1, () => {
        if (isLockerItem(r.item)) sv.locker.push(own(r.item));
        else sv.reserved.push(own(r.item));
      });
    return true;
  }
  return false;
}
export function foodAction(action: string): void {
  const me = localPlayer();
  const type = action.split(":")[2];
  if (action === "food:cancel") me.useItem = null;
  else if (action.startsWith("food:buy:")) {
    if (!buyFood(G.save, type)) {
      sfx("nope");
      return;
    }
    save(G.save);
    money();
    sfx("buy");
  } else if (action.startsWith("food:use:")) {
    if (me.useItem || !FOODS[type] || !usefulConsumable(type, G.save.survival, 100, 100)) return;
    const inst = G.save.reserved.find((item) => itemType(item) === type);
    if (!inst) return;
    me.useItem = { id: inst, t: 0, time: FOODS[type].time };
    sfx("ui");
  }
  showPanel(suppliesHtml(G.save, !!me.useItem), "supplies");
}

export function salShopHtml() {
  const sv = G.save;
  if (!sv.salMovedIn) return "";
  // UI v6 phase 2 (less text): each row's small line says only what the item does
  const food = (t: string) =>
    [FOODS[t].energy ? `Energy +${FOODS[t].energy}` : "", FOODS[t].water ? `water +${FOODS[t].water}` : ""]
      .filter(Boolean)
      .join(", ");
  return `<h4>Sal's shop</h4><div class="rows">
    ${["banana", "coconut"]
      .map(
        (type) =>
          `<div class="row"><b>${itemDef(type).name}</b>` +
          `<small>${food(type)}</small>` +
          `<button class="act" data-a="food:buy:${type}">${payLabel("Buy", FOODS[type].price)}</button></div>`,
      )
      .join("")}
    <div class="row"><b>8 rounds of .45</b><small>You have ${roundsAtHome(sv, "ammo45")}</small><button class="act" data-a="buyAmmo">${payLabel("Buy", PRICES.ammo8)}</button></div>
    <div class="row"><b>Banana-leaf bandage</b><small>Heals 15, quick</small><button class="act" data-a="buyBandage">${payLabel("Buy", PRICES.bandage)}</button></div>
    <div class="row"><b>Banana smoothie</b><small>Heals 40, slow</small><button class="act" data-a="buySmoothie">${payLabel("Buy", PRICES.smoothie)}</button></div>
    ${STOCK.map((r) => (unlocked(sv, r.key) ? `<div class="row"><b>${iconHtml(r.item, 26)} ${r.name}</b><small>${r.small}</small><button class="act" data-a="buyStock:${r.item}">${payLabel("Buy", r.price)}</button></div>` : "")).join("")}</div>
    ${STOCK.some((r) => !unlocked(sv, r.key)) ? `<div class="dim" style="margin-top:8px">More stock after jobs</div>` : ""}`;
}
export function stepSupplies(dt: number): void {
  const me = localPlayer();
  const use = me.useItem;
  if (!use) return;
  if (me.intent.roll || me.intent.cancel) {
    me.useItem = null;
    return;
  }
  use.t += dt;
  const status = document.querySelector(".supply-use");
  if (status) status.textContent = `Using ${itemDef(use.id).name}: ${use.t.toFixed(1)}/${use.time}s`;
  if (use.t < use.time) return;
  const result = completeUse(G.save.reserved, use.id, G.save.survival, 100, 100, 1);
  me.useItem = null;
  if (result) {
    save(G.save);
    sfx("heal");
    money();
  }
  if (room.panel?.classList.contains("supplies")) showPanel(suppliesHtml(G.save, false), "supplies");
}
