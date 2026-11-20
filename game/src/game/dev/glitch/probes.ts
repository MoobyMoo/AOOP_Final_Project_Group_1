// Console probes for the glitch register (research/look/glitch/REGISTER.md): measure, slice and fit nature
// pieces, find flat faces, test occlusion, profile an owner. Reached as window.__glitch.<name> with ?glitch=1.
import { r2, owners, meshH, type W, colIndex } from "./core";
import * as K from "../../world/kit_build";
import { trisOf } from "./coplanar";
import { G } from "../../core/state";
import { CUT } from "../../render/cutout";
import { pieceRec } from "../../world/dress-pieces";
import { debugGrid } from "../../world/grid";
import { walkable } from "../../world/grid-core";
import * as THREE from "three";
import { houseModule } from "../../world/kit_house";
/** flat (up-facing) faces of one build asset grouped by height: where its floors, puddles and plates sit in piece
 *  space */
export function flatFaces(name: string) {
  const b = K.asset(name),
    lv = new Map<number, { area: number; n: number; x0: number; x1: number; z0: number; z1: number; mat: string }>();
  for (const p of b.pieces)
    for (const t of trisOf(Array.from(p.geo.attributes.position.array as Float32Array), 0, false, 0)) {
      if (t.n[1] < 0.97) continue;
      const y = Math.round(((t.a[1] + t.b[1] + t.c[1]) / 3) * 1000) / 1000;
      const e = lv.get(y) ?? lv.set(y, { area: 0, n: 0, x0: 9, x1: -9, z0: 9, z1: -9, mat: p.mat }).get(y)!;
      e.area += t.area;
      e.n++;
      e.x0 = Math.min(e.x0, t.bb[0]);
      e.x1 = Math.max(e.x1, t.bb[3]);
      e.z0 = Math.min(e.z0, t.bb[2]);
      e.z1 = Math.max(e.z1, t.bb[5]);
    }
  return [...lv]
    .filter(([, e]) => e.area > 0.01)
    .sort((a, b) => a[0] - b[0])
    .map(([y, e]) => ({ y, area: r2(e.area), n: e.n, x: [r2(e.x0), r2(e.x1)], z: [r2(e.z0), r2(e.z1)], mat: e.mat }));
}
/** debug: the up-facing faces of one placed owner with their height over the drawn terrain at each corner */
export function ownerFlats(k: string, x: number, z: number) {
  const w = owners().find((q) => q.o.k === k && Math.abs(q.o.x - x) < 0.05 && Math.abs(q.o.z - z) < 0.05);
  if (!w) return null;
  return trisOf(w.hard, 0, false, 0.002)
    .filter((t) => t.n[1] > 0.97)
    .map((t) =>
      [t.a, t.b, t.c].map((p) => [
        r2(p[0]),
        Math.round(p[1] * 1000) / 1000,
        r2(p[2]),
        Math.round((p[1] - meshH(p[0], p[2])) * 1000) / 1000,
      ]),
    )
    .filter((f) => f.some((p) => p[3] < 0.04));
}
/** debug: the cutout's occluder test (render/cutout.ts cut_occl) for the tall pieces near a point, with this frame's
 *  camera */
export function occlTest(x: number, z: number, r = 6) {
  const cam = G.stage.camera.position,
    T = CUT.uHeroW.value,
    out2: unknown[] = [];
  for (const rec of pieceRec.list) {
    if (!rec.tall || Math.hypot(rec.o.x - x, rec.o.z - z) > r) continue;
    const g = rec.geo.clone().applyMatrix4(rec.m);
    g.computeBoundingBox();
    const b = g.boundingBox!;
    const ox = (b.min.x + b.max.x) / 2,
      oz = (b.min.z + b.max.z) / 2,
      top = b.max.y,
      reach = Math.max(b.max.x - ox, b.max.z - oz);
    const cx = cam.x,
      cz = cam.z,
      dx = T.x - cx,
      dz = T.z - cz,
      len = Math.hypot(dx, dz),
      ux = dx / len,
      uz = dz / len,
      along = (ox - cx) * ux + (oz - cz) * uz;
    const a = Math.max(0, Math.min(len, along)),
      lat = Math.hypot(cx + ux * a - ox, cz + uz * a - oz),
      los = cam.y + (T.y - cam.y) * (Math.max(0, Math.min(len, along + reach)) / len);
    const cut = top >= T.y + 0.1 && along <= len + reach && lat <= reach + 0.9 && top > los - 0.6;
    out2.push({
      cut,
      k: rec.o.k,
      x: r2(ox),
      z: r2(oz),
      top: r2(top),
      reach: r2(reach),
      along: r2(along - len),
      lat: r2(lat),
      los: r2(los),
      Ty: r2(T.y),
    });
  }
  return out2;
}
/** debug: the nearest static movement collider to a point and the spot `need` u clear of it, pushed straight away */
export function clearSpot(x: number, z: number, need: number) {
  const dg = debugGrid() as unknown as { cols: W[] },
    idx = colIndex(dg.cols.filter((q) => q.flags! & 1 && !q.whenOpen && (q.gate === undefined || q.gate < 0)));
  let px = x,
    pz = z;
  for (let it = 0; it < 40; it++) {
    const d = idx.dist(px, pz);
    if (d >= need) break;
    const e = 0.05,
      gx = idx.dist(px + e, pz) - idx.dist(px - e, pz),
      gz = idx.dist(px, pz + e) - idx.dist(px, pz - e),
      l = Math.hypot(gx, gz) || 1;
    px += (gx / l) * 0.05;
    pz += (gz / l) * 0.05;
  }
  return { from: [x, z, r2(idx.dist(x, z))], to: [r2(px), r2(pz), r2(idx.dist(px, pz))], walk: walkable(px, pz) };
}
/** debug: bounds of a build asset's named part in asset space (open gate leaf etc.) */
export function partBox(name: string, part: string, open = false) {
  const b = name === "gate" ? K.gate(open) : K.asset(name);
  b.parts.root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(b.parts[part]);
  return [box.min, box.max].map((v) => [r2(v.x), r2(v.y), r2(v.z)]);
}
/** debug: a placed piece's hard mesh in its own space at body height (0.2-1.5 u up): bounds, and the half-width
 *  |z| profile along x in 0.5 u bins (fit colliders to set pieces) */
export function localProfile(k: string, x: number, z: number, lo = 0.2, hi = 1.5) {
  const w = owners().find((q) => q.o.k === k && Math.abs(q.o.x - x) < 0.1 && Math.abs(q.o.z - z) < 0.1);
  if (!w) return null;
  const c = Math.cos(w.o.yaw),
    s = Math.sin(w.o.yaw),
    k1 = w.o.s;
  let x0 = 1e9,
    x1 = -1e9,
    z0 = 1e9,
    z1 = -1e9;
  const prof = new Map<number, number[]>();
  for (let i = 0; i < w.hard.length; i += 3) {
    const y = w.hard[i + 1] - w.base;
    if (y < lo || y > hi) continue;
    const dx = w.hard[i] - w.o.x,
      dz = w.hard[i + 2] - w.o.z,
      lx = (dx * c - dz * s) / k1,
      lz = (dx * s + dz * c) / k1;
    x0 = Math.min(x0, lx);
    x1 = Math.max(x1, lx);
    z0 = Math.min(z0, lz);
    z1 = Math.max(z1, lz);
    const b = Math.round(lx * 2) / 2,
      e = prof.get(b) ?? prof.set(b, [1e9, -1e9]).get(b)!;
    e[0] = Math.min(e[0], lz);
    e[1] = Math.max(e[1], lz);
  }
  return {
    x: [r2(x0), r2(x1)],
    z: [r2(z0), r2(z1)],
    prof: [...prof].sort((a, b) => a[0] - b[0]).map(([b, e]) => [b, r2(e[0]), r2(e[1])]),
  };
}
/** debug: where a placed piece's body (0.35-1.6 u up) pokes more than 0.4 u past every collider, in its own space:
 *  the 0.2 u cells, grouped into 0.5 u bins with their height range (fit the missing colliders to these) */
export function walkInto(k: string, x: number, z: number) {
  const w = owners().find((q) => q.o.k === k && Math.abs(q.o.x - x) < 0.15 && Math.abs(q.o.z - z) < 0.15);
  if (!w) return null;
  const dg = debugGrid() as unknown as { cols: W[] },
    all = colIndex(dg.cols.filter((q) => q.flags! & 1));
  const c = Math.cos(w.o.yaw),
    s = Math.sin(w.o.yaw),
    k1 = w.o.s,
    bins = new Map<string, number[]>();
  // the same rule as colliderMismatch: any triangle overlapping the 0.35-1.6 u band counts with its corners and
  // centroid
  const pts: [number, number, number][] = [];
  for (let i = 0; i + 8 < w.hard.length; i += 9) {
    const p = w.hard;
    let lo = 1e9,
      hi = -1e9;
    for (let k = 1; k < 9; k += 3) {
      lo = Math.min(lo, p[i + k]);
      hi = Math.max(hi, p[i + k]);
    }
    if (hi < w.base + 0.35 || lo > w.base + 1.6) continue;
    for (let k = 0; k < 9; k += 3) pts.push([p[i + k], Math.max(lo, w.base + 0.35) - w.base, p[i + k + 2]]);
    pts.push([(p[i] + p[i + 3] + p[i + 6]) / 3, (lo + hi) / 2 - w.base, (p[i + 2] + p[i + 5] + p[i + 8]) / 3]);
  }
  for (const [wx, y, wz] of pts) {
    if (all.dist(wx, wz) <= 0.4) continue;
    const dx = wx - w.o.x,
      dz = wz - w.o.z,
      lx = (dx * c - dz * s) / k1,
      lz = (dx * s + dz * c) / k1,
      key = `${Math.round(lx * 2) / 2},${Math.round(lz * 2) / 2}`;
    const e = bins.get(key) ?? bins.set(key, [lx, lx, lz, lz, y, y, 0]).get(key)!;
    e[0] = Math.min(e[0], lx);
    e[1] = Math.max(e[1], lx);
    e[2] = Math.min(e[2], lz);
    e[3] = Math.max(e[3], lz);
    e[4] = Math.min(e[4], y);
    e[5] = Math.max(e[5], y);
    e[6]++;
  }
  return { yaw: r2(w.o.yaw), s: k1, bins: [...bins.values()].map((e) => e.slice(0, 6).map(r2).concat(e[6])) };
}
/** debug: a build asset's static bounds (piece space) and its body outline cut at height h: the 0.5 u x-bins with their
 *  z range (fit colliders to set pieces the same way fitNature does nature) */
export function assetCut(name: string, h = 0.5, house = false) {
  const b = house ? houseModule(name) : K.asset(name),
    box = new THREE.Box3();
  const bins = new Map<number, number[]>();
  for (const p of b.pieces) {
    p.geo.computeBoundingBox();
    box.union(p.geo.boundingBox!);
    const a = p.geo.attributes.position,
      idx = p.geo.index,
      n = idx ? idx.count : a.count;
    for (let k = 0; k + 2 < n; k += 3) {
      const V = [0, 1, 2].map((j) => {
        const q = idx ? idx.getX(k + j) : k + j;
        return [a.getX(q), a.getY(q), a.getZ(q)];
      });
      for (const [u, w] of [
        [0, 1],
        [1, 2],
        [2, 0],
      ]) {
        const A = V[u],
          B = V[w];
        if ((A[1] - h) * (B[1] - h) < 0) {
          const f = (h - A[1]) / (B[1] - A[1]),
            x = A[0] + (B[0] - A[0]) * f,
            z = A[2] + (B[2] - A[2]) * f,
            key = Math.round(x * 2) / 2,
            e = bins.get(key) ?? bins.set(key, [1e9, -1e9]).get(key)!;
          e[0] = Math.min(e[0], z);
          e[1] = Math.max(e[1], z);
        }
      }
    }
  }
  return {
    min: [r2(box.min.x), r2(box.min.y), r2(box.min.z)],
    max: [r2(box.max.x), r2(box.max.y), r2(box.max.z)],
    cut: [...bins].sort((p, q) => p[0] - q[0]).map(([x, e]) => [x, r2(e[0]), r2(e[1])]),
  };
}
