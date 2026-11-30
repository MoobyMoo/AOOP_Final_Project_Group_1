// Blocking the nav grid (code-health D, split from world/grid.ts): a placed piece's collider written into the cells,
// and cells blocked or freed at run time (doors, broken walls).
import type { Collider } from "../contracts";
import { toWorldCollider } from "./map/types";
import { Blocker, MOVE, RAMF, SHOT, blockers, ci, cols, markNavDirty, navDyn } from "./grid-core";

export function addCollider(
  c: Collider,
  tf: { x: number; z: number; yaw?: number; s?: number },
  gateI = -1,
  ram = false,
  whenOpen = false,
) {
  const flags = (c.move ? MOVE : 0) | (c.shot && !c.low ? SHOT : 0) | (ram ? RAMF : 0);
  if (!flags) return;
  // shots step 0.2 u: keep anything that stops them at least 0.3 thick so no bullet steps over it
  cols.push({ ...toWorldCollider(c, tf, flags & SHOT ? 0.15 : 0), flags, gate: gateI, whenOpen });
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
  markNavDirty();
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
  markNavDirty();
}
