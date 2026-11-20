// Banana Grove's authoring helpers (world/map/grove.ts): the placed list, the map's seeded stream and the building
// blocks the place calls use. Split from grove.ts (code-health D).
import type { Placed } from "../../contracts";
import type { Wall, Pt } from "./types";
import { toWorld } from "./types";

// ---------------------------------------------------------------- authoring helpers (deterministic)
export const P: Placed[] = [];
/** where replaced authoring goes (the level pass's ridges): drawn for its rng rolls, never placed */
export const RETIRED: Placed[] = [];
export const WALLS_: Wall[] = [];
export let sd = 20261115;
export const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647,
  rr = (a: number, b: number) => a + rnd() * (b - a);
export const H = Math.PI / 2;
export function put(k: string, x: number, z: number, yaw = 0, s = 1, o?: Record<string, unknown>, id?: string) {
  P.push({ k, x, z, yaw, s, o, id });
}
/** several pieces around a point: [kind, dx, dz, yaw?, scale?, opts?] rotated by yaw */
export type Item = [string, number, number, number?, number?, Record<string, unknown>?];
export function group(x: number, z: number, yaw: number, items: Item[]) {
  for (const [k, dx, dz, y = 0, s = 1, o] of items) {
    const [wx, wz] = toWorld({ x, z, yaw }, dx, dz);
    put(k, wx, wz, yaw + y, s, o);
  }
}
/** a straight run of wall modules from a to b */
export function wall(kind: Wall["kind"], ax: number, az: number, bx: number, bz: number) {
  const len = Math.hypot(bx - ax, bz - az);
  if (len < 0.4) return;
  put(`wall:${kind}`, (ax + bx) / 2, (az + bz) / 2, Math.atan2(bx - ax, bz - az), 1, { len });
}
export function breakable(
  id: string,
  kind: Wall["kind"],
  ax: number,
  az: number,
  bx: number,
  bz: number,
  hp: number,
  persist: boolean,
  reveals: string,
) {
  WALLS_.push({
    id,
    pts: [
      [ax, az],
      [bx, bz],
    ],
    kind,
    breakable: { hp, persist, reveals },
  });
}
export type Gap = {
  side: "n" | "s" | "e" | "w";
  at: number;
  w: number;
  gate?: boolean;
  posts?: string;
  breakId?: string;
  hp?: number;
  persist?: boolean;
  reveals?: string;
};
/** bent runs (organic zone pass, 2026-11-16): a long straight stretch of a compound's wall is split at uneven points
 *  and each inner point pushed outward a little, so the fence follows the ground with bends and uneven post spacing
 *  instead of ruling a rectangle. Corners, gates and breakable sections stay exactly where they were; sides: which
 *  ones bend */
export type Bend = { sides: string; amp: number; seed: number };
/** runs shorter than minRun stay straight; longer than longRun take two bends; break points jitter by +-jitter/2 of
 *  the run; each bend pushes out minPush plus up to pushRange of amp */
export const BEND = { minRun: 6, longRun: 14, jitter: 0.18, minPush: 0.55, pushRange: 0.45 };
/** a walled compound: wall runs on all four sides with authored gaps (gates, breakable sections) */
export function enclosure(
  kind: Wall["kind"],
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  gaps: Gap[],
  skip = "",
  bend?: Bend,
) {
  let bs = bend?.seed ?? 1;
  const br = () => (bs = (bs * 16807) % 2147483647) / 2147483647;
  for (const side of ["n", "s", "e", "w"] as const) {
    if (skip.includes(side)) continue;
    const alongX = side === "n" || side === "s",
      fixed = side === "n" ? z0 : side === "s" ? z1 : side === "w" ? x0 : x1;
    const a0 = alongX ? x0 : z0,
      a1 = alongX ? x1 : z1;
    const at = (t: number): Pt => (alongX ? [t, fixed] : [fixed, t]);
    const gs = gaps.filter((g) => g.side === side).sort((a, b) => a.at - b.at);
    const out = side === "n" || side === "w" ? -1 : 1; // outward from the compound
    const run = (t0: number, t1: number) => {
      const len = t1 - t0;
      if (!bend || !bend.sides.includes(side) || len < BEND.minRun) {
        wall(kind, ...at(t0), ...at(t1));
        return;
      }
      const n = len > BEND.longRun ? 3 : 2;
      const ts = [t0];
      for (let i = 1; i < n; i++) ts.push(t0 + len * (i / n + (br() - 0.5) * BEND.jitter));
      ts.push(t1);
      const pts = ts.map((t, i): Pt => {
        const [px, pz] = at(t);
        const inner = i > 0 && i < ts.length - 1;
        const o = inner ? out * bend.amp * (BEND.minPush + br() * BEND.pushRange) : 0;
        return alongX ? [px, pz + o] : [px + o, pz];
      });
      for (let i = 0; i < pts.length - 1; i++) wall(kind, ...pts[i], ...pts[i + 1]);
    };
    let cur = a0;
    for (const g of gs) {
      const s0 = g.at - g.w / 2,
        s1 = g.at + g.w / 2;
      run(cur, s0);
      cur = s1;
      if (g.breakId) breakable(g.breakId, kind, ...at(s0), ...at(s1), g.hp ?? 6, g.persist ?? true, g.reveals ?? "");
      if (g.gate) put("gate", ...at(g.at), alongX ? 0 : H, 1, { open: true });
      if (g.posts) {
        put(g.posts, ...at(s0 - 0.2), rr(0, 6));
        put(g.posts, ...at(s1 + 0.2), rr(0, 6));
      }
    }
    run(cur, a1);
  }
}
/** a rock ridge: big boulders shoulder to shoulder along a polyline (a hard funnel you walk around) */
/** into: where the boulders go. A ridge the level pass replaced still runs into a throwaway list, so every later
 *  authored piece keeps its rng rolls (its look) */
export function ridge(pts: Pt[], s = 2.0, into: Placed[] = P) {
  const add = (k: string, x: number, z: number, yaw: number, sc: number) => {
    into.push({ k, x, z, yaw, s: sc });
  };
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i],
      [bx, bz] = pts[i + 1],
      len = Math.hypot(bx - ax, bz - az),
      n = Math.max(1, Math.round(len / (1.7 * s)));
    for (let k = 0; k <= n; k++) {
      if (k === n && i < pts.length - 2) continue;
      const t = k / n,
        big = rnd() < 0.3;
      add(
        big ? "boulders" : "rockl",
        ax + (bx - ax) * t + rr(-0.5, 0.5),
        az + (bz - az) * t + rr(-0.5, 0.5),
        rr(0, 6.28),
        (big ? 0.75 : 1) * s * rr(0.9, 1.2),
      );
      if (rnd() < 0.5)
        add(
          rnd() < 0.5 ? "bush" : "fern",
          ax + (bx - ax) * t + rr(-2.2, 2.2),
          az + (bz - az) * t + rr(-2.2, 2.2),
          rr(0, 6.28),
          rr(0.9, 1.3),
        );
    }
  }
}
/** a stick fence from a to b */
export const fence = (ax: number, az: number, bx: number, bz: number) => wall("fence", ax, az, bx, bz);
/** rows of banana plants (the plantation fields) */
export function rows(x0: number, z0: number, x1: number, z1: number, stepX = 2.4, stepZ = 2.6) {
  for (let x = x0; x <= x1; x += stepX)
    for (let z = z0; z <= z1; z += stepZ)
      if (rnd() < 0.86) put("banana", x + rr(-0.2, 0.2), z + rr(-0.3, 0.3), rr(0, 6.28), rr(0.9, 1.25));
}
/** boardwalk sections along a polyline (4 u each, sunk so the deck sits on the causeway the road raises) */
export function boardwalk(pts: Pt[]) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i],
      [bx, bz] = pts[i + 1],
      len = Math.hypot(bx - ax, bz - az),
      n = Math.max(1, Math.round(len / 4)),
      yaw = Math.atan2(-(bz - az), bx - ax);
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      put(rnd() < 0.25 ? "boardwalk_b" : "boardwalk_a", ax + (bx - ax) * t, az + (bz - az) * t, yaw, 1, {
        len: len / n,
        deck: true,
      });
    }
  }
}
// ================================================================ gameplay sockets
export const placedById = (id: string) => {
  const p = P.find((q) => q.id === id);
  if (!p) throw new Error(`grove: no placed piece "${id}"`);
  return p;
};
/** a point in a placed piece's local space, in world coordinates */
export const at = (id: string, lx: number, lz: number) => {
  const [x, z] = toWorld(placedById(id), lx, lz);
  return { x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 };
};
