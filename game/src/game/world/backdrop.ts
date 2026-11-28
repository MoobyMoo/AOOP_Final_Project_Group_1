// The land past the playable edge (organic coast pass, 2026-11-16). Moo: "the map still looks like rectangles";
// the lead: "out-of-bounds terrain should continue beyond the border, so the world doesn't end on a straight line
// from the gameplay camera". The edge dressing (dress.ts dressEdges) is a 16 u band of real kit trees on the berm;
// past it the terrain now rolls on into hills (terrain.ts). This covers those hills in canopy: round, faceted crowns
// packed shoulder to shoulder, olive to deep green, so from the game camera the jungle runs on out of frame and from
// overhead (the M map's capture) it reads as forest mass, the way Duckov's Ground Zero frames read
// (research/duckov-footage m-map: dense round canopy clumps). Visual only: nothing here is walkable, so no
// colliders. Instanced per 64 u block so whole blocks frustum-cull; no shadow casting (the map pass shades them
// from depth, the sun's map stays the play space's). Built once at load.
import * as THREE from "three";
import { overDist } from "./grid-outline";
import { terrainHeight, SEA_Y } from "./terrain-height";
import { fbm } from "./noise";
import { patch } from "../render/shading";
import { UNDER_X } from "./map/outline";
import { inSlice } from "./forest";
import { roadDist } from "./grid";
import { LEVEL_PALETTE } from "./level-palette";
import type { EdgeKind } from "./map/types";

/** the canopy's layout (looks only, tuned by eye at the gameplay camera and on the map) */
const CANOPY = {
  /** instancing block (u) and the jittered sampling grid: its step and extent */
  block: 64,
  step: 2.6,
  x0: -194,
  z0: -140,
  z1: 176,
  eastGap: 2,
  /** where the crowns start past a cliff or a jungle edge (u): the kit trees own the first 6-7 u, and the crowns
   *  fade in over `fadeIn` u as the kit thins out (the overlap hides the seam) */
  cliffStart: 5.5,
  jungleStart: 1.2,
  /** a crown's centre stands at least this share of its radius in from a jungle edge */
  overhang: 0.9,
  /** ... and at least this share of its radius from any road's edge */
  roadKeep: 0.8,
  /** ... and no road may come within camClear u of the point this share of its radius behind it, seen from the
   *  camera */
  camKeep: 1.1,
  camClear: 0.6,
  fadeIn: 1.5,
  keepBase: 0.8,
  /** never in water, and clearings where a slow noise dips (`gap` keeps a few crowns in them) */
  dryAbove: 0.3,
  clearFreq: 0.045,
  clear: 0.33,
  gap: 0.35,
  /** crown radius: base, spread, and a bump far out (past `farBand` u) */
  radius: 1.9,
  radiusRange: 1.5,
  far: 0.5,
  farBand: 14,
  /** the crown's centre over the ground, as a share of its radius; its squash and the lean jitter */
  lift: 0.55,
  squash: 0.72,
  squashRange: 0.18,
  depth: 0.9,
  depthRange: 0.2,
  tiltX: 0.5,
  tiltZ: 0.4,
  /** shade jitter */
  value: 0.92,
  valueRange: 0.16,
};
/** the canopy's greens: world/level-palette.ts (a step darker than the open turf, so a wall reads as one dark mass) */
const GREENS = LEVEL_PALETTE.wallCrowns.map((c) => new THREE.Color(c));
/** per crown, packed: x, y, z, radius, and two jitters (shade and lean) */
const STRIDE = 6;
export type BackdropStats = { crowns: number; blocks: number; tris: number };

/** a crown at (x, z) or null, from its rolls: r (keep), sc (size); `info` holds the nearest edge's kind */
function crownAt(x: number, z: number, r: number, sc: number, info: { kind: EdgeKind | "cave" }) {
  const d = overDist(x, z, info);
  if (d > -1) return null;
  const band = -d;
  const k = info.kind;
  if (k === "coast" || k === "river") return null;
  const rad = CANOPY.radius + sc * CANOPY.radiusRange + (band > CANOPY.farBand ? CANOPY.far : 0);
  // a crown sits back from the edge by part of its own radius, so it overhangs a trail's mouth without closing it
  const start = k === "cliff" ? CANOPY.cliffStart : Math.max(CANOPY.jungleStart, rad * CANOPY.overhang);
  if (band < start) return null;
  // and never leans its bulk over a road or a trail: the road's edge stays crisp and a trail's mouth stays open
  if (roadDist(x, z) < rad * CANOPY.roadKeep) return null;
  // nor stands so close on the camera's side of one (it sits south-south-west) that its top hides the road behind it
  const back = rad * CANOPY.camKeep;
  if (roadDist(x + 0.5 * back, z - 0.87 * back) < CANOPY.camClear) return null;
  const fade = THREE.MathUtils.smoothstep(band, start, start + CANOPY.fadeIn);
  if (r > CANOPY.keepBase + (1 - CANOPY.keepBase) * fade) return null;
  const y0 = terrainHeight(x, z);
  if (y0 < SEA_Y + CANOPY.dryAbove) return null;
  // clearings and thick stands: a slow noise thins the canopy in patches so the mass has shape, not a carpet. Not
  // inside the play area: there a gap in the crowns reads as a way through (Moo, 2026-11-28)
  const patchy = fbm(x * CANOPY.clearFreq + 3, z * CANOPY.clearFreq - 11);
  if (!inSlice(x, z) && patchy < CANOPY.clear && r > CANOPY.gap) return null;
  return { y: y0 + rad * CANOPY.lift, rad };
}
/** every crown, packed per instancing block; the rolls come from the world seed, six per grid point, always */
function layout(seed: number) {
  let s = (seed * 9301 + 49297) % 233280;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const info = { kind: "jungle" as EdgeKind | "cave" };
  const per = new Map<string, number[]>();
  const C = CANOPY;
  for (let gz = C.z0; gz < C.z1; gz += C.step) {
    for (let gx = C.x0; gx < UNDER_X - C.eastGap; gx += C.step) {
      const x = gx + rnd() * C.step;
      const z = gz + rnd() * C.step;
      const r = rnd();
      const sc = rnd();
      const c = rnd();
      const tilt = rnd();
      const crown = crownAt(x, z, r, sc, info);
      if (!crown) continue;
      const key = `${Math.floor(x / C.block)},${Math.floor(z / C.block)}`;
      (per.get(key) ?? per.set(key, []).get(key)!).push(x, crown.y, z, crown.rad, c, tilt);
    }
  }
  return per;
}
/** one block's crowns as an instanced mesh */
function blockMesh(a: number[], geo: THREE.BufferGeometry, mat: THREE.Material) {
  const C = CANOPY;
  const n = a.length / STRIDE;
  const im = new THREE.InstancedMesh(geo, mat, n);
  im.name = "backdrop";
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const col = new THREE.Color();
  const at = new THREE.Vector3();
  const size = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const o = i * STRIDE;
    const rad = a[o + 3];
    const c = a[o + 4];
    const t = a[o + 5];
    e.set((t - 0.5) * C.tiltX, t * 6.28, (c - 0.5) * C.tiltZ);
    q.setFromEuler(e);
    size.set(rad, rad * (C.squash + t * C.squashRange), rad * (C.depth + c * C.depthRange));
    m4.compose(at.set(a[o], a[o + 1], a[o + 2]), q, size);
    im.setMatrixAt(i, m4);
    col.copy(GREENS[Math.floor(c * GREENS.length) % GREENS.length]).multiplyScalar(C.value + t * C.valueRange);
    im.setColorAt(i, col);
  }
  im.computeBoundingSphere();
  im.receiveShadow = true;
  im.castShadow = false;
  return im;
}
export function buildBackdrop(scene: THREE.Scene, seed = 4242): BackdropStats {
  const per = layout(seed);
  const geo = new THREE.IcosahedronGeometry(1, 1).toNonIndexed();
  geo.computeVertexNormals();
  const base = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.92, flatShading: true });
  const mat = patch(base, { rim: 0.18 });
  let crowns = 0;
  for (const [, a] of per) {
    scene.add(blockMesh(a, geo, mat));
    crowns += a.length / STRIDE;
  }
  return { crowns, blocks: per.size, tris: crowns * (geo.attributes.position.count / 3) };
}
