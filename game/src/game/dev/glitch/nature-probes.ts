// Console probes for the nature kit (window.__glitch, research/look/glitch/REGISTER.md): measure, slice and fit
// nature pieces against their colliders.
import { natureTypes, naturePiece } from "../../world/kit_nature";
import { r2 } from "./core";

/** footprint of nature pieces at scale 1 (hard parts, 0.15-1.8 u up): radius percentiles and the oriented extents */
export function measureNature(types: string[]) {
  const res: Record<string, unknown[]> = {};
  for (const t of natureTypes()) {
    if (!types.includes(t.type)) continue;
    res[t.type] = [];
    for (let i = 0; i < t.variants; i++) {
      const ps = naturePiece(t.type, () => 0.5, 1, { variant: i, plain: true }),
        rs: number[] = [];
      let x0 = 1e9,
        x1 = -1e9,
        z0 = 1e9,
        z1 = -1e9,
        y0 = 1e9,
        y1 = -1e9;
      for (const p of ps) {
        const a = p.geo.attributes.position;
        for (let k = 0; k < a.count; k++) y0 = Math.min(y0, a.getY(k));
      }
      for (const p of ps) {
        if (p.mat === "foliage") continue;
        const a = p.geo.attributes.position;
        for (let k = 0; k < a.count; k++) {
          const x = a.getX(k),
            y = a.getY(k),
            z = a.getZ(k);
          y1 = Math.max(y1, y);
          if (y < 0.1 || y > 1.8) continue;
          rs.push(Math.hypot(x, z));
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          z0 = Math.min(z0, z);
          z1 = Math.max(z1, z);
        }
      }
      rs.sort((a, b) => a - b);
      const q = (f: number) => r2(rs[Math.floor(f * (rs.length - 1))] ?? 0);
      res[t.type].push({
        v: i,
        p50: q(0.5),
        p90: q(0.9),
        max: q(1),
        x: [r2(x0), r2(x1)],
        z: [r2(z0), r2(z1)],
        y: [r2(y0), r2(y1)],
      });
    }
  }
  return res;
}
/** outline of a nature piece cut at height h (scale 1, hard parts): the farthest hit along 72 rays from the origin */
export function sliceNature(types: string[], hs = [0.15, 0.6]) {
  const res: Record<string, unknown[]> = {};
  for (const t of natureTypes()) {
    if (!types.includes(t.type)) continue;
    res[t.type] = [];
    for (let i = 0; i < t.variants; i++) {
      const ps = naturePiece(t.type, () => 0.5, 1, { variant: i, plain: true }),
        row: Record<string, unknown> = { v: i };
      for (const h of hs) {
        const segs: number[][] = [];
        for (const p of ps) {
          if (p.mat === "foliage") continue;
          const a = p.geo.attributes.position,
            idx = p.geo.index,
            n = idx ? idx.count : a.count;
          for (let k = 0; k + 2 < n; k += 3) {
            const V = [0, 1, 2].map((j) => {
              const q = idx ? idx.getX(k + j) : k + j;
              return [a.getX(q), a.getY(q), a.getZ(q)];
            });
            const pts: number[][] = [];
            for (const [u, w] of [
              [0, 1],
              [1, 2],
              [2, 0],
            ]) {
              const A = V[u],
                B = V[w];
              if ((A[1] - h) * (B[1] - h) < 0) {
                const f = (h - A[1]) / (B[1] - A[1]);
                pts.push([A[0] + (B[0] - A[0]) * f, A[2] + (B[2] - A[2]) * f]);
              }
            }
            if (pts.length === 2) segs.push([...pts[0], ...pts[1]]);
          }
        }
        const rs: number[] = [];
        for (let d = 0; d < 72; d++) {
          const a = (d / 72) * Math.PI * 2,
            dx = Math.cos(a),
            dz = Math.sin(a);
          let far = 0;
          for (const [x0, z0, x1, z1] of segs) {
            const ex = x1 - x0,
              ez = z1 - z0,
              den = dx * ez - dz * ex;
            if (Math.abs(den) < 1e-9) continue;
            const tt = (x0 * ez - z0 * ex) / den,
              uu = (x0 * dz - z0 * dx) / den;
            if (tt > 0 && uu >= 0 && uu <= 1) far = Math.max(far, tt);
          }
          rs.push(far);
        }
        const sorted = [...rs].sort((p, q) => p - q);
        row["h" + h] = {
          min: r2(sorted[0]),
          p25: r2(sorted[18]),
          med: r2(sorted[36]),
          p75: r2(sorted[54]),
          max: r2(sorted[71]),
        };
      }
      res[t.type].push(row);
    }
  }
  return res;
}
/** fit collider circles to a nature piece: cut it at height h, split the cut into separate outlines (one per rock or
 *  trunk) and give each its centre and its median radius. Used to write the per-variant table in map/colliders.ts */
export function fitNature(type: string, h = 0.15) {
  const t = natureTypes().find((q) => q.type === type);
  if (!t) return [];
  const out2: { v: number; circles: number[][] }[] = [];
  for (let i = 0; i < t.variants; i++) {
    const ps = naturePiece(type, () => 0.5, 1, { variant: i, plain: true }),
      segs: number[][] = [];
    for (const p of ps) {
      if (p.mat === "foliage") continue;
      const a = p.geo.attributes.position,
        idx = p.geo.index,
        n = idx ? idx.count : a.count;
      for (let k = 0; k + 2 < n; k += 3) {
        const V = [0, 1, 2].map((j) => {
          const q = idx ? idx.getX(k + j) : k + j;
          return [a.getX(q), a.getY(q), a.getZ(q)];
        });
        const pts: number[][] = [];
        for (const [u, w] of [
          [0, 1],
          [1, 2],
          [2, 0],
        ]) {
          const A = V[u],
            B = V[w];
          if ((A[1] - h) * (B[1] - h) < 0) {
            const f = (h - A[1]) / (B[1] - A[1]);
            pts.push([A[0] + (B[0] - A[0]) * f, A[2] + (B[2] - A[2]) * f]);
          }
        }
        if (pts.length === 2) segs.push([...pts[0], ...pts[1]]);
      }
    }
    // union-find on shared endpoints
    const par = segs.map((_, k) => k),
      find = (k: number): number => (par[k] === k ? k : (par[k] = find(par[k])));
    const key = (x: number, z: number) => `${Math.round(x * 200)},${Math.round(z * 200)}`,
      at = new Map<string, number>();
    segs.forEach((s, k) => {
      for (const [x, z] of [
        [s[0], s[1]],
        [s[2], s[3]],
      ]) {
        const kk = key(x, z),
          o = at.get(kk);
        if (o === undefined) at.set(kk, k);
        else par[find(o)] = find(k);
      }
    });
    const groups = new Map<number, number[][]>();
    segs.forEach((s, k) => {
      const r = find(k);
      (groups.get(r) ?? groups.set(r, []).get(r)!).push(s);
    });
    const circles: number[][] = [];
    for (const [, g] of groups) {
      let L = 0,
        cx = 0,
        cz = 0;
      for (const s of g) {
        const l = Math.hypot(s[2] - s[0], s[3] - s[1]);
        L += l;
        cx += ((s[0] + s[2]) / 2) * l;
        cz += ((s[1] + s[3]) / 2) * l;
      }
      if (L < 0.3) continue;
      cx /= L;
      cz /= L;
      const rs: number[] = [];
      for (let d = 0; d < 72; d++) {
        const a = (d / 72) * Math.PI * 2,
          dx = Math.cos(a),
          dz = Math.sin(a);
        let far = 0;
        for (const [x0, z0, x1, z1] of g) {
          const ax = x0 - cx,
            az = z0 - cz,
            ex = x1 - x0,
            ez = z1 - z0,
            den = dx * ez - dz * ex;
          if (Math.abs(den) < 1e-9) continue;
          const tt = (ax * ez - az * ex) / den,
            uu = (ax * dz - az * dx) / den;
          if (tt > 0 && uu >= 0 && uu <= 1) far = Math.max(far, tt);
        }
        if (far > 0) rs.push(far);
      }
      rs.sort((p, q) => p - q);
      if (!rs.length) continue;
      circles.push([r2(cx), r2(cz), r2(rs[Math.floor(rs.length * 0.6)]), r2(rs[rs.length - 1])]);
    }
    out2.push({ v: i, circles: circles.sort((p, q) => q[2] - p[2]) });
  }
  return out2;
}
