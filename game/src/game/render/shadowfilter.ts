// Sun shadow filter (G1.5 council fix round, track C): three's PCF takes 5 Vogel-disk taps rotated per pixel, so its
// edge is either 1-2 px (radius 3: "cut-out", "stamped" palm shadows, g01) or grain (a wider radius). A grid of
// hardware-PCF taps (each a bilinear 2 x 2) is smooth: with shadow.radius as the tap offset in texels it gives a 2-4 px
// penumbra at the default 1080p camera, and contact stays tight because the blur is the same few texels everywhere.
// 2 x 2 taps by default (cheaper than three's 5); ?pcf=9 for a 3 x 3 grid, ?pcf=vogel for three's filter.
// Radius 0 is the "hard" graphics setting (render/gfx_presets.ts shadowSoft off): one hardware PCF tap, chosen by a
// uniform branch, so switching needs no shader rebuild. Patched once, at import, before any shader compiles.
import * as THREE from "three";

const QS = new URLSearchParams(location.search);
const VOGEL = "vogelDiskSample( 0, 5, phi )";
const VOGEL_END = ") * 0.2;";

function tap(x: number, y: number) {
  return `texture( shadowMap, vec3( shadowCoord.xy + vec2( ${x}.0, ${y}.0 ) * radius, shadowCoord.z ) )`;
}
function gridFilter(offs: number[]) {
  const taps = offs.flatMap((y) => offs.map((x) => tap(x, y))).join(" +\n");
  const grid = `( ${taps} ) * ( 1.0 / ${offs.length * offs.length}.0 )`;
  return `if ( shadowRadius < 0.01 ) shadow = ${tap(0, 0)}; else shadow = ${grid};`;
}
function patchShadowFilter() {
  const src = THREE.ShaderChunk.shadowmap_pars_fragment;
  const at = src.indexOf(VOGEL);
  const start = src.lastIndexOf("shadow = (", at);
  const end = src.indexOf(VOGEL_END, at) + VOGEL_END.length;
  if (at <= 0 || start <= 0 || end <= start) return;
  const offs = QS.get("pcf") === "9" ? [-1, 0, 1] : [-1, 1];
  THREE.ShaderChunk.shadowmap_pars_fragment = src.slice(0, start) + gridFilter(offs) + src.slice(end);
}
if (QS.get("pcf") !== "vogel") patchShadowFilter();

/** the shadow radius for a soft or hard setting (?shr overrides) */
export function shadowRadius(soft: boolean) {
  if (QS.has("shr")) return Number(QS.get("shr"));
  if (!soft) return 0;
  if (QS.get("pcf") === "vogel") return 3;
  return QS.get("pcf") === "9" ? 1.5 : 1.1;
}
