// The sea's water (organic coast pass, 2026-11-16). It was one plane from z 108 south: a ruler-straight waterline
// whatever the coast did, with dry sea bed showing where the land stepped back (the cove's west side). The water now
// covers the cells the flood in terrain.ts reaches from the open sea, as one mesh, then open planes past the height
// field. Each vertex takes its colour from the depth under it: clear turquoise over the wading shelf, deep blue past
// the drop (Moo: the shallows give a clear cue where deep water starts). Built once at load (world.ts).
import * as THREE from "three";
import { patch } from "../render/shading";
import { seaMask, SWIM_DEPTH } from "./terrain";
import { SEA_GRID, SEA_Y, DEEP_Y, terrainHeight } from "./terrain-height";

/** the water's look: shallow and deep colours, and the depth band (u either side of SWIM_DEPTH) they blend over */
const SEA_LOOK = {
  shallow: "#4fc2c0",
  deep: "#2a6f93",
  blendBelow: 0.14,
  blendAbove: 0.3,
  /** 0.9 -> 0.8 (G1 council): the shallows show their sand, the water deepens away from the shore */
  opacity: 0.8,
  roughness: 0.4,
  /** how far the open planes run past the field (u) */
  far: 700,
};
const smooth = THREE.MathUtils.smoothstep;

/** the flooded cells as one indexed mesh, coloured by depth per vertex */
function seaGeometry() {
  const S = SEA_GRID;
  const mask = seaMask();
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const vi = new Map<number, number>();
  const shallow = new THREE.Color(SEA_LOOK.shallow);
  const deep = new THREE.Color(SEA_LOOK.deep);
  const c = new THREE.Color();
  const vert = (gi: number, gj: number) => {
    const key = gj * (S.nx + 1) + gi;
    const known = vi.get(key);
    if (known !== undefined) return known;
    const x = S.x0 + gi * S.cell;
    const z = S.z0 + gj * S.cell;
    const floor = x >= S.openX && z >= S.openZ ? DEEP_Y : terrainHeight(x, z);
    const k = smooth(SEA_Y - floor, SWIM_DEPTH - SEA_LOOK.blendBelow, SWIM_DEPTH + SEA_LOOK.blendAbove);
    c.copy(shallow).lerp(deep, k);
    const v = pos.length / 3;
    pos.push(x, SEA_Y, z);
    col.push(c.r, c.g, c.b);
    vi.set(key, v);
    return v;
  };
  for (let j = 0; j < S.nz; j++) {
    for (let i = 0; i < S.nx; i++) {
      if (!mask[j * S.nx + i]) continue;
      const a = vert(i, j);
      const b = vert(i + 1, j);
      const cc = vert(i + 1, j + 1);
      const d = vert(i, j + 1);
      idx.push(a, d, b, b, d, cc);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.setAttribute(
    "normal",
    new THREE.Float32BufferAttribute(
      pos.map((_, k) => (k % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  g.computeBoundingSphere();
  return g;
}
function waterMaterial(color: string, vertexColors: boolean) {
  const m = new THREE.MeshStandardMaterial({
    color,
    vertexColors,
    roughness: SEA_LOOK.roughness,
    transparent: true,
    opacity: SEA_LOOK.opacity,
  });
  return patch(m, { rim: 0, water: true });
}
/** a flat open-water plane from (x0, z0) to (x1, z1) */
function openPlane(scene: THREE.Scene, mat: THREE.Material, x0: number, x1: number, z0: number, z1: number) {
  const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
  g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, mat);
  m.position.set((x0 + x1) / 2, SEA_Y, (z0 + z1) / 2);
  m.receiveShadow = true;
  m.name = "water";
  scene.add(m);
}
/** the sea: the flooded cells, then open water south of the field and east of it past the drawn tiles */
export function buildSea(scene: THREE.Scene) {
  const S = SEA_GRID;
  const sea = new THREE.Mesh(seaGeometry(), waterMaterial("#ffffff", true));
  sea.receiveShadow = true;
  sea.name = "water";
  sea.userData.sea = true; // glitch.ts tests only the cells this mesh covers
  scene.add(sea);
  const open = waterMaterial(SEA_LOOK.deep, false);
  const zEnd = S.z0 + S.nz * S.cell;
  const far = SEA_LOOK.far;
  openPlane(scene, open, -far, far, zEnd, far);
  openPlane(scene, open, S.x0 + S.nx * S.cell, far, S.openZ, zEnd);
}
