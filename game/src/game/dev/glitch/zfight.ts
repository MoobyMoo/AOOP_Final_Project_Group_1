// Glitch check 3, z-fighting: overlapping coplanar faces inside each GLB, between placed pieces, and floors and
// decals against the terrain mesh.
import * as THREE from "three";
import { type Tri, trisOf, coplanar } from "./coplanar";
import { r2, type Own, meshH, add, label, houseAt, onDeck, NOT_PIECES } from "./core";
import * as K from "../../world/kit_build";
import { natureTypes, naturePiece } from "../../world/kit_nature";
import { houseAssetNames, HOUSE_IDS, building, houseModule } from "../../world/kit_house";
import { isEdge, isNature } from "./kinds";
import { G } from "../../core/state";
import { meshHeightMax, seaAt } from "../../world/terrain-height";
import { localPlayer } from "../../core/players";
import { CREEK_SKIN, creekLevel } from "../../world/creekbed";

/** every GLB-backed asset on its own: duplicated or coplanar overlapping faces inside the model */
export function assetFaces() {
  const res: { asset: string; pairs: number; area: number; at: number[] }[] = [];
  const v = new THREE.Vector3();
  const HIDDEN = /debris|remains|_c\d+$/;
  const fromObject = (root: THREE.Object3D, into: Tri[], o: number) => {
    root.updateMatrixWorld(true);
    root.traverse((c) => {
      const m = c as THREE.Mesh;
      if (!m.isMesh) return;
      for (let q: THREE.Object3D | null = m; q && q !== root; q = q.parent)
        if (HIDDEN.test(q.name) || !q.visible) return;
      const g = m.geometry,
        pos = g.attributes.position,
        idx = g.index,
        n = idx ? idx.count : pos.count,
        arr: number[] = [];
      for (let i = 0; i < n; i++) {
        v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(m.matrixWorld);
        arr.push(v.x, v.y, v.z);
      }
      trisOf(arr, o, (m.material as THREE.Material).side === THREE.DoubleSide, 0, into);
    });
  };
  const test = (name: string, pieces: { geo: THREE.BufferGeometry; mat: string }[], root?: THREE.Object3D) => {
    const tris: Tri[] = [];
    for (const p of pieces) {
      const g = p.geo,
        pos = g.attributes.position,
        idx = g.index,
        n = idx ? idx.count : pos.count,
        arr: number[] = [];
      for (let i = 0; i < n; i++) {
        v.fromBufferAttribute(pos, idx ? idx.getX(i) : i);
        arr.push(v.x, v.y, v.z);
      }
      trisOf(arr, 0, p.mat === "foliage", 0, tris);
    }
    if (root) fromObject(root, tris, 0);
    const hits = coplanar(tris, { cross: false, dTol: 0.002 });
    if (hits.length) {
      const area = hits.reduce((s, h) => s + h.area, 0),
        big = hits.sort((p, q) => q.area - p.area)[0];
      res.push({ asset: name, pairs: hits.length, area: r2(area * 100) / 100, at: big.t.a.map((x) => r2(x)) });
    }
  };
  for (const name of K.buildAssetNames()) {
    try {
      const b = K.asset(name);
      test("build/" + name, b.pieces, b.parts.root);
    } catch {
      /* not placeable */
    }
  }
  const rng = () => 0.5;
  for (const t of natureTypes())
    for (let i = 0; i < t.variants; i++)
      test(`nature/${t.type}#${i}`, naturePiece(t.type, rng, 1, { variant: i, plain: true }));
  for (const name of houseAssetNames()) {
    try {
      const b = (HOUSE_IDS as readonly string[]).includes(name) ? building(name) : houseModule(name);
      test("house/" + name, b.pieces, b.parts.root);
    } catch {
      /* skip */
    }
  }
  return res;
}
/** two surfaces closer than this in depth fight or stripe under the low sun's shadow map (the lead's 0.03 u rule) */
const NEAR = 0.03;
export function zfight(list: Own[], scene: THREE.Scene) {
  const me = localPlayer();
  // a) between different placed things (hard faces of the play space)
  const tris: Tri[] = [];
  for (const w of list) {
    if (isEdge(w)) continue;
    trisOf(w.hard, w.i, false, 0.004, tris);
    trisOf(w.leaf, w.i, true, 0.004, tris);
  }
  const pairs = new Map<string, { t: Tri; u: Tri; area: number }>();
  for (const h of coplanar(tris, { cross: true })) {
    const k = h.t.o < h.u.o ? `${h.t.o}|${h.u.o}` : `${h.u.o}|${h.t.o}`,
      cur = pairs.get(k);
    if (!cur || cur.area < h.area) pairs.set(k, h);
  }
  /** a point with a face of the same owner above it within its footprint is inside that thing (a crate's inner floor):
   *  not seen */
  const hiddenIn = (w: Own, x: number, y: number, z: number) => {
    const p = w.hard;
    for (let i = 0; i + 8 < p.length; i += 9) {
      const ax = p[i],
        az = p[i + 2],
        bx = p[i + 3],
        bz = p[i + 5],
        cx = p[i + 6],
        cz = p[i + 8],
        d1 = (ax - x) * (bz - z) - (bx - x) * (az - z),
        d2 = (bx - x) * (cz - z) - (cx - x) * (bz - z),
        d3 = (cx - x) * (az - z) - (ax - x) * (cz - z);
      if (!((d1 > 0 && d2 > 0 && d3 > 0) || (d1 < 0 && d2 < 0 && d3 < 0))) continue;
      if ((p[i + 1] + p[i + 4] + p[i + 7]) / 3 > y + 0.05) return true;
    }
    return false;
  };
  for (const [, h] of pairs) {
    const a = list[h.t.o],
      b = list[h.u.o];
    const cen = (q: Tri) => [
      (q.a[0] + q.b[0] + q.c[0]) / 3,
      (q.a[1] + q.b[1] + q.c[1]) / 3,
      (q.a[2] + q.b[2] + q.c[2]) / 3,
    ];
    const [tx, ty, tz] = cen(h.t),
      [ux, uy, uz] = cen(h.u);
    // one of them is a floor inside a closed thing
    if (Math.abs(h.t.n[1]) > 0.97 && (hiddenIn(a, tx, ty, tz) || hiddenIn(b, ux, uy, uz))) continue;
    // the shared patch is under the ground (buried piles, stringers)
    if (Math.min(h.t.bb[4], h.u.bb[4]) < meshH(tx, tz) - 0.01) continue;
    add(
      "zfight",
      h.area > 0.05 ? "visible" : "minor",
      h.t.a[0],
      h.t.a[2],
      `${a.o.k}|${b.o.k}`,
      `coplanar faces of ${label(a)} and ${label(b)} overlap (${r2(h.area * 1000) / 1000} m2, normal ${h.t.n.map((q) => r2(q)).join(",")}, y ${r2(h.t.a[1])})`,
      h.area,
      { y: h.t.a[1] },
    );
  }
  // b) up-facing faces lying on the terrain mesh (floors, decks, tops of buried things)
  for (const w of list) {
    // (nature is planted below its origin on purpose)
    if (w.o.src === "house" || isEdge(w) || isNature(w.o.k)) continue;
    let n = 0,
      area = 0,
      at: number[] = [],
      worst = 1;
    const own = trisOf(w.hard, w.i, false, 0.0005);
    /** is there a face of the same thing above this point (the face is hidden inside it, e.g. a crate's inner floor) */
    const covered = (x: number, y: number, z: number) =>
      own.some((u) => {
        if (u.bb[4] < y + 0.02 || x < u.bb[0] || x > u.bb[3] || z < u.bb[2] || z > u.bb[5] || Math.abs(u.n[1]) < 0.05)
          return false;
        const d = (q: number[], r: number[]) => (q[0] - x) * (r[2] - z) - (r[0] - x) * (q[2] - z),
          s1 = d(u.a, u.b),
          s2 = d(u.b, u.c),
          s3 = d(u.c, u.a);
        if (!((s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0))) return false;
        return (u.d - u.n[0] * x - u.n[2] * z) / u.n[1] > y + 0.02;
      });
    for (const t of own) {
      // level faces only: a sloped board that runs into the ground meets it along a line, it does not fight it
      if (t.n[1] < 0.995 || t.area < 0.002) continue;
      const cx = (t.a[0] + t.b[0] + t.c[0]) / 3,
        cy = (t.a[1] + t.b[1] + t.c[1]) / 3,
        cz = (t.a[2] + t.b[2] + t.c[2]) / 3;
      if (houseAt(cx, cz) || onDeck(cx, cz) || covered(cx, cy, cz)) continue;
      const pts = [[cx, cy, cz], t.a, t.b, t.c];
      let close = 0,
        minD = 1;
      for (const p of pts) {
        const d = p[1] - meshH(p[0], p[2]);
        minD = Math.min(minD, d);
        if (Math.abs(d) < NEAR) close++;
      }
      // faces that show: within NEAR of the drawn ground at any of its points, or the ground cuts through it
      if (close >= 1 || (minD < 0 && cy - meshH(cx, cz) > -0.03)) {
        n++;
        area += t.area;
        if (minD < worst) {
          worst = minD;
          at = [cx, cy, cz];
        }
      }
    }
    if (n && area > 0.03)
      add(
        "zfight",
        area > 0.3 ? "visible" : "minor",
        at[0],
        at[2],
        w.o.k,
        `${n} up-facing faces of ${label(w)} lie on or under the terrain mesh (${r2(area)} m2, worst ${r2(worst)} u)`,
        area,
        { y: at[1], src: w.o.src },
      );
  }
  // b2) flat sheets among the scene's own nodes (the vat's spill, set-piece plates): clearance and no shadow casting
  const skipRoots = new Set<THREE.Object3D>(
    [me.rig?.root, ...G.enemies.map((e) => e.rig.root)].filter(Boolean) as THREE.Object3D[],
  );
  const bx = new THREE.Box3(),
    vv = new THREE.Vector3();
  const sheet = (o: THREE.Object3D) => {
    // (the backdrop's crowns are instanced out of bounds: their one shared geometry sits at the origin)
    if (skipRoots.has(o) || NOT_PIECES.includes(o.name)) return;
    const m = o as THREE.Mesh;
    if (m.isMesh && m.visible && m.geometry.attributes.position?.array) {
      bx.setFromObject(m);
      const h = bx.max.y - bx.min.y,
        wide = Math.max(bx.max.x - bx.min.x, bx.max.z - bx.min.z),
        cx = (bx.min.x + bx.max.x) / 2,
        cz = (bx.min.z + bx.max.z) / 2;
      if (
        wide > 0.4 &&
        h <= 0.12 &&
        h <= wide * 0.05 &&
        bx.min.y < meshH(cx, cz) + 0.15 &&
        !houseAt(cx, cz) &&
        !onDeck(cx, cz)
      ) {
        const pos = m.geometry.attributes.position;
        let worst = 1;
        for (let i = 0; i < pos.count; i++) {
          vv.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
          worst = Math.min(worst, vv.y - meshHeightMax(vv.x, vv.z, 0.4));
        }
        const mat = m.material as THREE.Material,
          overlay = mat.transparent && !mat.depthWrite;
        if (worst < NEAR && !overlay)
          add(
            "zfight",
            "visible",
            cx,
            cz,
            m.name || m.parent?.name || "sheet",
            `flat node ${m.parent?.name ?? ""}/${m.name} lies ${r2(worst * 100) / 100} u from the drawn terrain (rule: >= ${NEAR})`,
            NEAR - worst,
            { y: bx.max.y },
          );
        if (m.castShadow && !overlay)
          add(
            "zfight",
            "minor",
            cx,
            cz,
            m.name || "sheet",
            `flat node ${m.parent?.name ?? ""}/${m.name} casts a shadow (a sheet on the ground stripes under a low sun)`,
            0,
            { y: bx.max.y },
          );
      }
    }
    for (const c of o.children) sheet(c);
  };
  for (const c of scene.children) sheet(c);
  // c) decals that dip under the terrain mesh (they lie 0.035 u up on the 1 u height field; the mesh is 0.8 u
  // triangles)
  const cells = new Map<string, { n: number; worst: number; x: number; z: number }>();
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.name !== "decals") return;
    const p = m.geometry.attributes.position;
    if (!p.array) return;
    m.updateMatrixWorld();
    const e = m.matrixWorld.elements;
    for (let i = 0; i + 2 < p.count; i += 3) {
      const V = [0, 1, 2].map((k) => [p.getX(i + k) + e[12], p.getY(i + k) + e[13], p.getZ(i + k) + e[14]]);
      for (const [u, w] of [
        [1 / 3, 1 / 3],
        [0.5, 0],
        [0, 0.5],
        [0.5, 0.5],
      ]) {
        const x = V[0][0] + (V[1][0] - V[0][0]) * u + (V[2][0] - V[0][0]) * w,
          y = V[0][1] + (V[1][1] - V[0][1]) * u + (V[2][1] - V[0][1]) * w,
          z = V[0][2] + (V[1][2] - V[0][2]) * u + (V[2][2] - V[0][2]) * w;
        if (houseAt(x, z, 0.05) || onDeck(x, z)) continue;
        const d = y - meshH(x, z);
        if (d > 0.01) continue; // decals: +0.035 lift, polygon offset, no depth write; under 1 cm they fight
        const k = `${Math.floor(x / 2)},${Math.floor(z / 2)}`,
          c = cells.get(k) ?? cells.set(k, { n: 0, worst: 1, x, z }).get(k)!;
        c.n++;
        if (d < c.worst) {
          c.worst = d;
          c.x = x;
          c.z = z;
        }
      }
    }
  });
  // within 3 cm under the mesh the decal fights it (polygon offset -2 cannot hold it); deeper it is cut off hard-edged
  for (const [, c] of cells)
    if (c.n >= 3)
      add(
        "zfight",
        c.n >= 8 ? "visible" : "minor",
        c.x,
        c.z,
        "decal",
        `ground decal ${c.worst > -0.03 ? "fights" : "is cut by"} the terrain mesh (down to ${Math.round(c.worst * 1000) / 1000} u) at ${c.n} samples`,
        -c.worst,
      );
  // d) water planes flat against the terrain mesh (a wide band within 1 cm flickers)
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.name !== "water") return;
    const b = new THREE.Box3().setFromObject(m);
    // the sea mesh covers only its flooded cells, not its whole box (world/sea.ts); the creek's ribbon only its bed,
    // at a level that falls along it (world/terrain.ts creekWaterMesh)
    const sea = !!m.userData.sea;
    const creek = !!m.userData.creek;
    let wy = b.max.y;
    let band = 0;
    let x0 = 0;
    let z0 = 0;
    for (let z = Math.max(b.min.z, -144); z < Math.min(b.max.z, 144); z += 0.5) {
      for (let x = Math.max(b.min.x, -128); x < Math.min(b.max.x, 224); x += 0.5) {
        if (sea && !seaAt(x, z)) continue;
        if (creek) {
          const level = creekLevel(x, z);
          if (level === null) continue;
          wy = level + CREEK_SKIN;
        }
        const h = meshH(x, z);
        if (Math.abs(h - wy) >= 0.01) continue;
        const slope = Math.hypot(meshH(x + 0.4, z) - meshH(x - 0.4, z), meshH(x, z + 0.4) - meshH(x, z - 0.4));
        if (slope >= 0.03) continue;
        band++;
        x0 = x;
        z0 = z;
      }
    }
    if (band * 0.25 > 1)
      add(
        "zfight",
        "visible",
        x0,
        z0,
        "water",
        `water plane at y ${r2(wy)} lies flat within 1 cm of the terrain over ${band * 0.25} m2 (slope under 4 %)`,
        band * 0.25,
      );
  });
}
