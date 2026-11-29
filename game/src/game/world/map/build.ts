// Placement helpers for the level-design pass (research/look/level/DEMO_LEVEL_DESIGN.md §6): organic separators that
// replace boulder rows and ruled rectangles. Pure: each takes its own seeded rng and returns placements, so the
// authored list's rng stream (grove.ts) keeps its rolls. Duckov's frames (umfz4kNMTR8_00-23) separate places with
// tree clumps, rock and low walls along the roads, never a ruler line.
import type { Placed } from "../../contracts";
import type { Pt, Wall } from "./types";
import { pinVariant, collidersFor } from "./colliders";

export type Rng = () => number;
/** a seeded Park-Miller stream, the authoring rng grove.ts uses */
export function stream(seed: number): Rng {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}
const between = (rng: Rng, a: number, b: number) => a + rng() * (b - a);
/** a point t (0..1) along segment a-b, pushed d to the left of its direction */
function along(a: Pt, b: Pt, t: number, d: number): Pt {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const nx = (b[1] - a[1]) / len;
  const nz = -(b[0] - a[0]) / len;
  return [a[0] + (b[0] - a[0]) * t + nx * d, a[1] + (b[1] - a[1]) * t + nz * d];
}

/** outcrop spacing: a clump every clumpStep u (+- jitter), 2-5 rocks a clump, the closed side deeper than the open */
const OUTCROP = {
  clumpStep: 3.4,
  jitter: 0.8,
  deep: 1.6,
  shallow: 0.5,
  bigScale: 1.3,
  maxScale: 1.9,
  bigChance: 0.3,
  scrubChance: 0.55,
  /** beach lines: the rocks stand on the open sand in front of the forest band, never on its berm */
  beachNear: 2.4,
  beachFar: 4.2,
};
/** rock clumps along a line (a dune or rock band). The line's left side is the closed side: clumps sit deeper there and
 *  scrub grows on the open side. The line's own gaps are closed afterwards by seal.ts plugGaps */
export function outcrop(pts: Pt[], rng: Rng, scale = 1.6, beach = false): Placed[] {
  const out: Placed[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const len = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    const n = Math.max(1, Math.round(len / OUTCROP.clumpStep));
    for (let k = 0; k < n; k++) {
      const t = Math.min(1, (k + 0.5 + (rng() - 0.5) * OUTCROP.jitter) / n);
      const rocks = 2 + Math.floor(rng() * 4);
      for (let r = 0; r < rocks; r++) {
        const [x, z] = along(
          pts[i],
          pts[i + 1],
          t + (rng() - 0.5) * 0.25,
          beach ? -between(rng, OUTCROP.beachNear, OUTCROP.beachFar) : between(rng, -OUTCROP.shallow, OUTCROP.deep),
        );
        // single rocks only: the multi-rock boulders' mesh runs past their collider at outcrop scale (glitch
        // "collider")
        const big = rng() < OUTCROP.bigChance;
        const s = Math.min(OUTCROP.maxScale, scale * (big ? OUTCROP.bigScale : 1) * between(rng, 0.75, 1.2));
        out.push(pinVariant({ k: "rockl", x, z, yaw: between(rng, 0, 6.28), s }));
      }
      if (rng() < OUTCROP.scrubChance) {
        const [x, z] = along(pts[i], pts[i + 1], t, -between(rng, beach ? 2.8 : 1.4, beach ? 4.2 : 2.8));
        const kind = beach ? (rng() < 0.6 ? "beachgrass" : "palmlean") : rng() < 0.5 ? "bush" : "fern";
        out.push(pinVariant({ k: kind, x, z, yaw: between(rng, 0, 6.28), s: between(rng, 0.9, 1.3) }));
      }
    }
  }
  return out;
}

/** tree-line spacing: a trunk every trunkStep u, undergrowth between, a ragged band bandW wide */
const TREE_LINE = { trunkStep: 1.6, bandW: 2.6, palmChance: 0.35 };
/** a tree line: trunks shoulder to shoulder with undergrowth between (shots stop at the trunks). The undergrowth is
 *  dressing and never blocks (Moo, 2026-11-28: "bushes like these shouldnt be blocking only trees rocks etc"): where a
 *  line must seal, tighten trunkStep or put rocks in the gaps. The band wanders across bandW so it never reads as a
 *  hedge */
export function treeLine(pts: Pt[], rng: Rng): Placed[] {
  const out: Placed[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const len = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    const n = Math.max(1, Math.round(len / TREE_LINE.trunkStep));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const off = (rng() - 0.5) * TREE_LINE.bandW;
      const [x, z] = along(pts[i], pts[i + 1], t, off);
      if (k % 2 === 0) {
        const kind = rng() < TREE_LINE.palmChance ? "palm" : "tree";
        out.push(pinVariant({ k: kind, x, z, yaw: between(rng, 0, 6.28), s: between(rng, 0.9, 1.2) }));
      } else {
        const f = rng();
        const kind = f < 0.55 ? "bush" : f < 0.8 ? "bigleaf" : "banana";
        out.push({
          k: kind,
          x,
          z,
          yaw: between(rng, 0, 6.28),
          s: between(rng, 1.1, 1.45),
        });
      }
    }
  }
  return out;
}

/** is p within half a unit of the point t along a-b */
function onSegment(a: Pt, b: Pt, t: number, p: Pt) {
  return Math.hypot(a[0] + (b[0] - a[0]) * t - p[0], a[1] + (b[1] - a[1]) * t - p[1]) < 0.5;
}
export type RingGap = { at: Pt; w: number; gate?: boolean; breakId?: string; reveals?: string; hp?: number };
/** a closed ring of wall runs (a compound that follows the ground) with gaps at authored points: open gates, or
 *  breakable sections (persisting, like the camp's old east wall). Returns the wall runs and the breakables */
export function ring(kind: Wall["kind"], pts: Pt[], gaps: RingGap[]): { placed: Placed[]; walls: Wall[] } {
  const placed: Placed[] = [];
  const walls: Wall[] = [];
  const run = (a: Pt, b: Pt) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.4) return;
    const yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
    placed.push({ k: `wall:${kind}`, x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, yaw, s: 1, o: { len } });
  };
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const on = gaps
      .map((g) => ({ g, t: ((g.at[0] - a[0]) * (b[0] - a[0]) + (g.at[1] - a[1]) * (b[1] - a[1])) / (len * len) }))
      .filter(({ g, t }) => t > 0 && t < 1 && onSegment(a, b, t, g.at))
      .sort((p, q) => p.t - q.t);
    let cur = 0;
    for (const { g, t } of on) {
      const t0 = Math.max(cur, t - g.w / 2 / len);
      const t1 = Math.min(1, t + g.w / 2 / len);
      const p0: Pt = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0];
      const p1: Pt = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1];
      run([a[0] + (b[0] - a[0]) * cur, a[1] + (b[1] - a[1]) * cur], p0);
      const breakable = { hp: g.hp ?? 6, persist: true, reveals: g.reveals ?? "" };
      if (g.breakId) walls.push({ id: g.breakId, pts: [p0, p1], kind, breakable });
      // the gate's posts stand along its local x: turn that onto the wall's direction
      const gateYaw = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
      if (g.gate) placed.push({ k: "gate", x: g.at[0], z: g.at[1], yaw: gateYaw, s: 1, o: { open: true } });
      cur = t1;
    }
    run([a[0] + (b[0] - a[0]) * cur, a[1] + (b[1] - a[1]) * cur], b);
  }
  return { placed, walls };
}

/** boardwalk sections along a polyline: 4 u sections on the causeway the road raises (grove.ts boardwalk(), with its
 *  own rng) */
export function planks(pts: Pt[], rng: Rng): Placed[] {
  const out: Placed[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(len / 4));
    const yaw = Math.atan2(-(bz - az), bx - ax);
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      out.push({
        k: rng() < 0.25 ? "boardwalk_b" : "boardwalk_a",
        x: ax + (bx - ax) * t,
        z: az + (bz - az) * t,
        yaw,
        s: 1,
        o: { len: len / n, deck: true },
      });
    }
  }
  return out;
}

/** structures and set pieces a road goes round, never moves (plus anything with an authored id) */
const FIXED_KINDS = new RegExp(
  "^(" +
    [
      "building:",
      "wall:",
      "gate$",
      "hatch$",
      "bridge$",
      "boardwalk",
      "dock",
      "zip_",
      "ferry$",
      "portal",
      "lighthouse$",
      "beacon_tower$",
      "water_tower$",
      "sos_mast$",
      "watchtower$",
      "well$",
      "tractor$",
      "vat$",
      "cove_boat$",
      "raft$",
      "pool$",
      "waterfall$",
      "giant$",
      "vault",
      "vine_door$",
      "ruin_",
      "pillar_",
      "statue$",
      "fusebox$",
      "bomber",
      "audit$",
      "falls$",
      "lean_to$",
      "tent_",
      "washing_line$",
    ].join("|") +
    ")",
);
/** how far a piece's colliders reach from its origin (u) */
function reach(p: Placed) {
  const s = p.s ?? 1;
  let r = 0;
  for (const c of collidersFor(p.k, p.o) ?? []) {
    if (!c.move) continue;
    if (c.t === "circle") r = Math.max(r, (Math.hypot(c.x, c.z) + c.r) * s);
    else if (c.t === "box") r = Math.max(r, (Math.hypot(c.x, c.z) + Math.hypot(c.w, c.d) / 2) * s);
    else r = Math.max(r, (Math.max(Math.hypot(c.ax, c.az), Math.hypot(c.bx, c.bz)) + c.thick / 2) * s);
  }
  return r;
}
/** the nearest point on a polyline and the unit normal from it toward (x, z) */
function nearestOn(pts: readonly Pt[], x: number, z: number) {
  let best = { d: 1e9, nx: 0, nz: 0 };
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const qx = x - (ax + dx * t);
    const qz = z - (az + dz * t);
    const d = Math.hypot(qx, qz);
    if (d < best.d) {
      const l = Math.hypot(dx, dz) || 1;
      best = d > 1e-3 ? { d, nx: qx / d, nz: qz / d } : { d, nx: -dz / l, nz: dx / l };
    }
  }
  return best;
}
/** how a pushed piece settles: the step outward each try (u), the most it may travel past the road's edge, and the
 *  footprint given to pieces with no collider (driftwood, shells) so nothing is pushed into them either */
const SETTLE = { step: 0.4, maxExtra: 3, looseR: 0.45, gap: 0.05 };
/** does a footprint r at (x, z) touch a wall run (its box along local z, map/colliders.ts collidersFor)? A pushed
 *  signpost used to land in a fence once the roads widened (level pass 3) */
function inWallRun(q: Placed, x: number, z: number, r: number) {
  const box = collidersFor(q.k, q.o)?.[0];
  if (!box || box.t !== "box") return false;
  const yaw = q.yaw ?? 0;
  const dx = x - q.x;
  const dz = z - q.z;
  const lx = dx * Math.cos(yaw) - dz * Math.sin(yaw);
  const lz = dx * Math.sin(yaw) + dz * Math.cos(yaw);
  return Math.abs(lx) < box.w / 2 + r && Math.abs(lz) < box.d / 2 + r;
}
/** is the piece at (x, z) with footprint r clear of every other piece and of every road */
function clearAt(list: Placed[], self: Placed, x: number, z: number, r: number, roads: { pts: Pt[]; w: number }[]) {
  for (const road of roads) if (nearestOn(road.pts, x, z).d < road.w / 2 + r + 0.25) return false;
  for (const q of list) {
    if (q === self || q.k.startsWith("building:")) continue;
    if (q.k.startsWith("wall:")) {
      if (inWallRun(q, x, z, r)) return false;
      continue;
    }
    const qr = reach(q) || SETTLE.looseR;
    if (Math.hypot(q.x - x, q.z - z) < qr + r - SETTLE.gap) return false;
  }
  return true;
}
/** the painted roads are kept clear (the lead: no collider poking into a corridor): loose dressing that stands on one
 *  moves straight out past its edge, on until it clears every other piece; a piece with no clear spot within
 *  SETTLE.maxExtra u is removed (a road is no place for it). keepOut: areas whose pieces another worker owns */
export function clearRoads(
  list: Placed[],
  roads: { pts: Pt[]; w: number }[],
  keepOut: (x: number, z: number) => boolean,
) {
  const drop = new Set<Placed>();
  for (const p of list) {
    if (p.id || FIXED_KINDS.test(p.k) || keepOut(p.x, p.z)) continue;
    const r = reach(p);
    if (r <= 0) continue;
    const near = roads
      .map((road) => ({ road, n: nearestOn(road.pts, p.x, p.z) }))
      .find(({ road, n }) => n.d < road.w / 2 + r + 0.25);
    if (!near) continue;
    const { road, n } = near;
    let extra = 0;
    let x = p.x;
    let z = p.z;
    for (; extra <= SETTLE.maxExtra; extra += SETTLE.step) {
      const out = road.w / 2 + r + 0.35 + extra - n.d;
      x = p.x + n.nx * out;
      z = p.z + n.nz * out;
      if (clearAt(list, p, x, z, r, roads)) break;
    }
    if (extra > SETTLE.maxExtra) drop.add(p);
    else {
      p.x = x;
      p.z = z;
    }
  }
  for (let i = list.length - 1; i >= 0; i--) if (drop.has(list[i])) list.splice(i, 1);
  return drop.size;
}
