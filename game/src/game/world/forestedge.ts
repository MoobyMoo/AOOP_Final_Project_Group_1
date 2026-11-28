// The forest masses' front row (the lead: "every visible gap that looks walkable either is walkable or is visibly
// blocked, never an invisible stop"). The edge dressing (dress.ts dressEdges) scatters the berm by chance; this walks
// every forest edge a hero can reach and guarantees a piece about every FRONT.spacing u just inside it. Most are tree
// trunks and big rocks, so a wall reads as trees like Ground Zero's (Moo, 2026-11-28: "only the trees and big rocks,
// fences, etc... should block monkey path... and it should be clear"); the brush sits between them. On the camera's
// side (it sits south-south-west) the mix has a few more ferns, and the see-through cuts the trunks round the hero.
// Visual only: the forest itself is the blocker (world/forest.ts). Its own rng: the edge dressing keeps its rolls.
import { forestRaster, forestDist, inSlice } from "./forest";
import { inside } from "./grid-outline";
import { placeEdgePiece } from "./dress";
import { mulberry32 } from "../loot/tables";
import { LEVEL_PALETTE } from "./level-palette";

/** step along the edge (cells of the forest raster), how far inside the edge a piece stands (u), and the mixes. The
 *  trunks are the far tree (about 1,000 triangles against the full tree's 2,400: the canopy above them is the instanced
 *  crowns), so a solid wall stays inside the perf gate's triangle budget */
const FRONT = {
  spacing: 0.85,
  inset: 0.7,
  low: ["treefar", "fern", "palm", "fern", "treefar", "rockl", "fern", "fern"],
  tall: ["treefar", "palm", "fern", "treefar", "rockl", "fern", "treefar", "fern"],
};
/** step from a point along the distance field's gradient to FRONT.inset inside the real (wobbled) edge, or null */
function onEdge(x: number, z: number): [number, number] | null {
  for (let i = 0; i < 4; i++) {
    const d = forestDist(x, z);
    if (Math.abs(d + FRONT.inset) < 0.15) return [x, z];
    const gx = forestDist(x + 0.3, z) - forestDist(x - 0.3, z);
    const gz = forestDist(x, z + 0.3) - forestDist(x, z - 0.3);
    const l = Math.hypot(gx, gz) || 1;
    x -= (gx / l) * (d + FRONT.inset);
    z -= (gz / l) * (d + FRONT.inset);
  }
  return Math.abs(forestDist(x, z) + FRONT.inset) < 0.5 ? [x, z] : null;
}
/** where a front-row piece goes for a raster edge cell: on the real edge, or (where the gradient walk fails, in a
 *  narrow neck) the cell itself when it is inside the forest */
function frontAt(x: number, z: number): [number, number] | null {
  const at = onEdge(x, z) ?? (forestDist(x, z) < -0.3 ? [x, z] : null);
  if (at) return at;
  for (const r of [0.8, 1.4, 2]) {
    for (let a = 0; a < 8; a++) {
      const px = x + Math.cos((a * Math.PI) / 4) * r;
      const pz = z + Math.sin((a * Math.PI) / 4) * r;
      const d = forestDist(px, pz);
      if (d < -0.3 && d > -1.3) return [px, pz];
    }
  }
  return null;
}
export function dressForestEdge(seed: number) {
  const r = forestRaster();
  const rng = mulberry32((seed ^ 0xf0e57) >>> 0);
  let n = 0;
  const taken = new Set<number>();
  for (let row = 1; row < r.h - 1; row++) {
    for (let col = 1; col < r.w - 1; col++) {
      const k = row * r.w + col;
      if (r.open[k]) continue;
      const touches = r.open[k - 1] || r.open[k + 1] || r.open[k - r.w] || r.open[k + r.w];
      if (!touches) continue;
      const at = frontAt(
        r.x0 + (col + 0.5) * r.cell + (rng() - 0.5) * 0.6,
        r.z0 + (row + 0.5) * r.cell + (rng() - 0.5) * 0.6,
      );
      if (!at) continue;
      const [x, z] = at;
      const key = Math.floor(x / FRONT.spacing) * 100000 + Math.floor(z / FRONT.spacing);
      if (!inSlice(x, z) || taken.has(key)) continue;
      taken.add(key);
      const front = inside(x + 2.1, z - 3.6) || inside(x + 3.9, z - 6.7);
      const list = front ? FRONT.low : FRONT.tall;
      const type = list[Math.floor(rng() * list.length)];
      const s = 0.95 + rng() * 0.45;
      placeEdgePiece(type, rng, s, x, z, rng() * 6.28, "forest-edge", "forest", LEVEL_PALETTE.wallTreeShade);
      n++;
    }
  }
  return n;
}
