// See-through for tall chunks (foliage, wall stubs, cliffs) on Duckov's mechanism, rebuilt from the recovered masked
// shader (research/duckov-re/POLISH_FINDINGS.md section 10, SodaLit_Mask2 compiled instructions) + per-object selection:
//  - WHICH pieces: Duckov swaps the material only on objects whose trigger the camera->player / camera->aim checkers
//    enter. Ours does the same per piece (G1.5 glitch hunt): every tall chunk piece carries aObj = its base x, z, top y
//    and reach (dress.ts), and a piece is affected only if it stands taller than the target, sits between the camera
//    and the target on the ground plan and reaches up into the sight line there. Low plants beside the hero stay whole.
//  - HOW: an opaque ORDERED 4x4 dither with Duckov's matrix (16 coverage levels): surviving pixels stay fully opaque and
//    normally shaded, so it reads as partial opacity at distance. No translucency, no silhouette pass, shadows untouched.
//  - WHERE on the piece: a height term. Kept below the player's feet + 0.25, coverage falls to 0 over 2 u (gone by
//    feet + 2.25). The angular cone (0.95/0.96, ~16-18 deg half-angle) spans our whole frame at this camera.
//  - SCREEN CAPSULES (G1.5 council fix round, track C): the tall-piece cut keeps everything below the hero's feet + 0.25
//    and only reaches pieces taller than his chest, so a crate or a palm's lower trunk in front of him still hid him
//    (v15b), and the canopy over an attacking croc hid its head (g09b). On top of it, every kit material (props, crates,
//    trunks, shrubs, walls) dithers away where it covers a projected capsule round the hero (body, head and the gun) or
//    round an enemy that is attacking: inside the capsule, and nearer the camera than the actor at that point of the
//    capsule (so nothing behind him is cut, and the deck under his feet is never holed). Margin 16 px at 1080p, the
//    edge ramps over the margin, and an attacker's capsule fades in and out over 0.12 s. Actors are never cut; the
//    shadow pass and collision are untouched.
import * as THREE from "three";

/** Duckov serialized values: StartFadeHeight = playerY + 0.25, HeightFadeRange = 2 */
export const START_ABOVE_FEET = 0.25, HEIGHT_FADE = 2.0;
export const CUT = {
  uHeroPx: { value: new THREE.Vector2(-9999, -9999) }, uHeroDepth: { value: 0.5 },
  uAimPx: { value: new THREE.Vector2(-9999, -9999) }, uAimDepth: { value: 0.5 },
  uFeetY: { value: 0 }, uCutOn: { value: 1 },
  uHeroW: { value: new THREE.Vector3(0, -999, 0) }, uAimW: { value: new THREE.Vector3(0, -999, 0) }, // targets in world space
  // screen capsules (drawing-buffer px): P = (ax, ay, bx, by); R = (radius, margin, view depth at a, view depth at b);
  // X = (strength 0..1, lowest world y that may be cut, -, -). Strength 0 = slot unused
  uCapP: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) }, uCapR: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
  uCapX: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) }, uCamFwd: { value: new THREE.Vector3(0, -1, 0) },
};
export const CAPS = 6;
/** aObj is stored as Int16: x and z at 1/50 u, top and reach at 1/500 u (dress.ts writes it with these scales) */
export const OBJ_SCALE = [50, 50, 500, 500] as const;
/** interleaved gradient noise in [0, 1): used by the building fade */
export const IGN = /* glsl */ `
#ifndef CUT_IGN
#define CUT_IGN
float cut_ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
#endif`;
/** shared by both cuts (guarded: a tall piece's material carries both patches) */
const CAPGLSL = /* glsl */ `
#ifndef CUT_CAPS
#define CUT_CAPS
uniform float uCutOn; uniform vec4 uCapP[6]; uniform vec4 uCapR[6]; uniform vec4 uCapX[6]; uniform vec3 uCamFwd;
#ifndef CUT_VW
#define CUT_VW
varying vec3 vCutW;
#endif
float cut_ordered(vec2 frag) {                                   // Duckov's row-major matrix 1..16, as thresholds /16
  int x = int(mod(floor(frag.x), 4.0)), y = int(mod(floor(frag.y), 4.0)), i = y * 4 + x;
  float m[16] = float[16](1.,9.,3.,11., 13.,5.,15.,7., 4.,12.,2.,10., 16.,8.,14.,6.);
  return m[i] / 16.0;
}
// coverage left by the actor capsules at this fragment: 1 = untouched, 0.12 = all but a trace of dither
float cut_caps(vec2 frag, vec3 w) {
  float cov = 1.0, dF = dot(w - cameraPosition, uCamFwd);
  for (int i = 0; i < 6; i++) {
    float s = uCapX[i].x; if (s <= 0.0 || w.y < uCapX[i].y) continue;
    vec2 a = uCapP[i].xy, ab = uCapP[i].zw - a;
    float t = clamp(dot(frag - a, ab) / max(dot(ab, ab), 1e-3), 0.0, 1.0), d = length(frag - a - ab * t);
    float r = uCapR[i].x, m = uCapR[i].y;
    if (d > r + m || dF > mix(uCapR[i].z, uCapR[i].w, t) - 0.35) continue;   // outside, or not in front of the actor there
    cov = min(cov, 1.0 - (1.0 - smoothstep(r, r + m, d)) * s * 0.88);
  }
  return cov;
}
#endif`;
const CUTGLSL = /* glsl */ `
// is this piece an occluder of target T: taller than T (the chest), between the camera and T on the ground plan
// (its reach may overhang T from just behind), within its reach + 0.9 u of the sight line, and up into the sight line
bool cut_occl(vec3 T) {
  if (T.y < -500.0) return false;
  if (vObj.w < 0.01) return true;                                // no piece data (review pages): treat as an occluder
  if (vObj.z < T.y + 0.1) return false;                          // lower than about 1.2 u: never cut
  vec2 c = cameraPosition.xz, ct = T.xz - c; float len = max(length(ct), 1e-3); vec2 dir = ct / len;
  float along = dot(vObj.xy - c, dir);
  if (along > len + vObj.w) return false;                        // behind the target
  float a = clamp(along, 0.0, len), lat = length(c + dir * a - vObj.xy);
  if (lat > vObj.w + 0.9) return false;                          // off to the side of the sight line
  float los = mix(cameraPosition.y, T.y, clamp(along + vObj.w, 0.0, len) / len); // sight-line height over the piece's edge nearest T
  return vObj.z > los - 0.6;
}`;
// guarded: whatever order the patches stack in (another wrapper, such as the foliage wind, can sit between them), each
// declaration and the capsule test land once
const VW_DECL = "\n#ifndef CUT_VW\n#define CUT_VW\nvarying vec3 vCutW;\n#endif";
const CAPS_MAIN = `
#ifndef CUT_CAPS_MAIN
#define CUT_CAPS_MAIN
  if (uCutOn > 0.5) { float capC = cut_caps(gl_FragCoord.xy, vCutW); if (capC < 1.0 && capC < cut_ordered(gl_FragCoord.xy)) discard; }
#endif`;
type Hooked = THREE.Material["onBeforeCompile"] & { caps?: boolean };
/** the actor-capsule see-through alone (every kit material: render/kitutil.ts) */
export function withSeeThrough<T extends THREE.Material>(m: T): T {
  if ((m.onBeforeCompile as Hooked).caps) return m;
  const prev = m.onBeforeCompile.bind(m), key = m.customProgramCacheKey?.bind(m);
  const f: Hooked = (sh, r) => {
    prev(sh, r); Object.assign(sh.uniforms, CUT);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>" + VW_DECL)
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n  vCutW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\n${CAPGLSL}`).replace("void main() {", `void main() {${CAPS_MAIN}`);
  };
  f.caps = true; m.onBeforeCompile = f;
  m.customProgramCacheKey = () => (key ? key() : "") + "cap1";
  return m;
}
// An enemy standing between the camera and the hero (the foreman in a close fight, c05) hid him the same way a crate did.
// Enemy bodies take the hero's two capsules only (never an attacker's: it would cut itself), at a lighter dither than
// props (a quarter of the pixels stay), so the threat keeps its body and the hero shows through. Skinned meshes only: the
// world position is taken after skinning, and held guns (which may share a material with the hero's) are left alone.
const HCAPGLSL = /* glsl */ `
#ifndef CUT_HCAPS
#define CUT_HCAPS
uniform float uCutOn; uniform vec4 uCapP[6]; uniform vec4 uCapR[6]; uniform vec4 uCapX[6]; uniform vec3 uCamFwd;
varying vec3 vCutW;
float cut_hordered(vec2 frag) {
  int x = int(mod(floor(frag.x), 4.0)), y = int(mod(floor(frag.y), 4.0)), i = y * 4 + x;
  float m[16] = float[16](1.,9.,3.,11., 13.,5.,15.,7., 4.,12.,2.,10., 16.,8.,14.,6.);
  return m[i] / 16.0;
}
float cut_hcaps(vec2 frag, vec3 w) {
  float cov = 1.0, dF = dot(w - cameraPosition, uCamFwd);
  for (int i = 0; i < 2; i++) {
    float s = uCapX[i].x; if (s <= 0.0) continue;
    vec2 a = uCapP[i].xy, ab = uCapP[i].zw - a;
    float t = clamp(dot(frag - a, ab) / max(dot(ab, ab), 1e-3), 0.0, 1.0), d = length(frag - a - ab * t);
    float r = uCapR[i].x, m = uCapR[i].y;
    if (d > r + m || dF > mix(uCapR[i].z, uCapR[i].w, t) - 0.35) continue;
    cov = min(cov, 1.0 - (1.0 - smoothstep(r, r + m, d)) * s * 0.75);
  }
  return cov;
}
#endif`;
const ACTOR_MARK = "hcap";
/** an enemy's skinned body and gear: dithered where it covers the hero (see above). Safe to call again */
export function seeThroughActor(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh; if (!mesh.isSkinnedMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (m.userData[ACTOR_MARK]) continue; m.userData[ACTOR_MARK] = true;
      const prev = m.onBeforeCompile.bind(m), key = m.customProgramCacheKey?.bind(m);
      m.onBeforeCompile = (sh, r) => {
        prev(sh, r); Object.assign(sh.uniforms, CUT);
        sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vCutW;")
          .replace("#include <skinning_vertex>", "#include <skinning_vertex>\n  vCutW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
        sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\n${HCAPGLSL}`)
          .replace("void main() {", "void main() {\n  if (uCutOn > 0.5) { float hc = cut_hcaps(gl_FragCoord.xy, vCutW); if (hc < 1.0 && hc < cut_hordered(gl_FragCoord.xy)) discard; }");
      };
      m.customProgramCacheKey = () => (key ? key() : "") + "hcap1"; m.needsUpdate = true;
    }
  });
}
/** wrap an already-patched material's onBeforeCompile with the cutout (and the actor capsules, unless it has them) */
export function withCutout<T extends THREE.Material>(m: T): T {
  const prev = m.onBeforeCompile.bind(m), key = m.customProgramCacheKey?.bind(m);
  const f: Hooked = (sh, r) => {
    prev(sh, r); Object.assign(sh.uniforms, CUT);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 aObj;\nvarying vec4 vObj;" + VW_DECL)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n  vObj = aObj / vec4(${OBJ_SCALE.map((v) => v.toFixed(1)).join(", ")});\n  vCutW = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform vec2 uHeroPx; uniform float uHeroDepth; uniform vec2 uAimPx; uniform float uAimDepth; uniform float uFeetY; uniform vec3 uHeroW; uniform vec3 uAimW;\nvarying vec4 vObj;\n${IGN}\n${CAPGLSL}\n${CUTGLSL}`)
      .replace("void main() {", `void main() {
  if (uCutOn > 0.5 && (cut_occl(uHeroW) || cut_occl(uAimW))) {
    float coverage = min(1.0, (1.0 - clamp((vCutW.y - (uFeetY + ${START_ABOVE_FEET.toFixed(2)})) / ${HEIGHT_FADE.toFixed(2)}, 0.0, 1.0)) * 1.00001);
    if (coverage < cut_ordered(gl_FragCoord.xy)) discard;
  }${CAPS_MAIN}`);
  };
  f.caps = true; m.onBeforeCompile = f;
  m.customProgramCacheKey = () => (key ? key() : "") + "cut7";
  return m;
}
const v = new THREE.Vector3(), size = new THREE.Vector2();
/** call once per frame with the hero's chest position, the aim point and the hero's feet height */
export function updateCutout(cam: THREE.Camera, hero: THREE.Vector3, renderer: THREE.WebGLRenderer, aim?: THREE.Vector3, feetY = hero.y - 1.1) {
  renderer.getDrawingBufferSize(size);
  CUT.uHeroW.value.copy(hero);
  if (aim) CUT.uAimW.value.copy(aim).setY(aim.y + 1.0); else CUT.uAimW.value.set(0, -999, 0);
  v.copy(hero).project(cam);
  CUT.uHeroPx.value.set((v.x * 0.5 + 0.5) * size.x, (v.y * 0.5 + 0.5) * size.y); CUT.uHeroDepth.value = v.z * 0.5 + 0.5;
  if (aim) { v.copy(aim).setY(aim.y + 1.0).project(cam); CUT.uAimPx.value.set((v.x * 0.5 + 0.5) * size.x, (v.y * 0.5 + 0.5) * size.y); CUT.uAimDepth.value = v.z * 0.5 + 0.5; }
  else CUT.uAimPx.value.set(-9999, -9999);
  CUT.uFeetY.value = feetY;
}
/** one actor capsule in world space: a segment a-b, a radius (u), a strength 0..1 and the lowest world y it may cut */
export type Capsule = { a: THREE.Vector3; b: THREE.Vector3; r: number; s: number; floor: number };
/** screen margin round each capsule at 1080p (the judges' 12-20 px) */
export const CAP_MARGIN_PX = 16;
const ca = new THREE.Vector3(), cb = new THREE.Vector3(), m0 = new THREE.Vector3(), m1 = new THREE.Vector3(), fwd = new THREE.Vector3(), right = new THREE.Vector3(), cv = new THREE.Vector3();
const NOCAP = typeof location !== "undefined" && /[?&]nocap\b/.test(location.search); // A/B: the see-through without actor capsules
/** call once per frame (after the camera moved) with up to CAPS capsules; the rest of the slots are cleared */
export function updateCapsules(cam: THREE.PerspectiveCamera, renderer: THREE.WebGLRenderer, caps: Capsule[]) {
  if (NOCAP) { clearCapsules(); return; }
  renderer.getDrawingBufferSize(size); cam.updateMatrixWorld();
  cam.getWorldDirection(fwd); CUT.uCamFwd.value.copy(fwd); right.setFromMatrixColumn(cam.matrixWorld, 0);
  const px = (p: THREE.Vector3, out: THREE.Vector3) => { cv.copy(p).project(cam); return out.set((cv.x * 0.5 + 0.5) * size.x, (cv.y * 0.5 + 0.5) * size.y, 0); };
  const margin = CAP_MARGIN_PX * size.y / 1080;
  for (let i = 0; i < CAPS; i++) {
    const c = caps[i], X = CUT.uCapX.value[i];
    if (!c || c.s <= 0) { X.set(0, 0, 0, 0); continue; }
    px(c.a, ca); px(c.b, cb);
    // the radius in px: the capsule's middle and a point c.r to the camera's right of it
    px(m1.copy(c.a).add(c.b).multiplyScalar(0.5), m0); px(m1.copy(c.a).add(c.b).multiplyScalar(0.5).addScaledVector(right, c.r), m1);
    CUT.uCapP.value[i].set(ca.x, ca.y, cb.x, cb.y);
    CUT.uCapR.value[i].set(Math.hypot(m1.x - m0.x, m1.y - m0.y), margin, fwd.dot(cv.copy(c.a).sub(cam.position)), fwd.dot(cv.copy(c.b).sub(cam.position)));
    X.set(c.s, c.floor, 0, 0);
  }
}
/** no capsules (the vault, map bakes): every slot off */
export function clearCapsules() { for (const X of CUT.uCapX.value) X.set(0, 0, 0, 0); }
