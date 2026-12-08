import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { activePet, petPower } from "../core/pets";
import { heardEnemies } from "../loot/equipment-actions";
import { isLargeCargo } from "../loot/large-cargo";
import { storySupplies } from "./story-supplies";
import { compassDirection } from "../core/directions";
import { UNDER_X } from "../world/layout";
import { hud } from "./hudport";
let raid = "", nextScan=0, nextHint=0;
export function updatePetExploration() {
  const id=G.save.activeRaid?.id??"";
  if(id!==raid) {raid=id;nextHint=nextScan=0;}
  if(performance.now()<nextScan)return;nextScan=performance.now()+500;
  const hero=localPlayer(), pet=activePet(G.save);
  if(G.scene!=="raid"||!hero.alive||!pet||petPower(G.save,pet.species)<=0||G.raidT<nextHint)return;
  const cargo=storySupplies(G.save,hero.pack).some(row=>row.carried>0);
  if(!cargo)return;
  let text="";
  if(pet.species==="owl") {
    const heard=heardEnemies(hero).filter(point=>{
      const enemy=G.enemies.find(e=>e.id===point.id);
      return enemy&&Math.abs(enemy.p.y-hero.pp.y)<3&&(enemy.p.x>UNDER_X)===(hero.pp.x>UNDER_X);
    }).sort((a,b)=>Math.hypot(a.x-hero.pp.x,a.z-hero.pp.z)-Math.hypot(b.x-hero.pp.x,b.z-hero.pp.z))[0];
    if(heard)text=`Owl scout: moving threat ${compassDirection(heard.x-hero.pp.x,heard.z-hero.pp.z)} · about ${Math.ceil(Math.hypot(heard.x-hero.pp.x,heard.z-hero.pp.z))} m. Protect your story cargo and check cover.`;
  } else if(pet.species==="fox"&&hero.stamina<35&&hero.swim.state!=="swim"&&hero.pack.some(isLargeCargo)) {
    text="Fox support: stamina is recovering while you carry the engine. Walk to cover or a shelter before the next crossing.";
  } else if(pet.species==="turtle"&&hero.hp<hero.maxHp*.45) {
    text="Turtle guard: combat protection is active, but your health is low. Take cover and heal before moving your story cargo.";
  }
  if(text) {hud.toast(text,"info");nextHint=G.raidT+25;}
}
