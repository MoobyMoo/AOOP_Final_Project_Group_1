// Glitch check 2, overlaps between static things: meshes inside each other's solid volume, scatter inside
// buildings, on roads and in doorways.
import { type Own, type W, wcol, colDist, add, label, r2, houseAt } from "./core";
import { isEdge, isNature } from "./kinds";
import { collidersFor } from "../../world/map/colliders";
import { houses } from "../../world/buildings-live";
import { roadDist } from "../../world/grid";
import { gates } from "../../world/grid-core";
import { groundHeight } from "../../world/terrain-height";

// ---------------------------------------------------------------- 2. overlaps between static things
/** owner's solid volume: its colliders (any flag), else its hard mesh box shrunk to 80 % */
function solidOf(w: Own): W[] {
  if (w.cols.length) return w.cols;
  if (!w.hard.length) return [];
  const c = Math.cos(w.o.yaw),
    s = Math.sin(w.o.yaw);
  let x0 = 1e9,
    x1 = -1e9,
    z0 = 1e9,
    z1 = -1e9;
  for (let i = 0; i < w.hard.length; i += 3) {
    const dx = w.hard[i] - w.o.x,
      dz = w.hard[i + 2] - w.o.z,
      lx = dx * c - dz * s,
      lz = dx * s + dz * c;
    x0 = Math.min(x0, lx);
    x1 = Math.max(x1, lx);
    z0 = Math.min(z0, lz);
    z1 = Math.max(z1, lz);
  }
  return [
    wcol(
      {
        t: "box",
        x: (x0 + x1) / 2,
        z: (z0 + z1) / 2,
        w: (x1 - x0) * 0.8,
        d: (z1 - z0) * 0.8,
        move: false,
        shot: false,
      },
      { x: w.o.x, z: w.o.z, yaw: w.o.yaw },
    ),
  ];
}
const JOINT = /^(wall:|breakwall:|gate$|pillar_|ruin_wall|ruin_arch|wall_palisade_post|watchtower)/;
const FLAT =
  /^(litter|pebbles|shells|flowers|ruin_floor|ruin_steps|bedroll|lily|boardwalk|dock|bridge|raft|audit|beachgrass|reeds)/;
export function overlaps(list: Own[]) {
  const play = list.filter((w) => !isEdge(w));
  const grid = new Map<number, Own[]>(),
    key = (c: number, r: number) => (c + 2000) * 4000 + (r + 2000);
  for (const w of play)
    for (let r = Math.floor(w.bb[2] / 4); r <= Math.floor(w.bb[5] / 4); r++)
      for (let c = Math.floor(w.bb[0] / 4); c <= Math.floor(w.bb[3] / 4); c++) {
        const k = key(c, r);
        (grid.get(k) ?? grid.set(k, []).get(k)!).push(w);
      }
  const seen = new Set<number>();
  const pen = (a: Own, b: Own, vol: W[], tris: Float32Array) => {
    let depth = 0,
      n = 0,
      px = 0,
      pz = 0,
      py = 0;
    const yl = b.bb[1] + 0.03,
      yh = b.bb[4] - 0.03;
    for (let i = 0; i < tris.length; i += 3) {
      const y = tris[i + 1];
      if (y < yl || y > yh || y < a.base + 0.03) continue;
      for (const q of vol) {
        const d = -colDist(q, tris[i], tris[i + 2]);
        if (d > 0.08) {
          n++;
          if (d > depth) {
            depth = d;
            px = tris[i];
            pz = tris[i + 2];
            py = y;
          }
        }
      }
    }
    return { depth, n, px, pz, py };
  };
  for (const a of play)
    for (let r = Math.floor(a.bb[2] / 4); r <= Math.floor(a.bb[5] / 4); r++)
      for (let c = Math.floor(a.bb[0] / 4); c <= Math.floor(a.bb[3] / 4); c++)
        for (const b of grid.get(key(c, r)) ?? []) {
          if (a === b) continue;
          const pk = a.i * 100000 + b.i;
          if (seen.has(pk)) continue;
          seen.add(pk);
          if (
            a.bb[3] < b.bb[0] ||
            b.bb[3] < a.bb[0] ||
            a.bb[5] < b.bb[2] ||
            b.bb[5] < a.bb[2] ||
            a.bb[4] < b.bb[1] ||
            b.bb[4] < a.bb[1]
          )
            continue;
          if (FLAT.test(a.o.k) || FLAT.test(b.o.k)) continue;
          if (b.o.src === "house") continue; // houses are tested below with their walls only
          // rock piles, roots in rocks, ferns at a boulder: how nature grows
          if (isNature(a.o.k) && isNature(b.o.k)) continue;
          // wall runs meeting gates, pillars and each other are joints
          if (JOINT.test(a.o.k) && JOINT.test(b.o.k)) continue;
          const vol = solidOf(b);
          if (!vol.length) continue;
          if (a.hard.length && !(isNature(a.o.k) && !(collidersFor(a.o.k, a.o.p?.o) ?? []).length)) {
            const p = pen(a, b, vol, a.hard);
            if (p.n >= 2)
              add(
                "overlap",
                p.depth > 0.2 && b.hard.length ? "visible" : "minor",
                p.px,
                p.pz,
                `${a.o.k}|${b.o.k}`,
                `${label(a)} pokes ${r2(p.depth)} u into ${label(b)}`,
                p.depth,
                { src: a.o.src, y: p.py },
              );
          } else if (b.hard.length && !isNature(b.o.k)) {
            // a plant growing out of a solid thing
            if (vol.some((q) => colDist(q, a.o.x, a.o.z) < -0.1))
              add("overlap", "minor", a.o.x, a.o.z, `${a.o.k}|${b.o.k}`, `${label(a)} grows out of ${label(b)}`, 0, {
                src: a.o.src,
              });
          }
        }
  // things inside building walls, scatter inside buildings, solid scatter on roads, anything in a doorway
  const wallsOf = houses.map((h) => ({
    h,
    walls: h.def.colliders.filter((c) => c.t === "seg" || (c.t === "box" && !c.low)).map((c) => wcol(c, h.p, c.id)),
  }));
  for (const w of play) {
    if (w.o.src === "house") continue;
    const h = houseAt(w.o.x, w.o.z, 0.2);
    if (h && w.o.src === "scatter")
      add("overlap", "bug", w.o.x, w.o.z, w.o.k, `scatter ${label(w)} stands inside ${h.id}`, 0, { src: w.o.src });
    for (const { h: hh, walls } of wallsOf) {
      if (Math.abs(w.o.x - hh.p.x) > 20 || Math.abs(w.o.z - hh.p.z) > 20) continue;
      let depth = 0,
        px = 0,
        pz = 0,
        py = 0;
      for (const tris of [w.hard, w.leaf])
        for (let i = 0; i < tris.length; i += 3) {
          const y = tris[i + 1];
          if (y < hh.y + 0.15 || y > hh.y + 2.6) continue;
          for (const q of walls) {
            const d = -colDist(q, tris[i], tris[i + 2]);
            if (d > depth) {
              depth = d;
              px = tris[i];
              pz = tris[i + 2];
              py = y;
            }
          }
        }
      if (depth > 0.1)
        add(
          "overlap",
          depth > 0.25 && w.hard.length ? "visible" : "minor",
          px,
          pz,
          `${w.o.k}|${hh.id}`,
          `${label(w)} pokes ${r2(depth)} u through a wall of ${hh.id}`,
          depth,
          { src: w.o.src, y: py },
        );
    }
    if (w.o.src === "scatter" && w.cols.some((q) => q.circle || q.hx)) {
      const rd = roadDist(w.o.x, w.o.z),
        rr = Math.max(...w.cols.map((q) => q.r));
      if (rd < rr)
        add(
          "overlap",
          "minor",
          w.o.x,
          w.o.z,
          w.o.k,
          `solid scatter ${label(w)} reaches ${r2(rr - rd)} u onto a road`,
          rr - rd,
          { src: w.o.src },
        );
    }
  }
  for (const g of gates) {
    if (g.kind !== "door") continue;
    const tx = -g.nz,
      tz = g.nx; // along the doorway
    for (const w of play) {
      if (
        w.o.src === "house" ||
        w.o.id === g.id ||
        Math.abs(w.o.x - g.x) > 8 ||
        Math.abs(w.o.z - g.z) > 8 ||
        FLAT.test(w.o.k)
      )
        continue;
      let hit = 0;
      for (const tris of [w.hard, w.leaf])
        for (let i = 0; i < tris.length; i += 3) {
          const dx = tris[i] - g.x,
            dz = tris[i + 2] - g.z,
            along = Math.abs(dx * tx + dz * tz),
            across = Math.abs(dx * g.nx + dz * g.nz);
          if (
            along < g.w / 2 - 0.05 &&
            across < 1.3 &&
            tris[i + 1] > groundHeight(tris[i], tris[i + 2]) + 0.15 &&
            tris[i + 1] < groundHeight(tris[i], tris[i + 2]) + 2
          )
            hit++;
        }
      if (hit >= 3)
        add(
          "overlap",
          w.cols.some((q) => q.flags !== 0) && w.hard.length ? "visible" : "minor",
          w.o.x,
          w.o.z,
          w.o.k,
          `${label(w)} stands in the doorway ${g.id}`,
          hit,
          { src: w.o.src },
        );
    }
  }
}
