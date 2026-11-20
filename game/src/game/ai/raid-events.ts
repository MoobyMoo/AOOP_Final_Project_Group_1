import * as THREE from "three";
import { G, V, flat, type Crate } from "../core/state";
import { regionVisitors } from "./encounters";
import { spawnFaction } from "./enemy-spawn";
import { own } from "../loot/instances";
import { createSearch } from "../loot/search";
import { groundHeight, standHeight, SEA_Y } from "../world/terrain-height";
import { walkable } from "../world/grid-core";
import { mulberry32 } from "../loot/tables";
import { floatText } from "../../fx";
import { asset } from "../world/kit_build";
import { kitMaterial } from "../world/kitutil";
import { RUM_SHIP_ANCHOR } from "./ship-anchor";
import { targetFor, targetablePlayers } from "../core/players";
import { sfx } from "../core/audio";
import { hud } from "../ui/hudport";
import { logRadio } from "../story/dialogue";

const VISITOR_SOCKETS = { boat: { x: 26, z: 100.2 }, robot: { x: 18.6, z: 23.4 }, alien: { x: -29, z: 24 } };
/** alien = the saucer is in the jungle; zapper = its pod holds the Zapper (the alien region), else the voucher and
 *  salvage */
export const visitors = {
  pirateAt: null as number | null,
  pirates: 3,
  alien: false,
  zapper: false,
  ship: false,
  warned: false,
  landed: false,
  robotQuiet: 0,
  robotCount: 0,
};
/** what the saucer's pod holds when it's only a teaser (the voucher note is slipped in by story/raid.ts until read) */
const TEASER_POD = ["machine_parts", "scrap_tin"];
let serial = 0,
  robot: THREE.Group | null = null,
  ship: THREE.Group | null = null,
  smoke: THREE.Points | null = null,
  smokeBase = new THREE.Vector3();
const props: THREE.Object3D[] = [];
function disposeProp(object: THREE.Object3D) {
  object.removeFromParent();
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh && !(child as THREE.Points).isPoints) return; // the saucer's smoke is Points
    if (mesh.userData.ownedGeometry) mesh.geometry.dispose();
    if (mesh.userData.ownedMaterial)
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.dispose();
  });
}
function prop(id: string, x: number, z: number) {
  const built = asset(id),
    root = built.parts.root as THREE.Group;
  for (const piece of built.pieces) {
    const mesh = new THREE.Mesh(piece.geo, kitMaterial(piece.mat));
    mesh.userData.ownedGeometry = true;
    mesh.castShadow = piece.mat !== "emissive";
    mesh.receiveShadow = piece.mat !== "emissive";
    root.add(mesh);
  }
  root.position.set(x, standHeight(x, z), z);
  Object.assign(root.userData, {
    perRaid: true,
    assetSource: "factions.glb",
    parts: built.parts,
    lid: built.parts.lid ?? built.parts.panel,
  });
  props.push(root);
  G.stage.scene.add(root);
  return root;
}
function socketPosition(object: THREE.Object3D, socket: string) {
  object.updateMatrixWorld(true);
  return (object.userData.parts[socket] as THREE.Object3D).getWorldPosition(new THREE.Vector3());
}
function cache(socket: string, label: string, x: number, z: number, object: THREE.Object3D, items: string[]) {
  const owned = items.map(own);
  const crate: Crate = {
    id: 98000 + serial++,
    x,
    z,
    tier: "gold",
    fixed: "story",
    socket,
    obj: object,
    opened: false,
    search: 0,
    items: owned,
    kind: "crate",
    label,
    r: 0.7,
    session: createSearch(owned, { openSeconds: 1.2 }),
  };
  G.crates.push(crate);
  return crate;
}
function nearbyWalkable(x: number, z: number) {
  for (const radius of [0, 0.7, 1.4, 2.1, 2.8])
    for (let index = 0; index < 12; index++) {
      const point = {
        x: x + Math.sin((index * Math.PI) / 6) * radius,
        z: z + Math.cos((index * Math.PI) / 6) * radius,
      };
      if (walkable(point.x, point.z)) return point;
    }
  throw new Error(`Visitor socket is inaccessible: ${x}, ${z}`);
}
export function startVisitors() {
  serial = 0;
  for (const object of props) disposeProp(object);
  props.length = 0;
  ship = null;
  smoke = null;
  // this map's roster masks what the region doesn't have (ai/encounters.ts)
  const plan = regionVisitors(mulberry32(G.seed ^ 0x715170));
  Object.assign(visitors, plan, { warned: false, landed: false, robotQuiet: 0, robotCount: 0 });
  // no pirate landing in Barney's tutorial raid
  if (new URLSearchParams(location.search).has("peace") || G.tutorialRaid) visitors.pirateAt = null;
  const point = nearbyWalkable(VISITOR_SOCKETS.robot.x, VISITOR_SOCKETS.robot.z);
  robot = prop("npc_robot_r1", point.x, point.z);
  const eye = robot.userData.parts.eye as THREE.Object3D;
  eye.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.material = new THREE.MeshStandardMaterial({
      color: "#162125",
      emissive: "#ff5533",
      emissiveIntensity: 0,
      roughness: 0.7,
    });
    mesh.userData.ownedMaterial = true;
  });
  cache("robot-panel", "Prototype R-1 panel", point.x, point.z, robot, ["factory_parts", "factory_parts", "spring"]);
  if (visitors.alien) revealAlien(visitors.zapper);
  if (visitors.ship) anchorShip();
}
/** the crashed saucer. In the demo it's a quiet landmark: it smokes, its pod holds the voucher and some salvage, and
 *  nothing in it fights (the Zapper moved to the alien region). zapper = the alien region's pod (dev hook: tests). */
export function revealAlien(zapper = visitors.zapper) {
  const existing = G.crates.find((crate) => crate.socket === "alien-pod");
  if (existing) {
    // the dev hook asking for the alien region's pod over the demo's teaser: add its Zapper and cells to
    // the unopened pod (adding, never swapping: the raid ledger counts every item a container started with)
    if (zapper && !visitors.zapper && !existing.started && existing.session) {
      visitors.zapper = true;
      const session = existing.session as {
        duration: number;
        slots: { item: string; revealAt: number; revealed: boolean; taken: boolean }[];
      }; // story/raid.ts slip() does the same
      for (const inst of ["zapper", "ammo_plasma~12"].map(own)) {
        session.duration += 1;
        session.slots.push({ item: inst, revealAt: session.duration, revealed: false, taken: false });
        existing.items?.push(inst);
      }
    }
    return;
  }
  visitors.alien = true;
  visitors.zapper = zapper;
  const point = nearbyWalkable(VISITOR_SOCKETS.alien.x, VISITOR_SOCKETS.alien.z);
  const saucer = prop("prop_saucer", point.x - 3.9, point.z - 2.6);
  const socket = socketPosition(saucer, "pod"),
    pod = prop("cont_alien_pod", socket.x, socket.z);
  cache("alien-pod", "Sealed saucer pod", point.x, point.z, pod, zapper ? ["zapper", "ammo_plasma~12"] : TEASER_POD);
  // a thin grey plume from the authored smoke point, rising and drifting (the balloon crash's red smoke, quieter)
  smokeBase = socketPosition(saucer, "smoke");
  const count = 28,
    positions = new Float32Array(count * 3);
  for (let index = 0; index < count; index++)
    positions.set(
      [
        smokeBase.x + Math.sin(index * 2.4) * 0.3,
        smokeBase.y + (index / count) * SMOKE_RISE,
        smokeBase.z + Math.cos(index * 1.7) * 0.3,
      ],
      index * 3,
    );
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  smoke = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({
      color: "#7d7873",
      map: puffTexture(),
      size: 1.9,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }),
  );
  smoke.userData.perRaid = true;
  smoke.frustumCulled = false;
  smoke.userData.ownedGeometry = true;
  smoke.userData.ownedMaterial = true;
  props.push(smoke);
  G.stage.scene.add(smoke);
}
const SMOKE_RISE = 7;
let puff: THREE.Texture | null = null;
/** a soft round puff (Points draw squares without a map) */
function puffTexture() {
  if (puff) return puff;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const context = canvas.getContext("2d")!,
    gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.55, "rgba(255,255,255,0.55)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  return (puff = new THREE.CanvasTexture(canvas));
}
/** the Rum Runners' ship at anchor (a teaser, no fight): Fable's prop_rum_ship (factions.glb, tools/blender/README.md
 *  "The Rum Runners' ship at anchor"). Its origin is amidships on the waterline, the bow at +z, so it sits on the sea
 *  at the socket's yaw and rides the swell. No collider: it lies past the walkable outline and actors/swim.ts keeps
 *  swimmers off it */
function anchorShip() {
  const at = RUM_SHIP_ANCHOR;
  ship = prop("prop_rum_ship", at.x, at.z);
  ship.name = "rum-runner-ship";
  ship.rotation.y = at.yaw;
  ship.userData.baseY = SEA_Y;
  ship.position.y = SEA_Y;
}
/** the swell on the ship: heave, roll and a little pitch; the pennant and the ensign flap, the mainsail sways */
function rideSwell(boat: THREE.Object3D) {
  const parts = boat.userData.parts as Record<string, THREE.Object3D | undefined>;
  const S = SHIP_SWELL;
  boat.position.y = boat.userData.baseY + Math.sin(G.time * S.heaveRate) * S.heave;
  boat.rotation.z = Math.sin(G.time * S.rollRate) * S.roll;
  boat.rotation.x = Math.sin(G.time * S.pitchRate + 1) * S.pitch;
  if (parts.flag) parts.flag.rotation.y = Math.sin(G.time * S.flagRate) * S.flag;
  if (parts.ensign) parts.ensign.rotation.y = Math.sin(G.time * S.flagRate * 0.8 + 2) * S.flag * 0.8;
  if (parts.sail) parts.sail.rotation.y = Math.sin(G.time * S.sailRate) * S.sail;
}
/** the swell's amplitudes (u, rad) and rates (rad/s); the flag flaps +-0.25 rad (ASSETS_NEEDED.md) */
const SHIP_SWELL = {
  heave: 0.14,
  heaveRate: 0.8,
  roll: 0.035,
  rollRate: 0.55,
  pitch: 0.015,
  pitchRate: 0.42,
  flag: 0.25,
  flagRate: 3.1,
  sail: 0.05,
  sailRate: 0.35,
};
export function triggerPirates(delay = 12) {
  if (visitors.landed) return;
  visitors.pirateAt = G.raidT + Math.max(0, delay);
  visitors.warned = false;
}
export function updateVisitors(dt: number) {
  if (!targetablePlayers().some((p) => p.alive)) return; // the raid's clock waits while nobody is up
  if (ship) rideSwell(ship);
  if (smoke) {
    const positions = smoke.geometry.attributes.position as THREE.BufferAttribute;
    for (let index = 0; index < positions.count; index++) {
      let y = positions.getY(index) + dt * 0.9;
      if (y > smokeBase.y + SMOKE_RISE) {
        y -= SMOKE_RISE;
        positions.setX(index, smokeBase.x + Math.sin(index * 2.4) * 0.3);
        positions.setZ(index, smokeBase.z + Math.cos(index * 1.7) * 0.3);
      }
      positions.setY(index, y);
      // drifts with the breeze
      positions.setX(index, positions.getX(index) + (0.25 + Math.sin(y * 1.3 + index) * 0.2) * dt);
    }
    positions.needsUpdate = true;
  }
  if (visitors.pirateAt !== null && !visitors.landed) {
    if (!visitors.warned && G.raidT >= visitors.pirateAt - 12) {
      visitors.warned = true;
      raidEventBark("pirate-warning");
    }
    if (G.raidT >= visitors.pirateAt) {
      visitors.landed = true;
      G.factionLog.landings++;
      raidEventBark("pirate-landing");
      const boat = VISITOR_SOCKETS.boat;
      const longboat = prop("prop_longboat", boat.x, boat.z);
      longboat.rotation.y = Math.PI;
      const socket = socketPosition(longboat, "chest"),
        chest = prop("cont_treasure", socket.x, socket.z);
      chest.position.copy(socket);
      chest.rotation.set((4.5 * Math.PI) / 180, Math.PI, (5 * Math.PI) / 180);
      cache("rum-runner-chest", "Rum Runners' treasure", socket.x, socket.z, chest, [
        "golden_banana",
        "brass_compass",
        "ammo_shell~6",
      ]);
      for (let index = 0; index < visitors.pirates; index++) {
        const point = nearbyWalkable(boat.x - 4 + index * 2.5, boat.z - 2);
        const enemy = spawnFaction(
          point.x,
          point.z,
          "pirate",
          index % 2 ? "coconut_cracker" : "pipe_dream",
          "rum-runners",
          index === visitors.pirates - 1,
        );
        enemy.home.copy(enemy.p);
        enemy.wakeAt = G.raidT + index * 0.15;
      }
      G.encounters.push({ id: "rum-runners", count: visitors.pirates });
    }
  }
  const panel = G.crates.find((crate) => crate.socket === "robot-panel");
  const hero = panel ? targetFor(panel) : null; // whoever stands at the panel
  if (
    robot &&
    panel &&
    hero &&
    !panel.started &&
    flat(hero.pp, panel) < 5 &&
    hero.vel.length() < 0.2 &&
    hero.fireT >= 1
  ) {
    visitors.robotQuiet += dt;
    if (visitors.robotQuiet > 6) {
      visitors.robotQuiet = 0;
      visitors.robotCount++;
      robot.userData.twitchAt = G.time;
      robot.rotation.z = visitors.robotCount % 2 ? 0.06 : -0.06;
      floatText(`${visitors.robotCount}... unpaid leave...`, robot.position.clone().add(V(0, 0, 2.5)), "#a0e7dc", 17);
    }
  } else visitors.robotQuiet = 0;
  if (robot) {
    robot.rotation.z *= Math.exp(-dt * 6);
    (robot.userData.parts.eye as THREE.Object3D).traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.isMesh)
        (mesh.material as THREE.MeshStandardMaterial).emissiveIntensity =
          Math.max(0, 1 - (G.time - (robot!.userData.twitchAt ?? -100)) / 0.6) * 3;
    });
  }
}

/** Dial on the radio as the Rum Runners come (a toast and the radio log), and their parrot as they land */
function raidEventBark(event: "pirate-warning" | "pirate-landing") {
  // a hazard: it shows at once, even mid-fight (the audit's G12: safety wins), and stays in the radio log
  const message =
    event === "pirate-warning"
      ? "Rum Runners' longboat, ashore at Exile Beach in twelve seconds."
      : "Rum Runners ashore at Exile Beach. Their chest is still in the boat.";
  logRadio(message);
  hud.toast(`📻 <b>Dial:</b> ${message}`);
  sfx("notice");
  // the Rum Runners' parrot, Interest, as they land (the story bible's raid bark)
  if (event === "pirate-landing")
    setTimeout(() => {
      if (G.scene !== "raid") return;
      const b = VISITOR_SOCKETS.boat;
      floatText(
        "Awk! Decorative! One unit! Awk!",
        new THREE.Vector3(b.x, groundHeight(b.x, b.z) + 3.2, b.z),
        "#9be04a",
        22,
      );
      sfx("squawk");
    }, 2200);
  window.dispatchEvent(new CustomEvent("bananaville:raid-event", { detail: { type: event, raidT: G.raidT } }));
}
