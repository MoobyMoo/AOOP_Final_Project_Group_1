// The forest masses' edge (the lead: "every visible gap that looks walkable either is walkable or is visibly
// blocked, never an invisible stop"). The edge dressing (dress.ts dressEdges) scatters the berm by chance; this walks
// every forest edge a hero can reach and stands a trunk or a rock on the line where the forest stops you, about every
// ROWS.wall.spacing u, with undergrowth at their feet. On the camera's side the see-through cuts the trunks round the
// hero. Visual only: the forest itself is the blocker (world/forest.ts). Its own rng: the edge dressing keeps its
// rolls.
import { forestRaster, forestDist, inSlice } from "./forest";
import { placeEdgePiece } from "./dress";
import { mulberry32 } from "../loot/tables";
import { LEVEL_PALETTE } from "./level-palette";

/** the two rows along every forest edge a hero can reach (Moo, 2026-11-28: "bushes like these shouldnt be blocking
 *  only trees rocks etc should be blocking... like duckov used a cracked wall for that kind of stuff"). The wall row
 *  stands on the line where the forest stops you: trunks shoulder to shoulder with rocks and boulders in the gaps, so
 *  what stops you is something solid. The undergrowth row is dressing at their feet, never on the stop line. The trunks
 *  are the far tree (about 1,000 triangles against the full tree's 2,400; the canopy above is the instanced crowns), so
 *  the wall stays inside the perf gate's triangle budget. spacing: one piece per this many u of edge; inset: how far
 *  inside the forest's edge it stands */
const ROWS = {
  wall: {
    spacing: 1.25,
    inset: 0.35,
    pieces: ["treefar", "treefar", "rockl", "treefar", "palm", "treefar", "boulders", "rockl"],
  },
  undergrowth: { spacing: 1.7, inset: 0.05, keep: 0.6, pieces: ["fern", "fern", "bigleaf", "fern"] },
  /** an edge cell whose stopped hero has no wall piece this close (u) gets a rock */
  fillU: 1.5,
};
type Row = { spacing: number; inset: number; pieces: string[]; keep?: number };
/** step from a point along the distance field's gradient to `inset` inside the real (wobbled) edge, or null */
function onEdge(x: number, z: number, inset: number): [number, number] | null {
  for (let i = 0; i < 4; i++) {
    const d = forestDist(x, z);
    if (Math.abs(d + inset) < 0.15) return [x, z];
    const gx = forestDist(x + 0.3, z) - forestDist(x - 0.3, z);
    const gz = forestDist(x, z + 0.3) - forestDist(x, z - 0.3);
    const l = Math.hypot(gx, gz) || 1;
    x -= (gx / l) * (d + inset);
    z -= (gz / l) * (d + inset);
  }
  return Math.abs(forestDist(x, z) + inset) < 0.5 ? [x, z] : null;
}
/** where a row's piece goes for a raster edge cell: on the real edge, or (where the gradient walk fails, in a narrow
 *  neck or a thin sliver of forest) the cell itself, or a point near it, inside the forest */
function frontAt(x: number, z: number, inset: number): [number, number] | null {
  const at = onEdge(x, z, inset) ?? (forestDist(x, z) < -0.1 ? [x, z] : null);
  if (at) return at;
  for (const r of [0.8, 1.4, 2]) {
    for (let a = 0; a < 8; a++) {
      const px = x + Math.cos((a * Math.PI) / 4) * r;
      const pz = z + Math.sin((a * Math.PI) / 4) * r;
      const d = forestDist(px, pz);
      if (d < -0.1 && d > -1.3) return [px, pz];
    }
  }
  return null;
}
/** the forest raster's edge cells (forest cells beside open ground), in raster order */
function edgeCells() {
  const r = forestRaster();
  const out: [number, number][] = [];
  for (let rr = 1; rr < r.h - 1; rr++)
    for (let col = 1; col < r.w - 1; col++) {
      const k = rr * r.w + col;
      if (r.open[k]) continue;
      if (r.open[k - 1] || r.open[k + 1] || r.open[k - r.w] || r.open[k + r.w])
        out.push([r.x0 + (col + 0.5) * r.cell, r.z0 + (rr + 0.5) * r.cell]);
    }
  return out;
}
/** one row along every edge cell, one piece per row.spacing-square bucket; label: what levelcheck's N1 sees. Returns
 *  where the pieces stand */
function dressRow(row: Row, rng: () => number, label: string) {
  const placed: [number, number][] = [];
  const taken = new Set<number>();
  for (const [cx, cz] of edgeCells()) {
    const at = frontAt(cx + (rng() - 0.5) * 0.6, cz + (rng() - 0.5) * 0.6, row.inset);
    if (!at) continue;
    const [x, z] = at;
    const key = Math.floor(x / row.spacing) * 100000 + Math.floor(z / row.spacing);
    if (!inSlice(x, z) || taken.has(key)) continue;
    taken.add(key);
    if (row.keep !== undefined && rng() > row.keep) continue;
    const type = row.pieces[Math.floor(rng() * row.pieces.length)];
    const s = 0.95 + rng() * 0.45;
    placeEdgePiece(type, rng, s, x, z, rng() * 6.28, label, "forest", LEVEL_PALETTE.wallTreeShade);
    placed.push([x, z]);
  }
  return placed;
}
/** the wall row's gaps (a mass's corner can fall between two buckets): a rock on any edge cell where a hero standing
 *  against it has no trunk or rock within ROWS.fillU */
function fillWall(placed: [number, number][], rng: () => number) {
  const hash = new Map<number, [number, number][]>();
  const cellOf = (x: number, z: number) => Math.floor(x / 2) * 100000 + Math.floor(z / 2);
  const add = (p: [number, number]) =>
    (hash.get(cellOf(p[0], p[1])) ?? hash.set(cellOf(p[0], p[1]), []).get(cellOf(p[0], p[1]))!).push(p);
  placed.forEach(add);
  const covered = (x: number, z: number) => {
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const [px, pz] of hash.get(cellOf(x + i * 2, z + j * 2)) ?? [])
          if (Math.hypot(px - x, pz - z) < ROWS.fillU) return true;
    return false;
  };
  let n = 0;
  for (const [cx, cz] of edgeCells()) {
    if (!inSlice(cx, cz)) continue;
    // where a hero pushed against this edge stands: a metre out into the open along the field's gradient
    const gx = forestDist(cx + 0.3, cz) - forestDist(cx - 0.3, cz);
    const gz = forestDist(cx, cz + 0.3) - forestDist(cx, cz - 0.3);
    const l = Math.hypot(gx, gz) || 1;
    if (covered(cx + (gx / l) * 1.2, cz + (gz / l) * 1.2)) continue;
    const at = frontAt(cx, cz, ROWS.wall.inset);
    if (!at) continue;
    placeEdgePiece("rockl", rng, 0.9 + rng() * 0.3, at[0], at[1], rng() * 6.28, "forest-wall", "forest");
    add(at);
    n++;
  }
  return n;
}
export function dressForestEdge(seed: number) {
  const rng = mulberry32((seed ^ 0xf0e57) >>> 0);
  const wall = dressRow(ROWS.wall, rng, "forest-wall");
  const filled = fillWall(wall, rng);
  return wall.length + filled + dressRow(ROWS.undergrowth, rng, "forest-edge").length;
}
