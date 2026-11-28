// The ghost layer of the tall plants (render/cutout.ts, 1 at the top): each batch of tall plants has a second mesh
// that draws only what the see-through is fading, blended, with the transparent things. It shares the batch's vertex
// buffers and adds an index that lists just the plants that can fade this frame, so the layer costs one draw call per
// batch near the hero or the aim point, those few plants' triangles, and nothing anywhere else.
import * as THREE from "three";
import { CUT, plantMayFade, type PlantBounds } from "../render/cutout";

/** where the layer draws among the transparent things: over the water (2), its foam (3) and the ground decals (1),
 *  under the bullets (6), the laser (7) and the markers above them */
const GHOST_ORDER = 4;
/** a batch further than this from both targets (u, from its bounding sphere) can't hold a fading plant: the clearing
 *  reaches 7.5 u on the ground and a 9 u tree leans 9 u toward the camera at 45 degrees */
const REACH = 20;
/** a plant piece in a batch: its bounds, and its vertices in the batch's buffers */
export type GhostPlant = PlantBounds & { start: number; count: number };
type Ghost = {
  mesh: THREE.Mesh;
  plants: GhostPlant[];
  ball: THREE.Sphere;
  /** which plants the index lists now */
  listed: Uint8Array;
};
const ghosts: Ghost[] = [];

/** the ghost mesh for a batch's solid mesh: add it beside the solid one */
export function ghostOf(solid: THREE.Mesh, material: THREE.Material, plants: GhostPlant[]): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(solid.geometry.attributes)) geometry.setAttribute(name, attribute);
  solid.geometry.computeBoundingSphere();
  geometry.boundingSphere = solid.geometry.boundingSphere!.clone();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "plant-ghost";
  mesh.renderOrder = GHOST_ORDER;
  mesh.castShadow = false; // the solid layer keeps the whole plant's shadow (its depth pass ignores the clearing)
  mesh.receiveShadow = solid.receiveShadow;
  mesh.visible = false;
  ghosts.push({ mesh, plants, ball: geometry.boundingSphere, listed: new Uint8Array(plants.length) });
  return mesh;
}
/** a new world is being built: forget the last one's batches */
export function clearGhosts() {
  ghosts.length = 0;
}
function near(ball: THREE.Sphere, T: THREE.Vector3) {
  return T.y > -500 && Math.hypot(ball.center.x - T.x, ball.center.z - T.z) < ball.radius + REACH;
}
/** mark the plants that can fade; returns how many vertices they have, or -1 if the marks did not change */
function mark(cam: THREE.Vector3, g: Ghost) {
  let changed = false;
  let vertices = 0;
  for (let i = 0; i < g.plants.length; i++) {
    const fades = plantMayFade(cam, g.plants[i]) ? 1 : 0;
    if (fades !== g.listed[i]) changed = true;
    g.listed[i] = fades;
    if (fades) vertices += g.plants[i].count;
  }
  return changed || !g.mesh.geometry.index ? vertices : -1;
}
/** rewrite the batch's index to the marked plants. The index buffer is made the first time a batch fades and grows by
 *  doubling: most batches never fade, and sizing each for all of its plants would cost 4 bytes a vertex of the world */
function list(g: Ghost, vertices: number) {
  const geometry = g.mesh.geometry;
  let index = geometry.index;
  if (!index || index.count < vertices) {
    const room = Math.max(vertices, (index?.count ?? 0) * 2);
    index = new THREE.BufferAttribute(new Uint32Array(room), 1);
    index.setUsage(THREE.DynamicDrawUsage);
    geometry.setIndex(index);
  }
  const array = index.array as Uint32Array;
  let at = 0;
  for (let i = 0; i < g.plants.length; i++) {
    if (!g.listed[i]) continue;
    const { start, count } = g.plants[i];
    for (let v = 0; v < count; v++) array[at++] = start + v;
  }
  index.needsUpdate = true;
  geometry.setDrawRange(0, at);
}
/** per raid frame, after updateCutout and updateCapsules, with the camera's position: each batch near a target draws
 *  the plants that can fade */
export function updateGhosts(cam: THREE.Vector3) {
  for (let i = 0; i < ghosts.length; i++) {
    const g = ghosts[i];
    if (!near(g.ball, CUT.uHeroW.value) && !near(g.ball, CUT.uAimW.value)) {
      g.mesh.visible = false;
      continue;
    }
    const vertices = mark(cam, g);
    if (vertices > 0) list(g, vertices);
    // nothing fades any more: empty the list, or the next frame (marks unchanged) would draw the old one again
    else if (vertices === 0) g.mesh.geometry.setDrawRange(0, 0);
    g.mesh.visible = g.mesh.geometry.index !== null && g.mesh.geometry.drawRange.count > 0;
  }
}
