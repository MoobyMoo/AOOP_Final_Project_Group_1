// The body's movement kernel: where a step of walking or dashing takes a player, through the same terrain, sea and
// collision rules everywhere. Three callers share it (co-op prototype, research/coop/PROTO.md "Movement"):
// - updatePlayer (actors/player.ts) for the player this machine controls, solo or co-op;
// - the co-op host, stepping a guest's body from the guest's commands (stepBody);
// - the co-op guest, replaying its own unacknowledged commands after a correction from the host (stepBody, replay).
// The guest decides when to sprint or dash and how fast it walks (its stamina, load, gun and gear are its own); the
// host owns where that takes the body. So both sides run this kernel with the same inputs and agree, and the host's
// hits, knockback and rip currents come back to the guest as corrections.
import * as THREE from "three";
import { G, angDiff, type Player } from "../core/state";
import { PLAYER } from "../combat/weapons";
import { collide } from "../world/grid-collide";
import { standHeight, waterSurface } from "../world/terrain-height";
import { makeNoise } from "../combat/noise";
import { canBeAt, createSwimEvents, swimY, updateSwim } from "./swim";

const tmp = new THREE.Vector3(),
  stepDelta = new THREE.Vector3(),
  cmdMove = new THREE.Vector3();
/** where the hero may be: land, or the sea by a coast (made once, not per move) */
const can = (x: number, z: number) => canBeAt(x, z, G.bot);
/** move the body by d: kept to the land or the sea by a coast, slid along walls, stood on the ground or the water */
function moveBy(hero: Player, d: THREE.Vector3) {
  tmp.copy(hero.pp).add(d);
  // the land, or the sea by a coast (swim.ts canBeAt: the bot and every other actor keep to the land)
  if (!can(tmp.x, tmp.z) && can(hero.pp.x, hero.pp.z)) {
    if (can(tmp.x, hero.pp.z)) tmp.z = hero.pp.z;
    else if (can(hero.pp.x, tmp.z)) tmp.x = hero.pp.x;
    else tmp.copy(hero.pp);
  }
  hero.pp.x = tmp.x;
  hero.pp.z = tmp.z;
  collide(hero.pp, PLAYER.radius, !G.bot);
  hero.pp.y = swimY(hero.swim, standHeight(hero.pp.x, hero.pp.z), waterSurface(hero.pp.x, hero.pp.z));
}
/** one step of a dash in progress (the ROLL CONTRACT in combat/weapons.ts); false when not dashing */
export function rollMotion(hero: Player, dt: number): boolean {
  if (hero.rollT < 0) return false;
  hero.rollT += dt / PLAYER.roll.time;
  const sp = PLAYER.roll.dist / PLAYER.roll.time;
  moveBy(hero, stepDelta.copy(hero.rollDir).multiplyScalar(sp * dt));
  hero.moveYaw = Math.atan2(hero.rollDir.x, hero.rollDir.z);
  hero.vel.copy(hero.rollDir).multiplyScalar(sp);
  if (hero.rollT >= 1) {
    hero.rollT = -1;
    hero.skidT = PLAYER.roll.skid;
    hero.rollCd = PLAYER.roll.cooldown;
  }
  return true;
}
/** one step of walking: the velocity eases toward mv x speed (mv: the world-space stick, consumed), then it moves */
export function walk(hero: Player, mv: THREE.Vector3, speed: number, dt: number) {
  hero.vel.lerp(mv.multiplyScalar(speed), Math.min(1, dt * 14));
  moveBy(hero, stepDelta.copy(hero.vel).multiplyScalar(dt));
}
/** the body faces where it walks, or turns to its aim when standing and aiming well away from its facing */
export function faceWalk(hero: Player) {
  if (hero.vel.lengthSq() > 0.3) hero.moveYaw = Math.atan2(hero.vel.x, hero.vel.z);
  else if (Math.abs(angDiff(hero.aimYaw, hero.moveYaw)) > 1.3) hero.moveYaw = hero.aimYaw;
}

/** one step's movement decision, made by the player who owns the body (core/net/protocol.ts sends it). mx, mz: the
 *  world-space stick; speed: the walking speed the owner's own state gave (load, gun, gear, supplies, aim, pain) */
export type BodyCommand = {
  seq: number;
  mx: number;
  mz: number;
  speed: number;
  sprinting: boolean;
  /** a dash started on this step */
  rollStart: boolean;
  aimYaw: number;
  aimX: number;
  aimZ: number;
};
const swimEv = createSwimEvents();
/** step a body from its owner's command. The host steps a guest this way (replay false: its noises reach the enemies,
 *  the sea can drown it); the guest replays its own pending commands this way after a correction (replay true: only
 *  the movement, which the live step already heard and felt) */
export function stepBody(hero: Player, c: BodyCommand, dt: number, replay: boolean) {
  hero.rollCd -= dt;
  if (!replay) {
    hero.iframes = Math.max(0, hero.iframes - dt);
    hero.painT -= dt;
    if (hero.hurtT >= 0) {
      hero.hurtT += dt / 0.35;
      if (hero.hurtT >= 1) hero.hurtT = -1;
    }
  }
  if (!hero.alive || hero.zipping) return;
  hero.aimYaw = c.aimYaw;
  hero.aimPoint.set(c.aimX, hero.pp.y + 1, c.aimZ);
  const mv = cmdMove.set(c.mx, 0, c.mz);
  if (c.rollStart && hero.rollT < 0) {
    hero.rollT = 0;
    hero.rollDir.copy(mv.lengthSq() > 0.01 ? mv.normalize() : tmp.set(Math.sin(c.aimYaw), 0, Math.cos(c.aimYaw)));
    if (!replay) makeNoise(hero, hero.pp, PLAYER.roll.noise, "roll");
  }
  if (rollMotion(hero, dt)) return;
  hero.sprinting = c.sprinting;
  hero.skidT -= dt;
  walk(hero, mv.set(c.mx, 0, c.mz), c.speed, dt);
  faceWalk(hero);
  if (replay) return;
  const moving = c.mx * c.mx + c.mz * c.mz > 0.01;
  if (hero.vel.lengthSq() > 0.3) {
    hero.stepT -= dt * hero.vel.length();
    if (hero.stepT < 0) {
      hero.stepT = 1.7;
      if (hero.sprinting) makeNoise(hero, hero.pp, 7, "step");
    }
  }
  updateSwim(hero, hero.swim, dt, hero.sprinting, moving, swimEv);
  if (swimEv.drowned) G.factionLog.deathCause = "sea";
}
