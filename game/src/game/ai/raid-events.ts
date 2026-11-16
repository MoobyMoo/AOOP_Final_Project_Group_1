import * as THREE from 'three';
import { G, V, flat, type Crate } from '../core/state';
import { regionVisitors } from './encounters';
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
/** where the Rum Runners' ship rides at anchor (a demo teaser, LORE "Regions own their factions"): the one place to move it.
 *  Well out to sea off Smuggler's Cove so a reshaped coastline can't run into it: the cove's walkable shallows end near
 *  z 110.75 (x -76..-64), and the hull's nearest point (z ~136.9) is about 26 u past that. yaw 1.05 lays the hull broadside to the
 *  gameplay camera (yaw -30 deg). At this distance the default camera doesn't reach it from the shore (it shows about
 *  10-12 u of sea below the hero); once the new coast lands, about 10 u off the waterline puts it in frame. No collider. */
export const RUM_SHIP_ANCHOR = { x: -72, z: 143, yaw: 1.05 };
/** alien = the saucer is in the jungle; zapper = its pod holds the Zapper (the alien region), else the voucher and salvage */
export const visitors = { pirateAt: null as number | null, pirates: 3, alien: false, zapper: false, ship: false, warned: false, landed: false, robotQuiet: 0, robotCount: 0 };
/** what the saucer's pod holds when it's only a teaser (the voucher note is slipped in by story/raid.ts until read) */
export const TEASER_POD = ['machine_parts', 'scrap_tin'];
let serial = 0, robot: THREE.Group | null = null, ship: THREE.Group | null = null, smoke: THREE.Points | null = null, smokeBase = new THREE.Vector3();
const props: THREE.Object3D[] = [];
function disposeProp(object: THREE.Object3D) {
  object.removeFromParent();
  object.traverse(child => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh && !(child as THREE.Points).isPoints) return; // the saucer's smoke is Points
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
  serial = 0; for (const object of props) disposeProp(object); props.length = 0; ship = null; smoke = null;
  const plan = regionVisitors(mulberry32(G.seed ^ 0x715170)); // this map's roster masks what the region doesn't have (ai/encounters.ts)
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
  if (visitors.alien) revealAlien(visitors.zapper);
  if (visitors.ship) anchorShip();
}
/** the crashed saucer. In the demo it's a quiet landmark: it smokes, its pod holds the voucher and some salvage, and
 *  nothing in it fights (the Zapper moved to the alien region). zapper = the alien region's pod (dev hook: tests). */
export function revealAlien(zapper = visitors.zapper) {
  const existing = G.crates.find(crate => crate.socket === 'alien-pod');
  if (existing) { // the dev hook asking for the alien region's pod over the demo's teaser: add its Zapper and cells to
    // the unopened pod (adding, never swapping: the raid ledger counts every item a container started with)
    if (zapper && !visitors.zapper && !existing.started && existing.session) {
      visitors.zapper = true;
      const session = existing.session as { duration: number; slots: { item: string; revealAt: number; revealed: boolean; taken: boolean }[] }; // story/raid.ts slip() does the same
      for (const inst of ['zapper', 'ammo_plasma~12'].map(own)) { session.duration += 1; session.slots.push({ item: inst, revealAt: session.duration, revealed: false, taken: false }); existing.items?.push(inst); }
    }
    return;
  }
  visitors.alien = true; visitors.zapper = zapper;
  const point = nearbyWalkable(VISITOR_SOCKETS.alien.x, VISITOR_SOCKETS.alien.z);
  const saucer = prop('prop_saucer', point.x - 3.9, point.z - 2.6);
  const socket = socketPosition(saucer, 'pod'), pod = prop('cont_alien_pod', socket.x, socket.z);
  cache('alien-pod', 'Sealed saucer pod', point.x, point.z, pod, zapper ? ['zapper', 'ammo_plasma~12'] : TEASER_POD);
  // a thin grey plume from the authored smoke point, rising and drifting (the balloon crash's red smoke, quieter)
  smokeBase = socketPosition(saucer, 'smoke');
  const count = 28, positions = new Float32Array(count * 3);
  for (let index = 0; index < count; index++) positions.set([smokeBase.x + Math.sin(index * 2.4) * 0.3, smokeBase.y + (index / count) * SMOKE_RISE, smokeBase.z + Math.cos(index * 1.7) * 0.3], index * 3);
  const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  smoke = new THREE.Points(geometry, new THREE.PointsMaterial({ color: '#7d7873', map: puffTexture(), size: 1.9, transparent: true, opacity: 0.5, depthWrite: false }));
  smoke.userData.perRaid = true; smoke.frustumCulled = false; smoke.userData.ownedGeometry = true; smoke.userData.ownedMaterial = true;
  props.push(smoke); G.stage.scene.add(smoke);
}
const SMOKE_RISE = 7;
let puff: THREE.Texture | null = null;
/** a soft round puff (Points draw squares without a map) */
function puffTexture() {
  if (puff) return puff;
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64;
  const context = canvas.getContext('2d')!, gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,1)'); gradient.addColorStop(0.55, 'rgba(255,255,255,0.55)'); gradient.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = gradient; context.fillRect(0, 0, 64, 64);
  return (puff = new THREE.CanvasTexture(canvas));
}
/** a cylinder or box in one flat colour, ready for the kit's matte material (vertex colours) */
function tinted(geometry: THREE.BufferGeometry, color: string) {
  const c = new THREE.Color(color), count = geometry.attributes.position.count, colors = new Float32Array(count * 3);
  for (let index = 0; index < count; index++) colors.set([c.r, c.g, c.b], index * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(geometry, kitMaterial('matte')); mesh.castShadow = true; mesh.userData.ownedGeometry = true;
  return mesh;
}
/** the Rum Runners' ship at anchor (a teaser, no fight). There's no ship model yet (research/look/boss/ASSETS_NEEDED.md
 *  has the spec for Fable), so this stand-in is Fable's longboat at ship scale with a tall mast, a patched sail, a crow's
 *  nest and the crew's red pennant. It rides the swell; it has no collider and sits past the walkable outline. */
function anchorShip() {
  const at = RUM_SHIP_ANCHOR, scale = 1.7;
  // the longboat's origin is at its bow (the hull runs local z -6.25..3.06): shift it so the socket is amidships
  const mid = -1.6 * scale;
  ship = prop('prop_longboat', at.x - Math.sin(at.yaw) * mid, at.z - Math.cos(at.yaw) * mid);
  ship.name = 'rum-runner-ship';
  ship.scale.setScalar(scale); ship.rotation.y = at.yaw;
  // amidships, on the keel line; the rig turns a quarter so the sail is fore-and-aft, its face to the camera
  const rig = new THREE.Group(); rig.position.set(0.05, 0.35, -1.6); rig.rotation.y = Math.PI / 2; ship.add(rig);
  const mast = tinted(new THREE.CylinderGeometry(0.07, 0.11, 6.2, 8), '#6b4a2e'); mast.position.y = 3.1; rig.add(mast);
  const yard = tinted(new THREE.CylinderGeometry(0.045, 0.045, 3.2, 6), '#6b4a2e'); yard.rotation.z = Math.PI / 2; yard.position.y = 4.85; rig.add(yard);
  const sailShape = new THREE.BoxGeometry(2.9, 2.6, 0.06, 6, 4, 1), sp = sailShape.attributes.position as THREE.BufferAttribute;
  for (let index = 0; index < sp.count; index++) sp.setZ(index, sp.getZ(index) + 0.32 * (1 - (sp.getX(index) / 1.45) ** 2)); // bellied by the wind
  const sail = tinted(sailShape, '#efe2bf'); sail.position.set(0, 3.5, 0.08); rig.add(sail);
  const patch = tinted(new THREE.BoxGeometry(0.6, 0.55, 0.07), '#c9a36a'); patch.position.set(-0.6, 3.1, 0.42); rig.add(patch);
  const nest = tinted(new THREE.CylinderGeometry(0.32, 0.26, 0.3, 10, 1, true), '#5a3d25'); nest.position.y = 5.6; rig.add(nest);
  const pennant = tinted(new THREE.BoxGeometry(1.1, 0.42, 0.03), '#b8322a'); pennant.position.set(0.58, 6.05, 0); rig.add(pennant);
  ship.userData.baseY = -0.27; ship.userData.pennant = pennant; // the keel under the sea (-0.32), the open hull dry inside at the bottom of the swell
  ship.position.y = ship.userData.baseY;
}
export function triggerPirates(delay = 12) {
  if (visitors.landed) return;
  visitors.pirateAt = G.raidT + Math.max(0, delay); visitors.warned = false;
}
export function updateVisitors(dt: number) {
  if (!G.alive) return;
  if (ship) { // a slow swell: heave, roll and a little pitch, the pennant flapping
    ship.position.y = ship.userData.baseY + Math.sin(G.time * 0.8) * 0.14;
    ship.rotation.z = Math.sin(G.time * 0.55) * 0.035; ship.rotation.x = Math.sin(G.time * 0.42 + 1) * 0.015;
    (ship.userData.pennant as THREE.Object3D).rotation.y = Math.sin(G.time * 3.1) * 0.25;
  }
  if (smoke) {
    const positions = smoke.geometry.attributes.position as THREE.BufferAttribute;
    for (let index = 0; index < positions.count; index++) {
      let y = positions.getY(index) + dt * 0.9;
      if (y > smokeBase.y + SMOKE_RISE) { y -= SMOKE_RISE; positions.setX(index, smokeBase.x + Math.sin(index * 2.4) * 0.3); positions.setZ(index, smokeBase.z + Math.cos(index * 1.7) * 0.3); }
      positions.setY(index, y); positions.setX(index, positions.getX(index) + (0.25 + Math.sin(y * 1.3 + index) * 0.2) * dt); // drifts with the breeze
    }
    positions.needsUpdate = true;
  }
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
