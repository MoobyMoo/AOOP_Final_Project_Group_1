// Ground for the raid map (map v3): painted from zones and roads, not from clearing shapes. One vertex-coloured
// heightfield cut into 32 u tiles (frustum culled), plus the sea, the river, the swamp and the waterfall pool.
// Height: gentle rolls on open ground, flat inside built places and along roads, a beach that slopes into the sea,
// a berm under the jungle edge and a rock rise under the cliffs, a causeway where a road crosses the swamp.
// Colours follow the L3 council re-grade (olive/teal greens, bright dirt, cool shade).
import * as THREE from "three";
import { ZONES } from "./map/zones";
import { UNDER_X, RIVER_Z } from "./map/outline";
import { type Ground } from "./map/types";
import { roadDist } from "./grid";
import { poolDepth } from "./swamp";
import { CREEK_SKIN, CREEK_WET_HALF, creekRibbon } from "./creekbed";
import { LEVEL_PALETTE } from "./level-palette";
import { edgeDist } from "./grid-outline";
import { fbm } from "./noise";
import { patch } from "../render/shading";
import { groundShader } from "./terrain-shader";
import { FH, FW, FX0, FZ0, POOL_Y, SHELF, coastDist, ensureSea, sampleField, terrainHeight } from "./terrain-height";
import { POOLS, WARP, WET, bbox, inBB, info, landDist, rinfo, sstep, warpOf, zoneSd } from "./terrain-zones";

const GROUND_C: Record<Ground | "jungle" | "wet" | "rock", THREE.Color> = {
  grass: new THREE.Color("#86a64e"),
  sand: new THREE.Color("#dcc08a"),
  dirt: new THREE.Color(LEVEL_PALETTE.road),
  stone: new THREE.Color("#c4ab84"),
  cave: new THREE.Color("#6f6458"),
  plank: new THREE.Color("#b08f62"),
  mud: new THREE.Color("#7c7f58"),
  jungle: new THREE.Color(LEVEL_PALETTE.forestTurf),
  wet: new THREE.Color("#b89c6a"),
  rock: new THREE.Color("#9d8f7a"),
};
const G2 = {
  yard: new THREE.Color("#63803f"),
  loam: new THREE.Color(LEVEL_PALETTE.forestLoam),
  grassDry: new THREE.Color("#9aa85c"),
  grassMoist: new THREE.Color("#6f8a48"),
  worn: new THREE.Color("#a99262"),
  dirtD: new THREE.Color(LEVEL_PALETTE.roadWorn),
  caveL: new THREE.Color("#7d7062"),
  rockD: new THREE.Color("#7f7466"),
  deep: new THREE.Color("#5f8f86"),
  track: new THREE.Color(LEVEL_PALETTE.roadOnSand),
};
/** The road slot (look v2): a road's dirt or sand is painted this much lighter and warmer than the same ground off the
 *  road, so on the muted ground the path stays the lightest, warmest surface (opus/readable-raid builds on it: change
 *  the road's read here, not in the zone colours). Per-channel multiplier; ?road=r,g,b overrides. */
const ROAD_LOOK = {
  tint: new THREE.Color(
    ...((new URLSearchParams(location.search).get("road") ?? "1.2,1.12,0.98").split(",").map(Number) as [
      number,
      number,
      number,
    ]),
  ),
};
// later = on top: first-listed zones win
const PAINT = [...ZONES]
  .reverse()
  .filter((z) => z.ground !== "grass" && !z.under)
  .map((z) => ({
    z,
    amp: warpOf(z),
    bb: bbox(z.pts, WARP.paintPad + warpOf(z) * WARP.paintPadPerWarp),
  }));
/** water deeper than this is swimming (actors/swim.ts); the shelf itself stays under it */
export const SWIM_DEPTH = 0.66;
/** the flooded cells (world/sea.ts draws them) */
export const seaMask = () => ensureSea();
const tmp = new THREE.Color();
/** 0..1 across an edge: 0.5 on it, linear over 2r so the shader's threshold moves evenly */
const ramp = (sd: number, r = 1.2) => Math.max(0, Math.min(1, 0.5 + sd / (2 * r)));
type GroundMask = {
  /** turf: > 0.5 is grass */ g: number;
  /** u inland from the outline along a coast (9 = no coast near) */ shore: number;
  /** how much surface mottling the bare ground takes */ fine: number;
  /** detail layer weights (groundtex.ts): sand, stone (dirt is the rest) */ ls?: number;
  lst?: number;
};
const gm: GroundMask = { g: 1, shore: 9, fine: 1, ls: 0, lst: 0 };
const SANDY: Partial<Record<Ground, number>> = { sand: 1 },
  STONY: Partial<Record<Ground, number>> = { stone: 1, plank: 0.6, cave: 0.6 };
const FINE: Record<Ground, number> = { grass: 1, sand: 1, dirt: 1, stone: 0.55, cave: 0.5, plank: 0.3, mud: 0.6 };
/** the authored ground at a point: the bare colour, the turf colour and the masks */
function sampleGround(x: number, z: number, bare: THREE.Color, grass: THREE.Color, o: GroundMask = gm): GroundMask {
  const n = fbm(x * 0.06, z * 0.06),
    m = fbm(x * 0.45 + 9, z * 0.45),
    wob = (fbm(x * 0.21 + 40, z * 0.21) - 0.5) * 2.4;
  const d = landDist(x, z, info),
    kind = info.kind;
  o.shore = 9;
  o.fine = 1;
  o.g = 0;
  o.ls = 0;
  o.lst = 0;
  if (x > UNDER_X) {
    o.lst = 0.6;
    bare.copy(GROUND_C.cave).lerp(G2.caveL, m * 0.6);
    if (d < 0) bare.lerp(G2.rockD, sstep(-d, 0, 1.5) * 0.7).multiplyScalar(1 - sstep(-d, 1.5, 4) * 0.45);
    else bare.lerp(G2.caveL, (1 - sstep(roadDist(x, z), -0.6, 0.8)) * 0.5);
    grass.copy(bare);
    o.fine = FINE.cave;
    return o;
  }
  grass
    .copy(G2.grassMoist)
    .lerp(G2.grassDry, sstep(n, 0.35, 0.7))
    .lerp(G2.worn, sstep(m, 0.62, 0.82) * 0.3);
  bare.copy(GROUND_C.dirt).lerp(G2.dirtD, m);
  let g = 1,
    fine = 1,
    ls = 0,
    lst = 0;
  for (const p of PAINT) {
    if (!inBB(p.bb, x, z)) continue;
    const sd = zoneSd(p.z, p.amp, x, z) + wob;
    if (sd < -5.5) continue;
    // a soft colour band about 5 u wide across the edge, so ground colours fade into each other
    const gr = p.z.ground,
      kc = sstep(sd, -4.2, 0.6);
    tmp.copy(GROUND_C[gr]);
    if (gr === "dirt") tmp.lerp(G2.dirtD, m);
    else if (gr === "stone") tmp.lerp(G2.worn, m * 0.35);
    else if (gr === "sand") tmp.lerp(G2.dirtD, sstep(m, 0.6, 0.9) * 0.25);
    else if (gr === "mud") tmp.lerp(G2.deep, sstep(m, 0.3, 0.8) * 0.4);
    bare.lerp(tmp, kc);
    fine += (FINE[gr] - fine) * kc;
    ls += ((SANDY[gr] ?? 0) - ls) * kc;
    lst += ((STONY[gr] ?? 0) - lst) * kc;
    // the turf edge breaks up near the seam: patches and tufts of grass out on the bare ground, bare patches in turf
    const band = 1 - sstep(Math.abs(sd), 0.8, 5);
    let k = ramp(sd + band * (fbm(x * 0.33 + 7, z * 0.33 + 17) - 0.5) * 4.4);
    // worn yards keep islands of turf (Duckov frames: dirt and turf interleave round buildings); it grows darker and
    // moister there than the open meadow, so it parts from pale sandstone and lit dirt (Sol's "quieter grass-root
    // colour")
    if (gr === "dirt" || gr === "stone") {
      k *= 1 - grassPatch(x, z);
      grass.lerp(G2.yard, kc * 0.75);
    }
    g = Math.min(g, 1 - k);
  }
  const rd = roadDist(x, z, rinfo),
    road = rinfo.road;
  if (road && rd < 2.4) {
    const sd = -(rd + wob * 0.2),
      gr = road.ground,
      kc = sstep(sd, -0.55, 0.1) * (gr === "sand" ? 0.6 : 1);
    tmp.copy(GROUND_C[gr]);
    if (gr === "dirt") tmp.lerp(G2.dirtD, m).lerp(G2.track, sstep(ls, 0.3, 0.7) * 0.85);
    if (gr === "plank") tmp.multiplyScalar(0.8);
    else tmp.multiply(ROAD_LOOK.tint);
    bare.lerp(tmp, kc);
    fine += (FINE[gr] - fine) * kc;
    ls += ((SANDY[gr] ?? 0) - ls) * kc;
    lst += ((STONY[gr] ?? 0) - lst) * kc;
    g = Math.min(g, 1 - ramp(sd, 0.9));
  }
  if (d < 4) {
    if (kind === "coast" || kind === "river") {
      ls += (1 - ls) * sstep(-d, -3, -0.6) * 0.85;
      bare.lerp(GROUND_C.sand, sstep(-d, -3, -0.6) * 0.85).lerp(G2.deep, sstep(-d, 1.5, 5) * 0.75);
      bare.multiplyScalar(1 - sstep(-d, 3, 9) * 0.45);
      // the drop-off goes dark: the floor's own cue where wading turns into swimming
      if (kind === "coast") bare.multiplyScalar(1 - sstep(-d, SHELF - 0.2, SHELF + 1.2) * 0.5);
      g = Math.min(g, ramp(d - 2.0 + wob * 0.3));
    } else if (kind === "cliff") {
      lst += (1 - lst) * sstep(-d, -1.6, 1.0);
      bare.lerp(GROUND_C.rock, sstep(-d, -1.6, 1.0)).lerp(G2.rockD, sstep(m, 0.4, 0.8) * sstep(-d, 0, 2) * 0.6);
      g = Math.min(g, ramp(d + 0.3 + wob * 0.25));
      fine += (0.6 - fine) * sstep(-d, -1.6, 1.0);
    } else {
      const k = sstep(-d, -1.5, 3);
      grass.lerp(GROUND_C.jungle, k);
      bare.lerp(G2.loam, k);
    }
  }
  // a mangrove pool's bed darkens as it deepens, so the swim water reads deep through the swamp's plane
  // (world/swamp.ts; like the sea's drop-off above)
  const pd = poolDepth(x, z);
  if (pd > 0) {
    bare.lerp(G2.deep, sstep(pd, 0.3, 0.8) * 0.6).multiplyScalar(1 - sstep(pd, 0.55, 1.2) * 0.6);
    g = Math.min(g, 1 - sstep(pd, 0.2, 0.45));
  }
  o.shore = coastDist(x, z, d);
  o.g = g;
  o.fine = fine;
  o.ls = ls;
  o.lst = lst;
  return o;
}
const cB = new THREE.Color(),
  cG = new THREE.Color();
/** 0..1 mask of the grass islands inside dirt and stone yards (off the roads) */
function grassPatch(x: number, z: number) {
  return sstep(fbm(x * 0.085 + 31, z * 0.085 + 17), 0.5, 0.74) * sstep(roadDist(x, z), 0.2, 2.4);
}
// ---- the 1 u turf field: what the grass planting and isGrass() read (bilinear, same grid as the height field)
let turf: Float32Array | null = null;
function ensureTurf() {
  if (turf) return turf;
  turf = new Float32Array(FW * FH);
  const o: GroundMask = { g: 0, shore: 9, fine: 1 };
  for (let r = 0; r < FH; r++)
    for (let c = 0; c < FW; c++) turf[r * FW + c] = sampleGround(FX0 + c, FZ0 + r, cB, cG, o).g;
  return turf;
}
/** the turf mask at a point: > 0.5 is grass, 0.5 is the edge, one unit of mask is 2.4 u of ground */
export function turfAt(x: number, z: number) {
  return sampleField(ensureTurf(), x, z);
}
/** the turf colour at a point, whatever the mask says (grass tufts that spill onto the dirt keep it) */
export function grassColor(x: number, z: number, out = new THREE.Color()) {
  const n = fbm(x * 0.06, z * 0.06),
    m = fbm(x * 0.45 + 9, z * 0.45);
  out
    .copy(G2.grassMoist)
    .lerp(G2.grassDry, sstep(n, 0.35, 0.7))
    .lerp(G2.worn, sstep(m, 0.62, 0.82) * 0.3);
  // the yard tint follows the same warped, soft zone edge as the paint (a straight tuft-colour seam showed the old
  // shape)
  const yk = yardTint(x, z);
  if (yk > 0) out.lerp(G2.yard, 0.75 * yk);
  const d = edgeDist(x, z, info);
  if (d < 1.5 && info.kind === "jungle") out.lerp(GROUND_C.jungle, sstep(-d, -1.5, 3));
  return out;
}

/** 0..1: how far into a dirt or stone yard a point is, along the warped, soft zone edge */
function yardTint(x: number, z: number) {
  let yk = 0;
  for (const p of PAINT) {
    if (p.z.ground !== "dirt" && p.z.ground !== "stone") continue;
    if (!inBB(p.bb, x, z)) continue;
    yk = Math.max(yk, sstep(zoneSd(p.z, p.amp, x, z), -4.2, 0.6));
  }
  return yk;
}

const TILE = 32,
  STEP = 0.8;
function tile(x0: number, z0: number, mat: THREE.Material) {
  const n = Math.round(TILE / STEP),
    g = new THREE.PlaneGeometry(TILE, TILE, n, n);
  g.rotateX(-Math.PI / 2);
  g.translate(x0 + TILE / 2, 0, z0 + TILE / 2);
  const pos = g.attributes.position as THREE.BufferAttribute,
    col = new Float32Array(pos.count * 3),
    gra = new Float32Array(pos.count * 3),
    msk = new Float32Array(pos.count * 3),
    lay = new Float32Array(pos.count * 2),
    c = new THREE.Color(),
    cg = new THREE.Color(),
    o: GroundMask = { g: 0, shore: 9, fine: 1, ls: 0, lst: 0 };
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      z = pos.getZ(i);
    pos.setY(i, terrainHeight(x, z));
    sampleGround(x, z, c, cg, o);
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
    gra[i * 3] = cg.r;
    gra[i * 3 + 1] = cg.g;
    gra[i * 3 + 2] = cg.b;
    msk[i * 3] = o.g;
    msk[i * 3 + 1] = o.shore;
    msk[i * 3 + 2] = o.fine;
    lay[i * 2] = o.ls ?? 0;
    lay[i * 2 + 1] = o.lst ?? 0;
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("aGrass", new THREE.BufferAttribute(gra, 3));
  g.setAttribute("aMask", new THREE.BufferAttribute(msk, 3));
  g.setAttribute("aLayer", new THREE.BufferAttribute(lay, 2));
  // normals from the height field itself, so tile seams are invisible
  const nor = g.attributes.normal as THREE.BufferAttribute,
    e = 0.6;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      z = pos.getZ(i),
      nx = terrainHeight(x - e, z) - terrainHeight(x + e, z),
      nz = terrainHeight(x, z - e) - terrainHeight(x, z + e),
      l = Math.hypot(nx, 2 * e, nz);
    nor.setXYZ(i, nx / l, (2 * e) / l, nz / l);
  }
  g.computeBoundingSphere();
  g.computeBoundingBox();
  const m = new THREE.Mesh(g, mat);
  m.receiveShadow = true;
  m.name = "terrain";
  return m;
}
export function buildTerrain(scene: THREE.Scene) {
  const mat = groundShader(
    patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), { rim: 0, grade: "none" }),
  );
  const tiles: THREE.Mesh[] = [];
  // the surface, run out two tiles west and one south of the old -128..128 x -144..144 block (the hills and the sea
  // floor past the playable edge)
  for (let z = -144; z < 176; z += TILE) {
    for (let x = -192; x < 128; x += TILE) tiles.push(tile(x, z, mat));
  }
  for (let z = -48; z < 80; z += TILE) for (let x = 128; x < 224; x += TILE) tiles.push(tile(x, z, mat));
  scene.add(...tiles);
  // still water faces the low sun: a glossy plane throws one blinding highlight at the camera, so inland water is matte
  const water = (w: number, d: number, x: number, y: number, z: number, color: string, opacity = 0.9, rough = 0.4) => {
    const g = new THREE.PlaneGeometry(w, d);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(
      g,
      patch(new THREE.MeshStandardMaterial({ color, roughness: rough, transparent: true, opacity }), {
        rim: 0,
        water: true,
      }),
    );
    m.position.set(x, y, z);
    m.receiveShadow = true;
    m.name = "water";
    scene.add(m);
    return m;
  };
  // the river reaches south into the landing bay (z -98). The sea is world/sea.ts (built after the terrain)
  water(420, 106, 0, -0.32, RIVER_Z - 37, "#2f8296", 0.8);
  for (const w of WET) {
    const b = w.bb;
    water(b[1] - b[0], b[3] - b[2], (b[0] + b[1]) / 2, w.z.water!, (b[2] + b[3]) / 2, "#4c8f84", 0.78, 0.95);
  }
  const creek = creekWaterMesh();
  if (creek) scene.add(creek);
  for (const p of POOLS) {
    // the waterfall pool: a disc that sits in the dip the terrain cut for it
    const r = Number(p.o?.r ?? 6) + 1.2,
      g = new THREE.CircleGeometry(r, 40);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(
      g,
      patch(new THREE.MeshStandardMaterial({ color: "#3a9bb0", roughness: 0.95, transparent: true, opacity: 0.86 }), {
        rim: 0,
        water: true,
      }),
    );
    m.position.set(p.x, POOL_Y, p.z);
    m.receiveShadow = true;
    m.name = "water";
    scene.add(m);
  }
  return { tiles };
}
/** Banana Creek's water: a ribbon along its line at its level, as wide as the band where it counts as water
 *  (creekbed.ts CREEK_WET_HALF, plus a margin); the banks above the level hide its edges. world/water.test.ts checks
 *  it covers every wet cell */
export function creekWaterMesh(): THREE.Mesh | null {
  const ribbon = creekRibbon();
  if (!ribbon) return null;
  const half = CREEK_WET_HALF + 0.3;
  // the wet band rounds off past each end of the line: run the water on past both ends by the band's width
  const end = (i: number, j: number): [number, number] => {
    const [ax, az] = ribbon.pts[i];
    const [bx, bz] = ribbon.pts[j];
    const l = Math.hypot(ax - bx, az - bz) || 1;
    return [ax + ((ax - bx) / l) * half, az + ((az - bz) / l) * half];
  };
  const last = ribbon.pts.length - 1;
  const r = {
    pts: [end(0, 1), ...ribbon.pts, end(last, last - 1)],
    levels: [ribbon.levels[0], ...ribbon.levels, ribbon.levels[last]],
  };
  const n = r.pts.length;
  const pos = new Float32Array(n * 2 * 3);
  for (let i = 0; i < n; i++) {
    const a = r.pts[Math.max(0, i - 1)];
    const b = r.pts[Math.min(n - 1, i + 1)];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / l;
    const nz = (b[0] - a[0]) / l;
    const y = r.levels[i] + CREEK_SKIN;
    pos.set([r.pts[i][0] + nx * half, y, r.pts[i][1] + nz * half], i * 6);
    pos.set([r.pts[i][0] - nx * half, y, r.pts[i][1] - nz * half], i * 6 + 3);
  }
  const index: number[] = [];
  // wound so the water faces up (world/water.test.ts checks its normal)
  for (let i = 0; i < n - 1; i++) index.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const m = new THREE.Mesh(
    g,
    patch(
      new THREE.MeshStandardMaterial({
        color: LEVEL_PALETTE.creekWater,
        roughness: 0.9,
        transparent: true,
        opacity: 0.82,
      }),
      {
        rim: 0,
        water: true,
      },
    ),
  );
  m.receiveShadow = true;
  m.name = "water";
  m.userData.creek = true; // glitch.ts tests only the bed this ribbon covers, at its level
  return m;
}
