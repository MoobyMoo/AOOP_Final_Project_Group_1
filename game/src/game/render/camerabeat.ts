// A camera-only beat for a big moment (the foreman's KO, ai/bossfight.ts): a quick field-of-view punch-in that holds
// and eases back. It never touches the simulation clock (CODE_STANDARDS 6: no freezing the whole sim for one player's
// effect). core/raid.ts multiplies the raid camera's FOV by beatFov() each frame.
const BEAT = { inTime: 0.15, outShare: 0.45 };
const beat = { t: -1, length: 0, depth: 0 };

/** punch in by `depth` (0.18 = an 18% narrower FOV) for `seconds`, easing back over the last part */
export function cameraBeat(depth: number, seconds: number) {
  beat.t = 0;
  beat.length = Math.max(BEAT.inTime * 2, seconds);
  beat.depth = depth;
}
/** the FOV multiplier for this frame (1 when no beat is playing) */
export function beatFov(dt: number): number {
  if (beat.t < 0) return 1;
  beat.t += dt;
  if (beat.t >= beat.length) {
    beat.t = -1;
    return 1;
  }
  const outFrom = beat.length * (1 - BEAT.outShare);
  const rise = Math.min(1, beat.t / BEAT.inTime);
  const fall = beat.t < outFrom ? 1 : 1 - (beat.t - outFrom) / (beat.length - outFrom);
  const k = Math.min(rise, fall);
  const eased = k * k * (3 - 2 * k);
  return 1 - beat.depth * eased;
}
/** a new raid starts without a beat in progress */
export function resetCameraBeat() {
  beat.t = -1;
}
