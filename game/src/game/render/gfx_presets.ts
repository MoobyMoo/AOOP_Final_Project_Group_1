// Graphics preset data (G1.5 brief row 56; research/perf/PERF_PLAN.md section 7). Logic lives in render/graphics.ts
// (the store), render/gfxdetect.ts (first-launch detection) and the systems that read the settings.

export type Preset = "low" | "medium" | "high";
export type PresetChoice = Preset | "custom";

export type GfxSettings = {
  /** fraction of the display resolution (after the pixel-ratio cap) the 3D view renders at; the HUD stays sharp */
  renderScale: number;
  /** drop the render scale (down to resFloor) while the GPU misses the frame-time target */
  dynRes: boolean;
  resFloor: number;
  /** highest device pixel ratio used on HiDPI screens */
  dprCap: number;
  /** sun shadow map size */
  shadowMap: 1024 | 2048 | 4096;
  /** the 2 x 2 PCF grid (render/stage.ts) instead of one hardware PCF tap */
  shadowSoft: boolean;
  /** low props (crates, lids, pickups, rocks) cast sun shadows too */
  smallCasters: boolean;
  /** fit the shadow box to what the camera sees instead of the fixed 48 u box */
  shadowFit: boolean;
  /** redraw the shadow map every other frame (static shadows stay exact, moving ones trail a frame) */
  shadowHalfRate: boolean;
  /** bloom: its mip chain is the costly part of the post pass */
  bloom: boolean;
  /** SMAA edge smoothing */
  smaa: boolean;
  /** share of the grass tufts drawn (0.25-1) */
  grass: number;
  /** most short-lived particles (sparks, dust puffs) alive at once; each is a draw call */
  vfx: number;
  /** drifting cloud shadows on the ground */
  clouds: boolean;
  /** the UI's glass panels fall back to solid fills (read through html.reduced-transparency) */
  reducedTransparency: boolean;
};

/** High is the look the G1.5 council judged; Medium and Low drop the costs the profile found, cheapest loss first */
export const PRESETS: Record<Preset, GfxSettings> = {
  low: {
    renderScale: 1,
    dynRes: true,
    resFloor: 0.6,
    dprCap: 1,
    shadowMap: 2048,
    shadowSoft: false,
    smallCasters: false,
    shadowFit: true,
    shadowHalfRate: true,
    bloom: false,
    smaa: true,
    grass: 0.5,
    vfx: 24,
    clouds: false,
    reducedTransparency: true,
  },
  medium: {
    renderScale: 1,
    dynRes: true,
    resFloor: 0.75,
    dprCap: 1.25,
    shadowMap: 2048,
    shadowSoft: true,
    smallCasters: true,
    shadowFit: true,
    shadowHalfRate: false,
    bloom: true,
    smaa: true,
    grass: 0.8,
    vfx: 64,
    clouds: true,
    reducedTransparency: false,
  },
  high: {
    renderScale: 1,
    dynRes: true,
    resFloor: 0.5,
    dprCap: 2,
    shadowMap: 4096,
    shadowSoft: true,
    smallCasters: true,
    shadowFit: false,
    shadowHalfRate: false,
    bloom: true,
    smaa: true,
    grass: 1,
    vfx: 999,
    clouds: true,
    reducedTransparency: false,
  },
};

export const PRESET_NAMES: Record<PresetChoice, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  custom: "Custom",
};

/** GPU names (WEBGL_debug_renderer_info) that pick Low: Intel UHD/HD/Iris, AMD integrated (Radeon Graphics, Vega,
 *  680M/780M), the Steam Deck (VanGogh, "AMD Custom GPU 0405/0932"), mobile GPUs and software renderers. Families from
 *  the Steam Hardware Survey, October 2026 (PERF_PLAN.md S2) */
export const LOW_GPU = new RegExp(
  [
    "swiftshader",
    "llvmpipe",
    "softpipe",
    "microsoft basic",
    "intel.*(hd graphics|uhd|iris)",
    "intel\\(r\\) graphics",
    "radeon\\(tm\\) graphics",
    "radeon graphics",
    "vega \\d",
    "radeon \\d{3}m",
    "vangogh",
    "custom gpu 0(405|932)",
    "steam deck",
    "adreno",
    "mali",
    "powervr",
    "apple (m1|gpu)",
  ].join("|"),
  "i",
);
/** GPU names that pick Medium: the GTX 9/10/16 series, MX, RX 400-500, RX 6400/6500, RTX 2050/3050, Arc A3 */
export const MID_GPU = new RegExp(
  [
    "gtx (9\\d\\d|10\\d0|16\\d0)",
    "geforce mx",
    "rx (4\\d0|5\\d0|5500|6400|6500)",
    "rtx (2050|3050)",
    "quadro",
    "arc a3",
  ].join("|"),
  "i",
);
/** fill-test cut-offs in ms (render/gfxdetect.ts benchGpu): measured 2.4-3.2 ms on the RX 9070 XT and 270-400 ms on
 *  SwiftShader; a GTX 1650 should land near 8-16x the 9070 XT and a Deck or GTX 1050 near 15-30x (PERF_PLAN.md S3, S4).
 *  Estimates: the GPU's name decides for every family the patterns above know */
export const BENCH_MS = { medium: 12, low: 80 };
