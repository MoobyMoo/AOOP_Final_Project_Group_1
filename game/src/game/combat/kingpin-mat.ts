// The Kingpin's materials and the brass helpers: the studio environment map for its metal, gunMat (toon or PBR,
// with the dissolve fade) and the one-colour geometry helpers the casings are built from (code-health D, split from
// combat/kingpin.ts).
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { patch, surf, TOON } from "../render/shading";

export const BRASS = "#f0b548";
// -------------------------------------------------------------------------------------------- geometry helpers (brass)
/** paint a geometry one colour (vertex colours), non-indexed, no uv, so every part merges into one buffer */
function tint(g: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const gg = g.index ? g.toNonIndexed() : g;
  gg.deleteAttribute("uv");
  const c = new THREE.Color(hex),
    n = gg.attributes.position.count,
    arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  gg.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  return gg;
}
/** cylinder along z */
export function rod(
  hex: string,
  r: number,
  len: number,
  x: number,
  y: number,
  z: number,
  seg = 12,
): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  return tint(g, hex);
}
export const merged = (parts: THREE.BufferGeometry[]) => {
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  g.computeBoundingSphere();
  return g;
};
// ------------------------------------------------------------------------------------------------ material
/** A small studio sky for the gun's metal to reflect (the stage has no environment map, and metal with nothing to
 *  reflect goes black). Equirect, linear. It is built for contrast, not for light: a bright warm horizon over a cool
 *  zenith, dark ground below (the dark band is what makes a facet read as metal), a soft key where the stage sun sits
 *  (elevation 50, azimuth 160) and a cool fill opposite. The renderer prefilters it on first use. */
let ENV: THREE.DataTexture | null = null;
function studioEnv(): THREE.DataTexture {
  if (ENV) return ENV;
  const W = 64,
    H = 32,
    px = new Uint16Array(W * H * 4),
    d = new THREE.Vector3();
  const sun = new THREE.Vector3().setFromSphericalCoords(
    1,
    THREE.MathUtils.degToRad(40),
    THREE.MathUtils.degToRad(160),
  );
  const fill = new THREE.Vector3().setFromSphericalCoords(
    1,
    THREE.MathUtils.degToRad(62),
    THREE.MathUtils.degToRad(340),
  );
  const hor = [0.95, 0.9, 0.8],
    zen = [0.22, 0.32, 0.6],
    sand = [0.26, 0.21, 0.14],
    nadir = [0.06, 0.05, 0.04];
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const el = ((j + 0.5) / H - 0.5) * Math.PI,
        az = ((i + 0.5) / W - 0.5) * 2 * Math.PI,
        sy = Math.sin(el);
      d.set(Math.cos(el) * Math.cos(az), sy, Math.cos(el) * Math.sin(az));
      const from = sy >= 0 ? hor : sand,
        to = sy >= 0 ? zen : nadir,
        k = Math.pow(Math.abs(sy), sy >= 0 ? 0.5 : 0.4);
      const key = 5 * Math.exp(-Math.pow(Math.acos(Math.min(1, d.dot(sun))) / 0.38, 2)),
        cool = 1.2 * Math.exp(-Math.pow(Math.acos(Math.min(1, d.dot(fill))) / 0.6, 2));
      const o = (j * W + i) * 4;
      px[o] = THREE.DataUtils.toHalfFloat(from[0] + (to[0] - from[0]) * k + key + cool * 0.7);
      px[o + 1] = THREE.DataUtils.toHalfFloat(from[1] + (to[1] - from[1]) * k + key * 0.86 + cool * 0.85);
      px[o + 2] = THREE.DataUtils.toHalfFloat(from[2] + (to[2] - from[2]) * k + key * 0.62 + cool);
      px[o + 3] = THREE.DataUtils.toHalfFloat(1);
    }
  ENV = new THREE.DataTexture(px, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  ENV.mapping = THREE.EquirectangularReflectionMapping;
  ENV.colorSpace = THREE.LinearSRGBColorSpace;
  ENV.minFilter = ENV.magFilter = THREE.LinearFilter;
  ENV.needsUpdate = true;
  return ENV;
}
const ENV_I = 1;
/** Gun material in the shared look (rim light + canopy cookie from patch()), plus a little self-fill so the gold and
 *  ivory stay warm when the sun is behind the gun (the monkeys do the same with emissive).
 *  With `pbr` (the Kingpin): base colour and metal/roughness from the model's palette texture, ambient occlusion in the
 *  vertex colours, and the studio sky to reflect. Without (the brass): vertex colours only.
 *  Fading parts (the dropped magazine, old brass) dissolve with a screen-door dither, so they stay opaque: no sorting,
 *  no blending state, same program for every gun. "uniform": one fade per material; "attr": one per instance. */
export function gunMat(
  rough: number,
  fade: "none" | "uniform" | "attr" = "none",
  pbr?: { map: THREE.Texture; orm?: THREE.Texture | null },
) {
  const p: THREE.MeshStandardMaterialParameters = {
    color: "#ffffff",
    vertexColors: true,
    roughness: rough,
    metalness: 0,
  };
  if (pbr) {
    p.map = pbr.map;
    if (!TOON && pbr.orm) {
      p.roughnessMap = p.metalnessMap = pbr.orm;
      p.roughness = p.metalness = 1;
      p.envMap = studioEnv();
      p.envMapIntensity = ENV_I;
    }
  }
  const m = patch(surf(p), { rim: pbr ? 0.55 : 0.9 });
  const base = m.onBeforeCompile,
    key = m.customProgramCacheKey,
    uFade = { value: 1 },
    fill = pbr ? "0.12" : "0.2";
  m.userData.uFade = uFade;
  m.onBeforeCompile = (sh, r) => {
    base.call(m, sh, r);
    sh.fragmentShader = sh.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * ${fill};`,
    );
    if (fade === "none") return;
    const DITHER =
      "\n  if (kpFade < 0.999 && kpFade < fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;";
    if (fade === "attr") {
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float iFade;\nvarying float kpFade;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\n  kpFade = iFade;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float kpFade;");
    } else {
      sh.uniforms.kpFade = uFade;
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform float kpFade;");
    }
    sh.fragmentShader = sh.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>" + DITHER);
  };
  m.customProgramCacheKey = () => key.call(m) + "|kp-" + fade + fill;
  return m;
}
export const seg = (t: number, a: number, b: number) => {
  const x = (t - a) / (b - a);
  return x < 0 ? 0 : x > 1 ? 1 : x;
};
