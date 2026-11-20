// SYSTEMS_PORT L03 and STACKING_PORT.md: compact port limits, not literal Duckov capacities.
// Pickup yields preserve the pre-stacking round economy; capacity must not change loot yield.
export const AMMO_STACKS: Readonly<Record<string, { pickup: number; limit: number }>> = {
  ammo45: { pickup: 8, limit: 40 },
  ammo_rifle: { pickup: 15, limit: 40 },
  ammo_shell: { pickup: 6, limit: 20 },
  ammo_sniper: { pickup: 5, limit: 20 },
  ammo_plasma: { pickup: 6, limit: 20 },
};

// Material IDs and limits are shared with vault progression; see STACKING_PORT.md's full table.
export const ITEM_STACK_LIMITS: Readonly<Record<string, number>> = {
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
