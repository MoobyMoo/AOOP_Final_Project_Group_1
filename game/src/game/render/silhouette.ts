// The hidden hero's silhouette (Duckov footage NloRvSN2O0I 10:26 under the watchtower, 19:30 behind the concrete
// wall, 12:21 behind the house wall: research/look/seethrough/FINDINGS.md). Duckov never cuts a wall, a tower or a
// crate to show the duck: where something stands in front of him he is drawn as a cyan stipple, brighter along his
// outline, and the thing in front stays whole.
// Ours: one more draw of the hero's body, sharing its geometry and skeleton, that passes only where the scene is
// nearer the camera than he is (depth test GREATER, no depth write). Opaque stipple, no blending. It draws after the
// world and before the hero himself (RENDER_ORDER), so the hero overwrites it wherever he is in view and his far arm
// never stipples his own chest. Wearables and the gun are not copied: the silhouette reads as the body (as the dash
// afterimages do, actors/dash.ts).
import * as THREE from "three";

/** opaque draw order: the world is 0, the silhouette 1, the hero's own meshes 2 */
export const RENDER_ORDER = { silhouette: 1, hero: 2 };
/** the stipple colour (footage 10:26: a light cyan, about #5fd0e6 on the dots) */
const COLOR = new THREE.Color("#5fd8f0");
/** how much nearer than the hero (u, along the view ray) the thing in front must be. Grass blades at his feet and
 *  his own gun are inside it, a wall he leans on is not */
const NEARER_U = 0.3;
/** stipple cell at 1080p (footage: dots on a 3 px pitch = a 2x2 pattern of 1.5 px cells) */
const CELL_PX = 1.5;
/** the share of cells lit inside the body and along the outline */
const FILL = { inside: 0.3, outline: 0.8 };
const uCell = { value: 1 };

const material = new THREE.MeshMatcapMaterial({ color: COLOR, fog: false });
material.depthFunc = THREE.GreaterDepth;
material.depthWrite = false;
material.toneMapped = false;
material.onBeforeCompile = (sh) => {
  sh.uniforms.uSilCell = uCell;
  // nearer along the view ray: the screen position does not move
  sh.vertexShader = sh.vertexShader.replace(
    "#include <project_vertex>",
    `#include <project_vertex>
  mvPosition.xyz *= 1.0 - ${NEARER_U.toFixed(2)} / max(length(mvPosition.xyz), 1.0);
  gl_Position = projectionMatrix * mvPosition;`,
  );
  sh.fragmentShader = sh.fragmentShader
    .replace("#include <common>", "#include <common>\nuniform float uSilCell;")
    .replace(
      "#include <dithering_fragment>",
      `#include <dithering_fragment>
  float silRim = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));
  float silFill = mix(${FILL.inside.toFixed(2)}, ${FILL.outline.toFixed(2)}, smoothstep(0.35, 0.8, silRim));
  vec2 silCell = mod(floor(gl_FragCoord.xy / uSilCell), 2.0);
  float silThreshold = (silCell.x * 2.0 + silCell.y * 3.0 - silCell.x * silCell.y * 4.0 + 0.5) / 4.0; // 2x2 ordered
  if (silFill < silThreshold) discard;
  gl_FragColor = vec4(diffuse * mix(0.8, 1.25, silRim), 1.0);`,
    );
};
material.customProgramCacheKey = () => "herosil1";

/** a silhouette mesh for a rig body: add it beside the body, under the same parent */
export function silhouetteOf(body: THREE.SkinnedMesh): THREE.SkinnedMesh {
  const mesh = new THREE.SkinnedMesh(body.geometry, material);
  mesh.bind(body.skeleton, body.bindMatrix);
  mesh.bindMode = body.bindMode;
  mesh.morphTargetInfluences = body.morphTargetInfluences;
  mesh.morphTargetDictionary = body.morphTargetDictionary;
  mesh.name = "heroSilhouette";
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = RENDER_ORDER.silhouette;
  return mesh;
}
/** call when the drawing buffer changes height: the stipple keeps its footage size */
export function sizeSilhouette(bufferHeight: number) {
  uCell.value = Math.max(1, Math.round((CELL_PX * bufferHeight) / 1080));
}
