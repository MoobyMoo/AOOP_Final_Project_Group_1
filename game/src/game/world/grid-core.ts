// The nav grid itself: one byte per 1 u cell (open, blocked, water, pad), the doors and gates, the colliders bucketed
// per cell, and the questions every mover asks of it: walkable(), blockedAt(), passable(), which zone, place or label a
// point is in. world/grid.ts builds it (initGrid) and adds colliders; grid-path.ts plans on it. Split from
// world/grid.ts (code-health C).
import { BOUNDS } from "./map/outline";
import { colliderDist as colDist } from "./map/types";
export { colDist };

export const GW = BOUNDS.maxX - BOUNDS.minX,
  GH = BOUNDS.maxZ - BOUNDS.minZ;
export const VOID = 0,
  OPEN = 1,
  WATER = 2,
  PAD = 0.45;
export const cells = new Uint8Array(GW * GH),
  zoneOf = new Int8Array(GW * GH).fill(-1),
  labelOf = new Int8Array(GW * GH).fill(-1),
  placeOf = new Int8Array(GW * GH).fill(-1);
export const navStatic = new Uint8Array(GW * GH),
  navDyn = new Uint8Array(GW * GH),
  gateOf = new Int16Array(GW * GH).fill(-1),
  shotAny = new Uint8Array(GW * GH);
export const ci = (x: number, z: number) => {
  const c = Math.floor(x - BOUNDS.minX),
    r = Math.floor(z - BOUNDS.minZ);
  return c < 0 || r < 0 || c >= GW || r >= GH ? -1 : r * GW + c;
};
export const cx = (c: number) => BOUNDS.minX + c + 0.5,
  cz = (r: number) => BOUNDS.minZ + r + 0.5;
// ---------------------------------------------------------------- colliders in world space
export const MOVE = 1,
  SHOT = 2,
  RAMF = 4;
export type WCol = {
  circle: boolean;
  x: number;
  z: number;
  r: number;
  hx: number;
  hz: number;
  c: number;
  s: number;
  flags: number;
  gate: number;
  whenOpen?: boolean;
};
export const cols: WCol[] = [];
/** the nav grid's buffers and counters that initGrid rebuilds: the collider buckets per cell, whether the grid is
 *  built, the scatter count, the path search's generation stamp and passability cache version */
export const navState = {
  cellStart: new Int32Array(GW * GH + 1),
  cellItems: new Int32Array(0),
  ready: false,
  scattered: 0,
  gen: 0,
  passDirty: true,
  navVer: 0,
};
/** cached 0/1 passability per cell (refreshed lazily by syncPassCache whenever cells, static/dynamic blocks or gates
 *  change) so A* and straightWalk avoid repeated multi-array + gate lookups per cell */
export const passCache = new Uint8Array(GW * GH);
let gateSnap = new Uint8Array(0);
/** per-raid openable things: doors, breakable walls, the vine door. A closed gate's colliders are solid */
export type Gate = {
  id: string;
  kind: "break" | "door";
  x: number;
  z: number;
  nx: number;
  nz: number;
  w: number;
  hp?: number;
  persist?: boolean;
  reveals?: string;
  mat?: string;
  locked?: string;
  building?: string;
  open: boolean;
};
export const gates: Gate[] = [];
// an open door leaf is solid only while open
export const active = (q: WCol) => q.gate < 0 || (q.whenOpen ? gates[q.gate].open : !gates[q.gate].open);
export type Blocker = { x: number; z: number; r: number; shots: boolean; ram?: boolean; id?: string };
/** per-raid blockers (crates, the supply drop). Cleared by resetRaidColliders() */
export const blockers: Blocker[] = [];
export function markNavDirty() {
  navState.passDirty = true;
}
/** refresh passCache if any nav buffer or gate state changed since the last sync; bumps navState.navVer on change */
export function syncPassCache() {
  let dirty = navState.passDirty;
  if (!dirty) {
    if (gateSnap.length !== gates.length) dirty = true;
    else {
      for (let k = 0; k < gates.length; k++) {
        if (gateSnap[k] !== (gates[k].open ? 1 : 0)) {
          dirty = true;
          break;
        }
      }
    }
  }
  if (!dirty) return;
  if (gateSnap.length !== gates.length) gateSnap = new Uint8Array(gates.length);
  for (let k = 0; k < gates.length; k++) gateSnap[k] = gates[k].open ? 1 : 0;
  const total = GW * GH;
  for (let i = 0; i < total; i++) {
    passCache[i] = cells[i] === OPEN && !navStatic[i] && !navDyn[i] && (gateOf[i] < 0 || gates[gateOf[i]].open) ? 1 : 0;
  }
  navState.passDirty = false;
  navState.navVer++;
}
// ---------------------------------------------------------------- queries
export const passable = (i: number) =>
  i >= 0 && cells[i] === OPEN && !navStatic[i] && !navDyn[i] && (gateOf[i] < 0 || gates[gateOf[i]].open);
export function blockedAt(i: number, x: number, z: number, flag: number) {
  for (let k = navState.cellStart[i]; k < navState.cellStart[i + 1]; k++) {
    const q = cols[navState.cellItems[k]];
    if (q.flags & flag && active(q) && colDist(q, x, z) <= 0) return q;
  }
  return null;
}
/** can a point be stood on: inside the outline and not inside anything solid */
export function walkable(x: number, z: number) {
  const i = ci(x, z);
  if (i < 0 || cells[i] !== OPEN) return false;
  if (blockedAt(i, x, z, MOVE)) return false;
  if (navDyn[i]) for (const b of blockers) if (Math.hypot(x - b.x, z - b.z) < b.r) return false;
  return true;
}
export const DIRS8 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [0.71, 0.71],
  [-0.71, 0.71],
  [0.71, -0.71],
  [-0.71, -0.71],
];
export const DC = [1, -1, 0, 0, 1, 1, -1, -1],
  DR = [0, 0, 1, -1, 1, -1, 1, -1];
