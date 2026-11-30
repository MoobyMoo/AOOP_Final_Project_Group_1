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

const grassMeshes: THREE.InstancedMesh[] = [];
/** look v2 (?gfall=near,far in u, 6 to 18 by default; the dense thin grass costs most where the whole view is
 *  turf): chunks draw every
 *  tuft within `near` of the view's focus and thin to FALLOFF_MIN of them at `far`. The tufts are in random order, so
 *  a shorter count thins evenly. Called per frame by core/raid-render.ts; no allocation */
const FALLOFF = (new URLSearchParams(location.search).get("gfall") ?? "6,18").split(",").map(Number);
const FALLOFF_MIN = 0.35;
export const GRASS_FALLOFF_ON = FALLOFF.length === 2;
export function grassFalloff(x: number, z: number) {
  const [near, far] = FALLOFF;
  for (const im of grassMeshes) {
    const c = im.boundingSphere!.center;
    const k = Math.min(1, Math.max(0, (Math.hypot(c.x - x, c.z - z) - near) / (far - near)));
    im.count = Math.round((im.userData.shareCount as number) * (1 - (1 - FALLOFF_MIN) * k));
  }
}

/** call once after the raid world is built (core/raid.ts buildRaidWorld) */
export function bindWorldGfx(scene: THREE.Scene) {
  const grass = grassMeshes;
  grass.length = 0;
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
    for (const im of grass) {
      im.userData.shareCount = grassCount(im.userData.fullCount, g.grass);
      im.count = im.userData.shareCount;
    }
    for (const m of low) m.castShadow = g.smallCasters;
    shadowCut.small = !g.smallCasters;
    if (G.scene !== "bunker") U.uCloud.value = g.clouds ? CLOUD : 0;
    fxLimits.max = g.vfx;
  });
}
