// The ground dressing (code-health D, split from world/dress.ts): contact shadows and soil, soot and stain decals
// under placed pieces, the cave floor, and the surface the decals sit on.
import * as THREE from "three";
import type { Placed } from "../contracts";
import { groundHeight, terrainHeight, meshHeightMax } from "./terrain-height";
import { PATHS } from "./map/grove";
import { ROADS } from "./map/road-paint";
import { UNDER_X } from "./map/outline";
import { collidersFor } from "./map/colliders";
import { toWorld } from "./map/types";
import { blob, strip, flushDecals, setDecalSurface, type RGB } from "./decals";
import { houses } from "./buildings-live";
import { reach } from "./dress-pieces";

// ---------------------------------------------------------------- grounding (G1 council fix round 1, F2 item 1)
// Every solid thing gets a soft contact shade on the ground it stands on, sized from its collider (1.2x the footprint),
// and every wall a shade along its base. They are decals (decals.ts): merged per 32 u tile, no draw call per prop.
/** footprints (half extents) of dressing that has no collider */
const SOFT: Record<string, [number, number]> = {
  sack: [0.46, 0.46],
  lantern: [0.26, 0.26],
  bedroll_a: [0.9, 0.42],
  bedroll_b: [0.9, 0.42],
  satchel: [0.42, 0.34],
  ammo_box: [0.4, 0.28],
  bottle: [0.22, 0.22],
  driftwood: [0.75, 0.3],
  mushroom: [0.3, 0.3],
  audit: [0.3, 0.2],
  bomber_debris_a: [1.0, 0.8],
  bomber_debris_b: [0.9, 0.8],
  bomber_debris_c: [0.9, 0.8],
};
/** multipliers at full strength: trampled soil, soot, an oily stain */
const SOIL: RGB = [0.34, 0.44, 0.38],
  SOOT: RGB = [0.05, 0.07, 0.08],
  STAIN: RGB = [0.16, 0.2, 0.19];
// lean each shade toward where the sun's shadow falls (stage.ts sun azimuth 160 deg: light from -z, shadows toward +z)
const SH_X = -Math.sin((160 * Math.PI) / 180),
  SH_Z = -Math.cos((160 * Math.PI) / 180);
export function shade(x: number, z: number, hx: number, hz: number, yaw: number, pow: number, k: number) {
  const m = reach(Math.max(hx, hz)),
    rx = hx + m,
    rz = hz + m;
  x += SH_X * m * 0.45;
  z += SH_Z * m * 0.45;
  blob(x, z, { rx, rz, yaw, pow, k, core: Math.min(0.9, Math.min(hx / rx, hz / rz) * 1.04) });
}
/** restrained contact (G1.5 council fix round, track C): where the grotto's roots meet the floor and under beach
 *  litter, about 20 percent over a 0.22 u band past the footprint, so it never reads as a halo. Only pieces that get no
 *  shade from a collider or the SOFT list (rocks, crystals and mushrooms already have theirs) */
const ROOTED: Record<string, [number, number]> = { roots: [0.9, 0.9], shells: [0.5, 0.4], pebbles: [0.6, 0.5] };
export function contact(p: Placed) {
  const s = p.s ?? 1,
    yaw = p.yaw ?? 0,
    soft = SOFT[p.k];
  const rooted = ROOTED[p.k];
  if (rooted) {
    const r = rooted[0] * s,
      rz = rooted[1] * s,
      m = 0.22;
    blob(p.x, p.z, { rx: r + m, rz: rz + m, yaw, k: 0.24, core: Math.min(0.85, r / (r + m)) });
  }
  if (p.x > UNDER_X) caveFloor(p, s, yaw);
  if (soft) {
    shade(p.x, p.z, soft[0] * s, soft[1] * s, yaw, 2.6, 0.7);
    return;
  }
  if (
    p.k === "pool" ||
    p.k === "lily" ||
    p.k === "waterfall" ||
    p.k.startsWith("boardwalk") ||
    p.k === "bridge" ||
    p.k.startsWith("dock") ||
    p.k === "raft"
  )
    return;
  const cs = collidersFor(p.k, p.o);
  if (!cs) return;
  for (const c of cs) {
    if (!c.move) continue;
    if (c.t === "circle") {
      const [wx, wz] = toWorld(p, c.x, c.z),
        r = c.r * s;
      shade(wx, wz, r, r, 0, 2, r > 1.5 ? 0.7 : 0.82);
    } else if (c.t === "box") {
      const [wx, wz] = toWorld(p, c.x, c.z),
        long = Math.max(c.w, c.d) * s;
      if (p.k.startsWith("wall:")) {
        const h = (c.d * s) / 2,
          [ax, az] = toWorld(p, 0, -h),
          [bx, bz] = toWorld(p, 0, h),
          th = (c.w * s) / 2;
        strip(
          [
            [ax, az],
            [bx, bz],
          ],
          { hw: th + 0.75, core: th, k: p.k === "wall:fence" ? 0.5 : 0.78 },
        );
      } else shade(wx, wz, (c.w * s) / 2, (c.d * s) / 2, yaw + (c.yaw ?? 0), 4, long > 3 ? 0.7 : 0.82);
    } else {
      const [ax, az] = toWorld(p, c.ax, c.az),
        [bx, bz] = toWorld(p, c.bx, c.bz),
        th = (c.thick * s) / 2;
      strip(
        [
          [ax, az],
          [bx, bz],
        ],
        { hw: th + 0.8, core: th, k: 0.75 },
      );
    }
  }
  // lived-in ground: soot round a fire, trampled soil at a tent mouth and under a tarp, a stain under rusty drums
  if (p.k === "campfire") {
    blob(p.x, p.z, { rx: 3.1, k: 0.55, tint: SOIL, core: 0.4, wob: 0.3 });
    blob(p.x, p.z, { rx: 1.7, k: 0.9, tint: SOOT, core: 0.55, wob: 0.5 });
  }
  if (p.k === "tent_a" || p.k === "tent_b") {
    const d = p.k === "tent_a" ? 2.6 : 2.0,
      [mx, mz] = toWorld(p, 0, d);
    blob(mx, mz, { rx: p.k === "tent_a" ? 2.1 : 1.6, rz: 1.7, yaw, k: 0.75, tint: SOIL, core: 0.4, wob: 0.4 });
  }
  if (p.k === "tarp" || p.k === "lean_to")
    blob(p.x, p.z, { rx: 3.0, rz: 2.7, yaw, k: 0.6, tint: SOIL, pow: 4, core: 0.6, wob: 0.25 });
  if (p.k === "barrel_rust")
    blob(p.x + 0.2, p.z + 0.15, { rx: 1.35, rz: 1.1, yaw: p.x * 3.7, k: 0.7, tint: STAIN, core: 0.45, wob: 0.6 });
  if (p.k === "bomber") {
    // churned earth under the wreck, soot where it broke its back, oil under the engines
    blob(p.x, p.z, { rx: 7.6, rz: 5.2, yaw, k: 0.5, tint: SOIL, pow: 2.6, core: 0.45, wob: 0.3 });
    const [bx, bz] = toWorld(p, 1.7, 0.5);
    blob(bx, bz, { rx: 2.6, rz: 2.0, yaw, k: 0.7, tint: SOOT, core: 0.35, wob: 0.55 });
    for (const lz of [-2.6, 2.5]) {
      const [ex, ez] = toWorld(p, -0.4, lz);
      blob(ex, ez, { rx: 1.6, rz: 1.3, yaw: lz, k: 0.75, tint: STAIN, core: 0.4, wob: 0.6 });
    }
  }
  if (p.k === "well" || p.k === "vat" || p.k === "tractor")
    blob(p.x, p.z, { rx: p.k === "well" ? 2.8 : 3.6, k: 0.6, tint: SOIL, core: 0.5, wob: 0.3 });
}
/** the grotto's working floor: trodden soil under its clusters, a dark spill under barrels, scuffed grit round
 *  crates */
function caveFloor(p: Placed, s: number, yaw: number) {
  if (/^barrel_/.test(p.k)) {
    blob(p.x + 0.25, p.z + 0.2, {
      rx: 1.2 * s,
      rz: 0.95 * s,
      yaw: p.x * 2.3,
      k: 0.5,
      tint: STAIN,
      core: 0.4,
      wob: 0.6,
    });
    blob(p.x, p.z, { rx: 1.9 * s, k: 0.32, tint: SOIL, core: 0.35, wob: 0.4 });
  } else if (/^(crate_|sack)/.test(p.k))
    blob(p.x, p.z, { rx: 1.7 * s, rz: 1.4 * s, yaw, k: 0.34, tint: SOIL, pow: 3, core: 0.4, wob: 0.45 });
  else if (p.k === "bedroll_a" || p.k === "log_bench_b" || p.k === "banana_stash")
    blob(p.x, p.z, { rx: 1.6 * s, rz: 1.2 * s, yaw, k: 0.3, tint: SOIL, core: 0.4, wob: 0.35 });
}
/** building floors are 0.03 above the flattened ground: decals inside a footprint lie on the floor */
function decalSurface(x: number, z: number) {
  for (const h of houses) {
    const dx = x - h.p.x,
      dz = z - h.p.z;
    if (Math.abs(dx) > 14 || Math.abs(dz) > 14) continue;
    const c = Math.cos(h.p.yaw ?? 0),
      s = Math.sin(h.p.yaw ?? 0),
      lx = dx * c - dz * s - h.cx,
      lz = dx * s + dz * c - h.cz;
    if (Math.abs(lx) <= h.hx + 0.02 && Math.abs(lz) <= h.hz + 0.02) return h.y + 0.08 - 0.022;
  }
  const t = terrainHeight(x, z),
    g = groundHeight(x, z);
  if (g > t + 0.05) return g + 0.07; // on a pier the decal lies on the deck boards
  // the drawn terrain, at its highest within half a decal span: a decal triangle is up to ~1 u across and the tiles
  // bend under it, so lying on the 1 u field let humps poke through and the decal fight them (G1.5-12)
  return meshHeightMax(x, z);
}
/** wall bases and furniture inside and round the buildings, then merge every decal into its tile */
export function dressGround(scene: THREE.Scene) {
  setDecalSurface(decalSurface);
  for (const h of houses) {
    const doorIds = new Set(h.def.doors.map((d) => d.id));
    for (const c of h.def.colliders) {
      if (c.id !== undefined && doorIds.has(c.id)) continue; // a doorway keeps its light floor
      if (c.t === "seg") {
        const [ax, az] = toWorld(h.p, c.ax, c.az),
          [bx, bz] = toWorld(h.p, c.bx, c.bz),
          th = Math.max(c.thick, 0.2) / 2;
        strip(
          [
            [ax, az],
            [bx, bz],
          ],
          { hw: th + 0.7, core: th, k: c.shot || c.low ? 0.75 : 0.5, caps: false },
        );
      } else if (c.t === "circle") {
        const [wx, wz] = toWorld(h.p, c.x, c.z);
        shade(wx, wz, c.r, c.r, 0, 2, 0.72);
      } else {
        const [wx, wz] = toWorld(h.p, c.x, c.z);
        shade(wx, wz, c.w / 2, c.d / 2, (h.p.yaw ?? 0) + (c.yaw ?? 0), 4, 0.72);
      }
    }
  }
  // worn footpaths, and wheel ruts down the dirt roads (patchy: they fade where the ground is hard)
  for (const path of PATHS) strip(path, { hw: 0.8, core: 0.32, k: 0.42, tint: SOIL, gaps: 0.26, seed: path[0][0] });
  for (const r of ROADS) {
    if (r.ground !== "dirt" || r.pts[0][0] > UNDER_X) continue;
    if (r.id === "bomber-furrow") {
      strip(r.pts, { hw: 2.6, core: 1.1, k: 0.55, tint: SOIL, caps: false });
      for (const off of [-0.85, 0.9])
        strip(offset(r.pts, off), { hw: 0.5, core: 0.16, k: 0.6, tint: SOOT, gaps: 0.22, seed: off });
      continue;
    }
    if (r.w < 3) continue;
    for (const off of [-0.62, 0.62])
      strip(offset(r.pts, off), { hw: 0.34, core: 0.1, k: 0.42, tint: SOIL, gaps: 0.42, seed: r.pts[0][0] + off });
  }
  return flushDecals(scene);
}
/** a polyline moved sideways by d */
function offset(pts: readonly (readonly [number, number])[], d: number): [number, number][] {
  return pts.map((q, i) => {
    const a = pts[Math.max(0, i - 1)],
      b = pts[Math.min(pts.length - 1, i + 1)],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [q[0] - ((b[1] - a[1]) / l) * d, q[1] + ((b[0] - a[0]) / l) * d];
  });
}
