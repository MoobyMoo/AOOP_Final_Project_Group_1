import type { SaveV1 } from "../contracts";
import { countItems, takeUnits } from "../loot/stacks";
import { debit, note } from "./wallet";
import { challengeDay } from "./daily-challenges";
import { PET_FOOD } from "../loot/pet-food-data";
export { PET_FOOD } from "../loot/pet-food-data";
export const PET_SPECIES = {
  fox: { name: "Trail Fox", ability: "Restores a little stamina while following you.", color: "#dc9257" },
  owl: { name: "Scout Owl", ability: "Reveals nearby moving enemies through enhanced hearing.", color: "#a899cd" },
  turtle: { name: "Guardian Turtle", ability: "Reduces incoming combat damage.", color: "#78a875" },
} as const;
export type PetSpecies = keyof typeof PET_SPECIES;
export type Pet = { species: PetSpecies; name: string; xp: number; hunger: number };
export const PET_HUNGER_PER_SECOND = .08;
export const petSupportForecast = (pet: Pet) => ({ weakenedIn: Math.max(0,Math.ceil((pet.hunger-20)/PET_HUNGER_PER_SECOND)), restingIn: Math.max(0,Math.ceil(pet.hunger/PET_HUNGER_PER_SECOND)) });
export type PetEgg = { species: PetSpecies; xp: number };
export type PetState = { companions: Pet[]; eggs: PetEgg[]; active: PetSpecies | null; trialDay?: string };
export const PET_EGGS = { fox: { price: 80, xp: 100 }, owl: { price: 120, xp: 150 }, turtle: { price: 150, xp: 200 } };
export const PET_EXTRACTION_XP = 30;
export const petLevel = (pet: Pet) => Math.min(10, 1 + Math.floor(Math.sqrt(pet.xp / 40)));
export const PET_GROWTH_STAGES = [
  { name: "Hatchling", level: 1, xp: 0, size: .58 },
  { name: "Baby", level: 2, xp: 40, size: .70 },
  { name: "Juvenile", level: 4, xp: 360, size: .84 },
  { name: "Young", level: 6, xp: 1000, size: 1 },
  { name: "Adult", level: 8, xp: 1960, size: 1.14 },
] as const;
export function petGrowthStage(pet: Pet) {
  const index = PET_GROWTH_STAGES.reduce((last, stage, i) => pet.xp >= stage.xp ? i : last, 0);
  const i = Math.max(0, index), current = PET_GROWTH_STAGES[i], next = PET_GROWTH_STAGES[i + 1] ?? null;
  const progress = next ? Math.max(0, Math.min(1, (pet.xp - current.xp) / (next.xp - current.xp))) : 1;
  return { index: i, current, next, progress, xpNeeded: next ? Math.max(0, next.xp - pet.xp) : 0,
    size: current.size + ((next?.size ?? current.size) - current.size) * progress };
}
export const petStage = (pet: Pet) => petGrowthStage(pet).current.name;
export const companionPower = (pet: Pet, level = petLevel(pet)) =>
  (1 + (level - 1) * .15) * Math.min(1, Math.max(0, pet.hunger) / 20);
export function petGrowthPreview(pet: Pet) {
  const level = petLevel(pet), next = Math.min(10, level + 1);
  const effect = (power: number) => pet.species === "fox" ? `${(power * 2).toFixed(2)} stamina / second`
    : pet.species === "owl" ? `+${(power * 6).toFixed(1)} m hearing range`
    : `${(Math.min(.3, power * .08) * 100).toFixed(1)}% combat damage reduction`;
  return { level, next, xpNeeded: level >= 10 ? 0 : Math.max(0, 40 * level * level - pet.xp),
    current: effect(companionPower(pet)), upcoming: effect(companionPower(pet, next)) };
}
export function sanitizePets(raw: unknown): PetState {
  const value = raw && typeof raw === "object" ? raw as Partial<PetState> : {};
  const seen = new Set<string>();
  const companions: Pet[] = (Array.isArray(value.companions) ? value.companions : []).slice(0, 3).flatMap((pet) => {
    if (!pet || !Object.hasOwn(PET_SPECIES, pet.species) || seen.has(pet.species)) return [];
    seen.add(pet.species);
    return [{ species: pet.species, name: typeof pet.name === "string" ? pet.name.trim().slice(0, 24) || PET_SPECIES[pet.species].name : PET_SPECIES[pet.species].name,
      xp: Number.isSafeInteger(pet.xp) && pet.xp >= 0 ? Math.min(100000, pet.xp) : 0,
      hunger: Number.isFinite(pet.hunger) ? Math.max(0, Math.min(100, pet.hunger)) : 100 }];
  });
  const eggs: PetEgg[] = (Array.isArray(value.eggs) ? value.eggs : []).slice(0, 3).flatMap((egg) => {
    if (!egg || !Object.hasOwn(PET_SPECIES, egg.species) || seen.has(egg.species)) return [];
    seen.add(egg.species);
    return [{ species: egg.species, xp: Number.isFinite(egg.xp) ? Math.max(0, Math.min(PET_EGGS[egg.species].xp, Math.floor(egg.xp))) : 0 }];
  });
  return { companions, eggs, active: companions.some((p) => p.species === value.active) ? value.active! : null,
    ...(typeof value.trialDay === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trialDay) ? { trialDay: value.trialDay } : {}) };
}
export const activePet = (save: SaveV1) => save.pets?.companions.find((pet) => pet.species === save.pets?.active) ?? null;
let soloAssists = true;
let previousKills = 0;
export const PET_TRAVEL_TRAINING = { seconds: 12, xp: 2, cap: 40 } as const;
let travelSeconds=0, travelXp=0;
export function beginPetRaid(solo: boolean) { soloAssists = solo; previousKills = 0; travelSeconds=travelXp=0; }
export function petPower(save: SaveV1, species: PetSpecies) {
  const pet = activePet(save);
  return soloAssists && pet?.species === species && pet.hunger > 0
    ? companionPower(pet) : 0;
}
export function petAbilityStatus(save: SaveV1, swimming = false) {
  const pet=activePet(save);if(!pet)return null;
  const mode=!soloAssists?"Solo only":pet.hunger<=0?"Resting":swimming&&pet.species==="fox"?"Paused in deep water":pet.hunger<20?"Weakened":"Active";
  return {pet,mode,effect:mode==="Active"||mode==="Weakened"?petGrowthPreview(pet).current:"No active bonus",
    reason:!soloAssists?"Companion bonuses are disabled in co-op.":pet.hunger<=0?"Feed dedicated pet food at the vault to restore the ability.":swimming&&pet.species==="fox"?"Fox stamina support resumes on land; it cannot extend swimming time.":pet.hunger<20?"Below 20 hunger, strength decreases with hunger.":"Following you with full ability strength."};
}
export function stepPetNeeds(save: SaveV1, dt: number, kills: number, distance = 0) {
  const pet = activePet(save);
  if (pet) {
    pet.hunger = Math.max(0, pet.hunger - dt * PET_HUNGER_PER_SECOND);
    if (pet.hunger > 0 && kills > previousKills) pet.xp = Math.min(100000, pet.xp + (kills - previousKills) * 5);
    if(pet.hunger>0 && distance>.001 && distance<=Math.max(0,dt)*12 && travelXp<PET_TRAVEL_TRAINING.cap) {
      travelSeconds+=Math.max(0,Math.min(1,dt));
      while(travelSeconds>=PET_TRAVEL_TRAINING.seconds && travelXp<PET_TRAVEL_TRAINING.cap) {
        travelSeconds-=PET_TRAVEL_TRAINING.seconds;travelXp+=PET_TRAVEL_TRAINING.xp;
        pet.xp=Math.min(100000,pet.xp+PET_TRAVEL_TRAINING.xp);
      }
    }
  }
  if (kills > previousKills) for (const egg of save.pets?.eggs ?? []) egg.xp = Math.min(PET_EGGS[egg.species].xp, egg.xp + (kills - previousKills) * 5);
  previousKills = kills;
}
export function rewardPetRaid(save: SaveV1, successful: boolean) {
  const pet = activePet(save);
  if (pet && pet.hunger > 0) pet.xp = Math.min(100000, pet.xp + (successful ? PET_EXTRACTION_XP : 5));
  for (const egg of save.pets?.eggs ?? []) egg.xp = Math.min(PET_EGGS[egg.species].xp, egg.xp + (successful ? PET_EXTRACTION_XP : 5));
}
export function rewardPetTrial(save: SaveV1) {
  if (!petTrialEligibility(save).ok) return null;
  const next = structuredClone(save);
  next.pets = sanitizePets(next.pets);
  const pet = activePet(next);
  if ((!pet || pet.hunger < 20) && !next.pets.eggs.length) return null;
  if (pet && pet.hunger >= 20) { pet.xp = Math.min(100000, pet.xp + 120); pet.hunger -= 20; }
  for (const egg of next.pets.eggs) egg.xp = Math.min(PET_EGGS[egg.species].xp, egg.xp + 120);
  next.pets.trialDay = challengeDay();
  return next;
}
export function petTrialEligibility(save: SaveV1) {
  if(save.activeRaid) return {ok:false,reason:"Return to the vault before starting a companion trial."};
  const pets = sanitizePets(save.pets), pet = pets.companions.find(p=>p.species===pets.active);
  if(pets.trialDay===challengeDay()) return {ok:false,reason:"Today's trial reward is claimed. Available again at Taipei midnight."};
  if(!pets.eggs.some(e=>e.xp<PET_EGGS[e.species].xp) && (!pet || pet.hunger<20)) return {ok:false,reason:"Select a companion with at least 20 hunger, or bring an egg that still needs incubation XP."};
  return {ok:true,reason:"Reward available: 120 XP for incubating eggs and the fed active companion. Companion training costs 20 hunger."};
}
export function buyPetEgg(save: SaveV1, species: string) {
  if (!Object.hasOwn(PET_SPECIES, species) || save.activeRaid) return null;
  const pets = sanitizePets(save.pets);
  if (pets.companions.some((p) => p.species === species) || pets.eggs.some((egg) => egg.species === species)) return null;
  const next = structuredClone(save);
  const kind = species as PetSpecies;
  if (!debit(next, "pet", PET_EGGS[kind].price, { note: `egg:${species}` })) return null;
  pets.eggs.push({ species: kind, xp: 0 }); next.pets = pets;
  return next;
}
export function hatchPetEgg(save: SaveV1, species: string) {
  if (save.activeRaid) return null;
  const pets = sanitizePets(save.pets);
  const egg = pets.eggs.find((entry) => entry.species === species);
  if (!egg || egg.xp < PET_EGGS[egg.species].xp) return null;
  const next = structuredClone(save);
  pets.eggs = pets.eggs.filter((entry) => entry !== egg);
  pets.companions.push({ species: egg.species, name: PET_SPECIES[egg.species].name, hunger: 100, xp: 0 });
  pets.active = egg.species; next.pets = pets;
  note(next, "pet", { note: `hatch:${species}` });
  return next;
}
export function feedPet(save: SaveV1, species: string, food: string) {
  if (!Object.hasOwn(PET_FOOD, food) || save.activeRaid) return null;
  const next = structuredClone(save);
  next.pets = sanitizePets(next.pets);
  const pet = next.pets.companions.find((p) => p.species === species);
  if (!pet || pet.hunger >= 100) return null;
  const sources = [next.pack ?? [], next.reserved, next.delivery ?? []];
  const source = sources.find((items) => countItems(items, food) > 0);
  if (!source) return null;
  const consumed = takeUnits(source, food, 1);
  const preview = petFeedingPreview(pet, food as keyof typeof PET_FOOD);
  pet.hunger = preview.hunger; pet.xp = preview.xp;
  note(next, "pet", { out: consumed, note: `feed:${species}` });
  return next;
}

export function petFeedingPreview(pet: Pet, food: keyof typeof PET_FOOD) {
  const meal = PET_FOOD[food], full = pet.hunger >= 100;
  const hunger = Math.min(100, pet.hunger + (full ? 0 : meal.hunger));
  const xp = Math.min(100000, pet.xp + (full ? 0 : meal.xp));
  return { hunger, xp, gained: hunger - pet.hunger, wasted: Math.max(0, meal.hunger - (hunger - pet.hunger)),
    xpGain: xp - pet.xp, level: petLevel({ ...pet, xp }) };
}
export function recommendedPetFood(pet: Pet, supplies: readonly string[]) {
  if(pet.hunger >= 100) return null;
  return (Object.keys(PET_FOOD) as (keyof typeof PET_FOOD)[]).filter(id => countItems(supplies,id)>0)
    .sort((a,b) => petFeedingPreview(pet,a).wasted-petFeedingPreview(pet,b).wasted || petFeedingPreview(pet,b).gained-petFeedingPreview(pet,a).gained)[0] ?? null;
}
