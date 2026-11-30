// Bodies against the world's colliders: collide() pushes a circle out of walls, props and closed doors (the hero
// and every enemy, each step), ramAt() finds what a charge hits, clearance() how much room a point has. Split from
// world/grid.ts (code-health C).
import { BOUNDS } from "./map/outline";
import {
  DIRS8,
  GH,
  GW,
  MOVE,
  OPEN,
  RAMF,
  VOID,
  active,
  blockers,
  cells,
  ci,
  colDist,
  cols,
  cx,
  cz,
  navState,
} from "./grid-core";

/** Distance to the nearest active collider, crate or edge of the walkable ground, capped at the query distance. */
export function clearance(x: number, z: number, crates = true, limit = 3) {
  let d = limit;
  const reach = Math.ceil(limit);
  const c0 = Math.floor(x - BOUNDS.minX),
    r0 = Math.floor(z - BOUNDS.minZ);
  for (let dr = -reach; dr <= reach; dr++)
    for (let dc = -reach; dc <= reach; dc++) {
      const c = c0 + dc,
        r = r0 + dr;
      if (c < 0 || r < 0 || c >= GW || r >= GH) continue;
      const k = r * GW + c;
      if (cells[k] !== OPEN)
        d = Math.min(
          d,
          Math.max(0, Math.hypot(Math.max(0, Math.abs(cx(c) - x) - 0.5), Math.max(0, Math.abs(cz(r) - z) - 0.5))),
        );
      for (let n = navState.cellStart[k]; n < navState.cellStart[k + 1]; n++) {
        const q = cols[navState.cellItems[n]];
        if (q.flags & MOVE && active(q)) d = Math.min(d, colDist(q, x, z));
      }
    }
  if (crates) for (const b of blockers) d = Math.min(d, Math.hypot(x - b.x, z - b.z) - b.r);
  return d;
}
/** something tall and solid the Sleeper would ram within r of a point */
export function ramAt(x: number, z: number, r: number) {
  const c0 = Math.floor(x - BOUNDS.minX),
    r0 = Math.floor(z - BOUNDS.minZ);
  for (let dr = -1; dr <= 1; dr++)
    for (let dc = -1; dc <= 1; dc++) {
      const c = c0 + dc,
        rr = r0 + dr;
      if (c < 0 || rr < 0 || c >= GW || rr >= GH) continue;
      const i = rr * GW + c;
      for (let k = navState.cellStart[i]; k < navState.cellStart[i + 1]; k++) {
        const q = cols[navState.cellItems[k]];
        if (q.flags & RAMF && colDist(q, x, z) < r) return true;
      }
    }
  return false;
}
/** push a circle out of everything solid; returns true if it touched something */
export function collide(p: { x: number; z: number }, rad: number, water = false) {
  let hit = false;
  for (let it = 0; it < 2; it++) {
    const c0 = Math.floor(p.x - BOUNDS.minX),
      r0 = Math.floor(p.z - BOUNDS.minZ);
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        const c = c0 + dc,
          r = r0 + dr;
        if (c < 0 || r < 0 || c >= GW || r >= GH) continue;
        const i = r * GW + c;
        for (let k = navState.cellStart[i]; k < navState.cellStart[i + 1]; k++) {
          const q = cols[navState.cellItems[k]];
          if (!(q.flags & MOVE) || !active(q)) continue;
          const dx = p.x - q.x,
            dz = p.z - q.z;
          if (q.circle) {
            const d = Math.hypot(dx, dz),
              m = rad + q.r;
            if (d < m && d > 1e-4) {
              p.x = q.x + (dx / d) * m;
              p.z = q.z + (dz / d) * m;
              hit = true;
            }
            continue;
          }
          const lx = dx * q.c - dz * q.s,
            lz = dx * q.s + dz * q.c,
            ex = Math.abs(lx) - q.hx,
            ez = Math.abs(lz) - q.hz;
          if (ex >= rad || ez >= rad) continue;
          let nlx = lx,
            nlz = lz;
          if (ex <= 0 && ez <= 0) {
            if (ex > ez) nlx = Math.sign(lx || 1) * (q.hx + rad);
            else nlz = Math.sign(lz || 1) * (q.hz + rad);
          } // centre inside: out through the nearest face
          else {
            const qx = Math.max(-q.hx, Math.min(q.hx, lx)),
              qz = Math.max(-q.hz, Math.min(q.hz, lz)),
              d = Math.hypot(lx - qx, lz - qz);
            if (d >= rad || d < 1e-5) continue;
            nlx = qx + ((lx - qx) / d) * rad;
            nlz = qz + ((lz - qz) / d) * rad;
          }
          p.x = q.x + nlx * q.c + nlz * q.s;
          p.z = q.z - nlx * q.s + nlz * q.c;
          hit = true;
        }
      }
  }
  for (const b of blockers) {
    const dx = p.x - b.x,
      dz = p.z - b.z;
    if (Math.abs(dx) > 4 || Math.abs(dz) > 4) continue;
    const d = Math.hypot(dx, dz),
      m = rad + b.r;
    if (d < m && d > 1e-4) {
      p.x = b.x + (dx / d) * m;
      p.z = b.z + (dz / d) * m;
      hit = true;
    }
  }
  // the outline itself (the berm, the cliff foot, the waterline)
  // (water: a swimmer, who can wade and swim past a coast: only the jungle berm and the cliff foot push back)
  for (let it = 0; it < 3; it++) {
    for (const [ox, oz] of DIRS8) {
      const i = ci(p.x + ox * rad, p.z + oz * rad);
      const wall = water ? i >= 0 && cells[i] === VOID : i < 0 || cells[i] !== OPEN;
      if (!wall) continue;
      p.x -= ox * rad * 0.2;
      p.z -= oz * rad * 0.2;
      hit = true;
    }
  }
  return hit;
}
