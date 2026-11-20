// Asking the nav grid about a line or a point (code-health D, split from world/grid.ts): a shot's first wall, a wall
// at a point, a door near one.
import {
  Gate,
  SHOT,
  VOID,
  blockedAt,
  blockers,
  cells,
  ci,
  colDist,
  cols,
  gates,
  navDyn,
  navState,
  shotAny,
} from "./grid-core";

/** a closed breakable thing (wall section or boarded door) at or right next to a point */
export function wallAt(x: number, z: number): Gate | null {
  const i = ci(x, z);
  if (i < 0) return null;
  for (let k = navState.cellStart[i]; k < navState.cellStart[i + 1]; k++) {
    const q = cols[navState.cellItems[k]];
    if (q.gate >= 0) {
      const g = gates[q.gate];
      if (!g.open && g.hp !== undefined && colDist(q, x, z) <= 0.35) return g;
    }
  }
  return null;
}
/** a closed door (not the vine door) within reach of a point, for the interact prompt */
export function doorNear(x: number, z: number, reach = 1.7): Gate | null {
  let best: Gate | null = null,
    bd = reach;
  for (const g of gates) {
    if (g.kind !== "door" || g.id === "vine") continue;
    const d = Math.hypot(x - g.x, z - g.z);
    if (d < bd) {
      bd = d;
      best = g;
    }
  }
  return best;
}
/** distance a shot travels before something that stops shots (len if clear). Low cover and open water don't stop it */
export function rayShot(x: number, z: number, dx: number, dz: number, len: number) {
  for (let s = 0.3; s < len; s += 0.2) {
    const px = x + dx * s,
      pz = z + dz * s,
      i = ci(px, pz);
    if (i < 0 || cells[i] === VOID) return s;
    if (shotAny[i] && blockedAt(i, px, pz, SHOT)) return s;
    if (navDyn[i]) for (const b of blockers) if (b.shots && Math.hypot(px - b.x, pz - b.z) < b.r) return s;
  }
  return len;
}
