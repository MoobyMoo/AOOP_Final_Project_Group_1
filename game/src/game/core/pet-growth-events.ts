import { petGrowthStage, type Pet } from "./pets";
export function createPetGrowthObserver() {
  let scope: string | null = null, previous = new Map<string, Pet>();
  return (pets: readonly Pet[], key: string) => {
    const fresh = scope !== key; scope = key;
    const events = pets.flatMap(after => {
      const before = previous.get(after.species);
      return !fresh && before && after.xp >= before.xp && petGrowthStage(after).index > petGrowthStage(before).index
        ? [{ before, after: { ...after } }] : [];
    });
    previous = new Map(pets.map(pet => [pet.species, { ...pet }]));
    return events;
  };
}
