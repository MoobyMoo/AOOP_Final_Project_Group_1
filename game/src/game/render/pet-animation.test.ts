import { buildPetModel } from "./pet-model";
import { posePet } from "./pet-animation";
const assert = (v: unknown, s: string) => { if (!v) throw Error(s); };
const snapshot = (m: ReturnType<typeof buildPetModel>) => JSON.stringify(m.children.map(c => [c.position.toArray(),c.rotation.toArray(),c.scale.toArray()]));
for (const species of ["fox","owl","turtle"] as const) {
  const model=buildPetModel(species,4);posePet(model,species,2,true,false);const moving=snapshot(model);
  posePet(model,species,2,true,false);assert(snapshot(model)===moving,"repeated poses never accumulate drift");
  posePet(model,species,2,false,true);assert(snapshot(model)!==moving,"resting differs from moving for each species");
  posePet(model,species,3,true,false);assert(snapshot(model)!==moving,"each species animates over time");
}
console.log("PASS species animation, resting poses and drift-free repeated frames");
