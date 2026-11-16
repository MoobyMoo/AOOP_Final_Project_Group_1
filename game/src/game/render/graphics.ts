// Graphics presets (G1.5 brief row 56; research/perf/PERF_PLAN.md). Low, Medium and High, plus Custom when a single
// setting is changed. High is the look the council judged (stage.ts defaults); Medium and Low trade the costs the
// profile found, cheapest visual loss first. Stored in localStorage "bv_gfx" (the audio buses and "show controls"
// stay in "bv_settings", ui/settings.ts); the first launch auto-detects a preset (detect() below) and the Esc menu
// can change it. URL overrides (?gfx=low|medium|high, ?shm, ?dpr, ?post, ?cloud) win over the stored choice so the
// capture and test tools keep their fixed setups.
import * as THREE from "three";

export type Preset = "low" | "medium" | "high";
export type GfxSettings = {
  /** fraction of the display resolution (after the pixel-ratio cap) the 3D view renders at; the HUD stays sharp */
  renderScale: number;
  /** drop the render scale (down to resFloor x renderScale) while the GPU misses the frame-time target, raise it back with headroom */
  dynRes: boolean; resFloor: number;
  /** highest device pixel ratio used on HiDPI screens */
  dprCap: number;
  /** sun shadow map size; soft = the 2 x 2 PCF grid (stage.ts), hard = one hardware PCF tap; smallCasters = low props cast too */
  shadowMap: 1024 | 2048 | 4096; shadowSoft: boolean; smallCasters: boolean;
  /** fit the sun's shadow box to what the camera sees instead of the fixed 48 u box (fewer casters, sharper texels) */
  shadowFit: boolean;
  /** redraw the shadow map every other frame (statics stay put: the old map keeps its own matrix; moving shadows trail a frame) */
  shadowHalfRate: boolean;
  /** post: bloom (its mip chain is the costly part of the post pass) and SMAA edge smoothing */
  bloom: boolean; smaa: boolean;
  /** share of the grass tufts drawn (0.25-1) */
  grass: number;
  /** most short-lived particles (sparks, dust puffs) alive at once; each is a draw call */
  vfx: number;
  /** drifting cloud shadows on the ground */
  clouds: boolean;
  /** the UI's glass panels fall back to solid fills (read by the UI through html.reduced-transparency) */
  reducedTransparency: boolean;
};
export const PRESETS: Record<Preset, GfxSettings> = {
  low: { renderScale: 1, dynRes: true, resFloor: 0.6, dprCap: 1, shadowMap: 2048, shadowSoft: false, smallCasters: false, shadowFit: true, shadowHalfRate: true, bloom: false, smaa: true, grass: 0.5, vfx: 24, clouds: false, reducedTransparency: true },
  medium: { renderScale: 1, dynRes: true, resFloor: 0.75, dprCap: 1.25, shadowMap: 2048, shadowSoft: true, smallCasters: true, shadowFit: true, shadowHalfRate: false, bloom: true, smaa: true, grass: 0.8, vfx: 64, clouds: true, reducedTransparency: false },
  high: { renderScale: 1, dynRes: true, resFloor: 0.5, dprCap: 2, shadowMap: 4096, shadowSoft: true, smallCasters: true, shadowFit: false, shadowHalfRate: false, bloom: true, smaa: true, grass: 1, vfx: 999, clouds: true, reducedTransparency: false },
};
export const PRESET_NAMES: Record<Preset | "custom", string> = { low: "Low", medium: "Medium", high: "High", custom: "Custom" };

const LS = "bv_gfx", QS = new URLSearchParams(location.search);
export type Detected = { tier: Preset; gpu: string; benchMs: number | null; why: string };
type Stored = { preset: Preset | "custom"; custom?: GfxSettings; detected?: Detected };
function read(): Stored | null { try { const s = JSON.parse(localStorage.getItem(LS) ?? "null"); return s && typeof s === "object" && s.preset ? s : null; } catch { return null; } }
let stored: Stored = read() ?? { preset: "high" };
const urlPreset = (["low", "medium", "high"] as const).find((p) => QS.get("gfx") === p);
/** the live settings every system reads */
export const gfx: GfxSettings = { ...PRESETS.high };
export const gfxState = { preset: (urlPreset ?? stored.preset) as Preset | "custom", detected: stored.detected, firstRun: !read() && !urlPreset };
Object.assign(gfx, gfxState.preset === "custom" ? { ...PRESETS.high, ...stored.custom } : PRESETS[gfxState.preset as Preset]);
// the reduced-transparency default follows the OS setting
if (gfxState.firstRun && matchMedia?.("(prefers-reduced-transparency: reduce)").matches) gfx.reducedTransparency = true;

const listeners: ((g: GfxSettings) => void)[] = [];
/** systems that react to a change (stage, world, fx) register here; called once now with the current settings */
export function onGfx(f: (g: GfxSettings) => void) { listeners.push(f); f(gfx); }
function changed() {
  document.documentElement.classList.toggle("reduced-transparency", gfx.reducedTransparency);
  for (const f of listeners) f(gfx);
}
function persist() { stored = { preset: gfxState.preset, custom: gfxState.preset === "custom" ? { ...gfx } : undefined, detected: gfxState.detected }; try { localStorage.setItem(LS, JSON.stringify(stored)); } catch { /* storage full or blocked: the choice lasts this session */ } }
export function setPreset(p: Preset) { gfxState.preset = p; Object.assign(gfx, PRESETS[p]); persist(); changed(); }
/** change one setting: the choice becomes Custom unless it lands exactly on a preset */
export function setGfx<K extends keyof GfxSettings>(k: K, v: GfxSettings[K]) {
  gfx[k] = v;
  const same = (Object.keys(PRESETS) as Preset[]).find((p) => (Object.keys(gfx) as (keyof GfxSettings)[]).every((key) => PRESETS[p][key] === gfx[key]));
  gfxState.preset = same ?? "custom"; persist(); changed();
}
if (typeof document !== "undefined") document.documentElement.classList.toggle("reduced-transparency", gfx.reducedTransparency);

// ---------------------------------------------------------------- auto-detect (first launch)
/** integrated and handheld GPUs by their WEBGL_debug_renderer_info name (Steam Hardware Survey Oct 2026: Intel UHD/Iris
 *  Xe, AMD Radeon Graphics / 680M / 780M, Steam Deck), software renderers, and the older discrete cards */
const LOW = /swiftshader|llvmpipe|softpipe|microsoft basic|intel.*(hd graphics|uhd|iris)|intel\(r\) graphics|radeon\(tm\) graphics|radeon graphics|vega \d|radeon \d{3}m|vangogh|custom gpu 0(405|932)|steam deck|adreno|mali|powervr|apple (m1|gpu)/i;
const MID = /gtx (9\d\d|10\d0|16\d0)|geforce mx|rx (4\d0|5\d0|5500|6400|6500)|rtx (2050|3050)|quadro|arc a3/i;
/** a short fill-rate test: a fragment-heavy full-screen pass into a 1280 x 720 target, 12 times, timed to a readback */
export function benchGpu(r: THREE.WebGLRenderer): number | null {
  try {
    const rt = new THREE.WebGLRenderTarget(1280, 720, { depthBuffer: false });
    const mat = new THREE.ShaderMaterial({
      uniforms: { t: { value: 0 } }, depthTest: false, depthWrite: false,
      vertexShader: "void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: `uniform float t; float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main(){ vec2 p = gl_FragCoord.xy * 0.01; float a = 0.0; for (int i = 0; i < 24; i++) { a += h(p + float(i) * 0.37 + t); p = p * 1.07 + a * 0.01; } gl_FragColor = vec4(vec3(fract(a)), 1.0); }`,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat), sc = new THREE.Scene(), cam = new THREE.Camera(); quad.frustumCulled = false; sc.add(quad);
    const px = new Uint8Array(4), prev = r.getRenderTarget(); r.setRenderTarget(rt);
    const pass = (n: number) => { for (let i = 0; i < n; i++) { mat.uniforms.t.value = i; r.render(sc, cam); } r.readRenderTargetPixels(rt, 0, 0, 1, 1, px); };
    pass(2); // compile and warm
    const t0 = performance.now(); pass(12); const ms = performance.now() - t0;
    r.setRenderTarget(prev); rt.dispose(); mat.dispose(); quad.geometry.dispose();
    return ms;
  } catch { return null; }
}
export function gpuName(r: THREE.WebGLRenderer) {
  const gl = r.getContext(), d = gl.getExtension("WEBGL_debug_renderer_info");
  return String(d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
}
/** pick a preset: the lower of what the GPU's name says and what the fill-rate test says */
export function detect(r: THREE.WebGLRenderer): Detected {
  const name = gpuName(r), ms = benchGpu(r), rank = { low: 0, medium: 1, high: 2 } as const;
  const byName: Preset = LOW.test(name) ? "low" : MID.test(name) ? "medium" : "high";
  // 2.4-3.2 ms on the RX 9070 XT, 270-400 ms on SwiftShader (measured, PERF_PLAN.md). A GTX 1650 (about 3 TFLOPS) should land
  // near 8-16x the 9070 XT, a GTX 1050 or a Steam Deck (1.6 TFLOPS) near 15-30x: these cut-offs are estimates, the GPU's
  // name decides for every family the regexes above know
  const byBench: Preset = ms === null ? byName : ms > 80 ? "low" : ms > 12 ? "medium" : "high";
  const tier = rank[byName] <= rank[byBench] ? byName : byBench;
  return { tier, gpu: name, benchMs: ms === null ? null : +ms.toFixed(1), why: `name says ${byName}, fill test ${ms === null ? "unavailable" : ms.toFixed(1) + " ms"} says ${byBench}` };
}
/** first launch: detect and adopt a preset. Automation (navigator.webdriver: the Playwright tools and the bots) keeps
 *  High, the look every capture baseline was taken at, unless ?bench asks for the detection */
export function autoDetect(r: THREE.WebGLRenderer) {
  if (!gfxState.firstRun || ((navigator as Navigator & { webdriver?: boolean }).webdriver && !QS.has("bench"))) return null;
  const d = detect(r); gfxState.detected = d; gfxState.firstRun = false; setPreset(d.tier);
  return d;
}
/** the Esc menu's "Detect again" */
export function redetect(r: THREE.WebGLRenderer) { const d = detect(r); gfxState.detected = d; setPreset(d.tier); return d; }
