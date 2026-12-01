// Dynamic resolution (advisor 32, per graphics preset since PERF_PLAN.md change 13). Every WINDOW frames it compares
// the median frame interval with the 60 fps target. Over it while the frame's JS is under GPU_SHARE of the interval
// means the GPU is the limit: step the scale down. When the CPU is the limit, lowering resolution would only blur the
// frame, so it holds. Clear headroom (uncapped or a high-refresh display) steps back up. At a 60 Hz vsync cap, where
// headroom can't be seen, it probes one step up after a few steady windows and backs off (doubling) if that misses.
// Preallocated buffers: no allocation per frame.

export const DYNRES = {
  window: 90,
  targetMs: 1000 / 60,
  step: 0.125,
  /** over the target by this factor counts as a miss */
  miss: 1.1,
  /** under the target by this factor counts as clear headroom */
  headroom: 0.8,
  /** at the vsync cap within this factor counts as steady */
  steady: 1.08,
  /** JS under this share of the interval means the GPU sets the pace */
  gpuShare: 0.6,
  backoffStart: 4,
  backoffMax: 32,
};

export class DynRes {
  scale: number;
  private ft: Float32Array;
  private js: Float32Array;
  private sorted: Float32Array;
  private i = 0;
  private trying = false;
  private steadyWindows = 0;
  private backoff = DYNRES.backoffStart;

  constructor(start = 1) {
    this.scale = start;
    this.ft = new Float32Array(DYNRES.window);
    this.js = new Float32Array(DYNRES.window);
    this.sorted = new Float32Array(DYNRES.window);
  }

  private median(b: Float32Array) {
    this.sorted.set(b);
    this.sorted.sort();
    return this.sorted[b.length >> 1];
  }

  /** one frame: its interval and its JS time (ms); `floor` is the lowest scale allowed. Returns true when the scale
   *  changed (the caller resizes) */
  push(frameMs: number, jsMs: number, floor: number): boolean {
    this.ft[this.i] = frameMs;
    this.js[this.i] = jsMs;
    this.i++;
    if (this.i < DYNRES.window) return false;
    this.i = 0;
    return this.decide(this.median(this.ft), this.median(this.js), floor);
  }

  private decide(med: number, jsMed: number, floor: number): boolean {
    const D = DYNRES;
    if (this.trying) {
      this.trying = false;
      if (med > D.targetMs * D.miss) {
        this.backoff = Math.min(D.backoffMax, this.backoff * 2);
        return this.set(this.scale - D.step, floor);
      }
      this.backoff = D.backoffStart;
    }
    if (med > D.targetMs * D.miss && jsMed < med * D.gpuShare) return this.set(this.scale - D.step, floor);
    if (med < D.targetMs * D.headroom) return this.set(this.scale + D.step, floor);
    const atCap = med <= D.targetMs * D.steady && this.scale < 1;
    if (!atCap) {
      this.steadyWindows = 0;
      return false;
    }
    this.steadyWindows++;
    if (this.steadyWindows < this.backoff) return false;
    this.steadyWindows = 0;
    this.trying = true;
    return this.set(this.scale + D.step, floor);
  }

  private set(v: number, floor: number): boolean {
    this.steadyWindows = 0;
    const next = Math.min(1, Math.max(floor, v));
    if (Math.abs(next - this.scale) < 1e-3) return false;
    this.scale = next;
    return true;
  }
}

/** the pixel-ratio range for a display and the graphics settings: `max` is the display's ratio capped by the preset
 *  times the render scale (a ?dpr override pins both ends), `min` is the floor dynamic resolution may reach. High never
 *  goes under 1, which is what it always did; Medium and Low go down to resFloor of max */
export function pixelRatioRange(
  display: number,
  g: { dprCap: number; renderScale: number; resFloor: number },
  override: number | null,
) {
  if (override !== null) {
    const pinned = Math.min(display, override);
    return { min: pinned, max: pinned };
  }
  const max = Math.min(display, g.dprCap) * g.renderScale;
  const min = g.dprCap >= 2 ? Math.min(max, Math.max(1, max * g.resFloor)) : max * g.resFloor;
  return { min, max };
}
