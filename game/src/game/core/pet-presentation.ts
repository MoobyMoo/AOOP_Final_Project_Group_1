import type { PetSpecies } from "./pets";
let meal: { species: PetSpecies; until: number } | null = null;
export const beginPetMeal = (species: PetSpecies) => { meal = { species, until: performance.now() + 2600 }; };
export const petMeal = () => meal && performance.now() < meal.until ? meal : null;
