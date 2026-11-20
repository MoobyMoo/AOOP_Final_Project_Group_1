// The gun effects' constants and state: the pool sizes, sprite shapes and behaviours, timings, the sprite shader,
// KingpinFx and GunFxState (code-health D, split from combat/kingpin.ts).
import * as THREE from "three";
import type { GunFx } from "../contracts";
import type { Surface } from "./surface";

// ================================================================================================ FX
// Two draw calls for everything: one instanced sprite batch (flash, tongue, tracer, stars, dust, splinters; additive
// and alpha-blended in the same batch through premultiplied output) and one instanced brass pool. Plus one PointLight
// that stays in the scene at intensity 0 so the light count never changes (no shader recompiles on a shot).
// G1.5 row 03 (POLISH_FINDINGS 4, Duckov's serialized particle counts and lifetimes, our own art):
// - muzzle: one 0.1 s flash card, three small secondary cards (the tongue and two side jets), three 0.1-0.2 s smoke
//   puffs
// - one casing per shot, alive 0.9-1.2 s in total (flight, one bounce, a moment on the ground, a dither-out)
// - impacts by surface: metal and stone throw 2-8 sparks (0.15-0.35 s), wood splinters, dirt clods, foliage leaf
//   flecks; an enemy hit is a cartoon star with 1-3 flecks (no blood, ever); a crit adds a coral burst
// - the same batch also draws dash speed lines and footstep/dash dust (dust(), speedLine()), so they cost no draw call
export const SPRITES = 320,
  SHELLS = 24;
export const GLOW = 0,
  STAR = 1,
  BURST = 2,
  PUFF = 3,
  CHIP = 4,
  STREAK = 5,
  FLAME = 6;
// sprite shapes
export const FREE = 1,
  TRACER = 2,
  SPARK = 3,
  LINE = 4;
// particle behaviours
export const FLASH_T = 0.1,
  TRACER_T = 0.06,
  LIGHT_T = 0.075,
  LIGHT_I = 30;
export const SHELL_FADE = 0.25,
  GROUND = 0.05,
  GRAV = 16;
export const SPRITE_VERT = /* glsl */ `
attribute vec3 iPos; attribute vec3 iAxis; attribute vec4 iShape; attribute vec4 iColor; attribute vec2 iMisc;
varying vec2 vUv; varying vec4 vCol; varying float vShape; varying float vAdd;
void main() {
  vUv = position.xy; vCol = iColor; vShape = iShape.w; vAdd = iMisc.x;
  vec4 mv = viewMatrix * vec4(iPos, 1.0);
  if (dot(iAxis, iAxis) > 1e-8) {               // stretched along a world axis, facing the camera around it
    vec3 ax = (viewMatrix * vec4(iAxis, 0.0)).xyz;
    vec3 sd = cross(ax, mv.xyz + ax * 0.5); sd /= max(length(sd), 1e-5);
    mv.xyz += ax * (position.y * 0.5 + 0.5) + sd * position.x * iShape.x;
  } else {                                      // camera-facing, rolled
    float c = cos(iShape.z), s = sin(iShape.z); vec2 q = position.xy * iShape.xy;
    mv.xy += vec2(q.x * c - q.y * s, q.x * s + q.y * c);
  }
  mv.xyz *= 1.0 - iMisc.y / max(length(mv.xyz), 1.0);   // pull toward the eye so sprites don't sink into what they hit
  gl_Position = projectionMatrix * mv;
}`;
export const SPRITE_FRAG = /* glsl */ `
varying vec2 vUv; varying vec4 vCol; varying float vShape; varying float vAdd;
float star5(vec2 p, float r, float rf) {
  const vec2 k1 = vec2(0.809016994375, -0.587785252292); const vec2 k2 = vec2(-k1.x, k1.y);
  p.x = abs(p.x); p -= 2.0 * max(dot(k1, p), 0.0) * k1; p -= 2.0 * max(dot(k2, p), 0.0) * k2; p.x = abs(p.x); p.y -= r;
  vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0.0, 1.0); float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}
void main() {
  vec2 p = vUv; float r = length(p), a = 0.0, core = 0.0; int sh = int(vShape + 0.5);
  if (sh == 0) { a = pow(clamp(1.0 - r, 0.0, 1.0), 2.0); core = a * a; }
  else if (sh == 1) { float d = star5(p, 0.96, 0.46), w = fwidth(d); a = 1.0 - smoothstep(-w, w, d); }
  else if (sh == 2) {
    float t = atan(p.y, p.x) / 6.2831853 * 8.0, m = abs(fract(t + 0.5) - 0.5) * 2.0, id = floor(t + 0.5);
    float len = 0.62 + 0.38 * fract(sin(id * 12.9898 + 4.1) * 43758.5453);
    float rb = mix(0.2, len, pow(1.0 - m, 2.6)), d = r - rb, w = fwidth(d);
    a = 1.0 - smoothstep(-w, w, d); core = 1.0 - smoothstep(0.05, 0.3, r);
  }
  else if (sh == 3) {                            // a cartoon cloud: three lobes, a crisp anti-aliased edge, a lit top
    float d = min(min(length(p - vec2(-0.32, -0.16)) - 0.5, length(p - vec2(0.33, -0.12)) - 0.46), length(p - vec2(0.02, 0.24)) - 0.56), w = fwidth(d);
    a = 1.0 - smoothstep(-w, w, d); core = 0.28 * smoothstep(-0.1, 0.7, p.y);
  }
  else if (sh == 4) { a = 1.0; }
  else if (sh == 5) {
    float v = p.y * 0.5 + 0.5, w = mix(0.3, 1.0, v), x = abs(p.x) / w;
    a = (1.0 - smoothstep(0.25, 1.0, x)) * smoothstep(0.0, 0.04, v) * (1.0 - smoothstep(0.96, 1.0, v)); core = 1.0 - smoothstep(0.0, 0.45, x);
  }
  else {
    float v = p.y * 0.5 + 0.5, w = 2.0 * pow(v, 0.35) * pow(1.0 - v, 0.8), d = abs(p.x) - w, e = fwidth(d);
    a = 1.0 - smoothstep(-e, e, d); core = (1.0 - smoothstep(0.0, 0.7, abs(p.x) / max(w, 1e-3))) * (1.0 - v);
  }
  a *= vCol.a; if (a < 0.004) discard;
  vec3 col = mix(vCol.rgb, vec3(max(vCol.r, max(vCol.g, vCol.b))) * 1.15, core * 0.85);
  gl_FragColor = vec4(col * a, a * (1.0 - vAdd));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
export type KingpinFx = GunFx & {
  /** live numbers for the review page */ stats(): {
    drawCalls: number;
    sprites: number;
    shells: number;
    triangles: number;
  };
  /** a bullet stopped: the effect for what it hit (an enemy, or a surface from combat/surface.ts); crit = a coral
   *  burst */
  impactOn(at: THREE.Vector3, dir: THREE.Vector3, what: Surface | "enemy", crit?: boolean): void;
  /** n puffs of ground dust at a point, pushed along (dx, dz); colour = the ground's */
  dust(at: THREE.Vector3, dx: number, dz: number, n: number, color: string, size?: number): void;
  /** ground height under a point, for the casings to land on (the raid sets this to the terrain; default flat 0) */
  groundY: (x: number, z: number) => number;
  /** a white speed line from a point along a world axis; it shrinks toward its head over life seconds */
  speedLine(at: THREE.Vector3, ax: number, ay: number, az: number, width: number, life: number, alpha?: number): void;
};
/** one GunFx's pools, buffers, colours and scratch (createGunFx fills it in this order) */
export interface GunFxState {
  // ---- sprite batch
  sg: THREE.InstancedBufferGeometry;
  iattr: (name: string, size: number) => THREE.InstancedBufferAttribute;
  aPos: THREE.InstancedBufferAttribute;
  aAxis: THREE.InstancedBufferAttribute;
  aShape: THREE.InstancedBufferAttribute;
  aColor: THREE.InstancedBufferAttribute;
  aMisc: THREE.InstancedBufferAttribute;
  sprites: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial, THREE.Object3DEventMap>;
  // ---- particle state (struct of arrays; a ring allocator overwrites the oldest when full)
  F: () => Float32Array<ArrayBuffer>;
  kind: Uint8Array<ArrayBuffer>;
  shape: Uint8Array<ArrayBuffer>;
  age: Float32Array<ArrayBuffer>;
  life: Float32Array<ArrayBuffer>;
  px: Float32Array<ArrayBuffer>;
  py: Float32Array<ArrayBuffer>;
  pz: Float32Array<ArrayBuffer>;
  vx: Float32Array<ArrayBuffer>;
  vy: Float32Array<ArrayBuffer>;
  vz: Float32Array<ArrayBuffer>;
  sx: Float32Array<ArrayBuffer>;
  sy: Float32Array<ArrayBuffer>;
  grow: Float32Array<ArrayBuffer>;
  rot: Float32Array<ArrayBuffer>;
  spin: Float32Array<ArrayBuffer>;
  cr: Float32Array<ArrayBuffer>;
  cg: Float32Array<ArrayBuffer>;
  cb: Float32Array<ArrayBuffer>;
  al: Float32Array<ArrayBuffer>;
  fadeAt: Float32Array<ArrayBuffer>;
  add: Float32Array<ArrayBuffer>;
  grav: Float32Array<ArrayBuffer>;
  drag: Float32Array<ArrayBuffer>;
  pull: Float32Array<ArrayBuffer>;
  next: number;
  seed: number;
  rnd: () => number;
  rr: (a: number, b: number) => number;
  col: (hex: string, boost?: number) => THREE.Color;
  C: {
    flash: THREE.Color;
    flashCore: THREE.Color;
    tracer: THREE.Color;
    light: THREE.Color;
    starHot: THREE.Color;
    starGold: THREE.Color;
    starOrange: THREE.Color;
    spark: THREE.Color;
    dustA: THREE.Color;
    dustB: THREE.Color;
    dustC: THREE.Color;
    chipA: THREE.Color;
    chipB: THREE.Color;
  };
  SMOKE: THREE.Color;
  // ---- brass pool
  shellGeo: THREE.BufferGeometry<THREE.NormalBufferAttributes, THREE.BufferGeometryEventMap>;
  shellFade: THREE.InstancedBufferAttribute;
  shellMat: THREE.MeshStandardMaterial | THREE.MeshToonMaterial;
  shells: THREE.InstancedMesh<
    THREE.BufferGeometry<THREE.NormalBufferAttributes, THREE.BufferGeometryEventMap>,
    THREE.MeshStandardMaterial | THREE.MeshToonMaterial,
    THREE.Object3DEventMap
  >;
  sT: Float32Array<ArrayBuffer>;
  sP: Float32Array<ArrayBuffer>;
  sV: Float32Array<ArrayBuffer>;
  sAx: Float32Array<ArrayBuffer>;
  sAng: Float32Array<ArrayBuffer>;
  sSpin: Float32Array<ArrayBuffer>;
  sYaw: Float32Array<ArrayBuffer>;
  sState: Uint8Array<ArrayBuffer>; // 0 flying, 1 bounced, 2 lying
  sLife: Float32Array<ArrayBuffer>; // total seconds from ejection, 0.9-1.2 (sT runs from the ejection)
  sNext: number;
  // ---- light
  light: THREE.PointLight;
  lightT: number;
  // ---- scratch
  m0: THREE.Vector3;
  dir: THREE.Vector3;
  e0: THREE.Vector3;
  right: THREE.Vector3;
  back: THREE.Vector3;
  n: THREE.Vector3;
  t1: THREE.Vector3;
  t2: THREE.Vector3;
  mtx: THREE.Matrix4;
  q: THREE.Quaternion;
  q2: THREE.Quaternion;
  ax: THREE.Vector3;
  pos: THREE.Vector3;
  scl: THREE.Vector3;
  UP: THREE.Vector3;
  liveSprites: number;
  liveShells: number;
  SURF: {
    dirt: { dust: THREE.Color[]; chip: THREE.Color[] };
    wood: { dust: THREE.Color[]; chip: THREE.Color[] };
    stone: { dust: THREE.Color[]; chip: THREE.Color[] };
    metal: { dust: THREE.Color[]; chip: THREE.Color[] };
    foliage: { dust: THREE.Color[]; chip: THREE.Color[] };
  };
  sparkHot: THREE.Color;
  sparkDim: THREE.Color;
  sparkWarm: THREE.Color;
  critBurst: THREE.Color;
  critCore: THREE.Color;
  // ---- generic emitters the dash, footsteps and others share (same batch, no extra draw call)
  dustC: THREE.Color;
  lineC: THREE.Color;
  fx: KingpinFx;
}
