// The raid world's side of the graphics presets (render/graphics.ts): grass density, which statics cast sun shadows,
// cloud shadows and the particle cap. Stage-side settings (resolution, shadow map, post) live in render/stage.ts.
import * as THREE from "three";
import { onGfx } from "./graphics";
import { U, CLOUD } from "./shading";
import { G } from "../core/state";
import { fxLimits } from "../../fx";
import { shadowCut } from "./three_patches";

/** how many tufts a grass mesh draws at a density; the tufts were scattered in random order inside each chunk
 *  (world/dress.ts buildGrass), so drawing the first share thins them evenly */
export function grassCount(full: number, density: number) {
  return Math.max(0, Math.round(full * density));
}

/** a merged chunk's low pieces: the dress pass tags only tall pieces (trees, walls, buildings) with aObj */
function lowChunkMeshes(chunk: THREE.Object3D, out: THREE.Mesh[]) {
  for (const c of chunk.children) {
    const m = c as THREE.Mesh;
    if (m.isMesh && m.castShadow && !m.geometry.attributes.aObj) out.push(m);
  }
}

/** call once after the raid world is built (core/raid.ts buildRaidWorld) */
export function bindWorldGfx(scene: THREE.Scene) {
  const grass: THREE.InstancedMesh[] = [];
  const low: THREE.Mesh[] = [];
  for (const o of scene.children) {
    const im = o as THREE.InstancedMesh;
    if (o.name === "grass" && im.isInstancedMesh) {
      im.userData.fullCount = im.count;
      grass.push(im);
    }
    if (o.name === "chunk") lowChunkMeshes(o, low);
  }
  onGfx((g) => {
    for (const im of grass) im.count = grassCount(im.userData.fullCount, g.grass);
    for (const m of low) m.castShadow = g.smallCasters;
    shadowCut.small = !g.smallCasters;
    if (G.scene !== "bunker") U.uCloud.value = g.clouds ? CLOUD : 0;
    fxLimits.max = g.vfx;
  });
}
