import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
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

export const VISITOR_SOCKETS = { boat: { x: 26, z: 105 }, robot: { x: 18.6, z: 23.4 }, alien: { x: -29, z: 24 } };
export const visitors = { pirateAt: null as number | null, pirates: 3, alien: false, warned: false, landed: false, robotQuiet: 0, robotCount: 0 };
let serial = 0, generation = 0, robot: THREE.Group | null = null;
const props: THREE.Object3D[] = [];
function disposeProp(object: THREE.Object3D) {
  object.removeFromParent();
  object.traverse(child => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.dispose();
  });
}
const material = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
function box(group: THREE.Group, size: [number, number, number], at: [number, number, number], color: string) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material(color)); mesh.position.set(...at); mesh.castShadow = true; group.add(mesh); return mesh;
}
function placeholder(id: string) {
  const group = new THREE.Group(); group.name = id;
  if (id === 'prop_longboat') {
    box(group, [2.8, 0.65, 5.5], [0, 0.35, 0], '#70472b');
    box(group, [2.9, 0.15, 0.5], [0, 0.75, -1.7], '#bd9258');
    box(group, [2.9, 0.15, 0.5], [0, 0.75, 1.7], '#bd9258');
    box(group, [0.12, 3, 0.12], [0, 2, 1], '#67422b');
    box(group, [1.5, 1, 0.08], [0.7, 3, 1], '#4e3552');
  } else if (id === 'npc_robot_r1') {
    box(group, [1, 1, 0.6], [0, 0.9, 0], '#8ca7ac');
    box(group, [0.75, 0.65, 0.6], [0, 1.75, 0], '#b0c4bf');
    box(group, [0.6, 0.4, 0.07], [0, 1, 0.35], '#ffcf6a');
    box(group, [0.9, 0.15, 0.12], [0, 1.78, 0.35], '#4cdac1');
    for (const side of [-1, 1]) { box(group, [0.28, 0.8, 0.3], [side * 0.7, 0.9, 0], '#677f87'); box(group, [0.32, 0.5, 0.45], [side * 0.3, 0.25, 0.12], '#677f87'); }
  } else if (id === 'prop_saucer') {
    const disc = new THREE.Mesh(new THREE.SphereGeometry(1.8, 16, 8), material('#8bb5ad')); disc.scale.y = 0.22; disc.position.y = 0.6; disc.rotation.z = 0.2; group.add(disc);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.8, 12, 8), material('#8c7bc4')); dome.position.y = 0.9; dome.scale.y = 0.6; group.add(dome);
  } else {
    box(group, [1.05, 0.75, 0.7], [0, 0.4, 0], id === 'cont_alien_pod' ? '#9a83cf' : '#ad713c');
    box(group, [0.18, 0.8, 0.74], [0, 0.42, 0], '#ffcf6a');
  }
  return group;
}
function prop(id: string, x: number, z: number) {
  const root = new THREE.Group(), fallback = placeholder(id), current = generation;
  root.name = id; root.add(fallback); root.position.set(x, standHeight(x, z), z); root.userData.perRaid = true; props.push(root); G.stage.scene.add(root);
  const url = `${import.meta.env.BASE_URL}models/${id}.glb`;
  void fetch(url, { method: 'HEAD' }).then(response => {
    if (!response.ok || response.headers.get('content-type')?.includes('text/html')) return;
    return new GLTFLoader().loadAsync(url).then(asset => { if (generation !== current || !root.parent) { disposeProp(asset.scene); return; } disposeProp(fallback); root.add(asset.scene); });
  }).catch(() => {});
  return root;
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
  generation++; serial = 0; for (const object of props) disposeProp(object); props.length = 0;
  const plan = rollRaidVisitors(mulberry32(G.seed ^ 0x715170));
  Object.assign(visitors, plan, { warned: false, landed: false, robotQuiet: 0, robotCount: 0 });
  if (new URLSearchParams(location.search).has('peace')) visitors.pirateAt = null;
  const point = nearbyWalkable(VISITOR_SOCKETS.robot.x, VISITOR_SOCKETS.robot.z);
  robot = prop('npc_robot_r1', point.x, point.z);
  cache('robot-panel', 'Prototype R-1 panel', point.x, point.z, robot, ['factory_parts', 'factory_parts', 'spring']);
  if (visitors.alien) revealAlien();
}
export function revealAlien() {
  if (G.crates.some(crate => crate.socket === 'alien-pod')) return;
  visitors.alien = true;
  const point = nearbyWalkable(VISITOR_SOCKETS.alien.x, VISITOR_SOCKETS.alien.z);
  prop('prop_saucer', point.x + 1.4, point.z - 1);
  const pod = prop('cont_alien_pod', point.x, point.z);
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
      prop('prop_longboat', boat.x, boat.z + 1.8);
      const chest = prop('cont_treasure', boat.x, boat.z);
      cache('rum-runner-chest', "Rum Runners' treasure", boat.x, boat.z, chest, ['golden_banana', 'brass_compass', 'ammo_shell~6']);
      for (let index = 0; index < visitors.pirates; index++) {
        const point = nearbyWalkable(boat.x - 4 + index * 2.5, boat.z - 5);
        const enemy = spawnFaction(point.x, point.z, 'pirate', index % 2 ? 'coconut_cracker' : 'pipe_dream', 'rum-runners', index === visitors.pirates - 1);
        enemy.home.copy(enemy.p); enemy.wakeAt = G.raidT + index * 0.15;
      }
      G.encounters.push({ id: 'rum-runners', count: visitors.pirates });
    }
  }
  const panel = G.crates.find(crate => crate.socket === 'robot-panel');
  if (robot && panel && !panel.started && flat(G.pp, panel) < 5 && G.vel.length() < 0.2 && G.fireT >= 1) {
    visitors.robotQuiet += dt;
    if (visitors.robotQuiet > 6) { visitors.robotQuiet = 0; visitors.robotCount++; robot.rotation.z = visitors.robotCount % 2 ? 0.06 : -0.06; floatText(`${visitors.robotCount}... unpaid leave...`, robot.position.clone().add(V(0, 0, 2.5)), '#a0e7dc', 17); }
  } else visitors.robotQuiet = 0;
}
