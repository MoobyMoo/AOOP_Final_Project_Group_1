// The foreman's tells and his charge (ai/bossfight.ts runs them). Tells live on his body, never on the ground (the
// owner: "line indicators ... make the game look kinda cheap"; Duckov has none either, BOSS_FINDINGS 1.8): his pose
// pushed by squash, stretch and lean on top of the clip, dust at his feet, the glint just before the hit. The charge
// runs straight along its locked line until something solid stops him (any of his front probes, not just the centre).
import * as THREE from "three";
import { flat, type Enemy } from "../core/state";
import { bossChargeBlocked, bossChargeBrakes, inAttackArea, type BossBrain } from "./boss";
import { BOSS, BOSS_TELLS, type BossPoint } from "./bossdata";
import { walkable } from "../world/grid-core";
import { sfx } from "../core/audio";
import { burst } from "../../fx";
import { hurtPlayer } from "../actors/player-hit";
import { glint, dust } from "./telegraph";
import * as arena from "./bossarena";
import { bossClipOf } from "./bosspose";
import { BOSS_BEATS } from "../actors/clipinfo";
import type { Player } from "../core/state";
import { cosmeticRandom } from "../core/rngs";
import { smooth } from "../actors/rig-load";

export type TellState = { tellT: number; glinted: boolean };
/** bait: was something solid right behind where you stood when the lane locked (null until the run's first frame) */
export type ChargeState = { from: BossPoint | null; stall: number; hit: boolean; bait: boolean | null };
const FRONT_PROBES = [0, -0.6, 0.6] as const;
const tmp = new THREE.Vector3();

export function tells(t: TellState, brain: BossBrain, yard: arena.Arena, e: Enemy, dt: number) {
  const winding = brain.state === "windup";
  const lifting = winding && (brain.attack === "toss" || brain.attack === "drum");
  if (!lifting) arena.dropHeld(yard);
  if (winding) {
    windupDust(t, brain, e, dt);
    if (!t.glinted && !TRACKED.includes(brain.attack) && brain.timer <= BOSS_TELLS.glintBefore) {
      t.glinted = true;
      glint(e);
    }
    if (lifting) holdPayload(yard, e);
  }
  posePush(e, brain.state === "active" && brain.attack === "charge" ? BOSS_TELLS.run : null, dt);
}
/** the charge glints at its lock and the leap's tell is him leaving the ground: neither gets the pre-hit glint */
const TRACKED: readonly string[] = ["charge", "leap"];
/** the crate or drum waits on the ground until his fists close on it (the lift clip), then rides between them to
 *  the release */
function holdPayload(yard: arena.Arena, e: Enemy) {
  const c = bossClipOf(e);
  const u = c?.u ?? 0;
  const grip = c?.clip === "toss" ? 1 : c?.clip === "toss_windup" ? smooth(BOSS_BEATS.tossGrip, GRIP_CLOSED, u) : 0;
  e.rig.root.updateMatrixWorld(true);
  e.rig.sockets.handL.getWorldPosition(tmp);
  e.rig.sockets.handR.getWorldPosition(hands);
  hands.add(tmp).multiplyScalar(0.5);
  arena.holdUp(yard, e, grip, hands);
}
/** toss_windup (the crate's lift and the drum's): the fists are shut on it by here (tools/blender/README.md: they
 *  close at 0.3 to 0.4) */
const GRIP_CLOSED = 0.4;
const hands = new THREE.Vector3();
/** knuckles digging in before a charge (dirt thrown back), a dust swirl round his feet before a pound or a leap */
function windupDust(t: TellState, brain: BossBrain, e: Enemy, dt: number) {
  t.tellT -= dt;
  if (t.tellT > 0) return;
  if (brain.attack === "charge") {
    t.tellT = BOSS_TELLS.dustEvery.charge;
    dust(e.p, 4, Math.sin(brain.lockedYaw) * 1.6, Math.cos(brain.lockedYaw) * 1.6);
    if (cosmeticRandom() < 0.5) sfx("impactDirt", 0.35);
  } else if (brain.attack === "slam" || brain.attack === "leap") {
    t.tellT = BOSS_TELLS.dustEvery[brain.attack];
    const a = cosmeticRandom() * Math.PI * 2;
    dust(tmp.set(e.p.x + Math.cos(a) * 1.3, e.p.y, e.p.z + Math.sin(a) * 1.3), 2);
  }
}
/** squash, stretch and lean on top of the old run loop, eased in (and back out when the run is over) */
function posePush(e: Enemy, pose: { sy: number; sxz: number; lean: number } | null, dt: number) {
  const root = e.rig.root;
  root.rotation.order = "YXZ";
  const sy = 1 + (pose ? pose.sy : 0);
  const sxz = 1 + (pose ? pose.sxz : 0);
  const lean = pose ? pose.lean : 0;
  const blend = Math.min(1, dt * BOSS_TELLS.poseBlend);
  root.scale.x += (sxz - root.scale.x) * blend;
  root.scale.y += (sy - root.scale.y) * blend;
  root.scale.z += (sxz - root.scale.z) * blend;
  root.rotation.x += (lean - root.rotation.x) * blend;
}

// ---------------------------------------------------------------- the charge
/** straight along the locked line at BOSS.charge.speed until something solid stops him or the run ends; returns true
 *  the frame it hits you */
export function charge(
  hero: Player,
  run: ChargeState,
  brain: BossBrain,
  yard: arena.Arena,
  e: Enemy,
  dt: number,
): boolean {
  const fx = Math.sin(brain.lockedYaw);
  const fz = Math.cos(brain.lockedYaw);
  const step = BOSS.charge.speed * dt;
  const reach = e.rig.bounds.radius * 0.8;
  e.face = brain.lockedYaw;
  e.vel.set(0, 0, 0);
  const nx = e.p.x + fx * step;
  const nz = e.p.z + fz * step;
  run.bait ??= baited(yard, brain.target, fx, fz, reach);
  let hit = arena.breakableAt(yard, nx + fx * reach, nz + fz * reach);
  if (hit && hit.kind !== "drum") {
    arena.breakProp(yard, hit); // his own crates and sandbags don't stop him: he ploughs through and they're gone
    hit = null;
  }
  if (hit || frontBlocked(nx, nz, fx, fz, reach) || stalled(run, e, fx, fz, step)) {
    if (!run.bait)
      bossChargeBrakes(brain); // no bait: he saw it coming and digs his heels in short of it
    else {
      if (hit) arena.breakProp(yard, hit);
      bossChargeBlocked(brain);
      burst(tmp.set(nx + fx * reach, e.p.y + 1.8, nz + fz * reach), 16, "#ffd84a", 1.2);
    }
  } else {
    e.p.x = nx;
    e.p.z = nz;
  }
  if (run.hit || flat(e.p, hero.pp) >= reach + 0.6) return false;
  if (!inAttackArea("charge", e.p, brain.lockedYaw, brain.target, hero.pp, 0.3)) return false;
  run.hit = true;
  if (!hurtPlayer(hero, e.p, "foreman charge", BOSS.charge.damage, undefined, BOSS.blunt)) return false;
  hero.vel.x += fx * 5;
  hero.vel.z += fz * 5;
  return true;
}
/** real bait: something solid (a tree, a rock, the office, a standing drum; not his own crates and sandbags, which
 *  he ploughs through) within BOSS.charge.bait u behind where you stood at the lock, across his front */
function baited(yard: arena.Arena, at: BossPoint, fx: number, fz: number, reach: number): boolean {
  for (let d = BAIT_STEP; d <= BOSS.charge.bait; d += BAIT_STEP) {
    const x = at.x + fx * d;
    const z = at.z + fz * d;
    const prop = arena.breakableAt(yard, x, z);
    if (prop) {
      if (prop.kind === "drum") return true;
      continue;
    }
    for (const o of FRONT_PROBES) if (!walkable(x + fz * o * reach, z - fx * o * reach)) return true;
  }
  return false;
}
const BAIT_STEP = 0.25;
/** what a charge from here at `to` would meet before it reaches you: probes across his body width (LANE_PROBES),
 *  swept along the lane to your near side. False when something solid stands between: he keeps
 *  walking instead of charging into it (he stunned himself on rocks 6 u short of a standing hero, Fable's hunt review
 *  2026-11-20). A prop behind you is fair bait and is not in the sweep */
export function laneClear(yard: arena.Arena | null, e: Enemy, to: BossPoint): boolean {
  return bodyLane(yard, e.p, to, e.rig.bounds.radius * 0.8, LANE_STOP);
}
/** his whole body can travel from `from` to `stop` u short of `to`: the front probes across his width (reach u),
 *  swept along the line (ai/enemies.ts uses it for a sidestep round something his hunt walk is wedged on) */
export function bodyLane(yard: arena.Arena | null, from: BossPoint, to: BossPoint, reach: number, stop = 0): boolean {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const d = Math.hypot(dx, dz);
  if (d <= reach) return true;
  const fx = dx / d;
  const fz = dz / d;
  for (let s = LANE_STEP; s + reach < d - stop; s += LANE_STEP) {
    const nx = from.x + fx * s;
    const nz = from.z + fz * s;
    const prop = yard && arena.breakableAt(yard, nx + fx * reach, nz + fz * reach, LANE_PROP);
    if (prop && prop.kind === "drum") return false;
    if (prop) continue; // a crate or a sandbag run: he goes through it (charge)
    for (const o of LANE_PROBES) {
      if (!walkable(nx + fx * reach + fz * o * reach, nz + fz * reach - fx * o * reach)) return false;
    }
  }
  return true;
}
/** across his whole body, wider than the run's own front probes: a tent's posts slipped between those and the
 *  collision push stopped him anyway (the stall), so the sweep reads his full width */
const LANE_PROBES = [0, -0.5, 0.5, -1, 1] as const;
/** the sweep's step (u, under a run's per-frame step at 60 fps) and how short of your middle it stops (your body) */
const LANE_STEP = 0.2;
/** a breakable this much wider than itself still counts as what the sweep is touching (its blocker circles) */
const LANE_PROP = 1.2;
const LANE_STOP = 0.4;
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
  run.bait = null;
}
