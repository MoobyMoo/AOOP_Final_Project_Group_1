// The foreman's tells and his charge (ai/bossfight.ts runs them). Tells live on his body, never on the ground (the
// owner: "line indicators ... make the game look kinda cheap"; Duckov has none either, BOSS_FINDINGS 1.8): his pose
// pushed by squash, stretch and lean on top of the clip, dust at his feet, the glint just before the hit. The charge
// runs straight along its locked line until something solid stops him (any of his front probes, not just the centre).
import * as THREE from "three";
import { G, flat, type Enemy } from "../core/state";
import { bossChargeBlocked, inAttackArea, windupTime, type BossBrain } from "./boss";
import { BOSS, BOSS_TELLS, type BossPoint } from "./bossdata";
import { walkable } from "../world/grid";
import { sfx } from "../core/audio";
import { burst } from "../../fx";
import { hurtPlayer } from "../actors/player";
import { glint, dust } from "./telegraph";
import * as arena from "./bossarena";

export type TellState = { tellT: number; glinted: boolean };
export type ChargeState = { from: BossPoint | null; stall: number; hit: boolean };
const FRONT_PROBES = [0, -0.6, 0.6] as const;
const tmp = new THREE.Vector3();

export function tells(t: TellState, brain: BossBrain, yard: arena.Arena, e: Enemy, dt: number) {
  const winding = brain.state === "windup";
  if (!(winding && brain.attack === "toss")) arena.dropHeld(yard);
  let pose: { sy: number; sxz: number; lean: number } | null = null;
  let k = 0;
  if (winding) {
    const progress = Math.min(1, 1 - brain.timer / Math.max(0.01, windupTime(brain.attack, brain.phase)));
    k = progress * progress * (3 - 2 * progress);
    pose = BOSS_TELLS.pose[brain.attack];
    windupDust(t, brain, e, dt);
    if (!t.glinted && brain.attack !== "charge" && brain.timer <= BOSS_TELLS.glintBefore) {
      t.glinted = true;
      glint(e);
    }
    arena.holdCrate(yard, e, k);
  } else if (brain.state === "active") {
    pose = BOSS_TELLS.pose.active;
    k = 1;
  }
  posePush(e, pose, k, dt);
}
/** knuckles digging in before a charge (dirt thrown back), a dust swirl round his feet before a pound */
function windupDust(t: TellState, brain: BossBrain, e: Enemy, dt: number) {
  t.tellT -= dt;
  if (t.tellT > 0) return;
  if (brain.attack === "charge") {
    t.tellT = BOSS_TELLS.dustEvery.charge;
    dust(e.p, 4, Math.sin(brain.lockedYaw) * 1.6, Math.cos(brain.lockedYaw) * 1.6);
    if (Math.random() < 0.5) sfx("impactDirt", 0.35);
  } else if (brain.attack === "slam") {
    t.tellT = BOSS_TELLS.dustEvery.slam;
    const a = Math.random() * Math.PI * 2;
    dust(tmp.set(e.p.x + Math.cos(a) * 1.3, e.p.y, e.p.z + Math.sin(a) * 1.3), 2);
  }
}
/** squash, stretch and lean on top of the clip, eased toward the wind-up's pose (and back when it's over) */
function posePush(e: Enemy, pose: { sy: number; sxz: number; lean: number } | null, k: number, dt: number) {
  const root = e.rig.root;
  root.rotation.order = "YXZ";
  const sy = 1 + (pose ? pose.sy * k : 0);
  const sxz = 1 + (pose ? pose.sxz * k : 0);
  const lean = pose ? pose.lean * k : 0;
  const blend = Math.min(1, dt * BOSS_TELLS.poseBlend);
  root.scale.x += (sxz - root.scale.x) * blend;
  root.scale.y += (sy - root.scale.y) * blend;
  root.scale.z += (sxz - root.scale.z) * blend;
  root.rotation.x += (lean - root.rotation.x) * blend;
}

// ---------------------------------------------------------------- the charge
/** straight along the locked line at BOSS.charge.speed until something solid stops him or the run ends; returns true
 *  the frame it hits you */
export function charge(run: ChargeState, brain: BossBrain, yard: arena.Arena, e: Enemy, dt: number): boolean {
  const fx = Math.sin(brain.lockedYaw);
  const fz = Math.cos(brain.lockedYaw);
  const step = BOSS.charge.speed * dt;
  const reach = e.rig.bounds.radius * 0.8;
  e.face = brain.lockedYaw;
  e.vel.set(0, 0, 0);
  const nx = e.p.x + fx * step;
  const nz = e.p.z + fz * step;
  const hit = arena.breakableAt(yard, nx + fx * reach, nz + fz * reach);
  if (hit || frontBlocked(nx, nz, fx, fz, reach) || stalled(run, e, fx, fz, step)) {
    if (hit && (hit.kind !== "sandbag" || brain.phase >= 2)) arena.breakProp(yard, hit);
    bossChargeBlocked(brain);
    burst(tmp.set(nx + fx * reach, e.p.y + 1.8, nz + fz * reach), 16, "#ffd84a", 1.2);
  } else {
    e.p.x = nx;
    e.p.z = nz;
  }
  if (run.hit || flat(e.p, G.pp) >= reach + 0.6) return false;
  if (!inAttackArea("charge", e.p, brain.lockedYaw, brain.target, G.pp, 0.3)) return false;
  run.hit = true;
  if (!hurtPlayer(e.p, "foreman charge", BOSS.charge.damage, undefined, BOSS.blunt)) return false;
  G.vel.x += fx * 5;
  G.vel.z += fz * 5;
  return true;
}
/** his whole front, not just the centreline: a stack that clips a shoulder stops him too */
function frontBlocked(nx: number, nz: number, fx: number, fz: number, reach: number): boolean {
  for (const o of FRONT_PROBES) {
    if (!walkable(nx + fx * reach + fz * o * reach, nz + fz * reach - fx * o * reach)) return true;
  }
  return false;
}
/** wedged so collision pushes him back every frame (front probe clear, flank pinned): that's a wall too */
function stalled(run: ChargeState, e: Enemy, fx: number, fz: number, step: number): boolean {
  const gained = run.from ? (e.p.x - run.from.x) * fx + (e.p.z - run.from.z) * fz : step;
  run.stall = gained < step * 0.3 ? run.stall + 1 : 0;
  run.from ??= { x: 0, z: 0 };
  run.from.x = e.p.x;
  run.from.z = e.p.z;
  return run.stall >= 4;
}
export function resetCharge(run: ChargeState) {
  run.hit = false;
  run.from = null;
  run.stall = 0;
}
