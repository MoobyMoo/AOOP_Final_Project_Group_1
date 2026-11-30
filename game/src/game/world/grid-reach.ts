// What can be reached from where: a flood fill over the cells, the exact reach on the colliders, and the areas'
// sizes (the level gates and tools read these). Split from world/grid.ts (code-health C).
import { PORTALS, START, inDemo, portalOpen } from "./map/grove";
import { BOUNDS, UNDER_X } from "./map/outline";
import {
  DC,
  DIRS8,
  DR,
  GH,
  GW,
  MOVE,
  OPEN,
  active,
  cells,
  ci,
  colDist,
  cols,
  cx,
  cz,
  gates,
  navState,
  passable,
} from "./grid-core";

// ---------------------------- lint (level-design skill: validate the critical path's key order, not just connectivity)
/** flood fill from a point, following portals; returns a reachability test */
export function flood(x: number, z: number) {
  const seen = new Uint8Array(GW * GH),
    q: number[] = [];
  const push = (i: number) => {
    if (i >= 0 && !seen[i] && passable(i)) {
      seen[i] = 1;
      q.push(i);
    }
  };
  push(ci(x, z));
  for (let h = 0; h < q.length; h++) {
    const cur = q[h],
      c = cur % GW,
      r = (cur / GW) | 0;
    for (let d = 0; d < 4; d++) {
      const nc = c + DC[d],
        nr = r + DR[d];
      if (nc >= 0 && nr >= 0 && nc < GW && nr < GH) push(nr * GW + nc);
    }
    for (const p of PORTALS) {
      if (!portalOpen(p.id)) continue;
      if (cur === ci(p.a.x, p.a.z)) push(ci(p.b.x, p.b.z));
      if (!p.oneWay && cur === ci(p.b.x, p.b.z)) push(ci(p.a.x, p.a.z));
    }
  }
  /** reached, or (for things that are solid themselves: crates) a cell next to it was */
  return (px: number, pz: number, near = 0) => {
    const i = ci(px, pz);
    if (i < 0) return false;
    if (seen[i]) return true;
    for (let dr = -near; dr <= near; dr++)
      for (let dc = -near; dc <= near; dc++) {
        const k = ci(px + dc, pz + dr);
        if (k >= 0 && seen[k]) return true;
      }
    return false;
  };
}
/** Exact reachability for a monkey (radius 0.45) on a 0.25 u lattice, gates as they stand now, overworld only. The nav
 *  raster pads every collider, so a gap a player can squeeze through can still read as closed on the 1 u grid: this is
 *  the check that the demo's route locks really hold (G1.5-13). Slow (a second or two): the lint runs it on request. */
export function exactReach(x0: number, z0: number, rad = 0.45, step = 0.25, more: { x: number; z: number }[] = []) {
  const W = Math.ceil((BOUNDS.maxX - BOUNDS.minX) / step),
    H = Math.ceil(GH / step),
    st = new Uint8Array(W * H); // 1 reached, 2 blocked
  const free = (x: number, z: number) => {
    const i = ci(x, z);
    if (i < 0 || cells[i] !== OPEN) return false;
    for (const [ox, oz] of DIRS8) {
      const k = ci(x + ox * rad, z + oz * rad);
      if (k < 0 || cells[k] !== OPEN) return false;
    }
    const c0 = Math.floor(x - BOUNDS.minX),
      r0 = Math.floor(z - BOUNDS.minZ);
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        const c = c0 + dc,
          r = r0 + dr;
        if (c < 0 || r < 0 || c >= GW || r >= GH) continue;
        const k = r * GW + c;
        for (let n = navState.cellStart[k]; n < navState.cellStart[k + 1]; n++) {
          const q = cols[navState.cellItems[n]];
          if (q.flags & MOVE && active(q) && colDist(q, x, z) < rad) return false;
        }
      }
    return true;
  };
  const at = (x: number, z: number) => {
    const c = Math.round((x - BOUNDS.minX) / step),
      r = Math.round((z - BOUNDS.minZ) / step);
    return c < 0 || r < 0 || c >= W || r >= H ? -1 : r * W + c;
  };
  const q = new Int32Array(W * H),
    from = new Int32Array(W * H).fill(-1);
  let n = 0;
  for (const p of [{ x: x0, z: z0 }, ...more]) {
    const s0 = at(p.x, p.z);
    if (s0 >= 0 && !st[s0] && free(p.x, p.z)) {
      st[s0] = 1;
      q[n++] = s0;
    }
  } // more: where open portals land (the grotto)
  for (let h = 0; h < n; h++) {
    const cur = q[h],
      c = cur % W,
      r = (cur / W) | 0;
    for (let d = 0; d < 4; d++) {
      const nc = c + DC[d],
        nr = r + DR[d];
      if (nc < 0 || nr < 0 || nc >= W || nr >= H) continue;
      const k = nr * W + nc;
      if (st[k]) continue;
      if (free(BOUNDS.minX + nc * step, BOUNDS.minZ + nr * step)) {
        st[k] = 1;
        from[k] = cur;
        q[n++] = k;
      } else st[k] = 2;
    }
  }
  /** reached within r of a point */
  const hit = (px: number, pz: number, r = 0.3) => {
    for (let dz = -r; dz <= r + 1e-6; dz += step)
      for (let dx = -r; dx <= r + 1e-6; dx += step) {
        const k = at(px + dx, pz + dz);
        if (k >= 0 && st[k] === 1) return k;
      }
    return -1;
  };
  const test = (px: number, pz: number, r = 0.3) => hit(px, pz, r) >= 0;
  /** the lattice route from the start to a reached point, every 2 u (debugging a leak) */
  test.route = (px: number, pz: number) => {
    const out: [number, number][] = [];
    let k = hit(px, pz, 0.6),
      i = 0;
    while (k >= 0) {
      if (i++ % 8 === 0) out.push([BOUNDS.minX + (k % W) * step, BOUNDS.minZ + ((k / W) | 0) * step]);
      k = from[k];
    }
    return out.reverse();
  };
  return test;
}
/** walkable area (1 u cells you can reach with every gate open) by kind: outdoor, interior (inside a building's
 *  footprint) and cave (the grotto), demo-slice only. The population pass sizes containers and enemies against these */
export function areaStats(feet: { x: number; z: number; hx: number; hz: number }[]) {
  const saved = gates.map((g) => g.open);
  for (const g of gates) g.open = true;
  const reach = flood(START.x, START.z),
    out = { outdoor: 0, interior: 0, cave: 0 };
  for (let r = 0; r < GH; r++)
    for (let c = 0; c < GW; c++) {
      const x = cx(c),
        z = cz(r);
      if (!passable(r * GW + c) || !inDemo(x, z) || !reach(x, z)) continue;
      if (x > UNDER_X) out.cave++;
      else if (feet.some((f) => Math.abs(x - f.x) < f.hx && Math.abs(z - f.z) < f.hz)) out.interior++;
      else out.outdoor++;
    }
  gates.forEach((g, i) => (g.open = saved[i]));
  return out;
}
