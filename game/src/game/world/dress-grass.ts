// The grass tufts over the open ground (buildGrass). Split from world/dress.ts (code-health C).
import * as THREE from "three";
import { edgeDist } from "./grid-outline";
import { grassColor, turfAt } from "./terrain";
import { groundHeight } from "./terrain-height";
import { GROUND_LOOK } from "./terrain-shader";
import { BOUNDS, UNDER_X } from "./map/outline";
import { GRASS_LOOK, patch } from "../render/shading";
import { fbm } from "./noise";
import { CH } from "./dress-pieces";

/** the ground's desaturation applied to a tuft colour (linear, luminance kept), so tufts match the turf they grow
 *  from */
const desat = (c: THREE.Color, k: number) => {
  const l = c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
  c.setRGB(l + (c.r - l) * k, l + (c.g - l) * k, l + (c.b - l) * k);
};
// ------------------------------ grass: instanced tufts per chunk, root colour = ground colour, wind + push (L1 shader)
/** noGrass(x, z): true where a floor or a deck covers the ground (building footprints) */
export function buildGrass(
  scene: THREE.Scene,
  rng: () => number,
  tuft: THREE.BufferGeometry,
  noGrass: (x: number, z: number) => boolean = () => false,
) {
  const per = new Map<string, number[][]>();
  const W = BOUNDS.maxX - BOUNDS.minX,
    H = BOUNDS.maxZ - BOUNDS.minZ,
    samples = Math.round(W * H * 3.4 * GRASS_LOOK.dense);
  // Turf runs at full density right up to its edge and a fringe of smaller tufts spills 0.3 to 0.6 u onto the bare
  // ground (Duckov ref_291: a crisp grass edge with tufts over the dirt). One unit of turf mask is 2.4 u of ground.
  const SPILL = 0.24;
  for (let i = 0; i < samples; i++) {
    const x = BOUNDS.minX + rng() * W,
      z = BOUNDS.minZ + rng() * H;
    if (x > UNDER_X - 8) continue;
    const d = edgeDist(x, z);
    if (d < 0.4) continue;
    const t = turfAt(x, z);
    if (t < 0.5 - SPILL) continue;
    const rim = t < 0.72,
      dens = fbm(x * 0.1 + 3, z * 0.1),
      patchy = fbm(x * 0.037 + 17, z * 0.037 - 5);
    // density varies by patches as well as by clump (G1.5 council, g05)
    if (!rim && !GRASS_LOOK.fine && dens < 0.44 + (0.5 - patchy) * 0.16) continue;
    // the fringe thins out as it leaves the turf
    if (rim && rng() > (t < 0.5 ? 0.3 + ((t - 0.5 + SPILL) / SPILL) * 0.5 : 0.92)) continue;
    const edgeK = THREE.MathUtils.smoothstep(d, 0.4, 2.2);
    if (rng() > edgeK) continue; // thin out toward the world edge
    if (noGrass(x, z) || groundHeight(x, z) < -0.06) continue; // not on floors, not under water
    // +-20 percent per tuft (a hash: the rng sequence stays as it was)
    const jit = 0.8 + 0.4 * (Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1);
    const size =
      (t < 0.5 ? 0.5 + ((t - 0.5 + SPILL) / SPILL) * 0.35 : rim ? 0.85 + dens * 0.5 : 0.7 + dens * 0.9) * jit;
    const key = `${Math.floor(x / CH)},${Math.floor(z / CH)}`;
    (per.get(key) ?? per.set(key, []).get(key)!).push([x, z, size * (0.6 + edgeK * 0.4)]);
  }
  const side = GRASS_LOOK.fine ? THREE.DoubleSide : THREE.FrontSide;
  const mat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side }), {
    rim: 0.25,
    grass: true,
  });
  const m = new THREE.Matrix4(),
    c = new THREE.Color();
  let total = 0;
  for (const [, spots] of per) {
    const im = new THREE.InstancedMesh(tuft, mat, spots.length);
    im.name = "grass";
    spots.forEach(([x, z, s], i) => {
      m.makeScale(s, s * (0.6 + rng() * 0.8), s).setPosition(x, groundHeight(x, z), z);
      im.setMatrixAt(i, m);
      grassColor(x, z, c);
      c.multiplyScalar(1.04);
      desat(c, GROUND_LOOK.tsat.value);
      c.multiplyScalar(GROUND_LOOK.tval.value);
      c.r *= GROUND_LOOK.ttint.value.x;
      c.g *= GROUND_LOOK.ttint.value.y;
      c.b *= GROUND_LOOK.ttint.value.z;
      im.setColorAt(i, c);
    });
    im.computeBoundingSphere();
    im.receiveShadow = true;
    scene.add(im);
    total += spots.length;
  }
  return total;
}
