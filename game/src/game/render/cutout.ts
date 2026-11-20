// See-through, rebuilt on what Escape from Duckov shows in play (research/look/seethrough/FINDINGS.md: footage
// NloRvSN2O0I studied frame by frame) on top of its recovered masked shader (research/duckov-re/POLISH_FINDINGS.md
// section 10). Three things, as in the footage:
//  - THE CLEARING (vegetation): every tall plant inside a round screen area about the hero, and a second one about
//    the aim point, is cut down to its stump. The area is a quarter of the screen height in radius with a soft
//    dithered rim (measured 0.23-0.27 H at 18:24, 18:06, 10:32). The recovered cone thresholds (0.95/0.96) would span
//    our whole frame at this 24 deg camera; the footage shows the smaller circle, so the circle is what we draw.
//    Plants behind the hero inside the area go too (the footage shows their stumps), up to CLEAR_BEHIND u back.
//    Inside it Duckov's height term rules: kept below the feet + 0.25, gone by feet + 2.25. Each plant carries
//    aObj = its base x, z, top y and reach (dress.ts); plants no taller than the hero's chest are never touched.
//  - STRUCTURES (walls, towers, crates, cliffs, landmarks) are never cut: Duckov leaves them whole and draws the
//    hidden hero as a stippled silhouette (render/silhouette.ts). Their aObj reach is stored negative.
//  - ATTACKER CAPSULES (ours, G1.5 council fix round, track C; no Duckov counterpart found in the footage): every kit
//    material dithers away where it covers a projected capsule round an enemy that is attacking, nearer the camera
//    than the actor there. Margin 16 px at 1080p, fading in and out over 0.12 s. The hero's own two capsules are no
//    longer cut out of the world (they read as a hero-shaped hole, 05_behind_wall); enemy bodies still dither over
//    them.
//  - HOW: an opaque ORDERED 4x4 dither with Duckov's matrix (16 coverage levels): surviving pixels stay fully opaque
//    and normally shaded. No translucency; the shadow pass and collision are untouched (a cut tree keeps its shadow).
import * as THREE from "three";

/** Duckov serialized values: StartFadeHeight = playerY + 0.25, HeightFadeRange = 2 */
const START_ABOVE_FEET = 0.25,
  HEIGHT_FADE = 2.0;
/** the clearing's rim as fractions of the screen height: fully cut inside the first, untouched outside the second
 *  (footage NloRvSN2O0I 18:24: stumps to 215 px from the duck, whole trees from 262 px, half-cut ones between, at
 *  1080p) */
const CLEAR_IN = 0.23;
const CLEAR_OUT = 0.27;
/** how far behind the target (u, on the ground plan) a plant is still cleared: the area's depth at our camera. 0 would
 *  spare everything behind the hero */
const CLEAR_BEHIND = 6;
export const CUT = {
  uHeroPx: { value: new THREE.Vector2(-9999, -9999) },
  uHeroDepth: { value: 0.5 },
  uAimPx: { value: new THREE.Vector2(-9999, -9999) },
  uAimDepth: { value: 0.5 },
  uFeetY: { value: 0 },
  uCutOn: { value: 1 },
  uClearPx: { value: new THREE.Vector2(1, 2) }, // rim radii, drawing-buffer px
  uHeroW: { value: new THREE.Vector3(0, -999, 0) },
  uAimW: { value: new THREE.Vector3(0, -999, 0) }, // targets in world space
  // screen capsules (drawing-buffer px): P = (ax, ay, bx, by); R = (radius, margin, view depth at a, view depth at b);
  // X = (strength 0..1, lowest world y that may be cut, -, -). Strength 0 = slot unused
  uCapP: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
  uCapR: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
  uCapX: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
  uCamFwd: { value: new THREE.Vector3(0, -1, 0) },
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
// coverage left by the attackers' capsules at this fragment: 1 = untouched, 0.12 = all but a trace of dither. Slots 0
// and 1 are the hero's: the world leaves them alone (his silhouette shows instead), enemy bodies read them (cut_hcaps)
float cut_caps(vec2 frag, vec3 w) {
  float cov = 1.0, dF = dot(w - cameraPosition, uCamFwd);
  for (int i = 2; i < 6; i++) {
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
// is this piece cleared about target T: a plant (reach >= 0; structures store it negative), taller than T (the
// chest), and not further behind T than the clearing reaches
bool cut_sel(vec3 T) {
  if (T.y < -500.0 || vObj.w < 0.0) return false;
  if (vObj.w < 0.01) return true;                                // no piece data (review pages): a plant
  if (vObj.z < T.y + 0.1) return false;                          // lower than about 1.2 u: never cut
  vec2 c = cameraPosition.xz;
  vec2 ct = T.xz - c;
  float len = max(length(ct), 1e-3);
  return dot(vObj.xy - c, ct / len) <= len + vObj.w + ${CLEAR_BEHIND.toFixed(1)};
}
// what is left of a plant at this fragment (1 = whole): Duckov's max(rim keep, height keep), nearest target wins
float cut_clear(vec2 frag, float y) {
  float d = 1e9;
  if (cut_sel(uHeroW)) d = distance(frag, uHeroPx);
  if (cut_sel(uAimW)) d = min(d, distance(frag, uAimPx));
  if (d >= uClearPx.y) return 1.0;
  float rim = smoothstep(uClearPx.x, uClearPx.y, d);
  float low = 1.0 - clamp((y - (uFeetY + ${START_ABOVE_FEET.toFixed(2)})) / ${HEIGHT_FADE.toFixed(2)}, 0.0, 1.0);
  return min(1.0, max(rim, low) * 1.00001);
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
  const prev = m.onBeforeCompile.bind(m),
    key = m.customProgramCacheKey?.bind(m);
  const f: Hooked = (sh, r) => {
    prev(sh, r);
    Object.assign(sh.uniforms, CUT);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>" + VW_DECL)
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n  vCutW = (modelMatrix * vec4(transformed, 1.0)).xyz;",
      );
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\n${CAPGLSL}`)
      .replace("void main() {", `void main() {${CAPS_MAIN}`);
  };
  f.caps = true;
  m.onBeforeCompile = f;
  m.customProgramCacheKey = () => (key ? key() : "") + "cap2";
  return m;
}
// An enemy standing between the camera and the hero (the foreman in a close fight, c05) hid him the same way a crate
// did. Enemy bodies take the hero's two capsules only (never an attacker's: it would cut itself), at a lighter dither
// than props (a quarter of the pixels stay), so the threat keeps its body and the hero shows through. Skinned meshes
// only: the world position is taken after skinning, and held guns (which may share a material with the hero's) are left
// alone.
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
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (m.userData[ACTOR_MARK]) continue;
      m.userData[ACTOR_MARK] = true;
      const prev = m.onBeforeCompile.bind(m),
        key = m.customProgramCacheKey?.bind(m);
      m.onBeforeCompile = (sh, r) => {
        prev(sh, r);
        Object.assign(sh.uniforms, CUT);
        sh.vertexShader = sh.vertexShader
          .replace("#include <common>", "#include <common>\nvarying vec3 vCutW;")
          .replace(
            "#include <skinning_vertex>",
            "#include <skinning_vertex>\n  vCutW = (modelMatrix * vec4(transformed, 1.0)).xyz;",
          );
        sh.fragmentShader = sh.fragmentShader
          .replace("#include <common>", `#include <common>\n${HCAPGLSL}`)
          .replace(
            "void main() {",
            "void main() {\n  if (uCutOn > 0.5) { float hc = cut_hcaps(gl_FragCoord.xy, vCutW); if (hc < 1.0 && hc < cut_hordered(gl_FragCoord.xy)) discard; }",
          );
      };
      m.customProgramCacheKey = () => (key ? key() : "") + "hcap1";
      m.needsUpdate = true;
    }
  });
}
/** wrap an already-patched material's onBeforeCompile with the cutout (and the actor capsules, unless it has them) */
export function withCutout<T extends THREE.Material>(m: T): T {
  const prev = m.onBeforeCompile.bind(m),
    key = m.customProgramCacheKey?.bind(m);
  const f: Hooked = (sh, r) => {
    prev(sh, r);
    Object.assign(sh.uniforms, CUT);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 aObj;\nvarying vec4 vObj;" + VW_DECL)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>\n  vObj = aObj / vec4(${OBJ_SCALE.map((v) => v.toFixed(1)).join(", ")});\n  vCutW = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nuniform vec2 uHeroPx; uniform vec2 uAimPx; uniform vec2 uClearPx; uniform float uFeetY; uniform vec3 uHeroW; uniform vec3 uAimW;\nvarying vec4 vObj;\n${IGN}\n${CAPGLSL}\n${CUTGLSL}`,
      )
      .replace(
        "void main() {",
        `void main() {
  if (uCutOn > 0.5 && cut_clear(gl_FragCoord.xy, vCutW.y) < cut_ordered(gl_FragCoord.xy)) discard;${CAPS_MAIN}`,
      );
  };
  f.caps = true;
  m.onBeforeCompile = f;
  m.customProgramCacheKey = () => (key ? key() : "") + "cut8";
  return m;
}
const v = new THREE.Vector3(),
  size = new THREE.Vector2();
/** call once per frame with the hero's chest position, the aim point and the hero's feet height */
export function updateCutout(
  cam: THREE.Camera,
  hero: THREE.Vector3,
  renderer: THREE.WebGLRenderer,
  aim?: THREE.Vector3,
  feetY = hero.y - 1.1,
) {
  renderer.getDrawingBufferSize(size);
  CUT.uClearPx.value.set(CLEAR_IN * size.y, CLEAR_OUT * size.y);
  CUT.uHeroW.value.copy(hero);
  if (aim) CUT.uAimW.value.copy(aim).setY(aim.y + 1.0);
  else CUT.uAimW.value.set(0, -999, 0);
  v.copy(hero).project(cam);
  CUT.uHeroPx.value.set((v.x * 0.5 + 0.5) * size.x, (v.y * 0.5 + 0.5) * size.y);
  CUT.uHeroDepth.value = v.z * 0.5 + 0.5;
  if (aim) {
    v.copy(aim)
      .setY(aim.y + 1.0)
      .project(cam);
    CUT.uAimPx.value.set((v.x * 0.5 + 0.5) * size.x, (v.y * 0.5 + 0.5) * size.y);
    CUT.uAimDepth.value = v.z * 0.5 + 0.5;
  } else CUT.uAimPx.value.set(-9999, -9999);
  CUT.uFeetY.value = feetY;
}
/** one actor capsule in world space: a segment a-b, a radius (u), a strength 0..1 and the lowest world y it may cut */
export type Capsule = { a: THREE.Vector3; b: THREE.Vector3; r: number; s: number; floor: number };
/** screen margin round each capsule at 1080p (the judges' 12-20 px) */
const CAP_MARGIN_PX = 16;
const ca = new THREE.Vector3(),
  cb = new THREE.Vector3(),
  m0 = new THREE.Vector3(),
  m1 = new THREE.Vector3(),
  fwd = new THREE.Vector3(),
  right = new THREE.Vector3(),
  cv = new THREE.Vector3();
// A/B: the see-through without actor capsules
const NOCAP = typeof location !== "undefined" && /[?&]nocap\b/.test(location.search);
/** call once per frame (after the camera moved) with up to CAPS capsules; the rest of the slots are cleared */
export function updateCapsules(cam: THREE.PerspectiveCamera, renderer: THREE.WebGLRenderer, caps: Capsule[]) {
  if (NOCAP) {
    clearCapsules();
    return;
  }
  renderer.getDrawingBufferSize(size);
  cam.updateMatrixWorld();
  cam.getWorldDirection(fwd);
  CUT.uCamFwd.value.copy(fwd);
  right.setFromMatrixColumn(cam.matrixWorld, 0);
  const px = (p: THREE.Vector3, out: THREE.Vector3) => {
    cv.copy(p).project(cam);
    return out.set((cv.x * 0.5 + 0.5) * size.x, (cv.y * 0.5 + 0.5) * size.y, 0);
  };
  const margin = (CAP_MARGIN_PX * size.y) / 1080;
  for (let i = 0; i < CAPS; i++) {
    const c = caps[i],
      X = CUT.uCapX.value[i];
    if (!c || c.s <= 0) {
      X.set(0, 0, 0, 0);
      continue;
    }
    px(c.a, ca);
    px(c.b, cb);
    // the radius in px: the capsule's middle and a point c.r to the camera's right of it
    px(m1.copy(c.a).add(c.b).multiplyScalar(0.5), m0);
    px(m1.copy(c.a).add(c.b).multiplyScalar(0.5).addScaledVector(right, c.r), m1);
    CUT.uCapP.value[i].set(ca.x, ca.y, cb.x, cb.y);
    CUT.uCapR.value[i].set(
      Math.hypot(m1.x - m0.x, m1.y - m0.y),
      margin,
      fwd.dot(cv.copy(c.a).sub(cam.position)),
      fwd.dot(cv.copy(c.b).sub(cam.position)),
    );
    X.set(c.s, c.floor, 0, 0);
  }
}
/** no capsules (the vault, map bakes): every slot off */
export function clearCapsules() {
  for (const X of CUT.uCapX.value) X.set(0, 0, 0, 0);
}
