// The raid world's side of the graphics presets (render/graphics.ts): grass density, which statics cast sun shadows,
// cloud shadows and the particle cap. Stage-side settings (resolution, shadow map, post) live in render/stage.ts.
import * as THREE from "three";
import { onGfx } from "./graphics";
import { U, CLOUD } from "./shading";
import { G } from "../core/state";
import { fxLimits } from "../../fx";
import { shadowCut } from "./cull";

/** call once after the raid world is built (core/raid.ts buildRaidWorld) */
export function bindWorldGfx(scene: THREE.Scene) {
  const grass: THREE.InstancedMesh[] = [], small: THREE.Mesh[] = [];
  for (const o of scene.children) {
    if (o.name === "grass" && (o as THREE.InstancedMesh).isInstancedMesh) { const im = o as THREE.InstancedMesh; im.userData.fullCount = im.count; grass.push(im); }
    // a merged chunk's low pieces (rocks, crates, flowers, props: the dress pass tags only tall pieces with aObj for the
    // see-through) stop casting at Low; trees, walls and buildings keep their shadows
    if (o.name === "chunk") o.children.forEach((c) => { const m = c as THREE.Mesh; if (m.isMesh && m.castShadow && !m.geometry.attributes.aObj) small.push(m); });
  }
  onGfx((g) => {
    // the tufts were scattered in random order inside each chunk, so drawing the first share thins them evenly
    for (const im of grass) im.count = Math.max(0, Math.round(im.userData.fullCount * g.grass));
    for (const m of small) m.castShadow = g.smallCasters;
    shadowCut.small = !g.smallCasters; // and every small mesh (render/cull.ts 7)
    if (G.scene !== "bunker") U.uCloud.value = g.clouds ? CLOUD : 0;
    fxLimits.max = g.vfx;
  });
}
