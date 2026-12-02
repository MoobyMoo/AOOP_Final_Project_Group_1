import type { SaveV1 } from "../contracts";
import { countItems, takeUnits } from "../loot/stacks";
import { debit, note } from "./wallet";
import { challengeDay } from "./daily-challenges";
export const PET_SPECIES = {
  fox: { name: "Trail Fox", ability: "Restores a little stamina while following you.", color: "#dc9257" },
  owl: { name: "Scout Owl", ability: "Reveals nearby moving enemies through enhanced hearing.", color: "#a899cd" },
  turtle: { name: "Guardian Turtle", ability: "Reduces incoming combat damage.", color: "#78a875" },
} as const;
export type PetSpecies = keyof typeof PET_SPECIES;
export type Pet = { species: PetSpecies; name: string; xp: number; hunger: number };
export type PetState = { companions: Pet[]; active: PetSpecies | null; trialDay?: string };
export const PET_FOOD = { banana: { hunger: 20, xp: 6 }, coconut: { hunger: 25, xp: 8 }, sunset_mango: { hunger: 35, xp: 12 }, smoothie: { hunger: 45, xp: 16 } };
export const petLevel = (pet: Pet) => Math.min(10, 1 + Math.floor(Math.sqrt(pet.xp / 40)));
export const petStage = (pet: Pet) => petLevel(pet) >= 6 ? "Adult" : petLevel(pet) >= 3 ? "Young" : "Baby";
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
  return { companions, active: companions.some((p) => p.species === value.active) ? value.active! : null,
    ...(typeof value.trialDay === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trialDay) ? { trialDay: value.trialDay } : {}) };
}
export const activePet = (save: SaveV1) => save.pets?.companions.find((pet) => pet.species === save.pets?.active) ?? null;
let soloAssists = true;
let previousKills = 0;
export function beginPetRaid(solo: boolean) { soloAssists = solo; previousKills = 0; }
export function petPower(save: SaveV1, species: PetSpecies) {
  const pet = activePet(save);
  return soloAssists && pet?.species === species && pet.hunger > 0
    ? (1 + (petLevel(pet) - 1) * .15) * Math.min(1, pet.hunger / 20) : 0;
}
export function stepPetNeeds(save: SaveV1, dt: number, kills: number) {
  const pet = activePet(save);
  if (pet) {
    pet.hunger = Math.max(0, pet.hunger - dt * .08);
    if (pet.hunger > 0 && kills > previousKills) pet.xp = Math.min(100000, pet.xp + (kills - previousKills) * 5);
  }
  previousKills = kills;
}
export function rewardPetRaid(save: SaveV1, successful: boolean) {
  const pet = activePet(save);
  if (pet && pet.hunger > 0) pet.xp = Math.min(100000, pet.xp + (successful ? 30 : 5));
}
export function rewardPetTrial(save: SaveV1) {
  if (save.activeRaid || save.pets?.trialDay === challengeDay()) return null;
  const next = structuredClone(save);
  next.pets = sanitizePets(next.pets);
  const pet = activePet(next);
  if (!pet || pet.hunger < 20) return null;
  pet.xp = Math.min(100000, pet.xp + 120);
  pet.hunger -= 20;
  next.pets.trialDay = challengeDay();
  return next;
}
export function adoptPet(save: SaveV1, species: string) {
  if (!Object.hasOwn(PET_SPECIES, species) || save.activeRaid) return null;
  const pets = sanitizePets(save.pets);
  if (pets.companions.some((p) => p.species === species)) return null;
  const next = structuredClone(save);
  if (pets.companions.length && !debit(next, "pet", 150, { note: `adopt:${species}` })) return null;
  const kind = species as PetSpecies;
  pets.companions.push({ species: kind, name: PET_SPECIES[kind].name, xp: 0, hunger: 100 });
  pets.active = kind; next.pets = pets;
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
  const meal = PET_FOOD[food as keyof typeof PET_FOOD];
  pet.hunger = Math.min(100, pet.hunger + meal.hunger); pet.xp += meal.xp;
  note(next, "pet", { out: consumed, note: `feed:${species}` });
  return next;
}
