// Banana Creek's bed (research/look/level/DEMO_LEVEL_DESIGN.md §6; the lead: wadeable everywhere, never deep, with a
// ford and a plank bridge). terrain.ts carves it into the height field, asks it for the water's level and draws the
// water from creekRibbon() (the drawing went missing once: you waded and splashed through what looked like grass,
// Moo's item 51; world/water.test.ts now fails on any wet ground with no water drawn over it). The level follows the
// natural ground down from the spring and never rises downstream, so the water always flows to the sea. Depth at the
// centre is CREEK.depth (0.42 u): over the wading depth (0.14), under the swim depth (0.66), so the swim system wades
// you across at 0.7x and never floats you.
import { CREEK } from "./map/level";
import { spline } from "./map/organic";
import type { Pt } from "./map/types";

/** the centreline, sampled every SAMPLE_STEP u with a small wobble so the banks meander */
const SAMPLE_STEP = 1;
const WOBBLE = { u: 0.6, seed: 11 };
const CREEK_LINE: Pt[] = spline(CREEK.pts, SAMPLE_STEP, WOBBLE.u, WOBBLE.seed);
const HALF = CREEK.w / 2;
const REACH = HALF + CREEK.bank;
/** how far from the line the water counts (creekLevel): the bed, and the first of the bank, where the 1 u height
 *  field's smoothing dips under the level. The drawn water covers all of it */
export const CREEK_WET_HALF = HALF + 0.6;
/** the drawn water floats this far over the level (terrain.ts creekWaterMesh) */
export const CREEK_SKIN = 0.005;
/** how many samples either side the level is smoothed over, and the natural-ground probe offsets across the bed */
const SMOOTH = 4;
const PROBE = [-HALF, 0, HALF];
/** the ford keeps a skin of water over its stones (under the wading depth: no slowdown); the bridge's bed is dry */
const CROSSING_DEPTH = { ford: 0.08, bridge: -0.25 };
const BB = (() => {
  const xs = CREEK_LINE.map((p) => p[0]);
  const zs = CREEK_LINE.map((p) => p[1]);
  return [Math.min(...xs) - REACH, Math.max(...xs) + REACH, Math.min(...zs) - REACH, Math.max(...zs) + REACH];
})();
let levels: Float32Array | null = null;

/** fix the water's level along the line from the natural ground (terrain.ts, before it carves) */
export function initCreekLevels(natural: (x: number, z: number) => number) {
  if (levels) return;
  const n = CREEK_LINE.length;
  const raw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const [x, z] = CREEK_LINE[i];
    const [dx, dz] = dirAt(i);
    raw[i] = Math.min(...PROBE.map((o) => natural(x - dz * o, z + dx * o))) - CREEK.sink;
  }
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let k = 0;
    for (let j = Math.max(0, i - SMOOTH); j <= Math.min(n - 1, i + SMOOTH); j++) {
      sum += raw[j];
      k++;
    }
    out[i] = Math.min(sum / k, raw[i]);
    if (i > 0) out[i] = Math.min(out[i], out[i - 1]);
  }
  levels = out;
}
/** the unit direction of the line at sample i */
function dirAt(i: number): Pt {
  const a = CREEK_LINE[Math.max(0, i - 1)];
  const b = CREEK_LINE[Math.min(CREEK_LINE.length - 1, i + 1)];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
}
const near = { i: 0, d: 0 };
/** the nearest sample and the distance to it, or false outside the bed's reach */
function nearest(x: number, z: number) {
  if (x < BB[0] || x > BB[1] || z < BB[2] || z > BB[3]) return false;
  let best = 1e9;
  for (let i = 0; i < CREEK_LINE.length; i++) {
    const d = Math.hypot(x - CREEK_LINE[i][0], z - CREEK_LINE[i][1]);
    if (d < best) {
      best = d;
      near.i = i;
    }
  }
  near.d = best;
  return best < REACH;
}
const sstep = (x: number, a: number, b: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** the depth at the centre here: the full depth, or a crossing's */
function centreDepth(x: number, z: number) {
  let depth = CREEK.depth;
  for (const c of CREEK.crossings) {
    const k = 1 - sstep(Math.hypot(x - c.x, z - c.z), c.r, c.r + 1.6);
    if (k > 0) depth += (CROSSING_DEPTH[c.kind as keyof typeof CROSSING_DEPTH] - depth) * k;
  }
  return depth;
}
/** the ground with the bed carved into it: a rounded channel under the water and banks easing up to the ground */
export function creekCarve(x: number, z: number, h: number) {
  if (!levels || !nearest(x, z)) return h;
  const level = levels[near.i];
  const depth = centreDepth(x, z);
  const lip = level + 0.05;
  let target: number;
  if (near.d <= HALF) target = lip - (depth + 0.05) * (1 - (near.d / HALF) ** 2);
  else target = lip + (h - lip) * sstep(near.d, HALF, REACH);
  return Math.min(h, target);
}
/** the water's level over a point in the bed, or null away from the creek */
export function creekLevel(x: number, z: number): number | null {
  if (!levels || !nearest(x, z) || near.d > CREEK_WET_HALF) return null;
  return levels[near.i];
}
/** the water's centreline and its level at each sample, for drawing (terrain.ts); null before the levels are set */
export function creekRibbon(): { pts: Pt[]; levels: Float32Array } | null {
  return levels ? { pts: CREEK_LINE, levels } : null;
}
