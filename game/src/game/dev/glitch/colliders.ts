// Glitch check 4, colliders against meshes: invisible walls (a collider perimeter with no mesh near it) and
// walk-into meshes (a mesh far outside its colliders).
import { type Own, NOT_PROPS, add, type W, label, perimeter, r2, colIndex, NO_GROUND } from "./core";
import * as THREE from "three";
import { groundHeight } from "../../world/terrain-height";
import { G } from "../../core/state";
import { forestRaster, inSlice } from "../../world/forest";
import { debugGrid } from "../../world/grid";
import { edgeDist } from "../../world/grid-outline";
import { walkable } from "../../world/grid-core";
import { UNDER_X } from "../../world/map/outline";
import { isEdge, isNature } from "./kinds";
import { localPlayer } from "../../core/players";

// ---------------------------------------------------------------- 4. colliders against meshes
const OCC = 0.25;
function occupancy(list: Own[], scene: THREE.Scene) {
  const me = localPlayer();
  const X0 = -130,
    Z0 = -146,
    NX = Math.ceil((226 - X0) / OCC),
    NZ = Math.ceil((146 - Z0) / OCC),
    occ = new Uint8Array(NX * NZ);
  const mark = (x: number, z: number) => {
    const c = Math.floor((x - X0) / OCC),
      r = Math.floor((z - Z0) / OCC);
    if (c >= 0 && r >= 0 && c < NX && r < NZ) occ[r * NX + c] = 1;
  };
  const tri = (p: ArrayLike<number>, i: number) => {
    const ya = p[i + 1],
      yb = p[i + 4],
      yc = p[i + 7],
      cx = (p[i] + p[i + 3] + p[i + 6]) / 3,
      cz = (p[i + 2] + p[i + 5] + p[i + 8]) / 3,
      g = groundHeight(cx, cz);
    if (Math.max(ya, yb, yc) < g + 0.12 || Math.min(ya, yb, yc) > g + 2.4) return;
    for (const [a, b] of [
      [0, 3],
      [3, 6],
      [6, 0],
    ]) {
      const n = Math.max(1, Math.ceil(Math.hypot(p[i + b] - p[i + a], p[i + b + 2] - p[i + a + 2]) / (OCC * 0.7)));
      for (let k = 0; k <= n; k++)
        mark(p[i + a] + ((p[i + b] - p[i + a]) * k) / n, p[i + a + 2] + ((p[i + b + 2] - p[i + a + 2]) * k) / n);
    }
    mark(cx, cz);
  };
  for (const w of list) for (const a of [w.hard, w.leaf]) for (let i = 0; i + 8 < a.length; i += 9) tri(a, i);
  // scene objects outside the chunks: door leaves, gates, the zipline, set-piece parts, crates (not the actors)
  const skip = new Set<THREE.Object3D>(
    [me.rig?.root, ...G.enemies.map((e) => e.rig.root)].filter(Boolean) as THREE.Object3D[],
  );
  const v = new THREE.Vector3(),
    arr: number[] = [];
  scene.updateMatrixWorld(true);
  const walk = (o: THREE.Object3D) => {
    if (skip.has(o) || !o.visible || NOT_PROPS.includes(o.name)) return;
    const m = o as THREE.Mesh;
    if (m.isMesh && !(m as unknown as THREE.SkinnedMesh).isSkinnedMesh && m.geometry.attributes.position?.array) {
      const g = m.geometry,
        pos = g.attributes.position,
        idx = g.index,
        n = idx ? idx.count : pos.count;
      arr.length = 0;
      for (let i = 0; i < n; i++) {
        v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(m.matrixWorld);
        arr.push(v.x, v.y, v.z);
      }
      for (let i = 0; i + 8 < arr.length; i += 9) tri(arr, i);
    }
    for (const c of o.children) walk(c);
  };
  for (const c of scene.children) walk(c);
  const near = (x: number, z: number, r: number) => {
    const c0 = Math.floor((x - r - X0) / OCC),
      c1 = Math.floor((x + r - X0) / OCC),
      r0 = Math.floor((z - r - Z0) / OCC),
      r1 = Math.floor((z + r - Z0) / OCC);
    for (let rr = r0; rr <= r1; rr++)
      for (let cc = c0; cc <= c1; cc++) if (cc >= 0 && rr >= 0 && cc < NX && rr < NZ && occ[rr * NX + cc]) return true;
    return false;
  };
  return { near };
}
/** pieces you walk under by design: the canopy, the platform or the line is above head height or a tarp sheet */
const WALK_UNDER = /^(tarp|washing_line|watchtower|zip_tower)$/;
/** a forest edge stretch longer than this with nothing drawn within FOREST_SEEN u is an invisible wall */
const FOREST_SEEN = 1.4;
const FOREST_RUN = 1.5;
/** e) the forest masses (world/forest.ts) block like a collider but have no collider shape, so walk their edges the
 * same
 *  way: every stretch a hero can walk up to needs a trunk, brush or rock drawn beside it */
function forestEdges(occ: ReturnType<typeof occupancy>) {
  const r = forestRaster();
  const runs = new Map<number, number>();
  for (let row = 1; row < r.h - 1; row++) {
    for (let col = 1; col < r.w - 1; col++) {
      const k = row * r.w + col;
      if (!r.open[k] || (r.open[k - 1] && r.open[k + 1] && r.open[k - r.w] && r.open[k + r.w])) continue;
      const x = r.x0 + (col + 0.5) * r.cell;
      const z = r.z0 + (row + 0.5) * r.cell;
      if (!inSlice(x, z) || !walkable(x, z) || occ.near(x, z, FOREST_SEEN)) continue;
      const key = Math.floor(x / FOREST_RUN) * 100000 + Math.floor(z / FOREST_RUN);
      runs.set(key, (runs.get(key) ?? 0) + 1);
      if (runs.get(key) === Math.round(FOREST_RUN / r.cell))
        add(
          "collider",
          "visible",
          x,
          z,
          "forest",
          `invisible forest wall: a walkable forest edge with nothing drawn within ${FOREST_SEEN} u`,
          FOREST_RUN,
        );
    }
  }
}
export function colliderMismatch(list: Own[], scene: THREE.Scene) {
  const occ = occupancy(list, scene),
    dg = debugGrid() as unknown as { cols: W[] };
  const ownerOf = (q: W) => {
    for (const w of list)
      for (const c of w.cols)
        if (Math.abs(c.x - q.x) < 0.01 && Math.abs(c.z - q.z) < 0.01 && Math.abs(c.r - q.r) < 0.2)
          return label(w) + (c.tag ? " " + c.tag : "");
    return "?";
  };
  // a) invisible walls: runs of a collider's outline with nothing drawn within 0.35 u
  for (const q of dg.cols) {
    if (!(q.flags! & 1) || q.whenOpen) continue;
    if (q.gate !== undefined && q.gate >= 0) continue; // gates are doors and breakable walls: tested in doors()
    if (q.x > UNDER_X - 2 && edgeDist(q.x, q.z) < -1) continue;
    const pts = perimeter(q, 0.2, 0.05);
    let run = 0,
      best = 0,
      bx = 0,
      bz = 0,
      miss = 0;
    for (let k = 0; k < pts.length * 2; k++) {
      const [x, z] = pts[k % pts.length],
        hit = occ.near(x, z, 0.35);
      if (k < pts.length && !hit) miss++;
      if (hit) run = 0;
      else {
        run++;
        if (run > best && run <= pts.length) {
          best = run;
          bx = x;
          bz = z;
        }
      }
    }
    const len = best * 0.2;
    if (miss === pts.length)
      add(
        "collider",
        "bug",
        q.x,
        q.z,
        "collider",
        `invisible collider: nothing drawn round a ${q.circle ? "circle r " + r2(q.r) : "box " + r2(q.hx * 2) + "x" + r2(q.hz * 2)} (${ownerOf(q)})`,
        q.r,
      );
    else if (len >= 0.8)
      add(
        "collider",
        len > 1.5 ? "visible" : "minor",
        bx,
        bz,
        "collider",
        `invisible wall: ${r2(len)} u of the outline of ${q.circle ? "circle r " + r2(q.r) : "box " + r2(q.hx * 2) + "x" + r2(q.hz * 2)} (${ownerOf(q)}) has no mesh within 0.35 u`,
        len,
      );
  }
  forestEdges(occ);
  // b) walk-into meshes: hard body (0.2-1.8 u up) more than 0.4 u outside every collider; and solid-looking props with
  // none
  const all = colIndex(dg.cols.filter((q) => q.flags! & 1));
  for (const w of list) {
    if (isEdge(w) || NO_GROUND.test(w.o.k) || WALK_UNDER.test(w.o.k)) continue;
    const cells = new Map<number, [number, number]>();
    for (let i = 0; i + 8 < w.hard.length; i += 9) {
      const p = w.hard;
      let lo = 1e9,
        hi = -1e9;
      for (let k = 1; k < 9; k += 3) {
        lo = Math.min(lo, p[i + k]);
        hi = Math.max(hi, p[i + k]);
      }
      if (hi < w.base + 0.35 || lo > w.base + 1.6) continue;
      for (let k = 0; k < 9; k += 3) {
        const x = p[i + k],
          z = p[i + k + 2];
        cells.set(Math.floor(x / 0.2) * 100000 + Math.floor(z / 0.2), [x, z]);
      }
      const cx = (p[i] + p[i + 3] + p[i + 6]) / 3,
        cz = (p[i + 2] + p[i + 5] + p[i + 8]) / 3;
      cells.set(Math.floor(cx / 0.2) * 100000 + Math.floor(cz / 0.2), [cx, cz]);
    }
    if (!cells.size) continue;
    let worst = 0,
      wx = 0,
      wz = 0,
      far = 0;
    for (const [, [x, z]] of cells) {
      const d = all.dist(x, z);
      if (d > 0.4) far++;
      if (d > worst) {
        worst = d;
        wx = x;
        wz = z;
      }
    }
    const area = far * 0.04,
      height = w.bb[4] - w.base;
    if (!w.cols.length) {
      if (!isNature(w.o.k) && area > 0.25 && height > 0.7 && w.o.src !== "house")
        add(
          "collider",
          height > 1.2 && area > 0.6 ? "visible" : "minor",
          w.o.x,
          w.o.z,
          w.o.k,
          `walk-through: ${label(w)} is ${r2(height)} u tall with no collider`,
          area,
        );
    } else if (far >= 3 && worst > 0.4)
      add(
        "collider",
        worst > 0.7 ? "visible" : "minor",
        wx,
        wz,
        w.o.k,
        `mesh of ${label(w)} reaches ${r2(worst)} u past its collider (${r2(area)} m2 you can walk into)`,
        worst,
      );
  }
}
