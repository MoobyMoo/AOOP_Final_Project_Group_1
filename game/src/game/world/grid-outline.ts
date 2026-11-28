// The island's walkable outline as a shape: distance to the coast and to the outer polygon, and whether a point is
// inside. Split from world/grid.ts (code-health C).
import { forestDist } from "./forest";
import { poolLand } from "./swamp";
import { SHAPES, UNDER_X } from "./map/outline";
import { inPoly, segDist, type EdgeKind } from "./map/types";

// -------------------------------------------------------- the outline (analytic; terrain and edge dressing use it too)
const OVER = (SHAPES.find((s) => s.t === "poly") as Extract<(typeof SHAPES)[number], { t: "poly" }>).pts;
/** signed distance to the walkable outline: > 0 inside. kind = what the nearest edge is made of */
/** signed distance to the overworld outline alone (> 0 inside), whatever x is (the terrain past the east edge) */
export function overDist(x: number, z: number, out?: { kind: EdgeKind | "cave" }): number {
  let d2 = 1e18;
  let k: EdgeKind = "jungle";
  for (let i = 0, j = OVER.length - 1; i < OVER.length; j = i++) {
    const ax = OVER[j][0];
    const az = OVER[j][1];
    const bx = OVER[i][0];
    const bz = OVER[i][1];
    // a box test first: most edges are far away, and the outline has a couple of hundred of them
    if (boxDist2(x, z, ax, az, bx, bz) >= d2) continue;
    const q = segDist(x, z, ax, az, bx, bz);
    if (q * q >= d2) continue;
    d2 = q * q;
    k = OVER[j][2];
  }
  if (out) out.kind = k;
  const d = Math.sqrt(d2);
  const signed = inPoly(OVER, x, z) ? d : -d;
  // the forest masses are holes in the outline with a jungle edge (world/forest.ts), the mangrove pools' deep water
  // holes with a river edge (world/swamp.ts): you swim them, nothing paths through them
  const f = forestDist(x, z);
  const pool = poolLand(x, z);
  if (f >= signed && pool >= signed) return signed;
  if (pool < f) {
    if (out) out.kind = "river";
    return pool;
  }
  if (out) out.kind = "jungle";
  return f;
}
/** inside the island's outline itself, forest or not (tools/levelcheck.mjs measures the play area with it) */
export const inOutline = (x: number, z: number) => inPoly(OVER, x, z);
/** squared distance from a point to the bounding box of segment a-b (a lower bound on the distance to the segment) */
function boxDist2(x: number, z: number, ax: number, az: number, bx: number, bz: number) {
  const lo = (ax < bx ? ax : bx) - x;
  const hi = x - (ax > bx ? ax : bx);
  const lz = (az < bz ? az : bz) - z;
  const hz = z - (az > bz ? az : bz);
  const ox = lo > 0 ? lo : hi > 0 ? hi : 0;
  const oz = lz > 0 ? lz : hz > 0 ? hz : 0;
  return ox * ox + oz * oz;
}
export function edgeDist(x: number, z: number, out?: { kind: EdgeKind | "cave" }): number {
  if (x < UNDER_X) return overDist(x, z, out);
  let o = -1e9;
  if (out) out.kind = "cave";
  for (const s of SHAPES) {
    if (s.t === "ellipse") {
      const e = Math.hypot((x - s.x) / s.rx, (z - s.z) / s.rz);
      o = Math.max(o, (1 - e) * Math.min(s.rx, s.rz));
    } else if (s.t === "capsule") {
      let d = 1e9;
      for (let i = 0; i < s.pts.length - 1; i++)
        d = Math.min(d, segDist(x, z, s.pts[i][0], s.pts[i][1], s.pts[i + 1][0], s.pts[i + 1][1]));
      o = Math.max(o, s.w / 2 - d);
    }
  }
  return o;
}
export const inside = (x: number, z: number) => edgeDist(x, z) > 0;
