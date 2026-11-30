// The see-through's actor capsules (render/cutout.ts has the shader side and the story): the screen capsules round
// the hero and his attackers that the kit materials dither over, and the patch that lets the hero show through an
// enemy's body.
import * as THREE from "three";
import { CAPS, CUT } from "./cutout";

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
/** one actor capsule in world space: a segment a-b, a radius (u), a strength 0..1 and the lowest world y it may cut */
export type Capsule = { a: THREE.Vector3; b: THREE.Vector3; r: number; s: number; floor: number };
/** screen margin round each capsule at 1080p (the judges' 12-20 px) */
const CAP_MARGIN_PX = 16;
const size = new THREE.Vector2();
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
