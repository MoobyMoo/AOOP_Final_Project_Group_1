// Route a body's full collision footprint along the one-unit navigation grid.
import { GH, GW, ci, cx, cz, passCache } from "./grid-core";
import { clearance } from "./grid-collide";
import { isUnder, path } from "./grid-path";

/** Sample the whole leg against the same solid props, doors, crates and ground used by body collision. */
export function bodyWalk(ax: number, az: number, bx: number, bz: number, radius: number) {
  if (isUnder(ax) !== isUnder(bx)) return false;
  const dx = bx - ax,
    dz = bz - az;
  const count = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.2));
  // A body pushed against two colliders can start slightly in contact. The first steps must ease it out.
  const contact = Math.max(radius - 0.06, clearance(ax, az, true, radius));
  for (let i = 1; i <= count; i++) {
    const x = ax + (dx * i) / count,
      z = az + (dz * i) / count;
    const needed = i <= 2 && i < count ? contact : radius;
    if (ci(x, z) < 0 || clearance(x, z, true, needed) < needed - 1e-6) return false;
  }
  return true;
}

/** Radius-aware navigation on the same grid, with room for the wide body's turns at cell centres. */
export function bodyPath(ax: number, az: number, bx: number, bz: number, nodes: number, radius: number) {
  const stand = radius + 0.08;
  const footprint = (x: number, z: number) => clearance(x, z, true, stand) >= stand;
  const leg = (fx: number, fz: number, tx: number, tz: number) => bodyWalk(fx, fz, tx, tz, radius);
  let route = path(ax, az, bx, bz, nodes, footprint, { walk: leg });
  if (!route.length) {
    const origin = ci(ax, az);
    if (origin < 0 || isUnder(ax) !== isUnder(bx)) return route;
    const starts = [];
    const reach = 4 + Math.ceil(radius),
      c0 = origin % GW,
      r0 = (origin / GW) | 0;
    // The first clear grid centre can sit past every immediately adjacent one.
    for (let r = Math.max(0, r0 - reach); r <= Math.min(GH - 1, r0 + reach); r++) {
      for (let c = Math.max(0, c0 - reach); c <= Math.min(GW - 1, c0 + reach); c++) {
        const cell = r * GW + c;
        if (cell === origin || !passCache[cell]) continue;
        const x = cx(c),
          z = cz(r),
          cost = Math.hypot(x - ax, z - az);
        if (cost <= reach && footprint(x, z) && leg(ax, az, x, z)) starts.push({ cell, cost });
      }
    }
    if (starts.length) route = path(ax, az, bx, bz, nodes, footprint, { walk: leg, starts });
  }
  const end = route.at(-1);
  if (end && Math.hypot(end.x - bx, end.z - bz) > 0.15 && leg(end.x, end.z, bx, bz)) route.push({ x: bx, z: bz });
  return route;
}
