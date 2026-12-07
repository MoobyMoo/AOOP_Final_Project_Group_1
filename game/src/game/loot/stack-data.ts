import { CALIBER_IDS, CALIBERS } from "../combat/calibers";

// SYSTEMS_PORT L03 and STACKING_PORT.md: compact port limits, not literal Duckov capacities (combat/calibers.ts).
// Pickup yields preserve the pre-stacking round economy; capacity must not change loot yield.
export const AMMO_STACKS: Readonly<Record<string, { pickup: number; limit: number }>> = Object.fromEntries(
  CALIBER_IDS.map((id) => [id, { pickup: CALIBERS[id].stack, limit: CALIBERS[id].maxStack }]),
);

// Material IDs and limits are shared with vault progression; see STACKING_PORT.md's full table.
export const ITEM_STACK_LIMITS: Readonly<Record<string, number>> = {
  pet_kibble: 5, pet_biscuit: 5, pet_mix: 5, pet_feast: 5,
  banana: 5,
  coconut: 5,
  vine_rope: 5,
  golden_banana: 3,
  honey_pot: 5,
  old_gear: 5,
  sunset_mango: 5,
  brass_compass: 3,
  smoothie: 3,
  bandage: 3,
  spring: 5,
  meat: 5,
  hide: 5,
  scrap_tin: 5,
  plank: 5,
  paper: 5,
  ink: 5,
  premium_bunch: 5,
  machine_parts: 5,
};
