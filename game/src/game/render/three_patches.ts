// Prototype patches on three's Object3D that cut render-submit cost in every scene (research/perf/PERF_PLAN.md
// changes 4, 5 and 7). None changes a pixel at High. ?perfoff leaves three as it ships (A/B runs, and a fallback).
//  4. Matrix cache. three recomposes each object's matrix from position, rotation and scale every frame, moved or not,
//     and that forces its world matrix and every child's to be multiplied again. updateMatrix() remembers what it
//     composed from and skips both when position, quaternion, scale and parent are unchanged. Removing an object from
//     its parent clears the cache, so a reparented object gets a fresh world matrix; objects with a pivot always
//     recompose. Code that sets a matrix by hand turns matrixAutoUpdate off (actors/dash.ts) and is untouched.
//  5. Shadow depth variants. three draws every sun-shadow caster with one shared MeshDepthMaterial. Skinned rigs with
//     morph targets, instanced bullets and brass, and plain meshes interleave in scene order, so that material's
//     program flips variant over and over, and each flip re-runs three's program lookup (25% of the yard frame's JS in
//     the unminified profile). A skinned, instanced or morphing caster gets its own depth material per variant.
//     Casters whose material needs three's own per-material depth clone (alpha test, displacement, clipping) and any
//     explicit customDepthMaterial are left alone. Same shader, same depth: the shadow map is unchanged.
//  7. Small casters. With shadowCut.small on (Low: render/gfxworld.ts), a mesh under SMALL_R u of world bounding
//     radius (lids, pickups, hats, gun parts) skips the sun shadow pass. Read through the castShadow accessor, so
//     meshes made later in a raid follow the setting; the flag each object was given is kept.
import * as THREE from "three";

export const PERF_OFF = typeof location !== "undefined" && new URLSearchParams(location.search).has("perfoff");
export const shadowCut = { small: false };
const SMALL_R = 0.55;

type Cached = THREE.Object3D & { __mc?: Float64Array; __mp?: THREE.Object3D | null };
type DepthHost = THREE.Object3D & {
  __cdm?: THREE.Material;
  isSkinnedMesh?: boolean;
  isInstancedMesh?: boolean;
  instanceColor?: unknown;
  geometry?: THREE.BufferGeometry;
  material?: THREE.Material | THREE.Material[];
};
type DepthNeeds = THREE.Material & {
  alphaMap?: unknown;
  map?: unknown;
  displacementMap?: unknown;
  displacementScale?: number;
  clippingPlanes?: unknown[] | null;
};
type CastHost = THREE.Object3D & { __cast?: boolean; __r?: number; geometry?: THREE.BufferGeometry };

const compose = THREE.Object3D.prototype.updateMatrix;
const remove = THREE.Object3D.prototype.remove;
const depthVariants = new Map<number, THREE.MeshDepthMaterial>();
const worldScale = new THREE.Vector3();

function sameTransform(o: Cached, c: Float64Array) {
  const p = o.position;
  const q = o.quaternion;
  const s = o.scale;
  const posSame = c[0] === p.x && c[1] === p.y && c[2] === p.z;
  const rotSame = c[3] === q.x && c[4] === q.y && c[5] === q.z && c[6] === q.w;
  return posSame && rotSame && c[7] === s.x && c[8] === s.y && c[9] === s.z;
}
function remember(o: Cached) {
  const c = o.__mc ?? new Float64Array(10);
  o.__mc = c;
  c[0] = o.position.x;
  c[1] = o.position.y;
  c[2] = o.position.z;
  c[3] = o.quaternion.x;
  c[4] = o.quaternion.y;
  c[5] = o.quaternion.z;
  c[6] = o.quaternion.w;
  c[7] = o.scale.x;
  c[8] = o.scale.y;
  c[9] = o.scale.z;
  o.__mp = o.parent;
}
function cachedUpdateMatrix(this: Cached) {
  const c = this.__mc;
  if (c && this.__mp === this.parent && this.pivot === null && sameTransform(this, c)) return;
  compose.call(this);
  remember(this);
}
function forgettingRemove(this: THREE.Object3D, ...objects: THREE.Object3D[]) {
  for (const o of objects) (o as Cached).__mc = undefined;
  return remove.apply(this, objects);
}

function needsOwnDepth(m: DepthNeeds | undefined) {
  if (!m) return false;
  const alphaCut = m.alphaTest > 0 && !!(m.alphaMap || m.map);
  const displaced = !!m.displacementMap && m.displacementScale !== 0;
  const clipped = Array.isArray(m.clippingPlanes) && m.clippingPlanes.length > 0;
  return alphaCut || displaced || clipped || m.alphaToCoverage;
}
function anyNeedsOwnDepth(mat: THREE.Material | THREE.Material[] | undefined) {
  if (!Array.isArray(mat)) return needsOwnDepth(mat as DepthNeeds | undefined);
  for (const m of mat) if (needsOwnDepth(m as DepthNeeds)) return true;
  return false;
}
function variantKey(o: DepthHost, morph: number) {
  const m = o.geometry?.morphAttributes;
  let key = morph << 5;
  if (o.isSkinnedMesh) key |= 1;
  if (o.isInstancedMesh) key |= 2;
  if (o.instanceColor) key |= 4;
  if (m?.normal) key |= 8;
  if (m?.color) key |= 16;
  return key;
}
/** the depth material three's shadow pass should use for this object (undefined = three's shared one) */
export function depthVariant(o: DepthHost): THREE.Material | undefined {
  if (o.__cdm) return o.__cdm;
  const morph = o.geometry?.morphAttributes.position?.length ?? 0;
  if (!o.isSkinnedMesh && !o.isInstancedMesh && !morph) return undefined;
  if (anyNeedsOwnDepth(o.material)) return undefined;
  const key = variantKey(o, morph);
  let d = depthVariants.get(key);
  if (!d) {
    d = new THREE.MeshDepthMaterial();
    depthVariants.set(key, d);
  }
  return d;
}

function worldRadius(o: CastHost) {
  const g = o.geometry!;
  if (!g.boundingSphere) g.computeBoundingSphere();
  o.updateWorldMatrix(true, false);
  worldScale.setFromMatrixScale(o.matrixWorld);
  return (g.boundingSphere?.radius ?? 1) * Math.max(worldScale.x, worldScale.y, worldScale.z);
}
/** whether this object casts a sun shadow right now (its own flag, minus small meshes while shadowCut.small) */
export function castsShadow(o: CastHost): boolean {
  if (!o.__cast || !shadowCut.small || !o.geometry) return !!o.__cast;
  o.__r ??= worldRadius(o);
  return o.__r >= SMALL_R;
}

/** install the patches (once, at import, unless ?perfoff) */
function install() {
  const proto = THREE.Object3D.prototype;
  proto.updateMatrix = cachedUpdateMatrix;
  proto.remove = forgettingRemove;
  Object.defineProperty(proto, "customDepthMaterial", {
    configurable: true,
    set(this: DepthHost, v: THREE.Material | undefined) {
      this.__cdm = v;
    },
    get(this: DepthHost) {
      return depthVariant(this);
    },
  });
  Object.defineProperty(proto, "castShadow", {
    configurable: true,
    set(this: CastHost, v: boolean) {
      this.__cast = v;
    },
    get(this: CastHost) {
      return castsShadow(this);
    },
  });
}
if (!PERF_OFF) install();
