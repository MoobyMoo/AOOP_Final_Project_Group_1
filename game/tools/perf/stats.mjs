// Small statistics for the perf gate (tools/perfgate.mjs).

export const sum = (a) => a.reduce((x, y) => x + y, 0);

/** the v-quantile of a list (nearest rank), 2 decimals; 0 for an empty list */
export function quantile(a, v) {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return +s[Math.min(s.length - 1, Math.floor(s.length * v))].toFixed(2);
}

/** one 60 Hz frame: with vsync a player never sees a frame shorter than this, so the hitch line never drops under
 *  twice it, even when the measured (uncapped) median is a few ms */
export const VSYNC_MS = 1000 / 60;
const SPIKE_MS = 50;

/** stutter (DUCKOV_PLAYER_PAIN.md F10): a hitch is a frame over twice the median frame (the median floored at one
 *  60 Hz frame); reported as a count, a rate per minute of play, and the worst frame */
export function hitches(dt) {
  const line = 2 * Math.max(quantile(dt, 0.5), VSYNC_MS);
  const minutes = sum(dt) / 60000;
  const count = dt.filter((x) => x > line).length;
  const perMin = minutes > 0 ? +(count / minutes).toFixed(1) : 0;
  return { hitches: count, hitchesPerMin: perMin, worst: +Math.max(0, ...dt).toFixed(1) };
}
export { SPIKE_MS };
