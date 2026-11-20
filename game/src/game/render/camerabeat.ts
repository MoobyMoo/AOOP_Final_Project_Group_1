// A camera-only beat for a big moment (the foreman's KO, ai/bossfight.ts): a quick field-of-view punch-in that holds
// and eases back, and swings the camera's aim onto the moment (the KO frames him, not the hero: at ~7 u he slid off
// screen under a hero-centred punch-in, Fable's wiring review 2026-11-20). It never touches the simulation clock
// (CODE_STANDARDS 6: no freezing the whole sim for one player's effect). core/raid.ts multiplies the raid camera's FOV
// by beatFov() each frame and passes its follow goal through beatAim().
const BEAT = { inTime: 0.15, outShare: 0.45 };
const beat = {
  t: -1,
  length: 0,
  depth: 0,
  k: 0,
  w: 0,
  aim: null as null | (() => { x: number; y: number; z: number }),
};

/** punch in by `depth` (0.18 = an 18% narrower FOV) for `seconds`, easing back over the last part. `aim` (read each
 *  frame) is where the camera looks while the beat holds */
export function cameraBeat(
  depth: number,
  seconds: number,
  aim: (() => { x: number; y: number; z: number }) | null = null,
) {
  beat.t = 0;
  beat.length = Math.max(BEAT.inTime * 2, seconds);
  beat.depth = depth;
  beat.aim = aim;
  beat.k = 0;
  beat.w = 0;
}
/** the FOV multiplier for this frame (1 when no beat is playing); advances the beat */
export function beatFov(dt: number): number {
  if (beat.t < 0) return 1;
  beat.t += dt;
  if (beat.t >= beat.length) {
    beat.t = -1;
    beat.k = 0;
    beat.w = 0;
    return 1;
  }
  const outFrom = beat.length * (1 - BEAT.outShare);
  const rise = Math.min(1, beat.t / BEAT.inTime);
  const fall = beat.t < outFrom ? 1 : 1 - (beat.t - outFrom) / (beat.length - outFrom);
  const k = Math.min(rise, fall);
  beat.k = k * k * (3 - 2 * k);
  // the aim holds the whole beat (the FOV eases back first): the camera's own follow brings it home after
  beat.w = rise * rise * (3 - 2 * rise);
  return 1 - beat.depth * beat.k;
}
/** the camera's follow goal pulled onto the beat's aim for the whole beat (call after beatFov) */
export function beatAim<T extends { x: number; y: number; z: number }>(goal: T): T {
  if (beat.t < 0 || !beat.aim || beat.w <= 0) return goal;
  const a = beat.aim();
  goal.x += (a.x - goal.x) * beat.w;
  goal.z += (a.z - goal.z) * beat.w;
  return goal;
}
/** a beat with an aim is framing its moment (core/raid.ts follows at its full rate meanwhile, even while firing) */
export const beatAiming = () => beat.t >= 0 && !!beat.aim;
/** a new raid starts without a beat in progress */
export function resetCameraBeat() {
  beat.t = -1;
  beat.k = 0;
  beat.w = 0;
  beat.aim = null;
}
