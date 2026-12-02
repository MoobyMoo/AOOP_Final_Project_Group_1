import * as THREE from "three";
import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { activePet, petLevel, petStage, PET_SPECIES, type PetSpecies } from "../core/pets";
import { standHeight } from "../world/terrain-height";
import "./pet-companion.css";
let model: THREE.Group | null = null;
let species: PetSpecies | null = null;
let hud: HTMLElement | null = null;
const target = new THREE.Vector3();
function build(kind: PetSpecies) {
  const group = new THREE.Group();
  const fur = new THREE.MeshStandardMaterial({ color: PET_SPECIES[kind].color, roughness: .9 });
  const dark = new THREE.MeshStandardMaterial({ color: "#1b2429" });
  const cream = new THREE.MeshStandardMaterial({ color: "#f7dfbb" });
  const ball = (material: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 7), material);
    mesh.position.set(x, y, z); mesh.scale.set(sx, sy, sz); mesh.castShadow = true; group.add(mesh);
  };
  ball(fur, 0, .3, 0, .28, kind === "turtle" ? .18 : .32, .34);
  ball(kind === "turtle" ? cream : fur, 0, .55, .27, .24, .23, .22);
  for (const side of [-1, 1]) {
    ball(dark, side * .1, .59, .46, .035, .045, .026);
    ball(fur, side * .2, .1, .1, .09, .08, .14);
    if (kind === "owl") ball(cream, side * .105, .59, .438, .095, .1, .03);
    if (kind === "fox") {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(.115, .26, 4), fur);
      ear.position.set(side * .16, .8, .24); group.add(ear);
    }
    if (kind === "owl") ball(fur, side * .3, .36, 0, .12, .23, .1);
  }
  if (kind === "fox") { ball(fur, 0, .24, -.42, .13, .13, .35); ball(cream, 0, .24, -.65, .11, .11, .13); }
  if (kind === "turtle") ball(new THREE.MeshStandardMaterial({ color: "#385b43" }), 0, .43, -.04, .32, .21, .34);
  return group;
}
function dispose() {
  model?.removeFromParent();
  const materials = new Set<THREE.Material>();
  model?.traverse((object) => {
    if (object instanceof THREE.Mesh) { object.geometry.dispose(); for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material); }
  });
  for (const material of materials) material.dispose();
  model = null; species = null;
}
export function renderPetCompanion(dt: number) {
  const pet = activePet(G.save);
  if (!pet || (G.scene !== "bunker" && G.scene !== "raid")) { model?.removeFromParent(); hud?.remove(); return; }
  const hero = localPlayer();
  if (!model || species !== pet.species) { dispose(); species = pet.species; model = build(species); model.position.copy(hero.pp); }
  if (model.parent !== G.stage.scene) { G.stage.scene.add(model); model.position.copy(hero.pp); }
  target.set(hero.pp.x - Math.sin(hero.moveYaw) * 1.2, hero.pp.y, hero.pp.z - Math.cos(hero.moveYaw) * 1.2);
  target.y = G.scene === "raid" ? standHeight(target.x, target.z) : hero.pp.y;
  target.y += pet.species === "owl" ? .55 + Math.sin(performance.now() / 230) * .08 : .02;
  model.position.lerp(target, 1 - Math.exp(-Math.min(dt, .1) * 5));
  model.rotation.y = hero.moveYaw;
  model.scale.setScalar(.65 + Math.min(6, petLevel(pet)) * .09);
  const parent = document.querySelector<HTMLElement>(".ui-ref.h3");
  if (G.scene !== "raid" || !parent) { hud?.remove(); return; }
  if (!hud?.isConnected) { hud = document.createElement("aside"); hud.className = "pet-companion-hud"; parent.appendChild(hud); }
  const text = `${pet.name} · ${petStage(pet)} · Lv ${petLevel(pet)}\nHunger ${Math.ceil(pet.hunger)}/100 · XP ${pet.xp}${pet.hunger <= 0 ? "\nResting: feed at home" : ""}`;
  if (hud.textContent !== text) hud.textContent = text;
}
