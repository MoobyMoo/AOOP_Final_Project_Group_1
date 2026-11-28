// SYSTEMS_PORT C07, MODS_FINDINGS section 6; owner correction on November 16, 2026; homeFloor 100 (home fills both
// meters), Moo 2026-11-28: "their energy and water should be filled when they are in the bunker".
export const SURVIVAL = {
  max: 100,
  energyPerMinute: 2.5,
  waterPerMinute: 3,
  homeFloor: 100,
  warning: 25,
  tick: 1,
  hungerRecovery: 0.75,
  sustainedRecovery: 0.5,
  sustainedAfter: 30,
  thirstRecovery: 0.5,
  thirstMovement: 0.9,
  damageAfter: 60,
  damageInterval: 4,
  protectedRaids: 2,
  botPrepareBelow: 75,
  botUseBelow: 25,
} as const;

// Owner food range 15–25 for small servings, 35 for large servings; existing smoothie heal is unchanged.
export const FOODS: Record<string, { energy: number; water: number; time: number; slow: number; price: number }> = {
  banana: { energy: 20, water: 0, time: 1.6, slow: 0.35, price: 15 },
  coconut: { energy: 5, water: 25, time: 2, slow: 0.35, price: 20 },
  sunset_mango: { energy: 25, water: 15, time: 1.8, slow: 0.35, price: 24 },
  honey_pot: { energy: 35, water: 5, time: 2.4, slow: 0.35, price: 24 },
  smoothie: { energy: 20, water: 35, time: 2.4, slow: 0.6, price: 18 },
};
