// The fitted sun-shadow box (graphics setting shadowFit, Low and Medium; PERF_PLAN.md change 8). The box shrinks to
// the light-space bounds of what the camera sees: the ground under the four screen corners, from RECEIVER_LO below to
// RECEIVER_HI above the focus, so roofs and crowns at the edge keep their shadows. A caster and the shadow it throws
// land on the same light-space point, so every shadow on screen still falls inside the box. Rounded up to ROUND u so
// the box doesn't breathe from frame to frame. Scratch vectors only: no allocation per call.
import * as THREE from "three";

const RECEIVER_LO = -1;
const RECEIVER_HI = 10;
const MARGIN = 1;
const ROUND = 2;
const MAX_RAY = 400;
const HEIGHTS = [RECEIVER_LO, RECEIVER_HI];
const SIGNS = [-1, 1];
const UP = new THREE.Vector3(0, 1, 0);
const lx = new THREE.Vector3();
const ly = new THREE.Vector3();
const dir = new THREE.Vector3();
const hit = new THREE.Vector3();

/** writes the half extents (light-space x and y) into `out`, never larger than `full`; false if a corner ray misses
 *  the receiver planes (then `out` is `full`) */
export function fitShadowBox(
  cam: THREE.Camera,
  focus: THREE.Vector3,
  sunDir: THREE.Vector3,
  full: { x: number; y: number },
  out: { x: number; y: number },
): boolean {
  out.x = full.x;
  out.y = full.y;
  cam.updateMatrixWorld();
  // the shadow camera looks down -sunDir with +y up: its right and up axes
  lx.crossVectors(UP, sunDir).normalize();
  ly.crossVectors(sunDir, lx);
  let mx = 0;
  let my = 0;
  for (const h of HEIGHTS) {
    for (const cx of SIGNS) {
      for (const cy of SIGNS) {
        dir.set(cx, cy, 0.5).unproject(cam).sub(cam.position);
        const t = (focus.y + h - cam.position.y) / dir.y;
        if (!(t > 0 && t < MAX_RAY)) return false;
        hit.copy(cam.position).addScaledVector(dir, t).sub(focus);
        mx = Math.max(mx, Math.abs(hit.dot(lx)));
        my = Math.max(my, Math.abs(hit.dot(ly)));
      }
    }
  }
  out.x = Math.min(full.x, Math.ceil((mx + MARGIN) / ROUND) * ROUND);
  out.y = Math.min(full.y, Math.ceil((my + MARGIN) / ROUND) * ROUND);
  return true;
}
