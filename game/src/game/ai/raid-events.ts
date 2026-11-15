import * as THREE from 'three';
import { G, V, flat, type Crate } from '../core/state';
import { rollRaidVisitors } from './factions';
import { spawnFaction } from './enemies';
import { own } from '../loot/instances';
import { createSearch } from '../loot/search';
import { standHeight } from '../world/terrain';
import { walkable } from '../world/grid';
import { mulberry32 } from '../loot/tables';
import { floatText } from '../../fx';
import { raidEventBark } from '../story/raid';
import { asset } from '../world/kit_build';
import { kitMaterial } from '../world/kitutil';

export const VISITOR_SOCKETS = { boat: { x: 26, z: 100.2 }, robot: { x: 18.6, z: 23.4 }, alien: { x: -29, z: 24 } };
export const visitors = { pirateAt: null as number | null, pirates: 3, alien: false, warned: false, landed: false, robotQuiet: 0, robotCount: 0 };
let serial = 0, robot: THREE.Group | null = null;
const props: THREE.Object3D[] = [];
function disposeProp(object: THREE.Object3D) {
  object.removeFromParent();
  object.traverse(child => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.userData.ownedGeometry) mesh.geometry.dispose();
    if (mesh.userData.ownedMaterial) for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.dispose();
  });
}
function prop(id: string, x: number, z: number) {
  const built = asset(id), root = built.parts.root as THREE.Group;
  for (const piece of built.pieces) {
    const mesh = new THREE.Mesh(piece.geo, kitMaterial(piece.mat));
    mesh.userData.ownedGeometry = true; mesh.castShadow = piece.mat !== 'emissive'; mesh.receiveShadow = piece.mat !== 'emissive'; root.add(mesh);
  }
  root.position.set(x, standHeight(x, z), z);
  Object.assign(root.userData, { perRaid: true, assetSource: 'factions.glb', parts: built.parts, lid: built.parts.lid ?? built.parts.panel });
  props.push(root); G.stage.scene.add(root);
  return root;
}
function socketPosition(object: THREE.Object3D, socket: string) {
  object.updateMatrixWorld(true);
  return (object.userData.parts[socket] as THREE.Object3D).getWorldPosition(new THREE.Vector3());
}
function cache(socket: string, label: string, x: number, z: number, object: THREE.Object3D, items: string[]) {
  const owned = items.map(own);
  const crate: Crate = { id: 98000 + serial++, x, z, tier: 'gold', fixed: 'story', socket, obj: object, opened: false, search: 0, items: owned, kind: 'crate', label, r: 0.7, session: createSearch(owned, { openSeconds: 1.2 }) };
  G.crates.push(crate); return crate;
}
function nearbyWalkable(x: number, z: number) {
  for (const radius of [0, 0.7, 1.4, 2.1, 2.8]) for (let index = 0; index < 12; index++) {
    const point = { x: x + Math.sin(index * Math.PI / 6) * radius, z: z + Math.cos(index * Math.PI / 6) * radius };
    if (walkable(point.x, point.z)) return point;
  }
  throw new Error(`Visitor socket is inaccessible: ${x}, ${z}`);
}
export function startVisitors() {
  serial = 0; for (const object of props) disposeProp(object); props.length = 0;
  const plan = rollRaidVisitors(mulberry32(G.seed ^ 0x715170));
  Object.assign(visitors, plan, { warned: false, landed: false, robotQuiet: 0, robotCount: 0 });
  if (new URLSearchParams(location.search).has('peace') || G.tutorialRaid) visitors.pirateAt = null; // no pirate landing in Barney's tutorial raid
  const point = nearbyWalkable(VISITOR_SOCKETS.robot.x, VISITOR_SOCKETS.robot.z);
  robot = prop('npc_robot_r1', point.x, point.z);
  const eye = robot.userData.parts.eye as THREE.Object3D;
  eye.traverse(child => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.material = new THREE.MeshStandardMaterial({ color: '#162125', emissive: '#ff5533', emissiveIntensity: 0, roughness: 0.7 });
    mesh.userData.ownedMaterial = true;
  });
  cache('robot-panel', 'Prototype R-1 panel', point.x, point.z, robot, ['factory_parts', 'factory_parts', 'spring']);
  if (visitors.alien) revealAlien();
}
export function revealAlien() {
  if (G.crates.some(crate => crate.socket === 'alien-pod')) return;
  visitors.alien = true;
  const point = nearbyWalkable(VISITOR_SOCKETS.alien.x, VISITOR_SOCKETS.alien.z);
  const saucer = prop('prop_saucer', point.x - 3.9, point.z - 2.6);
  const socket = socketPosition(saucer, 'pod'), pod = prop('cont_alien_pod', socket.x, socket.z);
  cache('alien-pod', 'Sealed saucer pod', point.x, point.z, pod, ['zapper', 'ammo_plasma~12']);
}
export function triggerPirates(delay = 12) {
  if (visitors.landed) return;
  visitors.pirateAt = G.raidT + Math.max(0, delay); visitors.warned = false;
}
export function updateVisitors(dt: number) {
  if (!G.alive) return;
  if (visitors.pirateAt !== null && !visitors.landed) {
    if (!visitors.warned && G.raidT >= visitors.pirateAt - 12) { visitors.warned = true; raidEventBark('pirate-warning'); }
    if (G.raidT >= visitors.pirateAt) {
      visitors.landed = true; G.factionLog.landings++; raidEventBark('pirate-landing');
      const boat = VISITOR_SOCKETS.boat;
      const longboat = prop('prop_longboat', boat.x, boat.z); longboat.rotation.y = Math.PI;
      const socket = socketPosition(longboat, 'chest'), chest = prop('cont_treasure', socket.x, socket.z);
      chest.position.copy(socket); chest.rotation.set(4.5 * Math.PI / 180, Math.PI, 5 * Math.PI / 180);
      cache('rum-runner-chest', "Rum Runners' treasure", socket.x, socket.z, chest, ['golden_banana', 'brass_compass', 'ammo_shell~6']);
      for (let index = 0; index < visitors.pirates; index++) {
        const point = nearbyWalkable(boat.x - 4 + index * 2.5, boat.z - 2);
        const enemy = spawnFaction(point.x, point.z, 'pirate', index % 2 ? 'coconut_cracker' : 'pipe_dream', 'rum-runners', index === visitors.pirates - 1);
        enemy.home.copy(enemy.p); enemy.wakeAt = G.raidT + index * 0.15;
      }
      G.encounters.push({ id: 'rum-runners', count: visitors.pirates });
    }
  }
  const panel = G.crates.find(crate => crate.socket === 'robot-panel');
  if (robot && panel && !panel.started && flat(G.pp, panel) < 5 && G.vel.length() < 0.2 && G.fireT >= 1) {
    visitors.robotQuiet += dt;
    if (visitors.robotQuiet > 6) { visitors.robotQuiet = 0; visitors.robotCount++; robot.userData.twitchAt = G.time; robot.rotation.z = visitors.robotCount % 2 ? 0.06 : -0.06; floatText(`${visitors.robotCount}... unpaid leave...`, robot.position.clone().add(V(0, 0, 2.5)), '#a0e7dc', 17); }
  } else visitors.robotQuiet = 0;
  if (robot) {
    robot.rotation.z *= Math.exp(-dt * 6);
    (robot.userData.parts.eye as THREE.Object3D).traverse(child => {
      const mesh = child as THREE.Mesh;
      if (mesh.isMesh) (mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = Math.max(0, 1 - (G.time - (robot!.userData.twitchAt ?? -100)) / 0.6) * 3;
    });
  }
}
