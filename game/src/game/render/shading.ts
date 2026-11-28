// Shared shading for the look target (research/look/FINDINGS.md "must-have" list):
// - a shadow-free rim light from one screen direction (pops rounded shapes off the ground, like an edge light)
// - a slowly scrolling canopy light cookie on direct sunlight (dappled jungle light)
// - grass wind + player push in the vertex shader
import * as THREE from "three";

/** "toon" (default): the Shorts' cartoon look, flat bands + brown ink on everything. "soft": the round-3 council
 *  version */
// bright (Moo's pick 2026-11-15) | toon | soft
const STYLE = new URLSearchParams(location.search).get("style") ?? "bright";
export const TOON = STYLE === "toon";
const toonGrad = (() => {
  const d = new Uint8Array([120, 120, 200, 255, 255]);
  const t = new THREE.DataTexture(d, 5, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
})();
type AnyMat = THREE.MeshStandardMaterial | THREE.MeshToonMaterial;
/** a lit surface material in the active style (toon or standard), same parameters either way */
export function surf(p: THREE.MeshStandardMaterialParameters): AnyMat {
  if (!TOON) return new THREE.MeshStandardMaterial(p);
  const { roughness, metalness, ...rest } = p;
  void roughness;
  void metalness;
  return new THREE.MeshToonMaterial({ ...(rest as THREE.MeshToonMaterialParameters), gradientMap: toonGrad });
}
const QS = new URLSearchParams(location.search);
/** cloud shadows (G1.5 council fix round, track C; replaces the old canopy cookie, which swung direct light 0.35-1.15
 *  at 20 u and read as faint mottling, never as shade): soft cloud shapes about 20 u apart drift over the island at
 *  ~0.6 u/s and take up to CLOUD of the direct sun where they pass. Never brighter than the plain sun, so they can't
 *  add clipping. Off underground (x > UNDER_X) and in the vault. ?cloud= overrides the strength (0 = off). */
export const CLOUD = Number(QS.get("cloud") ?? 0.33);
/** where the cloud mask starts on the fbm (lower = more of the ground under cloud): ?cloudlo= */
const CLOUD_LO = Number(QS.get("cloudlo") ?? 0.46);
/** Look v2 (Moo, 2026-11-28: "maybe our game is too vibrant"; FINDINGS rows 58 and 79): a saturation and value scale
 *  on the albedo, one set per class of material. "world" is the scenery (kit props, foliage, walls, the backdrop, the
 *  sea), "pop" is what must read first (characters, fauna, loot, guns, loot containers). The ground has its own pair
 *  (world/terrain-shader.ts GROUND_LOOK). x = saturation, y = value, z = self-fill: a share of the albedo added as
 *  light, so a character's camera side (the sun sits behind the scene) holds its colour while the world's shade goes
 *  deep; w = a scale on the rim light. ?wsat ?wval ?psat ?pval ?pfill ?prim override them.
 *  The approved values (research/look/look_v2/NOTES.md "The hybrid"): scenery 0.62 saturation and 0.82 value; pop 1.2
 *  saturation, 1.15 value, 0.22 self-fill, rim x1.8. */
const colorOf = (key: string, fallback: string) => new THREE.Color("#" + (QS.get(key) ?? fallback));
const gradeOf = (k: string, sat: number, val: number, fill: number, rim: number) =>
  new THREE.Vector4(
    Number(QS.get(k + "sat") ?? sat),
    Number(QS.get(k + "val") ?? val),
    Number(QS.get(k + "fill") ?? fill),
    Number(QS.get(k + "rim") ?? rim),
  );
const GRADE = {
  world: { value: gradeOf("w", 0.62, 0.82, 0, 1) },
  pop: { value: gradeOf("p", 1.2, 1.15, 0.22, 1.8) },
};
/** the pop class's edge light (POLISH_FINDINGS 8: Duckov's characters carry an edge-light shader, power near 3): a
 *  glow on every silhouette edge, whatever the sun's side, so the hero, enemies, fauna and loot part from a dark
 *  ground by light. ?pedge= strength (0 = off), ?pedgec= colour */
const EDGE_K = Number(QS.get("pedge") ?? 0.9);
const EDGE = { k: { value: 0 }, color: { value: colorOf("pedgec", "ffd09a") } };
const POP_RAID = GRADE.pop.value.clone();
const POP_PLAIN = new THREE.Vector4(1, 1, 0, 1);
GRADE.pop.value.copy(POP_PLAIN);
/** the pop class's lift and edge light are tuned against the raid's dark ground and deep shade. In the even light of
 *  the vault and the character creator they wash a character out, so they start off: the raid turns them on
 *  (core/raid.ts, and wherever the raid's light is restored: home/bunker.ts, story/intro.ts), the vault and the
 *  creator turn them off (home/bunker.ts, ui/creator.ts) */
export function popLift(on: boolean) {
  GRADE.pop.value.copy(on ? POP_RAID : POP_PLAIN);
  EDGE.k.value = on ? EDGE_K : 0;
}
/** Look v2 grass (Moo, 2026-11-28: "how duckov does grass ... still seems a lot better"; POLISH_FINDINGS 8: Duckov's
 *  TerrainGrass shader has a root colour and two upper colours, a wind highlight and character influence). Each blade
 *  grades from `root` at the ground to `tip`; `tipB` replaces the tip colour in drifting patches; `gust` is how much a
 *  passing gust lightens the tips; `wind` scales the sway; enemies and ground loot push the blades as the hero
 *  does (xyz, and the reach in w)
 *  (core/raid-render.ts fills `pushers`). Overrides: ?groot ?gtip ?gtipb (hex) ?ggust ?gwind ?gpush=0 ?gtuft=0
 *  ?gdense=. */
export const GRASS_LOOK = {
  root: { value: colorOf("groot", "5c7848") },
  tip: { value: colorOf("gtip", "ffffff") },
  tipB: { value: colorOf("gtipb", "d6ffae") },
  gust: { value: Number(QS.get("ggust") ?? 0.35) },
  wind: { value: Number(QS.get("gwind") ?? 1.6) },
  pushers: { value: Array.from({ length: 10 }, () => new THREE.Vector4(1e6, 0, 1e6, 1)) },
  pushOn: QS.get("gpush") !== "0",
  /** how far the blades lie down round the hero and each pusher (0 = they only lean): ?gpart= */
  part: { value: Number(QS.get("gpart") ?? 1) },
  /** the thin-bladed tuft (world/kit_nature.ts grassTuftFine) instead of the kit's, and how many times the tufts:
   *  ?gtuft=0 ?gdense= */
  fine: QS.get("gtuft") !== "0",
  dense: Number(QS.get("gdense") ?? 2),
};
type GradeClass = keyof typeof GRADE | "none";
export const U = {
  uTime: { value: 0 },
  uCloud: { value: CLOUD },
  uCloudLo: { value: CLOUD_LO },
  uRimDir: { value: new THREE.Vector3(-0.6, 0.7, 0.3).normalize() }, // view space, updated per frame
  uRimColor: { value: new THREE.Color("#ffe7b0") },
  uPlayer: { value: new THREE.Vector3() },
};

const NOISE = /* glsl */ `
float lt_hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float lt_noise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(lt_hash(i), lt_hash(i + vec2(1, 0)), u.x), mix(lt_hash(i + vec2(0, 1)), lt_hash(i + vec2(1, 1)), u.x), u.y); }
float lt_fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * lt_noise(p); p *= 2.03; a *= 0.5; } return v; }
`;

const GRADE_GLSL = /* glsl */ `#include <color_fragment>
  { float gradeL = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    diffuseColor.rgb = max(mix(vec3(gradeL), diffuseColor.rgb, uGrade.x), 0.0) * uGrade.y; }`;
/** grass blades (GRASS_LOOK): root to tip, the second tip colour in 9 m patches, a gust band that lightens the tips */
const GRASS_GLSL = /* glsl */ `#include <color_fragment>
  { vec3 gTip = mix(uGrassTip, uGrassTipB, smoothstep(0.4, 0.6, lt_noise(vWPos.xz * 0.11 + 7.0)));
    diffuseColor.rgb *= mix(uGrassRoot, gTip, smoothstep(0.0, 0.85, vGrassH));
    float gGust = smoothstep(0.5, 0.85, lt_noise(vWPos.xz * 0.06 + vec2(uTime * 0.42, uTime * 0.23)));
    diffuseColor.rgb *= 1.0 + uGrassGust * gGust * vGrassH; }`;
const GRASS_PARS =
  "varying float vGrassH;\nuniform vec3 uGrassRoot;\nuniform vec3 uGrassTip;\nuniform vec3 uGrassTipB;\nuniform float uGrassGust;\n";
type PatchOpts = { rim?: number; cookie?: boolean; grass?: boolean; water?: boolean; grade?: GradeClass };
/** add rim light, canopy cookie, and optional grass wind / water sparkle to a standard material */
export function patch<T extends THREE.Material>(mat: T, o: PatchOpts = {}): T {
  const rim = (o.rim ?? 0.5) * (TOON ? 0.45 : 1),
    cookie = o.cookie ?? true,
    grade = o.grade ?? "world";
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, { uRim: { value: rim }, uCookieOn: { value: cookie ? 1 : 0 } });
    if (grade !== "none") sh.uniforms.uGrade = GRADE[grade];
    if (grade === "pop") Object.assign(sh.uniforms, { uEdge: EDGE.k, uEdgeColor: EDGE.color });
    sh.vertexShader = sh.vertexShader
      .replace(
        "#include <common>",
        `#include <common>\nvarying vec3 vWPos;\nuniform float uTime;\nuniform vec3 uPlayer;`,
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
  { vec4 wp = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    wp = instanceMatrix * wp;
  #endif
    vWPos = (modelMatrix * wp).xyz; }`,
      );
    if (o.grass) {
      Object.assign(sh.uniforms, {
        uGrassRoot: GRASS_LOOK.root,
        uGrassTip: GRASS_LOOK.tip,
        uGrassTipB: GRASS_LOOK.tipB,
        uGrassGust: GRASS_LOOK.gust,
        uGrassWind: GRASS_LOOK.wind,
        uGrassPart: GRASS_LOOK.part,
        uPushers: GRASS_LOOK.pushers,
      });
      sh.vertexShader = sh.vertexShader.replace(
        "#include <common>",
        "#include <common>\nvarying float vGrassH;\nuniform float uGrassWind;\nuniform float uGrassPart;\nuniform vec4 uPushers[10];",
      );
      sh.vertexShader = sh.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
  { vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
    float h = clamp(position.y / 0.9, 0.0, 1.0); h *= h;
    vGrassH = clamp(position.y / 0.55, 0.0, 1.0);
    float w = (sin(uTime * 1.7 + ip.x * 0.31 + ip.z * 0.23) * 0.13 + sin(uTime * 3.3 + ip.x * 1.7) * 0.04) * uGrassWind;
    vec2 away = ip.xz - uPlayer.xz; float d = length(away);
    vec2 push = d > 0.001 ? normalize(away) * smoothstep(1.5, 0.2, d) * 0.55 : vec2(0.0);
    float lie = smoothstep(1.2, 0.3, d) * uGrassPart;
    for (int i = 0; i < 10; i++) {
      vec2 off = ip.xz - uPushers[i].xz; float od = length(off), pr = uPushers[i].w;
      if (od > 0.001 && od < pr) { push += normalize(off) * smoothstep(pr, pr * 0.15, od) * 0.55; lie = max(lie, smoothstep(pr, pr * 0.3, od) * uGrassPart); }
    }
    transformed.y *= 1.0 - 0.8 * lie;
    transformed.x += (w * 0.8 + push.x) * h; transformed.z += (w * 0.5 + push.y) * h; transformed.y -= length(push) * h * 0.35; }`,
      );
    }
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nvarying vec3 vWPos;\nuniform float uTime;\nuniform vec3 uRimDir;\nuniform vec3 uRimColor;\nuniform float uRim;\nuniform float uCookieOn;\nuniform float uCloud;\nuniform float uCloudLo;\nuniform vec4 uGrade;\nuniform float uEdge;\nuniform vec3 uEdgeColor;\n${o.grass ? GRASS_PARS : ""}${NOISE}`,
      )
      .replace("#include <color_fragment>", grade === "none" ? "#include <color_fragment>" : GRADE_GLSL)
      .replace("#include <color_fragment>", o.grass ? GRASS_GLSL : "#include <color_fragment>")
      // a blade's back face keeps its up-facing normal (the thin tuft draws both sides of one winding)
      .replace(
        "#include <normal_fragment_begin>",
        o.grass
          ? "#include <normal_fragment_begin>\n  normal = normalize(vNormal);"
          : "#include <normal_fragment_begin>",
      )
      .replace(
        "#include <opaque_fragment>",
        `
  { float ck = 1.0;
    if (uCookieOn > 0.5 && uCloud > 0.0 && vWPos.x < 120.0) { float n = lt_fbm(vWPos.xz * 0.05 + vec2(uTime * 0.03, uTime * 0.0176)); ck = 1.0 - uCloud * smoothstep(uCloudLo, uCloudLo + 0.1, n); }
    outgoingLight = (reflectedLight.directDiffuse + reflectedLight.directSpecular) * ck + reflectedLight.indirectDiffuse + reflectedLight.indirectSpecular + totalEmissiveRadiance;
    vec3 vdir = normalize(vViewPosition);
    float rimF = pow(1.0 - clamp(dot(normal, vdir), 0.0, 1.0), 3.0) * clamp(dot(normal, uRimDir) * 0.8 + 0.2, 0.0, 1.0);
    ${grade === "none" ? "" : "rimF *= uGrade.w;"}
    outgoingLight += uRimColor * rimF * uRim * ck;
    ${grade === "none" ? "" : "outgoingLight += diffuseColor.rgb * uGrade.z;"}
    ${grade === "pop" ? "outgoingLight += uEdgeColor * pow(1.0 - clamp(dot(normal, vdir), 0.0, 1.0), 3.0) * uEdge;" : ""}
    ${
      o.water
        ? `float sp = lt_noise(vWPos.xz * 9.0 + vec2(uTime * 0.9, -uTime * 0.6)) * lt_noise(vWPos.xz * 13.0 - vec2(uTime * 0.7, uTime * 0.5));
    outgoingLight += vec3(1.6, 1.5, 1.2) * smoothstep(0.74, 0.86, sp) * 1.5;`
        : ""
    } }
#include <opaque_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => `lt${rim}${cookie}${o.grass ? "g" : ""}${o.water ? "w" : ""}${grade}`;
  return mat;
}

const cache = new Map<string, AnyMat>();
/** matte stylized material (mid-high roughness, no texture noise), optionally faceted */
export function mat(
  color: string,
  o: {
    flat?: boolean;
    rough?: number;
    rim?: number;
    cookie?: boolean;
    emissive?: string;
    ei?: number;
    vc?: boolean;
  } = {},
) {
  const key = JSON.stringify([color, o]);
  let m = cache.get(key);
  if (!m) {
    m = patch(
      surf({
        color,
        roughness: o.rough ?? 0.85,
        metalness: 0,
        flatShading: !!o.flat && !TOON,
        vertexColors: !!o.vc,
        emissive: o.emissive ?? "#000000",
        emissiveIntensity: o.ei ?? 1,
      }),
      { rim: o.rim, cookie: o.cookie },
    );
    cache.set(key, m);
  }
  return m;
}
