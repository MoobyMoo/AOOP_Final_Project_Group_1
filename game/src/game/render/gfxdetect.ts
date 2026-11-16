// First-launch graphics detection (PERF_PLAN.md section 7): the lower of what the GPU's name says and what a short
// fill-rate test says. Runs once per install; the Esc menu's "Detect" runs it again.
import * as THREE from "three";
import { BENCH_MS, LOW_GPU, MID_GPU, type Preset } from "./gfx_presets";
import { adoptDetected, gfxState, type Detected } from "./graphics";

const RANK: Record<Preset, number> = { low: 0, medium: 1, high: 2 };
const BENCH_W = 1280;
const BENCH_H = 720;
const BENCH_WARM = 2;
const BENCH_PASSES = 12;
const BENCH_FRAG = `uniform float t;
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 p = gl_FragCoord.xy * 0.01;
  float a = 0.0;
  for (int i = 0; i < 24; i++) {
    a += h(p + float(i) * 0.37 + t);
    p = p * 1.07 + a * 0.01;
  }
  gl_FragColor = vec4(vec3(fract(a)), 1.0);
}`;

/** pure: a preset from the GPU's name and the fill-test time (null when the test couldn't run) */
export function classify(gpu: string, benchMs: number | null): Detected {
  const byName: Preset = LOW_GPU.test(gpu) ? "low" : MID_GPU.test(gpu) ? "medium" : "high";
  let byBench: Preset = byName;
  if (benchMs !== null) byBench = benchMs > BENCH_MS.low ? "low" : benchMs > BENCH_MS.medium ? "medium" : "high";
  const tier = RANK[byName] <= RANK[byBench] ? byName : byBench;
  const test = benchMs === null ? "unavailable" : `${benchMs.toFixed(1)} ms`;
  const ms = benchMs === null ? null : +benchMs.toFixed(1);
  return { tier, gpu, benchMs: ms, why: `name says ${byName}, fill test ${test} says ${byBench}` };
}

export function gpuName(r: THREE.WebGLRenderer) {
  const gl = r.getContext();
  const d = gl.getExtension("WEBGL_debug_renderer_info");
  return String(d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
}

/** a fragment-heavy full-screen pass into a 720p target, 12 times, timed to a readback; null if it can't run */
export function benchGpu(r: THREE.WebGLRenderer): number | null {
  const rt = new THREE.WebGLRenderTarget(BENCH_W, BENCH_H, { depthBuffer: false });
  const mat = new THREE.ShaderMaterial({
    uniforms: { t: { value: 0 } },
    depthTest: false,
    depthWrite: false,
    vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: BENCH_FRAG,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  const cam = new THREE.Camera();
  const px = new Uint8Array(4);
  const prev = r.getRenderTarget();
  const pass = (n: number) => {
    for (let i = 0; i < n; i++) {
      mat.uniforms.t.value = i;
      r.render(scene, cam);
    }
    r.readRenderTargetPixels(rt, 0, 0, 1, 1, px);
  };
  try {
    r.setRenderTarget(rt);
    pass(BENCH_WARM);
    const t0 = performance.now();
    pass(BENCH_PASSES);
    return performance.now() - t0;
  } catch {
    return null;
  } finally {
    r.setRenderTarget(prev);
    rt.dispose();
    mat.dispose();
    quad.geometry.dispose();
  }
}

export function detect(r: THREE.WebGLRenderer): Detected {
  return classify(gpuName(r), benchGpu(r));
}

/** first launch only. Automation (navigator.webdriver: the test tools and the bots) keeps High, the look every capture
 *  baseline was taken at, unless ?bench asks for the detection */
export function autoDetect(r: THREE.WebGLRenderer) {
  const automated = (navigator as Navigator & { webdriver?: boolean }).webdriver;
  const asked = new URLSearchParams(location.search).has("bench");
  if (!gfxState.firstRun || (automated && !asked)) return null;
  const d = detect(r);
  adoptDetected(d);
  return d;
}

/** the Esc menu's "Detect" */
export function redetect(r: THREE.WebGLRenderer) {
  const d = detect(r);
  adoptDetected(d);
  return d;
}
