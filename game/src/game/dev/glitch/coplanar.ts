// Coplanar faces (z-fighting): the triangle maths glitch/zfight.ts uses.

// ---------------------------------------------------------------- 3. coplanar faces (z-fighting)
export type Tri = {
  a: number[];
  b: number[];
  c: number[];
  n: number[];
  d: number;
  area: number;
  bb: number[];
  o: number;
  foliage: boolean;
};
function mkTri(p: Float32Array | number[], i: number, o: number, foliage: boolean): Tri | null {
  const a = [p[i], p[i + 1], p[i + 2]],
    b = [p[i + 3], p[i + 4], p[i + 5]],
    c = [p[i + 6], p[i + 7], p[i + 8]];
  const ux = b[0] - a[0],
    uy = b[1] - a[1],
    uz = b[2] - a[2],
    vx = c[0] - a[0],
    vy = c[1] - a[1],
    vz = c[2] - a[2];
  let nx = uy * vz - uz * vy,
    ny = uz * vx - ux * vz,
    nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz);
  if (l < 1e-6) return null;
  nx /= l;
  ny /= l;
  nz /= l;
  return {
    a,
    b,
    c,
    n: [nx, ny, nz],
    d: nx * a[0] + ny * a[1] + nz * a[2],
    area: l / 2,
    o,
    foliage,
    bb: [
      Math.min(a[0], b[0], c[0]),
      Math.min(a[1], b[1], c[1]),
      Math.min(a[2], b[2], c[2]),
      Math.max(a[0], b[0], c[0]),
      Math.max(a[1], b[1], c[1]),
      Math.max(a[2], b[2], c[2]),
    ],
  };
}
/** area of the overlap of two coplanar triangles (projected on the plane's dominant axis) */
function overlapArea(t: Tri, u: Tri) {
  const ax =
    Math.abs(t.n[0]) > Math.abs(t.n[1])
      ? Math.abs(t.n[0]) > Math.abs(t.n[2])
        ? 0
        : 2
      : Math.abs(t.n[1]) > Math.abs(t.n[2])
        ? 1
        : 2;
  const i0 = ax === 0 ? 1 : 0,
    i1 = ax === 2 ? 1 : 2,
    P = (v: number[]): [number, number] => [v[i0], v[i1]];
  let poly = [P(t.a), P(t.b), P(t.c)];
  const clip = [P(u.a), P(u.b), P(u.c)];
  const sa = (q: [number, number][]) => {
    let s = 0;
    for (let i = 0; i < q.length; i++) {
      const [x0, y0] = q[i],
        [x1, y1] = q[(i + 1) % q.length];
      s += x0 * y1 - x1 * y0;
    }
    return s / 2;
  };
  if (sa(clip) < 0) clip.reverse();
  for (let e = 0; e < 3 && poly.length; e++) {
    const [ex0, ey0] = clip[e],
      [ex1, ey1] = clip[(e + 1) % 3],
      inside = (p: [number, number]) => (ex1 - ex0) * (p[1] - ey0) - (ey1 - ey0) * (p[0] - ex0) > 1e-7;
    const next: [number, number][] = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i],
        q = poly[(i + 1) % poly.length],
        ip = inside(p),
        iq = inside(q);
      if (ip) next.push(p);
      if (ip !== iq) {
        const dx = q[0] - p[0],
          dy = q[1] - p[1],
          den = (ex1 - ex0) * dy - (ey1 - ey0) * dx;
        if (Math.abs(den) > 1e-12) {
          const tt = ((ex1 - ex0) * (ey0 - p[1]) - (ey1 - ey0) * (ex0 - p[0])) / den;
          next.push([p[0] + dx * tt, p[1] + dy * tt]);
        }
      }
    }
    poly = next;
  }
  return poly.length >= 3 ? Math.abs(sa(poly)) : 0;
}
/** coplanar overlapping pairs: same facing within dTol (or back to back when either is double-sided foliage) */
export function coplanar(tris: Tri[], o: { cross: boolean; dTol?: number; minArea?: number }) {
  const dTol = o.dTol ?? 0.004,
    minA = o.minArea ?? 2e-4,
    groups = new Map<string, Tri[]>();
  for (const t of tris) {
    // canonical facing so back-to-back faces share a group: flip so the first non-zero component is positive
    const f =
      t.n[0] > 0.05 || (Math.abs(t.n[0]) <= 0.05 && (t.n[1] > 0.05 || (Math.abs(t.n[1]) <= 0.05 && t.n[2] > 0)))
        ? 1
        : -1;
    const k = `${Math.round(t.n[0] * f * 25)},${Math.round(t.n[1] * f * 25)},${Math.round(t.n[2] * f * 25)}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(t);
  }
  const hits: { t: Tri; u: Tri; area: number }[] = [];
  for (const [, g] of groups) {
    if (g.length < 2) continue;
    g.sort((p, q) => p.bb[0] - q.bb[0]);
    for (let i = 0; i < g.length; i++) {
      const t = g[i];
      for (let j = i + 1; j < g.length && g[j].bb[0] <= t.bb[3] + 1e-4; j++) {
        const u = g[j];
        if (o.cross ? t.o === u.o : t.o !== u.o) continue;
        if (
          u.bb[1] > t.bb[4] + dTol ||
          t.bb[1] > u.bb[4] + dTol ||
          u.bb[2] > t.bb[5] + 1e-4 ||
          t.bb[2] > u.bb[5] + 1e-4
        )
          continue;
        const dot = t.n[0] * u.n[0] + t.n[1] * u.n[1] + t.n[2] * u.n[2];
        if (dot > 0.995) {
          if (Math.abs(t.d - u.d) > dTol) continue;
        } else if (dot < -0.995 && (t.foliage || u.foliage)) {
          if (Math.abs(t.d + u.d) > dTol) continue;
        } else continue;
        const area = overlapArea(t, u);
        if (area > minA && area > 0.02 * Math.min(t.area, u.area)) hits.push({ t, u, area });
      }
    }
  }
  return hits;
}
export function trisOf(p: Float32Array | number[], o: number, foliage: boolean, minArea = 0, into: Tri[] = []) {
  for (let i = 0; i + 8 < p.length; i += 9) {
    const t = mkTri(p, i, o, foliage);
    if (t && t.area >= minArea) into.push(t);
  }
  return into;
}
