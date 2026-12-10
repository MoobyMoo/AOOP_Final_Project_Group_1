import * as THREE from "three";
import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { isSleeping, sleepState, sanitizeShelters, type ShelterRecord } from "../core/shelter-state";
import { worldClock, isWorldNight, CYCLE_SECONDS } from "../core/world-clock";
import { raidMapId } from "../ai/encounters";
import { walkable, type Blocker } from "./grid-core";
import { block, unblock } from "./grid-block";
import { standHeight } from "./terrain-height";
import { exits } from "./props-live";
import { randomId } from "../loot/instances";
import { countItems, takeUnits } from "../loot/stacks";
import { consumeInstance } from "../core/consume";
import { checkpointInventory } from "../core/raid-journal";
import { cancelReload } from "../combat/reload";
import { PLAYER } from "../combat/weapons";
import { hud } from "../ui/hudport";
import { isLargeCargo } from "../loot/large-cargo";

export const SHELTER_COST = { plank: 6, vine_rope: 3, scrap_tin: 2 };
type Shelter = ShelterRecord & { temporary: boolean; y: number; model: THREE.Group; blocks: Blocker[] };
export const fieldShelters: Shelter[] = [];
export function shelterBedStatus() {
  return !worldClock.enabled ? "Solo camp unavailable" : isSleeping() ? "Sleeping" : isWorldNight() ? "Bed ready for night sleep" : "Bed ready at night · cargo rest available";
}
let gunWasVisible = true;
let cargoRestAt = -Infinity;
function clearShelters() {
  for (const shelter of fieldShelters) {
    shelter.model.removeFromParent();
    const materials = new Set<THREE.Material>();
    shelter.model.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
      }
    });
    for (const material of materials) material.dispose();
    for (const collider of shelter.blocks) unblock(collider);
  }
  fieldShelters.length = 0;
}
function freeSpot(x: number, z: number) {
  if (fieldShelters.some((s) => Math.hypot(s.x - x, s.z - z) < 7) || exits.some((e) => Math.hypot(e.x - x, e.z - z) < 7)) return false;
  const height = standHeight(x, z);
  for (let dx = -2.4; dx <= 2.4; dx += 1.2) for (let dz = -2.4; dz <= 2.4; dz += 1.2) {
    if (!walkable(x + dx, z + dz) || Math.abs(standHeight(x + dx, z + dz) - height) > .4) return false;
  }
  return true;
}
function findSpot(x: number, z: number, min: number, max: number, offset = 0) {
  for (let radius = min; radius <= max; radius += 2) for (let i = 0; i < 24; i++) {
    const angle = offset + i * Math.PI / 12, px = x + Math.sin(angle) * radius, pz = z + Math.cos(angle) * radius;
    if (freeSpot(px, pz)) return { x: px, z: pz };
  }
  return null;
}
function addShelter(record: ShelterRecord, temporary: boolean) {
  const model = new THREE.Group(), y = standHeight(record.x, record.z);
  const wood = new THREE.MeshStandardMaterial({ color: temporary ? "#77654a" : "#ad8054", roughness: .95 });
  const roof = new THREE.MeshStandardMaterial({ color: "#58746b", transparent: true, opacity: .25, depthWrite: false, side: THREE.DoubleSide });
  const fabric = new THREE.MeshStandardMaterial({ color: "#d9d3b4", roughness: 1 });
  const blanket = new THREE.MeshStandardMaterial({ color: "#789eaf", roughness: 1 });
  const box = (x: number, py: number, z: number, w: number, h: number, d: number, material: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, py, z); mesh.castShadow = material !== roof; mesh.receiveShadow = true; model.add(mesh);
  };
  box(0, .05, 0, 4.4, .1, 4.4, wood);
  box(-2, 1.35, 0, .15, 2.6, 4, wood); box(2, 1.35, 0, .15, 2.6, 4, wood);
  box(0, 1.35, -2, 4, 2.6, .15, wood);
  box(-1.5, 1.35, 2, 1, 2.6, .15, wood); box(1.5, 1.35, 2, 1, 2.6, .15, wood);
  box(0, 2.7, 0, 4.5, .15, 4.5, roof);
  box(0, .3, -.45, 1.3, .5, 2.5, wood); box(0, .6, -.45, 1.25, .16, 2.4, fabric);
  box(0, .72, -1.3, 1.1, .13, .4, fabric); box(0, .71, -.15, 1.24, .07, 1.65, blanket);
  model.position.set(record.x, y, record.z); G.stage.scene.add(model);
  const blocks: Blocker[] = [];
  for (let n = -2; n <= 2; n += .5) {
    blocks.push(block(record.x + n, record.z - 2, .35, true));
    blocks.push(block(record.x - 2, record.z + n, .35, true));
    blocks.push(block(record.x + 2, record.z + n, .35, true));
    if (Math.abs(n) >= 1.5) blocks.push(block(record.x + n, record.z + 2, .35, true));
  }
  fieldShelters.push({ ...record, temporary, y, model, blocks });
}
export function startFieldShelters() {
  cargoRestAt = -Infinity;
  clearShelters(); sleepState.active = false; worldClock.speed = 1;
  localPlayer().rig.root.rotation.x = localPlayer().rig.root.rotation.z = 0;
  if (!worldClock.enabled) return;
  for (const record of sanitizeShelters(G.save.shelters).filter((s) => s.map === raidMapId())) {
    if (freeSpot(record.x, record.z)) addShelter(record, false);
  }
  const hero = localPlayer();
  for (let i = 0; i < 3; i++) {
    const spot = findSpot(hero.pp.x, hero.pp.z, 14 + i * 18, 28 + i * 22, i * 2);
    if (spot) addShelter({ id: `refuge-${i}`, map: raidMapId(), ...spot }, true);
  }
}
export function nearestShelter() {
  const p = localPlayer().pp;
  return fieldShelters.slice().sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0] ?? null;
}
export function shelterBuildBlockReason(): string | null {
  if (!worldClock.enabled || G.scene !== "raid" || !G.save.activeRaid) return "Build shelters during a solo raid after the introductory raid.";
  const hero = localPlayer(), records = sanitizeShelters(G.save.shelters);
  if (!hero.alive || isSleeping()) return "Wake up and return to active exploration before building.";
  if (records.filter((s) => s.map === raidMapId()).length >= 3 || records.length >= 12) return "You already have three houses in this region.";
  for (const [item, count] of Object.entries(SHELTER_COST)) if (countItems(hero.pack, item) < count) return "Bring 6 Planks, 3 Vine Rope and 2 Scrap Tin in your pack.";
  return null;
}
export function buildFieldShelter() {
  const reason = shelterBuildBlockReason(); if(reason) return reason;
  const hero = localPlayer(), records = sanitizeShelters(G.save.shelters);
  const spot = findSpot(hero.pp.x, hero.pp.z, 4, 10, hero.moveYaw);
  if (!spot) return "Find a clear, flat area away from exits and other shelters.";
  const before = structuredClone(G.save), pack = [...hero.pack];
  const record = { id: randomId(), map: raidMapId(), ...spot };
  try {
    for (const [item, count] of Object.entries(SHELTER_COST)) for (const used of takeUnits(hero.pack, item, count)) consumeInstance(used);
    G.save.shelters = [...records, record]; checkpointInventory(true);
  } catch {
    G.save = before; hero.pack = pack; return "Could not save the house. Materials were returned.";
  }
  addShelter(record, false); hud.pack();
  return "House built nearby with a bed. Enter through the south-facing doorway. It remains for future visits to this region.";
}
export function beginBedSleep() {
  if (!worldClock.enabled || !isWorldNight() || G.scene !== "raid") return "You can sleep through the night during a solo raid.";
  const hero = localPlayer(), bed = nearestShelter();
  if (!bed || Math.hypot(hero.pp.x - bed.x, hero.pp.z - (bed.z - .45)) > 2) return "Enter a shelter and stand beside its bed first.";
  if (!hero.alive) return "You cannot sleep now.";
  cancelReload(hero); hero.useItem = null; hero.equipping = null; hero.rollT = -1; hero.vel.set(0, 0, 0);
  Object.assign(sleepState, { active: true, x: bed.x, y: bed.y + .7, z: bed.z + .6, wakeX: bed.x + .8, wakeZ: bed.z + 1.25,
    morning: (Math.floor(worldClock.elapsed / CYCLE_SECONDS) + 1) * CYCLE_SECONDS });
  hero.moveYaw = hero.aimYaw = 0; gunWasVisible = hero.gun.root.visible; hero.gun.root.visible = false;
  worldClock.speed = 40; return "";
}
export function restWithCargo() {
  if (!worldClock.enabled || G.scene !== "raid" || isSleeping()) return "Cargo rests are available at solo field shelters.";
  const hero = localPlayer(), bed = nearestShelter();
  if (!hero.alive || !hero.pack.some(isLargeCargo)) return "Carry a large engine assembly to use a cargo rest.";
  if (!bed || Math.hypot(hero.pp.x - bed.x, hero.pp.z - (bed.z - .45)) > 2) return "Stand beside a shelter bed to rest with the engine.";
  if (G.enemies.some(enemy => !enemy.down && Math.hypot(enemy.p.x - hero.pp.x, enemy.p.z - hero.pp.z) < 14)) return "Clear nearby threats before resting.";
  if (G.time - cargoRestAt < 45) return "You can take another cargo rest after 45 seconds.";
  if (hero.stamina >= PLAYER.stamina.max) return "Your stamina is already full.";
  hero.stamina = PLAYER.stamina.max; cargoRestAt = G.time;
  return "Caught your breath. Stamina restored; the engine remains in your pack. No cargo was stored or consumed.";
}
export function wakeFromBed(morning = false) {
  if (!isSleeping()) return;
  const hero = localPlayer(); sleepState.active = false; worldClock.speed = 1;
  hero.rig.root.rotation.set(0, hero.moveYaw, 0);
  hero.pp.set(sleepState.wakeX, standHeight(sleepState.wakeX, sleepState.wakeZ), sleepState.wakeZ);
  hero.gun.root.visible = gunWasVisible; hero.iframes = 2;
  if (morning) { hero.hp = hero.maxHp; hero.stamina = PLAYER.stamina.max; hud.health(); hud.toast("Morning has arrived. You are rested."); }
}
export function stepBedSleep() {
  if (!isSleeping()) return;
  const hero = localPlayer();
  hero.pp.set(sleepState.x, sleepState.y, sleepState.z); hero.vel.set(0, 0, 0);
  if (worldClock.elapsed >= sleepState.morning) { worldClock.elapsed = sleepState.morning; G.save.worldTime = worldClock.elapsed; wakeFromBed(true); }
}
export function renderBedSleep() {
  if (!isSleeping() || G.scene !== "raid") return;
  const hero = localPlayer();
  hero.rig.pose({ time: G.time, speed: 0, moveYaw: 0, faceYaw: 0, action: "idle", actionT: 0, armed: "none", flash: 0 });
  hero.rig.root.rotation.set(-Math.PI / 2, 0, 0); hero.gun.root.visible = false;
}
