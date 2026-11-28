// Where a facility may stand (code-health D, split from home/facilities.ts): its footprint by rotation, the cells it
// takes, the reserved walkways and alcoves, reachability from the spawn, and the first free spot.
import type { BaseLayout } from "../contracts";
import { AREA, CATALOG, SPAWN, type FacilityDef } from "./catalog";
import { ALCOVES, CAST_SPOTS, POD_DOOR_CELL, STARTERS, type AlcoveId, type StationId } from "./vault-layout";

export const defOf = (id: string) => CATALOG.find((d) => d.id === id);
// ---------------------------------------------------------------- grid geometry
export const rotFoot = (w: number, d: number, r: number) => (r & 1 ? { w: d, d: w } : { w, d });
/** rotation r turns the model's +z front by r x 90 degrees (three.js rotation.y = r * PI / 2) */
const frontOf = (r: number) =>
  [
    [0, 1],
    [1, 0],
    [0, -1],
    [-1, 0],
  ][r & 3] as [number, number];
export function cellsOf(def: { w: number; d: number }, x: number, z: number, r: number) {
  const f = rotFoot(def.w, def.d, r),
    out: [number, number][] = [];
  for (let i = 0; i < f.w; i++) for (let j = 0; j < f.d; j++) out.push([x + i, z + j]);
  return out;
}
/** the row of cells just in front of the footprint (where you stand to use it) */
export function frontRow(def: { w: number; d: number }, x: number, z: number, r: number) {
  const f = rotFoot(def.w, def.d, r),
    [fx, fz] = frontOf(r),
    out: [number, number][] = [];
  if (fz) {
    const row = fz > 0 ? z + f.d : z - 1;
    for (let i = 0; i < f.w; i++) out.push([x + i, row]);
  } else {
    const col = fx > 0 ? x + f.w : x - 1;
    for (let j = 0; j < f.d; j++) out.push([col, z + j]);
  }
  return out;
}
const inArea = (x: number, z: number) => x >= AREA.minX && x <= AREA.maxX && z >= AREA.minZ && z <= AREA.maxZ;
export const key = (x: number, z: number) => `${x},${z}`;
type Foot = { w: number; d: number };
type Thing = { name: string; def: Foot; x: number; z: number; r: number; station?: StationId; alcove?: AlcoveId };
/** everything with a footprint: the starters, every alcove (moved in or only reserved) and the built facilities */
export function things(base: BaseLayout, skip?: number): Thing[] {
  const starters = STARTERS.map((s) => ({ name: s.name, def: s, x: s.x, z: s.z, r: s.r, station: s.station }));
  const alcoves = ALCOVES.map((a) => ({
    name: a.name,
    def: a,
    x: a.x,
    z: a.z,
    r: a.r,
    station: a.station,
    alcove: a.id,
  }));
  const built = base.items
    .filter((i) => i.uid !== skip)
    .flatMap((i) => {
      const d = defOf(i.def);
      return d ? [{ name: d.name, def: d, x: i.x, z: i.z, r: i.r, station: d.station }] : [];
    });
  return [...starters, ...alcoves, ...built];
}
const RESERVED = "reserved:";
/** cell -> the name of what stands there, for placement (an alcove counts whether or not anyone has moved in yet, and
 *  so do Uncle Barney's two spots and the cell in front of the pod's door) */
function occupancy(base: BaseLayout, skip?: number) {
  const occ = new Map<string, string>();
  for (const s of Object.values(CAST_SPOTS)) occ.set(key(Math.round(s.x), Math.round(s.z)), RESERVED + "Uncle Barney");
  occ.set(key(POD_DOOR_CELL.x, POD_DOOR_CELL.z), RESERVED + "the Banana Express's door");
  for (const t of things(base, skip)) {
    const name = t.alcove ? RESERVED + t.name : t.name;
    for (const [cx, cz] of cellsOf(t.def, t.x, t.z, t.r)) occ.set(key(cx, cz), name);
  }
  return occ;
}
/** flood fill over free cells from the spawn */
function reachable(occ: Map<string, string>) {
  const seen = new Set<string>(),
    q: [number, number][] = [[Math.round(SPAWN.x), Math.round(SPAWN.z)]];
  if (occ.has(key(q[0][0], q[0][1]))) return seen;
  seen.add(key(q[0][0], q[0][1]));
  while (q.length) {
    const [x, z] = q.pop()!;
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = x + dx,
        nz = z + dz,
        k = key(nx, nz);
      if (!inArea(nx, nz) || occ.has(k) || seen.has(k)) continue;
      seen.add(k);
      q.push([nx, nz]);
    }
  }
  return seen;
}
type CellCheck = { x: number; z: number; ok: boolean };
export type PlaceCheck = { ok: boolean; reason: string; cells: CellCheck[]; front: CellCheck[] };
/** why a cell can't take a footprint, or "" */
function cellReason(cx: number, cz: number, hit: string | undefined) {
  if (!inArea(cx, cz)) return "Outside the vault floor";
  if (!hit) return "";
  return hit.startsWith(RESERVED) ? `Reserved for ${hit.slice(RESERVED.length)}` : `Overlaps the ${hit}`;
}
/** our walkway rule: with this placed, the spawn must still reach its own front row and every station's (alcoves of
 *  people who haven't moved in yet included) */
function walkwayReason(
  base: BaseLayout,
  def: FacilityDef,
  at: [number, number, number],
  occ: Map<string, string>,
  cells: CellCheck[],
  front: CellCheck[],
  skip?: number,
) {
  const [x, z, r] = at,
    after = new Map(occ);
  for (const c of cells) after.set(key(c.x, c.z), def.name);
  const seen = reachable(after);
  if (!def.decor) {
    for (const [cx, cz] of frontRow(def, x, z, r)) {
      front.push({ x: cx, z: cz, ok: inArea(cx, cz) && seen.has(key(cx, cz)) });
    }
    if (!front.some((c) => c.ok)) return "Its front is blocked: leave room to walk up to it";
  }
  for (const t of things(base, skip)) {
    if (!t.station) continue;
    const reached = frontRow(t.def, t.x, t.z, t.r).some(([cx, cz]) => seen.has(key(cx, cz)));
    if (!reached) return `Blocks the way to ${t.alcove ? t.name : `the ${t.name}`}`;
  }
  return "";
}
/** Can `def` stand with its min-corner cell at (x, z) and rotation r? (skip = the uid being moved). Reasons are
 *  player-facing. */
export function checkPlace(
  base: BaseLayout,
  def: FacilityDef,
  x: number,
  z: number,
  r: number,
  skip?: number,
): PlaceCheck {
  const occ = occupancy(base, skip),
    cells: CellCheck[] = [],
    front: CellCheck[] = [];
  let reason = "";
  for (const [cx, cz] of cellsOf(def, x, z, r)) {
    const why = cellReason(cx, cz, occ.get(key(cx, cz)));
    cells.push({ x: cx, z: cz, ok: !why });
    reason ||= why;
  }
  const onSpawn = cells.some((c) => c.x === Math.round(SPAWN.x) && c.z === Math.round(SPAWN.z));
  if (!reason && onSpawn) reason = "Keep the pod's landing spot clear";
  if (!reason) reason = walkwayReason(base, def, [x, z, r], occ, cells, front, skip);
  return { ok: !reason, reason, cells, front };
}
/** the first free spot for a facility, scanning out from the middle of the floor (the pacing bot places this way) */
export function findSpot(base: BaseLayout, def: FacilityDef): { x: number; z: number } | null {
  for (let ring = 0; ring <= Math.max(AREA.maxX, AREA.maxZ); ring++) {
    for (let x = -ring; x <= ring; x++) {
      for (let z = -ring; z <= ring; z++) {
        if (Math.max(Math.abs(x), Math.abs(z)) !== ring) continue;
        if (checkPlace(base, def, x, z, 0).ok) return { x, z };
      }
    }
  }
  return null;
}
