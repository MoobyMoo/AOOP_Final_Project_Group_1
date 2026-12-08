import * as THREE from "three";
import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { activePet, petLevel, petStage, petGrowthStage, type PetSpecies } from "../core/pets";
import { buildPetModel } from "./pet-model";
import { posePet } from "./pet-animation";
import { updatePetGrowthNotice } from "../ui/pet-growth-notice";
import { standHeight } from "../world/terrain-height";
import "./pet-companion.css";
let model: THREE.Group | null = null;
let species: PetSpecies | null = null;
let modelStage = -1;
let hud: HTMLElement | null = null;
const target = new THREE.Vector3();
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
  updatePetGrowthNotice();
  const pet = activePet(G.save);
  if (!pet || (G.scene !== "bunker" && G.scene !== "raid")) { model?.removeFromParent(); hud?.remove(); return; }
  const hero = localPlayer();
  const growth = petGrowthStage(pet);
  if (!model || species !== pet.species || modelStage !== growth.index) {
    const position = model?.position.clone() ?? hero.pp.clone();
    dispose(); species = pet.species; modelStage = growth.index; model = buildPetModel(species, modelStage); model.position.copy(position); G.stage.scene.add(model);
  }
  if (model.parent !== G.stage.scene) { G.stage.scene.add(model); model.position.copy(hero.pp); }
  target.set(hero.pp.x - Math.sin(hero.moveYaw) * 1.2, hero.pp.y, hero.pp.z - Math.cos(hero.moveYaw) * 1.2);
  target.y = G.scene === "raid" ? standHeight(target.x, target.z) : hero.pp.y;
  target.y += pet.species === "owl" ? .55 + Math.sin(performance.now() / 230) * .08 : .02;
  model.position.lerp(target, 1 - Math.exp(-Math.min(dt, .1) * 5));
  model.rotation.y = hero.moveYaw;
  model.scale.setScalar(growth.size);
  posePet(model, pet.species, performance.now() / 1000, Math.hypot(target.x - model.position.x, target.z - model.position.z) > .18, pet.hunger <= 0);
  const parent = document.querySelector<HTMLElement>(".ui-ref.h3");
  if (G.scene !== "raid" || !parent) { hud?.remove(); return; }
  if (!hud?.isConnected) { hud = document.createElement("aside"); hud.className = "pet-companion-hud"; parent.appendChild(hud); }
  const text = `${pet.name} · ${petStage(pet)} · Lv ${petLevel(pet)}\nHunger ${Math.ceil(pet.hunger)}/100 · XP ${pet.xp}${pet.hunger <= 0 ? "\nResting: feed at home" : ""}`;
  if (hud.textContent !== text) hud.textContent = text;
}
