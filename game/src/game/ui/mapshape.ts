// The map is the shape of the level, not a rectangle (map v4, Moo: "their map is not just a rectangle"). Map v6
// (organic coast pass, 2026-11-16; Moo: "the map still looks like rectangles... different than Duckov") follows how
// Duckov's Ground Zero frame reads (research/duckov-footage/frames/m-map umfz4kNMTR8 00:21): the whole captured world
// is there, the playable land at full strength and everything past it (the sea, the jungle and hills out of bounds,
// the closed north) dimmed, sinking into a soft, irregular vignette. The blob you see is the vignette round the play
// space, not a cut along the walkable line, so no straight edge survives:
//   1. the play space on a 1 u grid (inside the walkable outline and the wading shelf, outside the closed north),
//      and a distance transform: how far each cell lies outside it;
//   2. on a 0.5 u grid: the dim (0 in play, up to DIM a few metres out, the colour draining) and the alpha (1 to 0
//      from VIG.near to VIG.far u out, the radius swung by noise so the edge is a blob, never an offset of the coast);
//   3. one pass over the baked pixels, bilinear in those two fields. The void behind is the blurred game (map.css).
// The underground is a floor plan (blueprint() below): slate-cyan walls over dark teal rooms, unpowered rooms dark.
// All of it runs once per level at load (mapbake.ts); nothing per frame.
import { edgeDist, overDist } from "../world/grid-outline";
import { SHELF } from "../world/terrain-height";
import { LAND, UNDER_X } from "../world/map/outline";
import { type Pt, type EdgeKind } from "../world/map/types";

export type MapFrame = { minX: number; maxX: number; minZ: number; maxZ: number };
export type Closed = { edge: Pt[]; poly: Pt[] };
/** the piece's shape, kept with the image: the field for hit tests, and the outline in image px for framing */
export type MapShape = {
  at: (x: number, z: number) => number;
  outline: Float32Array;
  box: { l: number; t: number; r: number; b: number };
};

/** a pin may land this far outside the grotto's rooms */
const CAVE_RIM = 2.5;
/** ... and this far outside the play space on the surface */
const PIN_RIM = 7;
/** the wading shelf counts as play space this far past the waterline: the shelf plus most of the drop */
const SHELF_PLAY = SHELF + 0.8;
/** the surroundings' look. Duckov's surroundings sit around 35-45 % of the land's brightness (frames/m-map) */
const DIM = {
  /** how much light goes, how much colour drains, how far it cools toward the void */
  light: 0.52,
  drain: 0.45,
  cool: 0.35,
  /** the band (u past the play space, after the noise) the dim ramps over */
  from: 0.6,
  to: 10,
  /** the dim edge's noise: a slow swing (it grows over the first `slowIn` u) and two finer ripples */
  slow: [3.2, 15, 33],
  slowIn: 3,
  mid: [1.1, 5.5, 31],
  fine: [0.5, 1.8, 32],
};
/** the vignette: fully there to `near` u past the play space, gone by `far`, its radius swung by a slow (+-9 u over
 *  60 u), a medium (+-4 u) and a fine ragged noise; the rim sinks toward the void over `sink` of alpha */
const VIG = {
  near: 12,
  far: 36,
  slow: [9, 34, 41],
  slowShift: 3.1,
  mid: [4, 13, 42],
  fine: [1.4, 3.6, 43],
  sinkFrom: 0.15,
  sinkTo: 0.9,
  sink: 0.7,
  cut: 0.003,
};
/** what the dimmed surroundings sink toward (map.css --void) */
const NAVY = [5, 24, 38] as const;

function hash(i: number, j: number, s: number) {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(s, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** smooth value noise in -1..1 */
function vnoise(x: number, z: number, s: number) {
  const i = Math.floor(x),
    j = Math.floor(z),
    fx = x - i,
    fz = z - j,
    u = fx * fx * (3 - 2 * fx),
    v = fz * fz * (3 - 2 * fz);
  const a = hash(i, j, s),
    b = hash(i + 1, j, s),
    c = hash(i, j + 1, s),
    d = hash(i + 1, j + 1, s);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}
const sstep = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
type Grid = { x0: number; z0: number; nx: number; nz: number; step: number };

/** +1 inside / -1 outside a polygon for every grid node, by scanline (one crossing list per row, not one test per
 *  node) */
function signs(poly: readonly (readonly [number, number, ...unknown[]])[], F: Grid) {
  const out = new Int8Array(F.nx * F.nz).fill(-1);
  const xs: number[] = [];
  for (let j = 0; j < F.nz; j++) {
    const z = F.z0 + j * F.step;
    xs.length = 0;
    for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) {
      const za = poly[a][1];
      const zb = poly[b][1];
      if (za > z !== zb > z) xs.push(poly[a][0] + ((z - za) * (poly[b][0] - poly[a][0])) / (zb - za));
    }
    xs.sort((p, q) => p - q);
    for (let q = 0; q + 1 < xs.length; q += 2) {
      const i0 = Math.max(0, Math.ceil((xs[q] - F.x0) / F.step));
      const i1 = Math.min(F.nx - 1, Math.floor((xs[q + 1] - F.x0) / F.step));
      for (let i = i0; i <= i1; i++) out[j * F.nx + i] = 1;
    }
  }
  return out;
}
/** the chamfer step to a diagonal neighbour (1 to a side one) */
const DIAG = 1.4142;
/** forward chamfer pass: from the cells above and to the left */
function chamferDown(d: Float32Array, nx: number, nz: number) {
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      let v = d[k];
      if (i > 0) v = Math.min(v, d[k - 1] + 1);
      if (j > 0) {
        v = Math.min(v, d[k - nx] + 1);
        if (i > 0) v = Math.min(v, d[k - nx - 1] + DIAG);
        if (i < nx - 1) v = Math.min(v, d[k - nx + 1] + DIAG);
      }
      d[k] = v;
    }
  }
}
/** backward chamfer pass: from the cells below and to the right */
function chamferUp(d: Float32Array, nx: number, nz: number) {
  for (let j = nz - 1; j >= 0; j--) {
    for (let i = nx - 1; i >= 0; i--) {
      const k = j * nx + i;
      let v = d[k];
      if (i < nx - 1) v = Math.min(v, d[k + 1] + 1);
      if (j < nz - 1) {
        v = Math.min(v, d[k + nx] + 1);
        if (i < nx - 1) v = Math.min(v, d[k + nx + 1] + DIAG);
        if (i > 0) v = Math.min(v, d[k + nx - 1] + DIAG);
      }
      d[k] = v;
    }
  }
}
/** distance (u) from every cell to the nearest play cell: two chamfer passes, exact enough for a vignette */
function outsideDist(play: Uint8Array, G: Grid) {
  const d = new Float32Array(G.nx * G.nz);
  for (let k = 0; k < d.length; k++) d[k] = play[k] ? 0 : 1e6;
  chamferDown(d, G.nx, G.nz);
  chamferUp(d, G.nx, G.nz);
  for (let k = 0; k < d.length; k++) d[k] *= G.step;
  return d;
}
function bil(g: Float32Array, G: Grid, x: number, z: number) {
  let gx = (x - G.x0) / G.step;
  let gz = (z - G.z0) / G.step;
  gx = Math.min(G.nx - 1.001, Math.max(0, gx));
  gz = Math.min(G.nz - 1.001, Math.max(0, gz));
  const i = gx | 0;
  const j = gz | 0;
  const u = gx - i;
  const v = gz - j;
  const k = j * G.nx + i;
  const n = G.nx;
  return g[k] + (g[k + 1] - g[k]) * u + (g[k + n] - g[k]) * v + (g[k] - g[k + 1] - g[k + n] + g[k + n + 1]) * u * v;
}
/** a grid over a frame at `step` u, padded by `pad` cells */
function frameGrid(f: MapFrame, step: number, pad: number): Grid {
  return {
    x0: f.minX - step,
    z0: f.minZ - step,
    nx: Math.ceil((f.maxX - f.minX) / step) + pad,
    nz: Math.ceil((f.maxZ - f.minZ) / step) + pad,
    step,
  };
}
/** the wading shelf off every coast is play space too (you can stand in it: actors/swim.ts): it keeps its full
 *  turquoise, and the dim starts over the deep water past the drop */
function addShelf(play: Uint8Array, shut: Int8Array | null, G: Grid) {
  const info = { kind: "jungle" as EdgeKind | "cave" };
  for (let j = 0; j < G.nz; j++) {
    for (let i = 0; i < G.nx; i++) {
      const k = j * G.nx + i;
      if (play[k] || (shut && shut[k] > 0)) continue;
      const x = G.x0 + i;
      const z = G.z0 + j;
      if (x > UNDER_X) continue;
      const d = overDist(x, z, info);
      if (info.kind === "coast" && -d <= SHELF_PLAY) play[k] = 1;
    }
  }
}
/** the play space's outside-distance on a 1 u grid for a frame (surface: the walkable outline minus the closed
 *  north) */
function playField(f: MapFrame, closed?: Closed) {
  const G = frameGrid(f, 1, 3);
  const land = signs(LAND, G);
  const shut = closed ? signs(closed.poly, G) : null;
  const play = new Uint8Array(G.nx * G.nz);
  for (let k = 0; k < play.length; k++) play[k] = land[k] > 0 && !(shut && shut[k] > 0) ? 1 : 0;
  addShelf(play, shut, G);
  return { G, d: outsideDist(play, G) };
}
/** a noise term [amplitude, scale, seed] at (x, z) */
const term = (q: number[], x: number, z: number) => q[0] * vnoise(x / q[1], z / q[1], q[2]);
/** the dim (0..1) at a point `o` u outside the play space: a ragged band a couple of metres past the edge, so the
 *  coast and the jungle edge stay crisp in full colour, with a slow swing too, so along a long straight border (the
 *  colony's south wall) the dim does not rule a line */
function dimAt(o: number, x: number, z: number) {
  const e = o + term(DIM.slow, x, z) * Math.min(1, o / DIM.slowIn) + term(DIM.mid, x, z) + term(DIM.fine, x, z);
  return sstep(DIM.from, DIM.to, e);
}
/** the vignette's alpha (1..0) at a point `o` u outside the play space */
function alphaAt(o: number, x: number, z: number) {
  const slow = VIG.slow[0] * vnoise(x / VIG.slow[1] + VIG.slowShift, z / VIG.slow[1], VIG.slow[2]);
  const v = o + slow + term(VIG.mid, x, z) + term(VIG.fine, x, z);
  return 1 - sstep(VIG.near, VIG.far, v);
}
/** the dim and the vignette on a 0.5 u grid, noise included (per pixel it is then two bilinear reads) */
function looks(f: MapFrame, G: Grid, d: Float32Array) {
  const H = frameGrid(f, 0.5, 3);
  const dimF = new Float32Array(H.nx * H.nz);
  const alF = new Float32Array(H.nx * H.nz);
  for (let j = 0; j < H.nz; j++) {
    for (let i = 0; i < H.nx; i++) {
      const x = H.x0 + i * H.step;
      const z = H.z0 + j * H.step;
      const k = j * H.nx + i;
      const o = bil(d, G, x, z);
      dimF[k] = dimAt(o, x, z);
      alF[k] = alphaAt(o, x, z);
    }
  }
  return { H, dimF, alF };
}
/** one pixel: the colour drains, the light goes and it cools toward the void by the dim; the rim sinks into the void
 *  before it goes transparent (Duckov's land darkens as it fades) */
function shadePixel(D: Uint8ClampedArray, p: number, a: number, k: number) {
  let r = D[p];
  let g = D[p + 1];
  let b = D[p + 2];
  if (k > 0) {
    const L = 0.3 * r + 0.59 * g + 0.11 * b;
    const dr = k * DIM.drain;
    r += (L - r) * dr;
    g += (L - g) * dr;
    b += (L - b) * dr;
    const m = 1 - k * DIM.light;
    r *= m;
    g *= m;
    b *= m;
    const t = k * DIM.cool;
    r += (NAVY[0] - r) * t;
    g += (NAVY[1] - g) * t;
    b += (NAVY[2] - b) * t;
  }
  const sink = (1 - sstep(VIG.sinkFrom, VIG.sinkTo, a)) * VIG.sink;
  r += (NAVY[0] - r) * sink;
  g += (NAVY[1] - g) * sink;
  b += (NAVY[2] - b) * sink;
  D[p] = r;
  D[p + 1] = g;
  D[p + 2] = b;
  D[p + 3] = Math.round(a * a * (3 - 2 * a) * 255);
}

/** dim the surroundings and cut the vignette into the baked surface image, in place. Returns the shape for the map
 *  view */
export function cutout(cv: HTMLCanvasElement, f: MapFrame, closed?: Closed): MapShape {
  const { G, d } = playField(f, closed);
  const w = cv.width;
  const h = cv.height;
  const ppu = w / (f.maxX - f.minX);
  const { H, dimF, alF } = looks(f, G, d);
  const x = cv.getContext("2d", { willReadFrequently: true })!;
  const img = x.getImageData(0, 0, w, h);
  const D = img.data;
  // one row per call: a small hot function gets optimised quickly
  const shadeRow = (row: number) => {
    const z = f.minZ + (row + 0.5) / ppu;
    for (let col = 0; col < w; col++) {
      const p = (row * w + col) * 4;
      const wx = f.minX + (col + 0.5) / ppu;
      const a = bil(alF, H, wx, z);
      if (a <= VIG.cut) {
        D[p + 3] = 0;
        continue;
      }
      shadePixel(D, p, a, bil(dimF, H, wx, z));
    }
  };
  for (let row = 0; row < h; row++) shadeRow(row);
  x.putImageData(img, 0, 0);
  // hit tests and framing use the play space plus a pin's reach, not the vignette
  return shapeOf((wx, wz) => PIN_RIM - bil(d, G, wx, wz), f, ppu);
}
/** the piece's shape from its field: the outline in image px (cells inside with a neighbour outside), for fitting the
 *  view to the piece, and its box for clamping the pan */
function shapeOf(at: (x: number, z: number) => number, f: MapFrame, ppu: number): MapShape {
  const pts: number[] = [];
  let l = 1e9,
    t = 1e9,
    rr = -1e9,
    bb = -1e9;
  const cs = 1.0,
    mw = Math.ceil((f.maxX - f.minX) / cs),
    mh = Math.ceil((f.maxZ - f.minZ) / cs),
    inn = new Uint8Array(mw * mh);
  for (let j = 0; j < mh; j++)
    for (let i = 0; i < mw; i++) inn[j * mw + i] = at(f.minX + (i + 0.5) * cs, f.minZ + (j + 0.5) * cs) > 0 ? 1 : 0;
  for (let j = 0; j < mh; j++)
    for (let i = 0; i < mw; i++) {
      if (!inn[j * mw + i]) continue;
      if (
        i > 0 &&
        i < mw - 1 &&
        j > 0 &&
        j < mh - 1 &&
        inn[j * mw + i - 1] &&
        inn[j * mw + i + 1] &&
        inn[(j - 1) * mw + i] &&
        inn[(j + 1) * mw + i]
      )
        continue;
      const px = (i + 0.5) * cs * ppu,
        py = (j + 0.5) * cs * ppu;
      pts.push(px, py);
      l = Math.min(l, px);
      rr = Math.max(rr, px);
      t = Math.min(t, py);
      bb = Math.max(bb, py);
    }
  return { at, outline: new Float32Array(pts), box: { l, t, r: rr, b: bb } };
}

// ---------------------------------------------------------------- the underground: a floor plan (map v5)
// Duckov draws its underground floors (frames/m-map 2cmx1ERrVvw, J-Lab) as a dark plan: crisp light slate-cyan wall
// lines (#6C7F85) round dark teal rooms (#0D2E3B / #14232B), a black wall mass, and the void beyond (#000F1D);
// unpowered rooms stay dark. Ours is drawn from the grotto's own carved shapes (grid edgeDist): each chamber and
// corridor a room, lit a shade brighter toward its middle with a faint floor rule, a thick black wall mass round it
// and a crisp slate-cyan line on its inner face; rooms the demo has shut (the `lit` test) unpowered: near-black, a
// dim dashed line. Nothing is captured, so it is crisp at every zoom and costs a few ms.
const BP = {
  room: [13, 46, 59],
  roomHi: [26, 66, 80],
  rule: [20, 56, 70],
  mass: [2, 9, 14],
  wall: [108, 127, 133],
  wallHi: [150, 176, 182],
  dark: [6, 15, 22],
  darkWall: [40, 56, 62],
} as const;
export function blueprint(
  f: MapFrame,
  w: number,
  h: number,
  lit: (x: number, z: number) => boolean,
): { canvas: HTMLCanvasElement; shape: MapShape } {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const x = cv.getContext("2d", { willReadFrequently: true })!,
    img = x.createImageData(w, h),
    D = img.data,
    ppu = w / (f.maxX - f.minX);
  // the field on a 0.25 u grid (bilinear per pixel), and whether each node is powered
  const S = 0.25,
    nx = Math.ceil((f.maxX - f.minX) / S) + 2,
    nz = Math.ceil((f.maxZ - f.minZ) / S) + 2;
  const fd = new Float32Array(nx * nz),
    on = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const wx = f.minX + (i - 0.5) * S,
        wz = f.minZ + (j - 0.5) * S,
        k = j * nx + i;
      fd[k] = edgeDist(wx, wz);
      on[k] = lit(wx, wz) ? 1 : 0;
    }
  const MASS = 2.2; // the black wall mass round every room, in u
  const set = (p: number, c: readonly number[]) => {
    D[p] = c[0];
    D[p + 1] = c[1];
    D[p + 2] = c[2];
  };
  const mix = (p: number, c: readonly number[], a: number) => {
    D[p] += (c[0] - D[p]) * a;
    D[p + 1] += (c[1] - D[p + 1]) * a;
    D[p + 2] += (c[2] - D[p + 2]) * a;
  };
  for (let row = 0; row < h; row++) {
    const wz = f.minZ + (row + 0.5) / ppu,
      gz = (wz - f.minZ) / S + 0.5,
      j = Math.min(nz - 2, Math.max(0, gz | 0)),
      v = gz - j;
    for (let col = 0; col < w; col++) {
      const wx = f.minX + (col + 0.5) / ppu,
        p = (row * w + col) * 4;
      const gx = (wx - f.minX) / S + 0.5,
        i = Math.min(nx - 2, Math.max(0, gx | 0)),
        u = gx - i,
        k = j * nx + i;
      const d = fd[k] * (1 - u) * (1 - v) + fd[k + 1] * u * (1 - v) + fd[k + nx] * (1 - u) * v + fd[k + nx + 1] * u * v;
      if (d < -MASS - 0.6) {
        D[p + 3] = 0;
        continue;
      }
      const pw = on[k] + on[k + 1] + on[k + nx] + on[k + nx + 1] >= 2,
        dp = d * ppu;
      set(p, BP.mass);
      D[p + 3] = Math.round(sstep(-MASS - 0.6, -MASS + 0.2, d) * 255); // the wall mass, feathered out
      if (d > 0) {
        // the floor: lit rooms brighter toward the middle, a faint 2 u floor rule
        const a = Math.min(1, dp / 1.2);
        if (pw) {
          set(p, BP.room);
          mix(p, BP.roomHi, Math.min(1, d / 7) * 0.8);
          const mx = Math.abs(wx / 2 - Math.round(wx / 2)) * 2 * ppu,
            mz = Math.abs(wz / 2 - Math.round(wz / 2)) * 2 * ppu;
          if (Math.min(mx, mz) < 0.6) mix(p, BP.rule, 0.7);
        } else set(p, BP.dark);
        if (a < 1) mix(p, BP.mass, 1 - a);
      }
      // the inner wall line: crisp, a touch brighter on its room side; unpowered rooms get a dim dashed one
      const lw = Math.max(0, 1 - Math.abs(dp - 1.2) / 1.3);
      if (lw > 0) {
        if (pw) mix(p, dp > 1.2 ? BP.wallHi : BP.wall, lw);
        else if ((Math.floor((wx + wz) * 1.4) & 1) === 0) mix(p, BP.darkWall, lw);
      }
    }
  }
  x.putImageData(img, 0, 0);
  return { canvas: cv, shape: shapeOf((wx, wz) => edgeDist(wx, wz) + CAVE_RIM, f, ppu) };
}
