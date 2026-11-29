// Route a body's full collision footprint along the one-unit navigation grid.
import { DC, DR, GH, GW, ci, cx, cz, passCache } from "./grid-core";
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
    if (!route.length) route = bodyPathFromPocket(ax, az, bx, bz, nodes, radius, reach + 1, footprint);
  }
  const end = route.at(-1);
  if (end && Math.hypot(end.x - bx, end.z - bz) > 0.15 && leg(end.x, end.z, bx, bz)) route.push({ x: bx, z: bz });
  return route;
}

/** A short search at sub-cell resolution can turn inside a pocket before joining the main grid. */
function bodyPathFromPocket(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  nodes: number,
  radius: number,
  reach: number,
  footprint: (x: number, z: number) => boolean,
) {
  const step = 0.125;
  const span = Math.ceil(reach / step);
  const width = 2 * span + 1;
  const seen = new Uint8Array(width * width);
  const origin = ci(ax, az);
  const underground = isUnder(ax);
  const leg = (from: { x: number; z: number }, to: { x: number; z: number }) =>
    bodyWalk(from.x, from.z, to.x, to.z, radius);
  const queue = [{ c: span, r: span, x: ax, z: az, prev: -1, cost: 0 }];
  const joins = new Map<number, { cost: number; via: number }>();
  seen[span * width + span] = 1;

  for (let i = 0; i < queue.length; i++) {
    const at = queue[i];
    const cell = ci(at.x, at.z);
    if (cell !== origin && passCache[cell]) {
      const center = { x: cx(cell % GW), z: cz((cell / GW) | 0) };
      const cost = at.cost + Math.hypot(center.x - at.x, center.z - at.z);
      if (cost < (joins.get(cell)?.cost ?? Infinity) && footprint(center.x, center.z) && leg(at, center))
        joins.set(cell, { cost, via: i });
    }
    for (let d = 0; d < DC.length; d++) {
      const c = at.c + DC[d],
        r = at.r + DR[d];
      if (c < 0 || r < 0 || c >= width || r >= width || seen[r * width + c]) continue;
      const x = ax + (c - span) * step,
        z = az + (r - span) * step;
      if (isUnder(x) !== underground || ci(x, z) < 0 || clearance(x, z, true, radius) < radius - 1e-6) {
        seen[r * width + c] = 1;
        continue;
      }
      const mx = (at.x + x) / 2,
        mz = (at.z + z) / 2;
      if (clearance(mx, mz, true, radius) < radius - 1e-6) continue;
      seen[r * width + c] = 1;
      queue.push({ c, r, x, z, prev: i, cost: at.cost + (d >= 4 ? Math.SQRT2 : 1) * step });
    }
  }

  if (!joins.size) return [];
  const route = path(ax, az, bx, bz, nodes, footprint, {
    // Keep the entry centre in the returned path. Its approach is reconstructed below.
    walk: (x, z, tx, tz) => (x !== ax || z !== az) && bodyWalk(x, z, tx, tz, radius),
    starts: [...joins].map(([cell, { cost }]) => ({ cell, cost })),
  });
  const first = route[0];
  if (!first) return [];
  const entry = joins.get(ci(first.x, first.z));
  if (!entry) return [];

  const steps = [];
  for (let i = entry.via; i > 0; i = queue[i].prev) steps.push(queue[i]);
  steps.reverse();
  const prefix = [];
  let from = queue[0];
  for (let i = 0; i < steps.length; i++) {
    if (leg(from, steps[i + 1] ?? first)) continue;
    from = steps[i];
    prefix.push({ x: from.x, z: from.z });
  }
  return [...prefix, ...route];
}
