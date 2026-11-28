// The dressing's pieces: placing kit pieces into chunked batches (addPieces), each placed object's record for the
// glitch and level tools, and the palm crowns. Split from world/dress.ts (code-health C).
import * as THREE from "three";
import type { KitPiece, MatId, Placed } from "../contracts";
import { KIT_LOOK, M } from "./kitutil";
import { groundHeight } from "./terrain-height";
import { OBJ_SCALE, type PlantBounds } from "../render/cutout";

// ---------------------------------------------------------------- chunk store
export const CH = 16;
export const chunks = new Map<string, Map<string, THREE.BufferGeometry[]>>();
/** the tall plant pieces of each batch ("chunk key|material"), for the see-through's ghost layer (plant-ghosts.ts) */
export const plantBounds = new Map<string, PlantBounds[]>();
const tmpM = new THREE.Matrix4();
/** glitch hunt (?glitch=1 only): every piece that goes into the chunks, with the thing it belongs to, so
 *  src/game/dev/glitch.ts can test bounds against the ground, the floors and each other (G1.5-12). Off in play. */
export type PieceOwner = {
  src: "placed" | "scatter" | "edge" | "forest" | "house" | "prop";
  k: string;
  x: number;
  z: number;
  yaw: number;
  s: number;
  id?: string;
  p?: Placed;
};
export const pieceRec = {
  on: typeof location !== "undefined" && /[?&]glitch\b/.test(location.search),
  owner: null as PieceOwner | null,
  list: [] as { o: PieceOwner; geo: THREE.BufferGeometry; m: THREE.Matrix4; mat: MatId; tall: boolean }[],
};
/** add one piece to its chunk at a world transform (y defaults to just under the ground, so bases embed) */
function addPiece(p: KitPiece, x: number, z: number, yaw: number, s = 1, y?: number, tilt?: THREE.Quaternion) {
  if (tilt)
    tmpM.compose(
      tv.set(x, y ?? groundHeight(x, z) - 0.04, z),
      tq.setFromAxisAngle(UP, yaw).premultiply(tilt),
      ts.setScalar(s),
    );
  else tmpM.copy(M(x, y ?? groundHeight(x, z) - 0.04, z, 0, yaw, 0, s));
  const geo = p.geo.clone().applyMatrix4(tmpM);
  // only tall plants are cleared by the see-through (render/cutout.ts): they batch apart, with their own material.
  // Tall structures are never cut, so they batch with everything else
  // A plant's trunk and crown go in one batch (the foliage material; the trunk's own rim and roughness ride on its
  // vertices), which halves the plants' draw calls and pays for the fading layer's
  const plant = p.tall && !!p.veg && p.mat !== "emissive";
  const key = `${Math.floor(x / CH)},${Math.floor(z / CH)}`;
  if (plant && p.mat !== "emissive") tagPlant(geo, x, y ?? groundHeight(x, z) - 0.04, z, p.mat, `${key}|${PLANT_MAT}`);
  if (pieceRec.on && pieceRec.owner)
    pieceRec.list.push({ o: pieceRec.owner, geo: p.geo, m: tmpM.clone(), mat: p.mat, tall: p.tall });
  const sub = plant ? `${PLANT_MAT}|1` : `${p.mat}|0`;
  const c = chunks.get(key) ?? chunks.set(key, new Map()).get(key)!;
  (c.get(sub) ?? c.set(sub, []).get(sub)!).push(geo);
}
/** the kit material every tall plant batch draws with */
const PLANT_MAT = "foliage" satisfies MatId;
/** a tall plant's base, top and base height on every vertex (aObj, Int16: render/cutout.ts OBJ_SCALE). Every piece of
 *  one plant (trunk, crown) carries the plant's own base, so the see-through clears it as a whole. aKit (2 bytes)
 *  keeps the piece's own look inside the shared batch: its rim light as a share of the batch material's, and its
 *  roughness */
function tagPlant(geo: THREE.BufferGeometry, x: number, y: number, z: number, mat: "matte" | "foliage", batch: string) {
  geo.computeBoundingBox();
  const cl = (v: number) => Math.max(-32767, Math.min(32767, Math.round(v)));
  const box = geo.boundingBox!;
  const top = box.max.y;
  const list = plantBounds.get(batch) ?? plantBounds.set(batch, []).get(batch)!;
  list.push({ x, y, z, top, min: box.min.clone(), max: box.max.clone() });
  const q = [cl(x * OBJ_SCALE[0]), cl(z * OBJ_SCALE[1]), cl(top * OBJ_SCALE[2]), cl(y * OBJ_SCALE[3])];
  const n = geo.attributes.position.count;
  const a = new Int16Array(n * 4);
  for (let i = 0; i < n; i++) a.set(q, i * 4);
  geo.setAttribute("aObj", new THREE.BufferAttribute(a, 4));
  const look = [KIT_LOOK[mat].rim / KIT_LOOK[PLANT_MAT].rim, KIT_LOOK[mat].roughness];
  const kit = new Uint8Array(n * 2);
  for (let i = 0; i < n; i++) kit.set([Math.round(look[0] * 255), Math.round(look[1] * 255)], i * 2);
  geo.setAttribute("aKit", new THREE.BufferAttribute(kit, 2, true));
}
export function addPieces(
  ps: KitPiece[],
  x: number,
  z: number,
  yaw: number,
  s = 1,
  y?: number,
  tilt?: THREE.Quaternion,
) {
  for (const p of ps) addPiece(p, x, z, yaw, s, y, tilt);
}
const tv = new THREE.Vector3(),
  tq = new THREE.Quaternion(),
  ts = new THREE.Vector3();
export const UP = new THREE.Vector3(0, 1, 0);
/** how far a contact shade reaches past a footprint of half size r: it is darkest on the contact line itself, where
 *  the PCF shadow leaves a lit collar, and fades out over about half a metre */
// contact shade reach past the footprint: ~1.15-1.35x (G1 council r2: the 2x halos read as dark rings even on the
// sunlit side)
export const reach = (r: number) => Math.min(0.45, 0.12 + r * 0.12);
// ---------------------------------------------------------------- placed pieces
/** tree crowns (map v6): where each broadleaf tree's foliage sits, so the M map's capture can draw it as a round
 *  canopy clump (ui/maplayers.ts). Palms (wide, flat fronds) and low bushes are left as they are */
export const crowns: { x: number; y: number; z: number; r: number; h: number }[] = [];
/** a crown is foliage topping out above `minTop` u and at least `minAspect` as tall as wide (a palm's fan is flatter);
 *  the clump is drawn at `fill` of the foliage's half-width */
const CROWN = { minTop: 2.4, minAspect: 0.42, fill: 0.92 };
const cbox = new THREE.Box3();
export function crownOf(ps: KitPiece[], x: number, z: number, yaw: number, y0: number) {
  cbox.makeEmpty();
  for (const p of ps) {
    if (p.mat !== "foliage") continue;
    p.geo.computeBoundingBox();
    cbox.union(p.geo.boundingBox!);
  }
  if (cbox.isEmpty()) return;
  const hw = Math.max(cbox.max.x - cbox.min.x, cbox.max.z - cbox.min.z) / 2;
  const hh = (cbox.max.y - cbox.min.y) / 2;
  if (cbox.max.y < CROWN.minTop || hh < hw * CROWN.minAspect) return;
  const cx = (cbox.min.x + cbox.max.x) / 2;
  const cz = (cbox.min.z + cbox.max.z) / 2;
  const c = Math.cos(yaw);
  const sn = Math.sin(yaw);
  const y = y0 + (cbox.min.y + cbox.max.y) / 2;
  crowns.push({ x: x + cx * c + cz * sn, y, z: z - cx * sn + cz * c, r: hw * CROWN.fill, h: hh });
}
/** every object that stands in the world, for the density count (G1-21) and the map screen */
export const objects: { x: number; z: number; k: string; big: boolean }[] = [];
