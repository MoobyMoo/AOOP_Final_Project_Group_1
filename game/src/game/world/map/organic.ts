// An organic edge through control points (Moo, 2026-11-16: "the coast line may be too straight", "the map still looks
// like rectangles"). The coast's control points are data in grove.ts; this turns them into the outline's vertices.
import type { EdgeKind, Pt } from "./types";

export type EdgePt = [number, number, EdgeKind];
/** the wobble: two sine waves along the sample count, mixed 60/40 (a long sway and a short ripple) */
const WOBBLE = { slow: 0.9, fast: 2.3, slowMix: 0.6, fastMix: 0.4, fastPhase: 2.1 };

/** one coordinate of a uniform Catmull-Rom segment at t (0..1 between b and c) */
function catmullRom(a: number, b: number, c: number, d: number, t: number) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
}
/** the wobble at sample s, scaled by wob and an envelope that is zero at the control points */
function wobble(s: number, seed: number, wob: number, t: number) {
  const env = Math.sin(Math.PI * t);
  const slow = Math.sin(s * WOBBLE.slow + seed) * WOBBLE.slowMix;
  const fast = Math.sin(s * WOBBLE.fast + seed * WOBBLE.fastPhase) * WOBBLE.fastMix;
  return env * wob * (slow + fast);
}
/** A Catmull-Rom curve through the control points, sampled every `step` u, with a small two-scale wobble along its
 *  normal so even a gentle stretch never rules a line. Each sample keeps the kind of the control segment it lies on;
 *  the control points themselves are kept exactly (they are the authored, checked positions). Deterministic. */
export function organic(ctrl: EdgePt[], step = 2.6, wob = 0.55, seed = 1): EdgePt[] {
  const out: EdgePt[] = [];
  const P = (i: number) => ctrl[Math.max(0, Math.min(ctrl.length - 1, i))];
  let s = 0;
  for (let i = 0; i < ctrl.length - 1; i++) {
    const p0 = P(i - 1);
    const p1 = P(i);
    const p2 = P(i + 1);
    const p3 = P(i + 2);
    const n = Math.max(1, Math.round(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    // the normal from the chord
    const nx = -(p2[1] - p1[1]);
    const nz = p2[0] - p1[0];
    const l = Math.hypot(nx, nz) || 1;
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const x = catmullRom(p0[0], p1[0], p2[0], p3[0], t);
      const z = catmullRom(p0[1], p1[1], p2[1], p3[1], t);
      const w = wobble(s, seed, wob, t);
      out.push([x + (nx / l) * w, z + (nz / l) * w, p1[2]]);
      s += 1;
    }
  }
  out.push(ctrl[ctrl.length - 1]);
  return out;
}
/** the same curve for a plain polyline (roads, the creek): Catmull-Rom through the points, sampled every `step` u,
 *  with the two-scale wobble; the points themselves are kept */
export function spline(pts: readonly Pt[], step = 1, wob = 0.4, seed = 1): Pt[] {
  return organic(
    pts.map(([x, z]): EdgePt => [x, z, "jungle"]),
    step,
    wob,
    seed,
  ).map(([x, z]): Pt => [x, z]);
}
