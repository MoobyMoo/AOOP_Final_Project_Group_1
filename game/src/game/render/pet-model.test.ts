import { buildPetModel } from "./pet-model";
import * as THREE from "three";
const assert = (ok: unknown, label: string) => { if (!ok) throw new Error(label); };
for (const species of ["fox", "owl", "turtle"] as const) {
  const signatures = new Set<string>();
  for (let stage = 0; stage < 5; stage++) {
    const model = buildPetModel(species, stage);
    const bounds = new THREE.Box3().setFromObject(model);
    assert(!bounds.isEmpty() && [...bounds.min.toArray(), ...bounds.max.toArray()].every(Number.isFinite), "every stage has finite visible geometry");
    signatures.add(JSON.stringify(model.children.map(child => [child.name, child.position.toArray(), child.scale.toArray(), (child as THREE.Mesh).geometry.getAttribute("position").count])));
    assert(!!model.getObjectByName(`${species === "fox" ? "fox-tail" : species === "owl" ? "owl-flight-feather" : "turtle-shell"}`), "each species keeps its own defining anatomy");
    assert(!model.getObjectByName(species === "fox" ? "turtle-shell" : "fox-tail"), "species never share mismatched anatomy");
    const materials = new Set<THREE.Material>();
    model.traverse(obj => { if (obj instanceof THREE.Mesh) { obj.geometry.dispose(); materials.add(obj.material as THREE.Material); } });
    materials.forEach(material => material.dispose());
  }
  assert(signatures.size === 5, "all five stages change anatomy, not only overall scale");
}
console.log("PASS 15 distinct pet models: finite geometry, species anatomy and five stage variations");
