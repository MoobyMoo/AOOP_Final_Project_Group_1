// Surprise Inspection, the foreman's leap (ai/bossfight.ts runs it; the brain's side is ai/bossbrain.ts). Only his
// drawn body leaves the ground (ai/bosspose.ts lifts it): his place in the sim slides along the ground under it from
// where he took off to where he comes down, so nothing off the ground plane is simulated. While he is up he passes
// over bodies and props (Enemy.aloft, ai/enemies.ts separate). His own shadow travels with him: that is the tell of
// where he lands, and nothing is drawn on the ground for it (the lead's condition on FOREMAN_V2.md).
import * as THREE from "three";
import { G, flat, type Enemy, type Player } from "../core/state";
import { BOSS } from "./bossdata";
import type { BossBrain } from "./bossrules";
import { walkable } from "../world/grid-core";
import { standHeight } from "../world/terrain-height";
import { sfx } from "../core/audio";
import { burst } from "../../fx";
import { hurtPlayer } from "../actors/player-hit";
import { dust } from "./telegraph";
import { setBossLift } from "./bosspose";

export type LeapState = { fromX: number; fromZ: number; up: boolean };
export const newLeap = (): LeapState => ({ fromX: 0, fromZ: 0, up: false });
/** the landing is walked back toward the take-off in steps this long until it is open ground (u) */
const BACK_STEP = 0.5;
const tmp = new THREE.Vector3();

/** he leaves the ground: the landing (brain.target) is pulled back along his line to open ground if it isn't */
export function leapOff(l: LeapState, brain: BossBrain, e: Enemy) {
  l.fromX = e.p.x;
  l.fromZ = e.p.z;
  l.up = true;
  e.aloft = true;
  const dx = brain.target.x - e.p.x;
  const dz = brain.target.z - e.p.z;
  const d = Math.hypot(dx, dz);
  let back = 0;
  while (back < d && !walkable(brain.target.x - (dx / d) * back, brain.target.z - (dz / d) * back)) back += BACK_STEP;
  const k = d > 0 ? Math.min(1, back / d) : 0;
  brain.target.x -= dx * k;
  brain.target.z -= dz * k;
  sfx("throw", 0.9);
  for (let i = 0; i < 3; i++) dust(e.p, 4, Math.sin(e.face + i - 1) * 1.4, Math.cos(e.face + i - 1) * 1.4);
}
/** in the air: his ground point slides to the landing and his body rides an arc over it */
export function leapFly(l: LeapState, brain: BossBrain, e: Enemy) {
  const k = Math.min(1, Math.max(0, 1 - brain.timer / BOSS.leap.flight));
  e.p.x = l.fromX + (brain.target.x - l.fromX) * k;
  e.p.z = l.fromZ + (brain.target.z - l.fromZ) * k;
  e.p.y = standHeight(e.p.x, e.p.z);
  e.vel.set(0, 0, 0);
  e.face = brain.lockedYaw;
  setBossLift(e, 4 * BOSS.leap.height * k * (1 - k));
}
/** he comes down on his fists; true when it caught the hero */
export function leapLands(hero: Player, l: LeapState, brain: BossBrain, e: Enemy): boolean {
  if (l.up) {
    e.p.x = brain.target.x;
    e.p.z = brain.target.z;
    e.p.y = standHeight(e.p.x, e.p.z);
  }
  leapEnds(l, e);
  G.stage.trauma = Math.min(1, G.stage.trauma + 0.5);
  sfx("slam");
  burst(tmp.set(e.p.x, e.p.y + 0.3, e.p.z), 26, "#c9a46a", 1.6, 2);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    dust(tmp.set(e.p.x + Math.cos(a) * 1.6, e.p.y, e.p.z + Math.sin(a) * 1.6), 3);
  }
  if (flat(e.p, hero.pp) > BOSS.leap.radius) return false;
  return hurtPlayer(hero, e.p, "foreman leap", BOSS.leap.damage, undefined, BOSS.blunt) > 0;
}
/** back on the ground (a landing, a new raid, the KO) */
export function leapEnds(l: LeapState, e: Enemy) {
  l.up = false;
  e.aloft = false;
  setBossLift(e, 0);
}
