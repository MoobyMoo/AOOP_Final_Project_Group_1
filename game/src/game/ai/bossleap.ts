// Surprise Inspection, the foreman's leap (ai/bossfight.ts runs it; the brain's side is ai/bossbrain.ts). Only his
// drawn body leaves the ground (ai/bosspose.ts lifts it): his place in the sim slides along the ground under it from
// where he took off to where he comes down, so nothing off the ground plane is simulated. While he is up he passes
// over bodies and props (Enemy.aloft, ai/enemies.ts separate). His own soft shadow travels under him, the same blob a
// crate in flight has: it is where he is, not a mark of where he will be (the lead's condition on FOREMAN_V2.md).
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
import { giveShadow, groundShadow } from "./bossarena";

export type LeapState = { fromX: number; fromZ: number; up: boolean; shadow: THREE.Mesh | null };
export const newLeap = (): LeapState => ({ fromX: 0, fromZ: 0, up: false, shadow: null });
/** his shadow on the ground under the leap: SHADOW.wide u across and faint at the top of the arc, down to SHADOW.tight
 *  and dark as he comes in. With his body up off the top of a 45 degree screen it is what says where he is */
const SHADOW = { wide: 5.2, tight: 3.2, faint: 0.35, dark: 0.8 } as const;
const tmp = new THREE.Vector3();

/** he leaves the ground. The landing (brain.target) is moved to the open ground nearest it if it isn't open (rings
 *  out to LAND.reach u): pulled back along his line only, it could come all the way back to where he stood, and he
 *  leapt on the spot 33 times at a player behind a crate stack */
export function leapOff(l: LeapState, brain: BossBrain, e: Enemy) {
  l.fromX = e.p.x;
  l.fromZ = e.p.z;
  l.up = true;
  e.aloft = true;
  if (!openGround(brain.target)) {
    // nowhere to come down near you (you're out in the water): he lands where he took off. He leapt into the sea
    // after a swimming hero and stood in it for two minutes, with no way home
    brain.target.x = e.p.x;
    brain.target.z = e.p.z;
  }
  sfx("throw", 0.9);
  for (let i = 0; i < 3; i++) dust(e.p, 4, Math.sin(e.face + i - 1) * 1.4, Math.cos(e.face + i - 1) * 1.4);
}
const LAND = { reach: 3, step: 0.5, dirs: 12 } as const;
function openGround(at: { x: number; z: number }): boolean {
  if (walkable(at.x, at.z)) return true;
  for (let r = LAND.step; r <= LAND.reach; r += LAND.step) {
    for (let i = 0; i < LAND.dirs; i++) {
      const a = (i * Math.PI * 2) / LAND.dirs;
      const x = at.x + Math.sin(a) * r;
      const z = at.z + Math.cos(a) * r;
      if (!walkable(x, z)) continue;
      at.x = x;
      at.z = z;
      return true;
    }
  }
  return false;
}
/** in the air: his ground point slides to the landing and his body rides an arc over it */
export function leapFly(l: LeapState, brain: BossBrain, e: Enemy) {
  const k = Math.min(1, Math.max(0, 1 - brain.timer / BOSS.leap.flight));
  e.p.x = l.fromX + (brain.target.x - l.fromX) * k;
  e.p.z = l.fromZ + (brain.target.z - l.fromZ) * k;
  e.p.y = standHeight(e.p.x, e.p.z);
  e.vel.set(0, 0, 0);
  e.face = brain.lockedYaw;
  const up = 4 * k * (1 - k);
  setBossLift(e, BOSS.leap.height * up);
  const size = SHADOW.tight + (SHADOW.wide - SHADOW.tight) * up;
  l.shadow = groundShadow(l.shadow, e.p.x, e.p.z, size, SHADOW.dark - (SHADOW.dark - SHADOW.faint) * up);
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
  if (l.shadow) giveShadow(l.shadow);
  l.shadow = null;
}
