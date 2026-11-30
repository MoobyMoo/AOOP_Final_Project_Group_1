// The bot's policy: the thresholds it plays by and its shopping rule (data and pure rules; core/bot.ts plays).
// tools/botrun.mjs reads BOT_POLICY, preparedResupply and botResupply from a bundle of this module.
import { HEALS } from "../combat/weapons";
import { AMMO_BUNDLE } from "../combat/calibers";

export const BOT_POLICY = {
  supplies: { ordinaryHealing: HEALS.smoothie.heal, preparedHealing: 80, preparedRounds: 96 },
  demo: { baseContainers: 8, containersPerGreed: 8, returnSeconds: 165 },
  full: { baseContainers: 3, containersPerGreed: 9, returnSeconds: 270 },
  // G1.5 boss pass: an 800 HP plated foreman takes about 130-170 Kingpin rounds, so the bot commits at 112 rounds
  // and shops to 168 (was 64 and 96); it may stretch the return timer finishFightSeconds to end a fight it started
  boss: {
    minGreed: 0.75,
    ammo: 112,
    resupplyAmmo: 168,
    healing: 60,
    healthFraction: 0.8,
    combatHealingFraction: 0.4,
    containers: 8,
    areas: 3,
    unpreparedContainers: 8,
    unpreparedMelee: true,
    preparedEscortFirst: true,
    preparedRangedDodge: true,
    approachRange: 40,
    safetyMargin: 2,
    finishFightSeconds: 60,
    routeReturnSeconds: 240,
  },
  melee: { approachRange: 9, mobileWildRange: 8, stamina: 20 },
  navigation: { repairStep: 0.125, repairNodes: 6000, bridgeCells: 3, recoveryCells: 6 },
} as const;
type SupplyStock = { rounds: number; healing: number; money: number; freeSlots: number };
type SupplyPrices = { ammo8: number; smoothie: number };
type SupplyAction = "buyAmmo" | "buySmoothie";
/** @public tools/botrun.mjs calls it from a bundle of this module */
export function preparedResupply(stock: SupplyStock, prices: SupplyPrices): SupplyAction[] {
  const plan: ("buyAmmo" | "buySmoothie")[] = [];
  let money = stock.money;
  let healing = stock.healing;
  let rounds = stock.rounds;
  let space = stock.freeSlots;
  while (
    healing < BOT_POLICY.supplies.preparedHealing &&
    space > 0 &&
    prices.smoothie > 0 &&
    money >= prices.smoothie
  ) {
    plan.push("buySmoothie");
    healing += HEALS.smoothie.heal;
    space--;
    money -= prices.smoothie;
  }
  while (rounds < BOT_POLICY.boss.resupplyAmmo && prices.ammo8 > 0 && money >= prices.ammo8) {
    plan.push("buyAmmo");
    rounds += AMMO_BUNDLE.rounds;
    money -= prices.ammo8;
  }
  return plan;
}
export function botResupply(stock: SupplyStock, prices: SupplyPrices, profile: string | null): SupplyAction[] {
  if (profile === "prepared") return preparedResupply(stock, prices);
  if (profile === "unprepared") return [];
  const needsMedicine = stock.healing < BOT_POLICY.supplies.ordinaryHealing;
  const canBuy = stock.freeSlots > 0 && prices.smoothie > 0 && stock.money >= prices.smoothie;
  return needsMedicine && canBuy ? ["buySmoothie"] : [];
}
