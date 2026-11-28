// The ground's shader: the look's tune values (?gsat, ?tsat, ...) and the GLSL that paints sand, dirt and turf
// over the height field (world/terrain.ts builds the mesh).
import * as THREE from "three";
import { groundDetail, DETAIL_MEAN } from "./groundtex";

/** ground-only colour controls (G1.5 council fix round, track C): saturation (1 = the authored colours) and the sand
 *  ripple contrast. ?gsat= and ?swirl= override them */
const GQ = new URLSearchParams(location.search);
// Ground tune (after track C; tools/g15/trackc.mjs `ground` + tools/g15/popstats.py): track C's 0.85 desaturation on a
// brighter sun read milky, pale grass and dirt instead of master's warm sunlit ground. Now: saturation eased to 0.9
// (bare ground) and 0.92 (turf); bare ground and turf a little deeper in value so the open areas sit back near master's
// p50 (Palm Edge 115, the yard 136; master 104-107, 127-133) while sand holds the beach (sval lifts it against the
// lower sun); and the turf leans a touch greener (less red and blue) so deeper grass stays a sunlit green, not olive.
const tintOf = (key: string, fallback: string) =>
  new THREE.Vector3(...((GQ.get(key) ?? fallback).split(",").map(Number) as [number, number, number]));
// Look v2 (Moo, 2026-11-28: "maybe our game is too vibrant"; research/look/look_v2/NOTES.md): a value per ground type.
// Turf goes dark and green (the hero and loot part from it by their edge light), beach sand stays bright and loses
// its orange for a neutral beige, dirt keeps a mid value and drops to 0.6 saturation. Measured on seven areas: the
// hero's per-pixel separation from the ground stays at 36 or more.
export const GROUND_LOOK = {
  sat: { value: Number(GQ.get("gsat") ?? 0.6) },
  tsat: { value: Number(GQ.get("tsat") ?? 0.78) },
  swirl: { value: Number(GQ.get("swirl") ?? 0.65) },
  /** linear value of bare ground, sand and turf (1 = the authored colours): ?gval= ?sval= ?tval= */
  val: { value: Number(GQ.get("gval") ?? 0.74) },
  sval: { value: Number(GQ.get("sval") ?? 0.95) },
  tval: { value: Number(GQ.get("tval") ?? 0.56) },
  /** per-channel tints on bare ground (dirt, roads, stone) and on sand: ?gtint=r,g,b ?stint=r,g,b */
  gtint: { value: tintOf("gtint", "0.97,1,1.06") },
  stint: { value: tintOf("stint", "0.95,1,1.1") },
  /** surface relief from the detail layers (look v2; POLISH_FINDINGS 7: each Duckov terrain layer binds a normal map):
   *  the slope of the detail height tilts the normal, so ripples, grit and cobble joints catch the sun. 0 = off:
   *  ?gbump= */
  bump: { value: Number(GQ.get("gbump") ?? 4) },
  /** a per-channel tint on the turf (and the tufts): ?ttint=r,g,b */
  ttint: {
    value: new THREE.Vector3(
      ...((GQ.get("ttint") ?? "0.68,1,0.62").split(",").map(Number) as [number, number, number]),
    ),
  },
};
// The ground shader: runs after shading.ts's patch (it uses its world position, clock and noise).
const GROUND_GLSL = /* glsl */ `
  { vec2 wp = vWPos.xz;
    float n1 = lt_noise(wp * 0.85 + 3.0), n2 = lt_noise(wp * 3.3 + 17.0);
    // turf edge: a crisp line through the mask, pushed about by two scales of noise so it never runs ruled
    float e = vMask.x + (n1 - 0.5) * 0.3 + (n2 - 0.5) * 0.12;
    // the turf edge blends over about half a metre (0.2 of mask = 0.5 u), broken by a fine noise so the blend reads as
    // grass thinning into the soil rather than a gradient (G1.5 council: abrupt clump transitions in the yard, g05)
    float gk = smoothstep(0.4, 0.6, e + (lt_noise(wp * 6.1 + 41.0) - 0.5) * 0.16);
    vec3 bare = vColor.rgb;
    // bare ground: mid-scale mottling (plus or minus 8 percent at 3 to 5 m) and a fine grain, so no plate is one tone
    float b1 = lt_noise(wp * 0.23 + 5.0), b2 = lt_noise(wp * 0.57 + 31.0), b3 = lt_noise(wp * 4.7);
    float blot = smoothstep(0.32, 0.68, b1 * 0.62 + b2 * 0.38);
    // The swing is kept for after the lighting (gndMot, applied below): 8 percent of light is 2 percent on screen where
    // sunlit dirt sits on the tone mapper's shoulder, and far too much in shade.
    gndMot = ((blot - 0.5) * 0.26 + (b3 - 0.5) * 0.05 + (n2 - 0.5) * 0.035) * vMask.z * (1.0 - gk);
    // the soil shoulder: darker, damper earth in a narrow band under the turf edge
    float lip = smoothstep(0.31, 0.46, e) * (1.0 - gk);
    bare = mix(bare, bare * vec3(0.55, 0.58, 0.52), lip * 0.75);
    // the shore: wet sand under the lapping line, a damp margin, a wrack line of drift at the high-water mark
    float sh = vMask.y;
    if (sh < 6.0) {
      float lap = sin(uTime * 0.8 + wp.x * 0.23 + wp.y * 0.19) * 0.13;
      float sd = sh + (n1 - 0.5) * 0.8 + (n2 - 0.5) * 0.22;
      float wet = 1.0 - smoothstep(-0.5, -0.28, sd - lap);
      float damp = (1.0 - smoothstep(0.75, 1.25, sd)) * (1.0 - wet);
      bare *= mix(vec3(1.0), vec3(0.8, 0.84, 0.84), damp);
      // wet sand: a narrow darker, cooler band from the lapping line up the first metre, following the swash
      float soak = (1.0 - smoothstep(0.05, 0.9, sd - lap * 0.6)) * (1.0 - wet);
      bare *= mix(vec3(1.0), vec3(0.78, 0.8, 0.8), soak * vLayer.x);
      bare = mix(bare, bare * vec3(0.5, 0.6, 0.62), wet);
      float wr = smoothstep(0.26, 0.06, abs(sd - 1.5)) * smoothstep(0.3, 0.55, lt_noise(wp * 1.4 + 7.0));
      wr = max(wr, 0.6 * smoothstep(0.16, 0.04, abs(sd - 3.3)) * smoothstep(0.45, 0.65, lt_noise(wp * 1.1 + 23.0)));
      bare = mix(bare, bare * vec3(0.42, 0.44, 0.36), wr * 0.8);
      float foam = smoothstep(0.13, 0.03, abs(sh + (n2 - 0.5) * 0.2 - lap * 1.6 + 1.22));
      bare = mix(bare, vec3(0.9, 0.93, 0.9), foam * 0.75);
    }
    // the detail layers (groundtex.ts, POLISH_FINDINGS 7): sand ripples, dirt grit, stone joints, turf blades at a 4 m
    // repeat, plus a slower turned copy so the tile never reads. Mean-centred: texture, not light
    vec4 dt = texture2D(uDetail, wp * 0.25) - uDetailMean, dt2 = texture2D(uDetail, vec2(wp.y, -wp.x) * 0.093 + 0.37) - uDetailMean;
    float wd = max(0.0, 1.0 - vLayer.x - vLayer.y);
    // sand ripples at 65 percent of their old contrast, and a macro mask (25-60 m) that swells and flattens them so the
    // 4 m tile never lines up into a repeat (G1.5 council: repeating swirls on the beach, g01)
    float macro = smoothstep(0.25, 0.75, lt_noise(wp * 0.031 + 71.0) * 0.65 + lt_noise(wp * 0.067 + 13.0) * 0.35);
    float det = (dt.r * 0.85 + dt2.r * 0.35) * vLayer.x * uSandSwirl * mix(0.35, 1.25, macro) + (dt.g + dt2.g * 0.4) * wd + (dt.a + dt2.a * 0.3) * vLayer.y;
    bare *= 1.0 + det * 1.1 * (0.35 + 0.65 * vMask.z);
    if (uGroundBump > 0.0) {
      // the same layer mix one texel (0.8 cm) along x and z: the detail height's slope, bare ground and turf alike
      vec4 lw = vec4(vLayer.x * uSandSwirl * (1.0 - gk), wd * (1.0 - gk), gk, vLayer.y * (1.0 - gk));
      vec2 uv = wp * 0.25;
      float h0 = dot(dt + uDetailMean, lw);
      float hx = dot(texture2D(uDetail, uv + vec2(1.0 / 512.0, 0.0)), lw);
      float hz = dot(texture2D(uDetail, uv + vec2(0.0, 1.0 / 512.0)), lw);
      gndSlope = vec2(hx - h0, hz - h0) * uGroundBump;
    }
    bare *= 1.0 + (macro - 0.5) * 0.06 * vLayer.x;
    vec3 turf = vGrass * (0.95 + 0.1 * smoothstep(0.35, 0.65, lt_noise(wp * 0.31 + 11.0))) * (1.0 + (dt.b * 0.85 + dt2.b * 0.3));
    // ground only: bare ground and turf each take their own saturation and value (G1.5 council: the ground competed
    // with loot and actors), sand its own value. Luminance-kept desaturation, then a value scale
    // (the values are for the sunlit surface: the grotto's floor keeps its own, lit by its pools)
    float surf = 1.0 - step(120.0, vWPos.x);
    bare = mix(vec3(dot(bare, vec3(0.2126, 0.7152, 0.0722))), bare, uGroundSat) * mix(vec3(1.0), mix(uGroundVal * uGroundTint, uSandVal * uSandTint, vLayer.x), surf);
    turf = mix(vec3(dot(turf, vec3(0.2126, 0.7152, 0.0722))), turf, uTurfSat) * mix(vec3(1.0), uTurfVal * uTurfTint, surf);
    diffuseColor.rgb *= mix(bare, turf, gk); }
`;
/** patch a ground material (after shading.ts patch()) to read the two colour layers and the masks */
export function groundShader<T extends THREE.Material>(mat: T): T {
  const base = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    base.call(mat, sh, r);
    Object.assign(sh.uniforms, {
      uDetail: { value: groundDetail() },
      uDetailMean: { value: DETAIL_MEAN },
      uGroundSat: GROUND_LOOK.sat,
      uTurfSat: GROUND_LOOK.tsat,
      uSandSwirl: GROUND_LOOK.swirl,
      uGroundVal: GROUND_LOOK.val,
      uSandVal: GROUND_LOOK.sval,
      uTurfVal: GROUND_LOOK.tval,
      uTurfTint: GROUND_LOOK.ttint,
      uGroundBump: GROUND_LOOK.bump,
      uGroundTint: GROUND_LOOK.gtint,
      uSandTint: GROUND_LOOK.stint,
    });
    sh.vertexShader = sh.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec3 aGrass;\nattribute vec3 aMask;\nattribute vec2 aLayer;\nvarying vec3 vGrass;\nvarying vec3 vMask;\nvarying vec2 vLayer;",
      )
      .replace(
        "#include <color_vertex>",
        "#include <color_vertex>\n  vGrass = aGrass; vMask = aMask; vLayer = aLayer;",
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vGrass;\nvarying vec3 vMask;\nvarying vec2 vLayer;\nuniform sampler2D uDetail;\nuniform vec4 uDetailMean;\nuniform float uGroundSat;\nuniform float uTurfSat;\nuniform float uSandSwirl;\nuniform float uGroundVal;\nuniform float uSandVal;\nuniform float uTurfVal;\nuniform vec3 uTurfTint;\nuniform vec3 uGroundTint;\nuniform vec3 uSandTint;\nfloat gndMot = 0.0;\nuniform float uGroundBump;\nvec2 gndSlope = vec2(0.0);",
      )
      .replace("#include <color_fragment>", GROUND_GLSL)
      .replace(
        "#include <normal_fragment_maps>",
        "#include <normal_fragment_maps>\n  normal = normalize(normal - (viewMatrix * vec4(gndSlope.x, 0.0, gndSlope.y, 0.0)).xyz);",
      )
      // after the lighting (shading.ts leaves one opaque_fragment include behind its own block): the mottling swings
      // wider the brighter the pixel, so it lands near 8 percent of displayed value in sun and in shade alike. In sun
      // only the dark half grows: the light half would push lit dirt back into clipping
      .replace(
        "#include <opaque_fragment>",
        "  { float gndLum = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b)); float gndB = smoothstep(0.35, 1.3, gndLum); outgoingLight *= 1.0 + min(gndMot, 0.0) * mix(0.75, 2.9, gndB) + max(gndMot, 0.0) * mix(0.75, 0.15, gndB); }\n#include <opaque_fragment>",
      );
  };
  mat.customProgramCacheKey = () => "ground8";
  return mat;
}
