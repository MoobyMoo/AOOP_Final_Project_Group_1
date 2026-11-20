// Blocking the nav grid (code-health D, split from world/grid.ts): a placed piece's collider written into the cells,
// and cells blocked or freed at run time (doors, broken walls).
import type { Collider } from "../contracts";
import { toWorld } from "./map/types";
import { Blocker, MOVE, RAMF, SHOT, blockers, ci, cols, navDyn } from "./grid-core";

export function addCollider(
  c: Collider,
  tf: { x: number; z: number; yaw?: number; s?: number },
  gateI = -1,
  ram = false,
  whenOpen = false,
) {
  const k = tf.s ?? 1,
    flags = (c.move ? MOVE : 0) | (c.shot && !c.low ? SHOT : 0) | (ram ? RAMF : 0);
  if (!flags) return;
  if (c.t === "circle") {
    const [x, z] = toWorld(tf, c.x, c.z);
    cols.push({ circle: true, x, z, r: c.r * k, hx: 0, hz: 0, c: 1, s: 0, flags, gate: gateI, whenOpen });
    return;
  }
  let lx: number, lz: number, hx: number, hz: number, yaw: number;
  if (c.t === "box") {
    lx = c.x;
    lz = c.z;
    hx = c.w / 2;
    hz = c.d / 2;
    yaw = c.yaw ?? 0;
  } else {
    lx = (c.ax + c.bx) / 2;
    lz = (c.az + c.bz) / 2;
    hx = c.thick / 2;
    hz = Math.hypot(c.bx - c.ax, c.bz - c.az) / 2;
    yaw = Math.atan2(c.bx - c.ax, c.bz - c.az);
  }
  const [x, z] = toWorld(tf, lx, lz),
    wy = (tf.yaw ?? 0) + yaw;
  // shots step 0.2 u: keep anything that stops them at least 0.3 thick so no bullet steps over it
  if (flags & SHOT) {
    hx = Math.max(hx, 0.15 / k);
    hz = Math.max(hz, 0.15 / k);
  }
  cols.push({
    circle: false,
    x,
    z,
    r: Math.hypot(hx, hz) * k,
    hx: hx * k,
    hz: hz * k,
    c: Math.cos(wy),
    s: Math.sin(wy),
    flags,
    gate: gateI,
    whenOpen,
  });
}
/** register a per-raid solid prop (a crate). Static scenery never goes through here */
export function block(x: number, z: number, r: number, shots = true, ram = false, id?: string) {
  const b = { x, z, r, shots, ram, id };
  blockers.push(b);
  for (let gz = Math.floor(z - r - 1); gz <= z + r + 1; gz++)
    for (let gx = Math.floor(x - r - 1); gx <= x + r + 1; gx++) {
      const i = ci(gx + 0.5, gz + 0.5);
      if (i >= 0 && Math.hypot(gx + 0.5 - x, gz + 0.5 - z) < r + 0.2) navDyn[i]++;
    }
  return b;
}
/** take a per-raid blocker away again (a prop the foreman smashed, ai/bossfight.ts): collision and A* free its cells */
export function unblock(b: Blocker) {
  const k = blockers.indexOf(b);
  if (k < 0) return;
  blockers.splice(k, 1);
  const { x, z, r } = b;
  for (let gz = Math.floor(z - r - 1); gz <= z + r + 1; gz++) {
    for (let gx = Math.floor(x - r - 1); gx <= x + r + 1; gx++) {
      const i = ci(gx + 0.5, gz + 0.5);
      const inside = Math.hypot(gx + 0.5 - x, gz + 0.5 - z) < r + 0.2;
      if (i >= 0 && inside && navDyn[i] > 0) navDyn[i]--;
    }
  }
}
