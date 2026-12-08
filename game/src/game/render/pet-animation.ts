import * as THREE from "three";
import type { PetSpecies } from "../core/pets";
type Part = { mesh: THREE.Object3D; p: THREE.Vector3; r: THREE.Euler; s: THREE.Vector3 };
const poses = new WeakMap<THREE.Group, Part[]>();
export function posePet(model: THREE.Group, species: PetSpecies, time: number, moving: boolean, resting: boolean, feeding = false, greeting = false) {
  let parts = poses.get(model);
  if (!parts) { parts = model.children.map(mesh => ({ mesh, p: mesh.position.clone(), r: mesh.rotation.clone(), s: mesh.scale.clone() })); poses.set(model, parts); }
  for (const {mesh, p, r, s} of parts) {
    mesh.position.copy(p); mesh.rotation.copy(r); mesh.scale.copy(s);
    if(feeding && /head|muzzle|beak|nose|eye/.test(mesh.name))mesh.position.y+=Math.sin(time*18)*.035;
    if(greeting&&/tail|wing|flipper/.test(mesh.name))mesh.rotation.z+=Math.sin(time*12)*.16;
    const side = p.x < 0 ? -1 : 1, phase = time * (moving ? 9 : 2);
    if (species === "fox") {
      if (mesh.name.startsWith("fox-tail")) mesh.rotation.y += Math.sin(time * (resting ? 1 : 5)) * (resting ? .06 : .3);
      if (mesh.name === "fox-boot" && moving && !resting) mesh.position.y += Math.max(0, Math.sin(phase + side * Math.PI / 2 + (p.z < 0 ? Math.PI : 0))) * .07;
      if (mesh.name === "fox-head" || mesh.name === "fox-muzzle" || mesh.name === "fox-nose" || mesh.name === "fox-eye") mesh.position.y += resting ? -.055 : Math.sin(phase) * .014;
    } else if (species === "owl") {
      if (mesh.name === "owl-wing" || mesh.name === "owl-flight-feather") { mesh.rotation.z += side * Math.sin(time * (moving ? 10 : 4)) * (resting ? .025 : moving ? .65 : .15); }
      if (mesh.name === "owl-eye" && (resting || Math.sin(time * .7) > .995)) mesh.scale.y *= .15;
      if (mesh.name === "owl-head") mesh.rotation.z += Math.sin(time * .8) * (resting ? .08 : .035);
    } else {
      if (mesh.name === "turtle-head" || mesh.name === "turtle-eye") { mesh.position.z -= resting ? .16 : Math.sin(time * 1.4) * .015; if (resting) mesh.scale.multiplyScalar(.6); }
      if (mesh.name === "turtle-flipper") mesh.rotation.y += moving && !resting ? Math.sin(phase * .5 + side) * .4 : Math.sin(time) * .02;
    }
  }
}
