import { FOODS, SURVIVAL } from "./survival-data";

export type SurvivalState = {
  energy: number;
  water: number;
  tickRemainder: number;
  zeroSeconds: number;
  damageRemainder: number;
  warnedEnergy: boolean;
  warnedWater: boolean;
};
export function freshSurvival(): SurvivalState {
  return {
    energy: SURVIVAL.max,
    water: SURVIVAL.max,
    tickRemainder: 0,
    zeroSeconds: 0,
    damageRemainder: 0,
    warnedEnergy: false,
    warnedWater: false,
  };
}
export function sanitizeSurvival(value: unknown): SurvivalState {
  const state = freshSurvival();
  if (!value || typeof value !== "object") return state;
  const raw = value as Record<string, unknown>;
  for (const key of ["energy", "water", "tickRemainder", "zeroSeconds", "damageRemainder"] as const) {
    const number = raw[key];
    const limit =
      key === "tickRemainder" ? SURVIVAL.tick : key === "damageRemainder" ? SURVIVAL.damageInterval : Infinity;
    if (typeof number !== "number" || !Number.isFinite(number) || number < 0 || number >= limit) continue;
    state[key] = key === "energy" || key === "water" ? Math.min(SURVIVAL.max, number) : number;
  }
  state.warnedEnergy = raw.warnedEnergy === true;
  state.warnedWater = raw.warnedWater === true;
  return state;
}
export function tickSurvival(state: SurvivalState, dt: number, inRaid: boolean): number {
  if (!inRaid || !Number.isFinite(dt) || dt <= 0) return 0;
  state.tickRemainder += dt;
  const ticks = Math.floor((state.tickRemainder + 1e-9) / SURVIVAL.tick);
  state.tickRemainder = Math.max(0, state.tickRemainder - ticks * SURVIVAL.tick);
  let damage = 0;
  for (let tick = 0; tick < ticks; tick++) {
    const wasEmpty = state.energy <= 0;
    state.energy = Math.max(0, state.energy - SURVIVAL.energyPerMinute / 60);
    state.water = Math.max(0, state.water - SURVIVAL.waterPerMinute / 60);
    if (!wasEmpty) continue;
    state.zeroSeconds += SURVIVAL.tick;
    if (state.zeroSeconds <= SURVIVAL.damageAfter) continue;
    state.damageRemainder += SURVIVAL.tick;
    if (state.damageRemainder < SURVIVAL.damageInterval) continue;
    state.damageRemainder -= SURVIVAL.damageInterval;
    damage++;
  }
  return damage;
}
export function recoverSurvival(state: SurvivalState): void {
  state.energy = Math.max(SURVIVAL.homeFloor, state.energy);
  state.water = Math.max(SURVIVAL.homeFloor, state.water);
  state.zeroSeconds = 0;
  state.damageRemainder = 0;
  state.warnedEnergy = false;
  state.warnedWater = false;
}
export function survivalRecovery(state: SurvivalState): number {
  const hunger =
    state.energy > 0
      ? 1
      : state.zeroSeconds >= SURVIVAL.sustainedAfter
        ? SURVIVAL.sustainedRecovery
        : SURVIVAL.hungerRecovery;
  return Math.min(hunger, state.water > 0 ? 1 : SURVIVAL.thirstRecovery);
}
export function survivalMovement(state: SurvivalState): number {
  return state.water > 0 ? 1 : SURVIVAL.thirstMovement;
}
export function survivalEffects(state: SurvivalState) {
  return {
    recovery: survivalRecovery(state),
    movement: survivalMovement(state),
  };
}
export function restorePreview(state: SurvivalState, type: string) {
  const food = FOODS[type];
  const energy = Math.min(SURVIVAL.max - state.energy, food?.energy ?? 0);
  const water = Math.min(SURVIVAL.max - state.water, food?.water ?? 0);
  return {
    energy,
    water,
    wastedEnergy: (food?.energy ?? 0) - energy,
    wastedWater: (food?.water ?? 0) - water,
  };
}
export function restoreSurvival(state: SurvivalState, type: string) {
  const restored = restorePreview(state, type);
  state.energy += restored.energy;
  state.water += restored.water;
  if (state.energy > 0) {
    state.zeroSeconds = 0;
    state.damageRemainder = 0;
  }
  if (state.energy > SURVIVAL.warning) state.warnedEnergy = false;
  if (state.water > SURVIVAL.warning) state.warnedWater = false;
  return restored;
}
export function survivalWarning(state: SurvivalState): string | null {
  if ((state.energy > SURVIVAL.warning || state.warnedEnergy) && (state.water > SURVIVAL.warning || state.warnedWater))
    return null;
  const low = [];
  if (state.energy <= SURVIVAL.warning && !state.warnedEnergy) low.push("Energy");
  if (state.water <= SURVIVAL.warning && !state.warnedWater) low.push("Water");
  if (state.energy <= SURVIVAL.warning) state.warnedEnergy = true;
  if (state.water <= SURVIVAL.warning) state.warnedWater = true;
  return low.length ? `${low.join(" and ")} low` : null;
}
export function survivalDamage(hp: number, damage: number, tutorial: boolean, raids: number): number {
  const floor = tutorial || raids < SURVIVAL.protectedRaids ? 1 : 0;
  return Math.max(0, Math.min(damage, hp - floor));
}
