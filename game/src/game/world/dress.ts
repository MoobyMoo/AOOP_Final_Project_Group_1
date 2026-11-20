// Builds the raid world's static scenery from the map (map v3): every placed piece (grove.ts + the rule scatter)
// becomes kit geometry, the world edge is dressed by rule (dense foliage on the berm, rock under the cliffs, cave
// rock round the grotto), and the grass is instanced. Everything is collected as KitPieces into 16 u chunks and
// merged into one mesh per (material, tall) per chunk, so the draw-call budget holds (advisor G1 items 3, 32, 37).
// Collision is not decided here: grid.ts builds it from the same placed list (map/colliders.ts).
import * as THREE from "three";
import { standIn } from "./landmarks";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { KitPiece, MatId, Placed } from "../contracts";
import { mergePieces, kitMaterial } from "./kitutil";
import { isUnder } from "./grid-path";
import { groundHeight, meshHeight, meshHeightMax, POOL_Y } from "./terrain-height";
import { withCutout } from "../render/cutout";
import { naturePiece, natureTypes, waterfall } from "./kit_nature";
import * as K from "./kit_build";
import { PieceOwner, UP, addPieces, chunks, crownOf, objCode, objects, pieceRec, tagWith } from "./dress-pieces";
import { contact, dressGround, shade } from "./dress-ground";

export type Builder = (rng: () => number, s: number) => KitPiece[];
/** a tall asset's moving parts (Gull Point's lamp, the beacon's fire and flag, the SOS mast's shirt) see-through with
 *  its body: each part mesh takes the cutout material and the body's own aObj, so a lamp never hangs in the air over
 *  a tower the cut has dithered away (wave-1 wiring: the code stand-ins had no moving parts) */
function cutPartsWithBody(root: THREE.Object3D, pieces: KitPiece[]) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3(),
    part = new THREE.Box3();
  for (const p of pieces) {
    if (!p.tall) continue;
    p.geo.computeBoundingBox();
    box.union(part.copy(p.geo.boundingBox!).applyMatrix4(root.matrixWorld));
  }
  if (box.isEmpty()) return;
  // the set pieces with moving parts are structures (lighthouse, beacon, SOS mast): never cleared, like their bodies
  const q = objCode(box, false);
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const id = (o.userData.mat ?? "matte") as MatId;
    if (!mesh.isMesh || mesh.material !== kitMaterial(id)) return; // a part with a material of its own keeps it
    mesh.geometry = mesh.geometry.clone();
    tagWith(mesh.geometry, q);
    mesh.material = tallMaterial(id);
  });
}
/** small loose props settle onto the slope they stand on (up to 15 deg): flat-bottomed on a slope they lifted one side
 *  clear of the ground by up to 0.4 u (G1.5-12). Walls, fences, buildings and set pieces stay upright */
const LOOSE =
  /^(barrel_|crate_wood|crate_green|crate_gold|crate_stack|sack|banana_stash|log_bench|ammo_box|satchel|bottle|lantern$|bedroll|rubble_pile|sandbags|bomber_debris)/;
function settle(k: string, x: number, z: number): THREE.Quaternion | undefined {
  if (!LOOSE.test(k)) return undefined;
  const e = 0.6,
    gx = (meshHeight(x + e, z) - meshHeight(x - e, z)) / (2 * e),
    gz = (meshHeight(x, z + e) - meshHeight(x, z - e)) / (2 * e);
  if (Math.hypot(gx, gz) < 0.04) return undefined;
  const n = new THREE.Vector3(-gx, 1, -gz).normalize(),
    q = new THREE.Quaternion().setFromUnitVectors(UP, n),
    ang = 2 * Math.acos(Math.min(1, q.w)),
    max = (15 * Math.PI) / 180;
  return ang > max ? new THREE.Quaternion().slerp(q, max / ang) : q;
}
const tallMats: Partial<Record<MatId, THREE.Material>> = {};
function tallMaterial(id: MatId) {
  if (!tallMats[id]) {
    const base = kitMaterial(id) as THREE.MeshStandardMaterial;
    const m = base.clone();
    m.onBeforeCompile = base.onBeforeCompile;
    m.customProgramCacheKey = base.customProgramCacheKey;
    tallMats[id] = withCutout(m);
  } // emissive too: a lantern's flame goes with its lantern (it floated on in the hole, G1.5-12)
  return tallMats[id]!;
}
/** the world is a few million triangles of non-indexed vertices: store normals as int8 and colours as uint8 (20 bytes a
 *  vertex instead of 36) and drop the CPU copy once the GPU has it. Emissive colours go above 1, so they stay float */
function lean(g: THREE.BufferGeometry, packColor: boolean) {
  g.computeBoundingSphere();
  g.computeBoundingBox();
  const n = g.attributes.normal.array as Float32Array,
    n8 = new Int8Array(n.length);
  for (let i = 0; i < n.length; i++) n8[i] = Math.round(Math.max(-1, Math.min(1, n[i])) * 127);
  g.setAttribute("normal", new THREE.BufferAttribute(n8, 3, true));
  if (packColor) {
    const c = g.attributes.color.array as Float32Array,
      c8 = new Uint8Array(c.length);
    for (let i = 0; i < c.length; i++) c8[i] = Math.round(Math.max(0, Math.min(1, c[i])) * 255);
    g.setAttribute("color", new THREE.BufferAttribute(c8, 3, true));
  }
  for (const k of ["position", "normal", "color", "aObj"])
    if (g.attributes[k])
      (g.attributes[k] as THREE.BufferAttribute).onUpload(function (this: THREE.BufferAttribute) {
        (this as unknown as { array: unknown }).array = null;
      });
  return g;
}
/** merge every chunk into meshes and add them to the scene; returns stats */
export function flushChunks(scene: THREE.Scene) {
  let meshes = 0,
    tris = 0;
  for (const [, subs] of chunks) {
    const g = new THREE.Group();
    g.name = "chunk";
    for (const [sub, geos] of subs) {
      const [id, tall] = sub.split("|") as [MatId, string],
        merged = lean(mergeGeometries(geos, false)!, id !== "emissive");
      for (const q of geos) q.dispose();
      const m = new THREE.Mesh(merged, tall === "1" ? tallMaterial(id) : kitMaterial(id));
      m.castShadow = id !== "emissive";
      m.receiveShadow = id !== "emissive";
      g.add(m);
      meshes++;
      tris += merged.attributes.position.count / 3;
    }
    scene.add(g);
  }
  chunks.clear();
  const dc = dressGround(scene);
  return { meshes: meshes + dc.meshes, tris: Math.round(tris) };
}
/** a contact shade for a footprint of half size hx by hz (exported for per-raid props: the loot crates) */
export function contactShade(x: number, z: number, hx: number, hz: number, yaw: number, pow: number, k: number) {
  shade(x, z, hx, hz, yaw, pow, k);
}
/** kinds too small to count as a "readable object" in a gameplay frame */
const SMALL = new Set([
  "flowers",
  "litter",
  "pebbles",
  "shells",
  "ammo_box",
  "ruin_floor_a",
  "ruin_floor_b",
  "ruin_floor_c",
]);
/** module length of wall runs: a run counts one object per module (a palisade section, a fence panel) */
const MODULE: Record<string, number> = { palisade: 2.5, stone: 1.85, hull: 2.5, rock: 2.1, fence: 2.5 };
/** animated / attach-point nodes of placed pieces, by the Placed id (props.ts hooks gameplay onto them) */
export const placedParts = new Map<string, Record<string, THREE.Object3D>>();
const NATURE = new Set<string>();
/** deck height of the boardwalk sections above their origin: they are sunk by this so the deck sits on the causeway */
const DECK_Y = 0.1;
/** kinds built elsewhere (interactive props, buildings) or that have no geometry */
// cove_boat: props.ts draws it
const SKIP = new Set(["pool", "zip_tower", "zip_end", "vine_door", "ground", "light", "cove_boat"]);
let pieceSeed = 1;
// -------------------------------------------------------- ground clearance (G1.5-12, Moo's flickering molasses puddle)
// Anything flat that lies on the ground (floor plates, bedrolls, ash beds, crash plates, deck boards, the vat's spill)
// was laid at the piece origin 0.04 u under the 1 u height field, so its face sat within a centimetre of the drawn
// terrain, on both sides of it: the two fought, and the low sun's shadow map striped it. Rule: such a face clears the
// highest drawn terrain under it by CLEAR (decals lie at +0.035, so a puddle covers them; a floor clears them too).
const CLEAR = 0.045;
/** up-facing faces within 0.15 u of a piece's origin: sample points (local x, y, z) per asset, built once */
const flatCache = new Map<string, number[]>();
function lowFlats(key: string | null, pieces: KitPiece[]) {
  let pts = key ? flatCache.get(key) : undefined;
  if (pts) return pts;
  pts = [];
  for (const p of pieces) {
    const a = p.geo.attributes.position,
      idx = p.geo.index,
      n = idx ? idx.count : a.count,
      v = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let i = 0; i + 2 < n; i += 3) {
      for (let k = 0; k < 3; k++) {
        const q = idx ? idx.getX(i + k) : i + k;
        v[k * 3] = a.getX(q);
        v[k * 3 + 1] = a.getY(q);
        v[k * 3 + 2] = a.getZ(q);
      }
      const ux = v[3] - v[0],
        uy = v[4] - v[1],
        uz = v[5] - v[2],
        wx = v[6] - v[0],
        wy = v[7] - v[1],
        wz = v[8] - v[2];
      const nx = uy * wz - uz * wy,
        ny = uz * wx - ux * wz,
        nz = ux * wy - uy * wx,
        l = Math.hypot(nx, ny, nz);
      // up-facing, at least 0.003 m2, low (deck planks sit at 0.16)
      if (l < 0.006 || ny / l < 0.97 || Math.max(v[1], v[4], v[7]) > 0.2) continue;
      // the corners, and a grid over the face no coarser than 0.3 u, so terrain bumping up under a long plank is caught
      const n = Math.max(1, Math.ceil(Math.max(Math.hypot(ux, uz), Math.hypot(wx, wz)) / 0.3));
      for (let a = 0; a <= n; a++)
        for (let b = 0; a + b <= n; b++)
          pts.push(v[0] + (ux * a + wx * b) / n, v[1] + (uy * a + wy * b) / n, v[2] + (uz * a + wz * b) / n);
    }
  }
  if (key) flatCache.set(key, pts);
  return pts;
}
/** how far a piece placed at y must rise so its low flat faces clear the drawn terrain */
function clearance(pts: number[], x: number, z: number, yaw: number, s: number, y: number, tilt?: THREE.Quaternion) {
  const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, 0, z),
      new THREE.Quaternion().setFromAxisAngle(UP, yaw).premultiply(tilt ?? new THREE.Quaternion()),
      new THREE.Vector3(s, s, s),
    ),
    v = new THREE.Vector3();
  let lift = 0;
  for (let i = 0; i < pts.length; i += 3) {
    v.set(pts[i], pts[i + 1], pts[i + 2]).applyMatrix4(m);
    lift = Math.max(lift, meshHeight(v.x, v.z) + CLEAR - (y + v.y));
  }
  return lift;
}
/** flat sheets among a piece's moving parts (the vat's spill): lift each clear of the terrain and keep it out of the
 *  shadow map (a sheet a few cm up casts a shadow sliver round itself and stripes the ground under a low sun) */
function clearFlatParts(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3(),
    v = new THREE.Vector3();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    box.setFromObject(m);
    const h = box.max.y - box.min.y,
      wide = Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
    // a sheet: low, and much wider than it is thick (the vat's spill is 6.8 x 5.6 u with 6 cm of relief)
    if (
      h > 0.12 ||
      h > wide * 0.05 ||
      box.min.y > meshHeight((box.min.x + box.max.x) / 2, (box.min.z + box.max.z) / 2) + 0.15
    )
      return;
    const pos = m.geometry.attributes.position;
    let need = -1e9;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      need = Math.max(need, meshHeightMax(v.x, v.z, 0.4) + CLEAR - v.y);
    }
    if (need > 0) {
      const sy = m.parent ? m.parent.getWorldScale(v).y : 1;
      m.position.y += need / sy;
      m.updateMatrixWorld();
    }
    m.castShadow = false;
  });
}
/** deck sections overlap their neighbours by a plank or two: each one rises in 4 mm steps until none of its flat faces
 *  (planks at 0.16, stringers at 0.1) lies within 8 mm of a flat face of an overlapping neighbour, so boards never
 *  fight */
const decks: { x: number; z: number; r: number; ys: number[] }[] = [];
let deckSide = 0;
function deckY(x: number, z: number, r: number, y: number, flats: number[]) {
  const lv = [...new Set(flats.filter((_, i) => i % 3 === 1).map((v) => Math.round(v * 1000) / 1000))],
    near = decks.filter((d) => Math.hypot(d.x - x, d.z - z) < d.r + r);
  for (let step = 0; step < 12; step++) {
    if (!near.some((d) => d.ys.some((q) => lv.some((l) => Math.abs(y + l - q) < 0.008)))) break;
    y += 0.004;
  }
  decks.push({ x, z, r, ys: lv.map((l) => y + l) });
  return y;
}
function buildOne(scene: THREE.Scene, p: Placed, rng: () => number) {
  if (SKIP.has(p.k) || p.k.startsWith("building:")) return;
  const s = p.s ?? 1,
    yaw = p.yaw ?? 0,
    o = p.o ?? {};
  if (p.k.startsWith("wall:")) {
    // one countable object per module along the run
    const len = Number(o.len ?? 2.5),
      n = Math.max(1, Math.round(len / (MODULE[p.k.slice(5)] ?? 2.5)));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n - 0.5;
      objects.push({ x: p.x + Math.sin(yaw) * len * t, z: p.z + Math.cos(yaw) * len * t, k: p.k, big: true });
    }
  } else objects.push({ x: p.x, z: p.z, k: p.k, big: !SMALL.has(p.k) && !(p.k === "rocks" && s < 0.8) });
  contact(p);
  if (NATURE.has(p.k)) {
    const y = o.water !== undefined && p.k === "lily" ? Number(o.water) - 0.03 : undefined;
    // a pinned variant (o.cv, map/colliders.ts) still draws the rng number the free pick would have, so every later
    // piece keeps its look
    if (o.v === undefined && o.cv !== undefined) rng();
    const v = o.v ?? o.cv,
      ps = naturePiece(p.k, rng, s, v !== undefined ? { variant: Number(v) } : {});
    // leaf litter, shells and lily pads are flat cards: they clear the drawn ground like any floor plate (lilies float
    // on their water)
    const y0 = y ?? groundHeight(p.x, p.z) - 0.04;
    crownOf(ps, p.x, p.z, yaw, y0);
    addPieces(ps, p.x, p.z, yaw, 1, y !== undefined ? y : y0 + clearance(lowFlats(null, ps), p.x, p.z, yaw, 1, y0));
    return;
  }
  if (p.k === "waterfall") {
    const w = waterfall();
    w.position.set(p.x, POOL_Y, p.z);
    w.rotation.y = yaw;
    scene.add(w);
    if (p.id) placedParts.set(p.id, { root: w });
    return;
  }
  let b: K.Built;
  if (p.k.startsWith("wall:"))
    b = K.wallSection(p.k.slice(5) as K.WallKind, { length: Number(o.len ?? 2.5), seed: pieceSeed++ });
  else if (p.k === "gate") b = K.gate(!!o.open);
  else b = K.buildAssetMeta(p.k) ? K.asset(p.k) : (standIn(p.k) ?? K.asset(p.k)); // a code stand-in until its GLB lands
  let y = o.y !== undefined ? Number(o.y) : groundHeight(p.x, p.z) - (o.deck ? DECK_Y : p.k === "bridge" ? 0.72 : 0.04);
  // o.tilt [x, z] radians: an authored lean (a collapsed span hanging into the water); o.lift: raised off the ground by
  // this much
  const tilt = Array.isArray(o.tilt)
    ? new THREE.Quaternion().setFromEuler(new THREE.Euler(Number(o.tilt[0]), 0, Number(o.tilt[1])))
    : o.y === undefined && !o.deck
      ? settle(p.k, p.x, p.z)
      : undefined;
  if (o.lift !== undefined) y += Number(o.lift);
  if (o.y === undefined && p.k !== "bridge")
    y += clearance(
      lowFlats(p.k.startsWith("wall:") ? null : p.k + (p.k === "gate" ? !!o.open : ""), b.pieces),
      p.x,
      p.z,
      yaw,
      s,
      y,
      tilt,
    );
  if (o.deck && o.y === undefined)
    y = deckY(
      p.x,
      p.z,
      p.k === "boardwalk_ramp" ? 1.6 : Math.max(1.5, Number(o.len ?? 4) / 2 + 0.2),
      y,
      lowFlats(p.k, b.pieces),
    );
  // collinear deck sections also share their side boards where they overlap: every other one sits 6 mm to the side
  const side = o.deck && p.k !== "boardwalk_ramp" ? (deckSide++ % 2 ? 0.006 : -0.006) : 0;
  // (a section runs along its local x)
  addPieces(b.pieces, p.x + Math.sin(yaw) * side, p.z + Math.cos(yaw) * side, yaw, s, y, tilt);
  if (b.parts.root.children.length) {
    b.parts.root.position.set(p.x, y, p.z);
    b.parts.root.quaternion.setFromAxisAngle(UP, yaw).premultiply(tilt ?? new THREE.Quaternion());
    b.parts.root.scale.setScalar(s);
    scene.add(b.parts.root);
    clearFlatParts(b.parts.root);
    cutPartsWithBody(b.parts.root, b.pieces);
    if (p.id) placedParts.set(p.id, b.parts);
  } else if (p.id) placedParts.set(p.id, b.parts);
}
export function buildPlaced(
  scene: THREE.Scene,
  list: Placed[],
  rng: () => number,
  src: "placed" | "scatter" = "placed",
) {
  if (!NATURE.size) for (const t of natureTypes()) NATURE.add(t.type);
  for (const p of list) {
    if (pieceRec.on) pieceRec.owner = { src, k: p.k, x: p.x, z: p.z, yaw: p.yaw ?? 0, s: p.s ?? 1, id: p.id, p };
    buildOne(scene, p, rng);
  }
  pieceRec.owner = null;
}
/** dense foliage on the berm, rock under the cliffs, cave rock round the grotto. Camera side (the camera sits
 *  south-south-west) stays low next to the play space, so the edge never hides the hero */
/** one visual-only piece past a walkable edge (the island's or a forest mass's): drawn, counted as an object (G1-21),
 *  recorded for the glitch check under `src` */
export function placeEdgePiece(
  type: string,
  rng: () => number,
  s: number,
  x: number,
  z: number,
  yaw: number,
  k: string,
  src: PieceOwner["src"] = "edge",
) {
  const ps = naturePiece(type, rng, s);
  crownOf(ps, x, z, yaw, groundHeight(x, z) - 0.04);
  if (pieceRec.on) pieceRec.owner = { src, k: `${src}:${type}`, x, z, yaw, s: 1 };
  addPieces(ps, x, z, yaw);
  objects.push({ x, z, k, big: true });
}
void isUnder;
void mergePieces;
