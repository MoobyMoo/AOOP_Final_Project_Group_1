// Frame profiler (research/perf/PERF_PLAN.md section 3). Off unless ?perf: the main loop then records, per rendered
// frame, the CPU split (sim = the fixed steps, ai = the enemy and fauna updates inside them, prep = the raid's
// per-frame pose, camera and FX work, submit = the three.js/postprocessing render call) into a preallocated ring, and
// the stage times the GPU per segment (shadow map, scene, post) with EXT_disjoint_timer_query_webgl2 when the browser
// exposes it. tools/perfgate.mjs reads it through window.__perf. No allocation per frame.
export const PERF_ON = typeof location !== "undefined" && new URLSearchParams(location.search).has("perf");

const RING = 8192;
const FIELDS = ["dt", "sim", "ai", "prep", "submit", "steps"] as const;
const F = FIELDS.length;
const ring = new Float32Array(RING * F);
let head = 0;
let count = 0;
let aiAcc = 0;
let aiT = 0;

type Seg = "shadow" | "scene" | "post";
type Ext = { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number };
type Pending = { q: WebGLQuery; seg: Seg };

/** GPU segment timer: one query open at a time (WebGL forbids nesting), so a segment ends where the next begins */
class GpuTimer {
  sums = { shadow: 0, scene: 0, post: 0 };
  frames = 0;
  samples: number[] = [];
  private gl: WebGL2RenderingContext | null = null;
  private ext: Ext | null = null;
  private pending: Pending[] = [];
  private free: WebGLQuery[] = [];
  private open: Pending | null = null;
  private frameAcc = 0;

  get available() {
    return !!this.ext;
  }
  init(gl: WebGL2RenderingContext) {
    if (!PERF_ON) return;
    this.gl = gl;
    this.ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  }
  seg(s: Seg | null) {
    const gl = this.gl;
    if (!gl || !this.ext) return;
    if (this.open) {
      gl.endQuery(this.ext.TIME_ELAPSED_EXT);
      this.pending.push(this.open);
      this.open = null;
    }
    if (!s) return;
    const q = this.free.pop() ?? gl.createQuery()!;
    gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.open = { q, seg: s };
  }
  /** end of frame: close the open segment, collect finished queries */
  endFrame() {
    const gl = this.gl;
    if (!gl || !this.ext) return;
    this.seg(null);
    if (gl.getParameter(this.ext.GPU_DISJOINT_EXT)) {
      for (const p of this.pending) this.free.push(p.q);
      this.pending.length = 0;
      return;
    }
    let done = 0;
    while (done < this.pending.length && gl.getQueryParameter(this.pending[done].q, gl.QUERY_RESULT_AVAILABLE)) {
      this.collect(gl, this.pending[done]);
      done++;
    }
    if (done) this.pending.splice(0, done);
  }
  private collect(gl: WebGL2RenderingContext, p: Pending) {
    const ms = gl.getQueryParameter(p.q, gl.QUERY_RESULT) / 1e6;
    this.sums[p.seg] += ms;
    this.frameAcc += ms;
    this.free.push(p.q);
    if (p.seg !== "post") return;
    this.frames++;
    if (this.samples.length < RING) this.samples.push(+this.frameAcc.toFixed(3));
    this.frameAcc = 0;
  }
  reset() {
    this.sums = { shadow: 0, scene: 0, post: 0 };
    this.frames = 0;
    this.samples = [];
    this.frameAcc = 0;
  }
  report() {
    const n = Math.max(1, this.frames);
    const s = this.sums;
    return {
      available: this.available,
      frames: this.frames,
      shadow: s.shadow / n,
      scene: s.scene / n,
      post: s.post / n,
      samples: this.samples,
    };
  }
}
export const gpu = new GpuTimer();

export const perf = {
  on: PERF_ON,
  /** around the AI updates inside a sim step */
  aiBegin() {
    if (PERF_ON) aiT = performance.now();
  },
  aiEnd() {
    if (PERF_ON) aiAcc += performance.now() - aiT;
  },
  /** one rendered frame */
  frame(dt: number, sim: number, prep: number, submit: number, steps: number) {
    if (!PERF_ON) return;
    const o = head * F;
    ring[o] = dt;
    ring[o + 1] = sim;
    ring[o + 2] = aiAcc;
    ring[o + 3] = prep;
    ring[o + 4] = submit;
    ring[o + 5] = steps;
    aiAcc = 0;
    head = (head + 1) % RING;
    count = Math.min(RING, count + 1);
  },
  reset() {
    head = 0;
    count = 0;
    aiAcc = 0;
    gpu.reset();
  },
  /** the frames since the last reset, oldest first, as plain arrays (read by tools, not per frame) */
  read() {
    const out = Object.fromEntries(FIELDS.map((k) => [k, [] as number[]])) as Record<(typeof FIELDS)[number], number[]>;
    for (let i = 0; i < count; i++) {
      const o = ((head - count + i + RING) % RING) * F;
      FIELDS.forEach((k, j) => out[k].push(+ring[o + j].toFixed(3)));
    }
    return out;
  },
};
if (PERF_ON) (window as unknown as { __perf: unknown }).__perf = { perf, gpu };
