import * as THREE from "three";
import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { activePet, petGrowthStage, type PetSpecies } from "../core/pets";
import { buildPetModel } from "./pet-model";
import { posePet } from "./pet-animation";
import { petMeal } from "../core/pet-presentation";
import { companionReaction, setCompanionPresence } from "../core/pet-interactions";
import { createPetFollower } from "./pet-follow";
import { bodyWalk } from "../world/grid-body";
import { walkable } from "../world/grid-core";
import { clearance } from "../world/grid-collide";
import { room } from "../home/bunker-state";
import { AREA } from "../home/facilities";
import { UNDER_X } from "../world/layout";
import { updatePetGrowthNotice } from "../ui/pet-growth-notice";
import { updatePetExploration } from "../ui/pet-exploration";
import { standHeight } from "../world/terrain-height";
import "./pet-companion.css";
let model: THREE.Group | null = null;
let species: PetSpecies | null = null;
let modelStage = -1;
const target = new THREE.Vector3();
let follow = createPetFollower(), followScene = "", reappearAt = 0;
const safeHome = (p: {x:number;z:number}) => p.x>AREA.minX && p.x<AREA.maxX && p.z>AREA.minZ && p.z<AREA.maxZ &&
  ![-.22,0,.22].some(dx=>[-.22,0,.22].some(dz=>room.blocked.has(`${Math.round(p.x+dx)},${Math.round(p.z+dz)}`)));
const homeLeg = (a:{x:number;z:number},b:{x:number;z:number}) => {
  const n=Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/.15));
  for(let i=1;i<=n;i++)if(!safeHome({x:a.x+(b.x-a.x)*i/n,z:a.z+(b.z-a.z)*i/n}))return false;
  return true;
};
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
  updatePetExploration();
  const pet = activePet(G.save);
  if (!pet || (G.scene !== "bunker" && G.scene !== "raid")) { model?.removeFromParent();setCompanionPresence(null); return; }
  const hero = localPlayer();
  const growth = petGrowthStage(pet);
  if (!model || species !== pet.species || modelStage !== growth.index) {
    const position = model?.position.clone() ?? hero.pp.clone();
    dispose(); species = pet.species; modelStage = growth.index; model = buildPetModel(species, modelStage); model.position.copy(position); G.stage.scene.add(model);
  }
  if (model.parent !== G.stage.scene) { G.stage.scene.add(model); model.position.copy(hero.pp); }
  const now=performance.now()/1000, scene=`${G.scene}:${hero.pp.x>UNDER_X?"under":"surface"}`;
  if(scene!==followScene) { follow=createPetFollower();followScene=scene;model.position.copy(hero.pp);reappearAt=now+.15; }
  const nav=G.scene==="raid" ? {clear:(p:{x:number;z:number})=>walkable(p.x,p.z)&&clearance(p.x,p.z,true,.22)>=.22,
    leg:(a:{x:number;z:number},b:{x:number;z:number})=>bodyWalk(a.x,a.z,b.x,b.z,.22)} : {clear:safeHome,leg:homeLeg};
  const reaction=companionReaction(pet.species),distance=Math.hypot(model.position.x-hero.pp.x,model.position.z-hero.pp.z);
  const resting=reaction?.kind==="rest"&&distance<6;
  const step=resting?{x:model.position.x,z:model.position.z,moving:false,warped:false}:follow(model.position,hero.pp,hero.moveYaw,Math.min(.1,Math.max(0,dt))*(reaction?.kind==="call"?1.6:1),now,nav);
  if(step.warped)reappearAt=now+.15;
  target.set(step.x, hero.pp.y, step.z);
  target.y = G.scene === "raid" ? standHeight(target.x, target.z) : hero.pp.y;
  target.y += pet.species === "owl" ? .55 + Math.sin(performance.now() / 230) * .08 : .02;
  if(reaction?.kind==="pet")target.y+=Math.abs(Math.sin(now*8))*.055;
  if(step.moving)model.rotation.y=Math.atan2(target.x-model.position.x,target.z-model.position.z);
  model.position.copy(target);model.visible=now>=reappearAt && (G.scene!=="raid"||walkable(target.x,target.z));
  setCompanionPresence({species:pet.species,x:model.position.x,z:model.position.z});
  if(reaction?.kind==="pet")model.rotation.y=Math.atan2(hero.pp.x-model.position.x,hero.pp.z-model.position.z);
  model.scale.setScalar(growth.size);
  posePet(model, pet.species, now, step.moving, pet.hunger <= 0||resting, petMeal()?.species===pet.species,reaction?.kind==="pet");
}
