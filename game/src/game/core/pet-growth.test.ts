import { PET_GROWTH_STAGES, petGrowthStage, petLevel, companionPower, sanitizePets, type Pet } from "./pets";
const assert = (ok: unknown, message: string) => { if (!ok) throw new Error(message); };
const pet: Pet = { species: "fox", name: "Pip", xp: 0, hunger: 100 };
for (const [i, stage] of PET_GROWTH_STAGES.entries()) {
  const at = { ...pet, xp: stage.xp };
  assert(petGrowthStage(at).index === i && petLevel(at) === stage.level, "life stage starts at its actual level threshold");
  if (i) assert(petGrowthStage({ ...at, xp: at.xp - 1 }).index === i - 1, "stage boundary does not advance early");
  const hungry = { ...at, hunger: 0 };
  assert(petGrowthStage(hungry).index === i && companionPower(hungry) === 0, "hunger affects ability but never reverses age");
}
for (let xp = 1; xp <= 3300; xp++) assert(petGrowthStage({ ...pet, xp }).size >= petGrowthStage({ ...pet, xp: xp - 1 }).size, "body grows smoothly without shrinking at boundaries");
const adult = petGrowthStage({ ...pet, xp: 100000 });
assert(adult.next === null && adult.progress === 1 && adult.xpNeeded === 0, "fully grown pets have no unreachable next stage");
const migrated = sanitizePets({ companions: [{ ...pet, xp: 1150 }], eggs: [], active: "fox" });
assert(migrated.companions[0].xp === 1150 && petGrowthStage(migrated.companions[0]).current.name === "Young", "old companion XP remains intact");
console.log("PASS five pet life stages, smooth size, hunger independence and old save continuity");
