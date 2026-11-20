// Shared rig maths: the axes, a scratch quaternion, angle wrapping and the gait cycle length. Split from
// actors/rig.ts (code-health C).
import * as THREE from "three";

/** metres one cycle of each gait covers with planted feet (from tools/blender/monkey_anim.py GAIT_LEN /
 *  build_gorilla.py) */
export const GAIT_LEN = { walk: 0.8, run: 2.2, runBack: 1.636, strafe: 1.0, gorillaWalk: 1.7 };
export const Q = new THREE.Quaternion(),
  UP = new THREE.Vector3(0, 1, 0),
  XA = new THREE.Vector3(1, 0, 0),
  ZA = new THREE.Vector3(0, 0, 1);
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
