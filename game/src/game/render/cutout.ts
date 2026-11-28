// See-through, rebuilt on what Escape from Duckov shows in play (research/look/seethrough/FINDINGS.md and
// v2/FINDINGS.md: footage NloRvSN2O0I studied frame by frame) on top of its recovered masked shader
// (research/duckov-re/POLISH_FINDINGS.md section 10). Three things, as in the footage:
//  - THE CLEARING (tall plants): every tall plant inside a round screen area about the hero, and a second one about
//    the aim point, is cut down to its stump. The area is a quarter of the screen height in radius (measured
//    0.23-0.27 H at 18:24, 18:06, 10:32). Inside it Duckov's height term rules: kept below the feet + 0.25, gone by
//    feet + 2.25.
//    Ours differs from Duckov's in three ways, each because our plants are not its firs (v2, Moo 2026-11-28: "the see
//    thru thing on cursor and stuff still looks not as good as duckov"):
//      1. It FADES, it is not stippled. Duckov dithers, and its dark firs over dark grass hide the dots. Ours
//         stippled a dark trunk over bright sand, and on a Retina screen the 1.5x buffer stretched to 2x turned the
//         4 px pattern into moire bands (v2/FINDINGS.md has the crops). A plant now draws in two layers
//         that share one program: the SOLID layer is whatever the clearing leaves whole (opaque, writes depth, exactly
//         as any prop), and the GHOST layer is what it fades (blended, no depth write, drawn with the transparent
//         things, and only for the chunks that have a fading plant this frame: world/plant-ghosts.ts). A fading crown
//         therefore never hides the water, a ground marker or the hero behind it.
//      2. The rim is a wide feather (CLEAR_IN to CLEAR_OUT), because one of our crowns is as wide as Duckov's whole
//         rim band and a narrow rim bit an arc out of it.
//      3. A plant goes as a whole. A tree whose trunk stands in the clearing loses its crown too, wherever the crown
//         is on screen: ours are 8 u tall, so the crown sat far up-screen of the trunk and floated there once the
//         trunk was cut. Each plant carries aObj = its base x, z, its top y and its base y (dress-pieces.ts).
//    Nothing switches per plant: how tall it is and how far behind the target it stands are soft weights, so a plant
//    never pops in or out as the hero or the cursor moves.
//  - STRUCTURES (walls, towers, crates, cliffs, landmarks) are never cut: Duckov leaves them whole and draws the
//    hidden hero as a stippled silhouette (render/silhouette.ts). They carry no aObj and take the plain kit material.
//  - ATTACKER CAPSULES (ours, G1.5 council fix round, track C; no Duckov counterpart found in the footage): every kit
//    material dithers away where it covers a projected capsule round an enemy that is attacking, nearer the camera
//    than the actor there. Margin 16 px at 1080p, fading in and out over 0.12 s. Plants fade there instead of
//    dithering. The hero's own two capsules are not cut out of the world (they read as a hero-shaped hole,
//    05_behind_wall); enemy bodies still dither over them.
//  - The shadow pass and collision are untouched (a cut tree keeps its shadow, as in Duckov).
import * as THREE from "three";

/** Duckov serialized values: StartFadeHeight = playerY + 0.25, HeightFadeRange = 2. Its dither thins out linearly over
 *  that range and the sparse top half is lost against the ground; a blend at the same 40% still shows, so ours falls
 *  off as the square and the stump reads the same height (about 1 u) */
const START_ABOVE_FEET = 0.25,
  HEIGHT_FADE = 2.0;
/** the clearing's rim as fractions of the screen height: fully cut inside the first, untouched outside the second.
 *  The half-way point is Duckov's (footage NloRvSN2O0I 18:24: stumps to 215 px from the duck, whole trees from 262 px,
 *  half-cut ones between, at 1080p, so 0.25 H); the feather is three times as wide as its 0.04 H (see 2 above) */
const CLEAR_IN = 0.19;
const CLEAR_OUT = 0.31;
/** how far behind the target (u, on the ground plan) a plant is still cleared, and the distance the weight takes to
 *  fall to nothing past it: the clearing's depth on the ground at the game camera (0.31 H of a 17 u tall view, seen at
 *  45 degrees). It only matters on slopes, where a plant far behind can still project inside the circle */
const CLEAR_BEHIND = 7;
const CLEAR_BEHIND_FADE = 3;
/** a plant is cleared only if it is taller than the target's chest: no weight when its top is within the first of
 *  these (u) above the chest, full weight from the second */
const TALLER = [0.1, 0.9];
/** the plant's base is compared with the targets at chest height, where the targets themselves are projected */
const CHEST = 1.1;
/** a plant's fragment belongs to the solid layer from this alpha up, to the ghost layer between the two, and to
 *  neither below the second */
const ALPHA_SOLID = 0.995;
const ALPHA_MIN = 0.02;
export const CUT = {
  uHeroPx: { value: new THREE.Vector2(-9999, -9999) },
  uAimPx: { value: new THREE.Vector2(-9999, -9999) },
  uBufPx: { value: new THREE.Vector2(1, 1) }, // the drawing buffer's size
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
/** aObj is stored as Int16: x and z at 1/50 u, the top and the base height at 1/500 u (dress-pieces.ts writes it) */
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
/** per plant, in the vertex shader (aObj is the same on every vertex of a plant, so these do not vary across it):
 *  vPlant = (base to hero, base to aim, in buffer px; the hero's weight, the aim's weight) */
const PLANT_VERT = /* glsl */ `
// how much of the clearing about target T applies to this plant (0..1): it must be taller than the chest, and not
// further behind T than the clearing reaches. Both are ramps, so a plant never switches
float cut_weight(vec3 T, vec3 base, float top) {
  if (T.y < -500.0) return 0.0;
  float tall = smoothstep(T.y + ${TALLER[0].toFixed(2)}, T.y + ${TALLER[1].toFixed(2)}, top);
  vec2 ct = T.xz - cameraPosition.xz;
  float len = max(length(ct), 1e-3);
  float behind = dot(base.xz - cameraPosition.xz, ct / len) - len;
  return tall * (1.0 - smoothstep(${CLEAR_BEHIND.toFixed(1)}, ${(CLEAR_BEHIND + CLEAR_BEHIND_FADE).toFixed(1)}, behind));
}
vec4 cut_plant(vec4 obj) {
  vec3 base = vec3(obj.x, obj.w + ${CHEST.toFixed(2)}, obj.y);
  vec4 clip = projectionMatrix * viewMatrix * vec4(base, 1.0);
  vec2 px = (clip.xy / max(clip.w, 1e-3) * 0.5 + 0.5) * uBufPx;
  return vec4(distance(px, uHeroPx), distance(px, uAimPx), cut_weight(uHeroW, base, obj.z), cut_weight(uAimW, base, obj.z));
}`;
const CUTGLSL = /* glsl */ `
// how much of a plant is left at this fragment (1 = whole): Duckov's max(rim keep, height keep). A target cuts by the
// nearer of this fragment and the plant's own base, so a plant standing in the clearing goes whole
float cut_clear(vec2 frag, float y) {
  float dHero = min(distance(frag, uHeroPx), vPlant.x);
  float dAim = min(distance(frag, uAimPx), vPlant.y);
  float cutHero = vPlant.z * (1.0 - smoothstep(uClearPx.x, uClearPx.y, dHero));
  float cutAim = vPlant.w * (1.0 - smoothstep(uClearPx.x, uClearPx.y, dAim));
  float low = 1.0 - clamp((y - (uFeetY + ${START_ABOVE_FEET.toFixed(2)})) / ${HEIGHT_FADE.toFixed(2)}, 0.0, 1.0);
  return max(1.0 - max(cutHero, cutAim), low * low);
}`;
// guarded: whatever order the patches stack in (another wrapper, such as the foliage wind, can sit between them), each
// declaration and the capsule test land once
const VW_DECL = "\n#ifndef CUT_VW\n#define CUT_VW\nvarying vec3 vCutW;\n#endif";
const CAPS_MAIN = `
#if !defined(CUT_CAPS_MAIN) && !defined(CUT_PLANT)
#define CUT_CAPS_MAIN
  if (uCutOn > 0.5) { float capC = cut_caps(gl_FragCoord.xy, vCutW); if (capC < 1.0 && capC < cut_ordered(gl_FragCoord.xy)) discard; }
#endif`;
type Hooked = THREE.Material["onBeforeCompile"] & { caps?: boolean };
/** the rim light as render/shading.ts patch() writes it into a kit material */
const RIM_LINE = "outgoingLight += uRimColor * rimF * uRim * ck;";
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
/** a tall plant's material: wrap an already-patched material's onBeforeCompile with the clearing. `ghost` picks the
 *  layer (see 1 at the top). Both layers set a custom blend, a no-op on the solid one, because that is what keeps
 *  three from compiling them as two programs (its OPAQUE define follows the blend mode, not the layer) */
export function withCutout<T extends THREE.Material>(m: T, ghost = false): T {
  const prev = m.onBeforeCompile.bind(m),
    key = m.customProgramCacheKey?.bind(m);
  const scale = OBJ_SCALE.map((v) => v.toFixed(1)).join(", ");
  const f: Hooked = (sh, r) => {
    prev(sh, r);
    Object.assign(sh.uniforms, CUT);
    sh.uniforms.uGhost = { value: ghost ? 1 : 0 };
    sh.vertexShader = sh.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
attribute vec4 aObj;
attribute vec2 aKit;
varying vec4 vPlant;
varying vec2 vKit;
uniform vec2 uHeroPx; uniform vec2 uAimPx; uniform vec2 uBufPx; uniform vec3 uHeroW; uniform vec3 uAimW;${VW_DECL}
${PLANT_VERT}`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
  vPlant = cut_plant(aObj / vec4(${scale}));
  vKit = aKit;
  vCutW = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#define CUT_PLANT
#include <common>
uniform vec2 uHeroPx; uniform vec2 uAimPx; uniform vec2 uClearPx; uniform float uFeetY; uniform float uGhost;
varying vec4 vPlant;
varying vec2 vKit;
${CAPGLSL}
${CUTGLSL}`,
      )
      .replace(
        "void main() {",
        `void main() {
  float cutAlpha = 1.0;
  if (uCutOn > 0.5) cutAlpha = min(cut_clear(gl_FragCoord.xy, vCutW.y), cut_caps(gl_FragCoord.xy, vCutW));
  bool cutSolid = cutAlpha >= ${ALPHA_SOLID.toFixed(3)};
  if (uGhost > 0.5 ? (cutSolid || cutAlpha < ${ALPHA_MIN.toFixed(2)}) : !cutSolid) discard;`,
      )
      .replace("#include <dithering_fragment>", "#include <dithering_fragment>\n  gl_FragColor.a = cutAlpha;");
    // a plant's trunk and crown share this material: each piece's own roughness and rim light ride on its vertices
    // (aKit, dress-pieces.ts). The rim line is the kit patch's (render/shading.ts)
    if (!sh.fragmentShader.includes(RIM_LINE)) throw new Error("cutout: the kit material's rim light line has changed");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n  roughnessFactor = vKit.y;")
      .replace(RIM_LINE, RIM_LINE.replace("rimF * uRim", "rimF * uRim * vKit.x"));
  };
  f.caps = true;
  m.onBeforeCompile = f;
  m.customProgramCacheKey = () => (key ? key() : "") + "cut9";
  m.blending = THREE.CustomBlending;
  m.blendSrc = ghost ? THREE.SrcAlphaFactor : THREE.OneFactor;
  m.blendDst = ghost ? THREE.OneMinusSrcAlphaFactor : THREE.ZeroFactor;
  m.blendSrcAlpha = THREE.OneFactor; // the frame's own alpha stays 1
  m.blendDstAlpha = ghost ? THREE.OneMinusSrcAlphaFactor : THREE.ZeroFactor;
  if (ghost) {
    m.transparent = true;
    m.depthWrite = false;
    m.forceSinglePass = true; // foliage is double-sided: three would draw a transparent one twice
  }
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
  feetY = hero.y - CHEST,
) {
  renderer.getDrawingBufferSize(size);
  cam.updateMatrixWorld();
  viewProj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  CUT.uBufPx.value.copy(size);
  CUT.uClearPx.value.set(CLEAR_IN * size.y, CLEAR_OUT * size.y);
  CUT.uHeroW.value.copy(hero);
  v.copy(hero).project(cam);
  CUT.uHeroPx.value.set((v.x * 0.5 + 0.5) * size.x, (v.y * 0.5 + 0.5) * size.y);
  if (aim) {
    CUT.uAimW.value.copy(aim).setY(aim.y + 1.0);
    v.copy(CUT.uAimW.value).project(cam);
    CUT.uAimPx.value.set((v.x * 0.5 + 0.5) * size.x, (v.y * 0.5 + 0.5) * size.y);
  } else {
    CUT.uAimW.value.set(0, -999, 0);
    CUT.uAimPx.value.set(-9999, -9999);
  }
  CUT.uFeetY.value = feetY;
}
const viewProj = new THREE.Matrix4();
/** a world point on the drawing buffer (into `out`), with this frame's camera (updateCutout) */
function onBuffer(x: number, y: number, z: number, out: THREE.Vector2) {
  const e = viewProj.elements;
  const w = Math.max(1e-3, e[3] * x + e[7] * y + e[11] * z + e[15]);
  const nx = (e[0] * x + e[4] * y + e[8] * z + e[12]) / w;
  const ny = (e[1] * x + e[5] * y + e[9] * z + e[13]) / w;
  return out.set((nx * 0.5 + 0.5) * size.x, (ny * 0.5 + 0.5) * size.y);
}
/** a plant piece as the ghost layer knows it: the plant's base, the piece's top (as in aObj) and its box */
export type PlantBounds = { x: number; y: number; z: number; top: number; min: THREE.Vector3; max: THREE.Vector3 };
const basePx = new THREE.Vector2(),
  cornerPx = new THREE.Vector2(),
  lowPx = new THREE.Vector2(),
  highPx = new THREE.Vector2();
/** the piece's box on the buffer: lowPx and highPx */
function boxOnBuffer(plant: PlantBounds) {
  lowPx.set(Infinity, Infinity);
  highPx.set(-Infinity, -Infinity);
  for (let i = 0; i < 8; i++) {
    const b = plant.min,
      t = plant.max;
    onBuffer(i & 1 ? t.x : b.x, i & 2 ? t.y : b.y, i & 4 ? t.z : b.z, cornerPx);
    lowPx.min(cornerPx);
    highPx.max(cornerPx);
  }
}
/** how far a buffer point is from the box on the buffer (0 inside) */
const toBox = (x: number, y: number) =>
  Math.hypot(Math.max(lowPx.x - x, 0, x - highPx.x), Math.max(lowPx.y - y, 0, y - highPx.y));
/** can one target (its world point and its place on the buffer) fade a plant: the CPU's reading of cut_weight and
 *  cut_clear, erring toward yes */
function targetFades(T: THREE.Vector3, px: THREE.Vector2, plant: PlantBounds, cam: THREE.Vector3) {
  if (T.y < -500 || plant.top < T.y + TALLER[0]) return false;
  const cx = T.x - cam.x,
    cz = T.z - cam.z,
    len = Math.max(1e-3, Math.hypot(cx, cz));
  const behind = ((plant.x - cam.x) * cx + (plant.z - cam.z) * cz) / len - len;
  if (behind > CLEAR_BEHIND + CLEAR_BEHIND_FADE) return false;
  const out = CUT.uClearPx.value.y;
  return basePx.distanceTo(px) < out || toBox(px.x, px.y) < out;
}
/** may the see-through fade any part of this plant this frame (after updateCutout and updateCapsules). Errs toward
 *  yes: a plant listed for nothing costs its triangles once more, one not listed leaves a hole in a crown */
export function plantMayFade(cam: THREE.Vector3, plant: PlantBounds): boolean {
  if (CUT.uCutOn.value < 0.5) return false;
  onBuffer(plant.x, plant.y + CHEST, plant.z, basePx);
  boxOnBuffer(plant);
  if (targetFades(CUT.uHeroW.value, CUT.uHeroPx.value, plant, cam)) return true;
  if (targetFades(CUT.uAimW.value, CUT.uAimPx.value, plant, cam)) return true;
  // an attacker's capsule (slots 2 and up: cut_caps)
  for (let i = 2; i < CAPS; i++) {
    if (CUT.uCapX.value[i].x <= 0) continue;
    const P = CUT.uCapP.value[i],
      R = CUT.uCapR.value[i];
    const reach = Math.hypot(P.z - P.x, P.w - P.y) / 2 + R.x + R.y;
    if (toBox((P.x + P.z) / 2, (P.y + P.w) / 2) < reach) return true;
  }
  return false;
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
