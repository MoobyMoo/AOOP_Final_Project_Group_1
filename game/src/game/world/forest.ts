// The forest as a movement blocker (the owner, 2026-11-16: "like how Ground Zero has trees blocking your path... so
// it's not too open, and players won't know where to go and what to explore otherwise"). Inside the demo slice every
// cell that is not a road corridor, an open zone or a clearing is forest. grid.ts treats the forest as a jungle edge of
// the walkable outline: the grid blocks it (so it stops movement, shots and sight), the terrain raises its berm, the
// edge dressing grows brush in front and trees behind it, low on the camera's side, and the backdrop's instanced
// canopy fills it. So the masses cost no new draw calls and nothing can fight from inside one. Data: map/level.ts
// FOREST; Ground Zero's numbers: research/duckov-re/FOREST_FINDINGS.md.
import { CONTAINER_SOCKETS, CRATES, STORY_SOCKETS, PORTALS, POI } from "./map/grove";
import { ROADS } from "./map/road-paint";
import { ZONES, AREA_LABELS } from "./map/zones";
import { UNDER_X } from "./map/outline";
import { SUPPLY_DROPS_ALL } from "./map/wildlife";
import { CREEK, ENTRIES } from "./map/level";
import { FOREST, FOREST_BANDS } from "./map/level-forest";
import { LANDMARKS_LEVEL } from "./map/level-places";
import { polySigned, inPoly, segDist, type Pt } from "./map/types";
import { fbm } from "./noise";

const F = FOREST;
const W = Math.round((F.x1 - F.x0) / F.cell);
const H = Math.round((F.z1 - F.z0) / F.cell);
const cx = (c: number) => F.x0 + (c + 0.5) * F.cell;
const cz = (r: number) => F.z0 + (r + 0.5) * F.cell;

/** the demo slice by its fixed geometry (grove.ts inDemo without the ?north switch): the forest grows only here */
export function inSlice(x: number, z: number) {
  if (x > UNDER_X) return false;
  return x < -46 ? z > 12.5 : x <= 50 ? z > (x > 44 ? -8 : -3) : z > 14.6;
}
/** the shore: everything seaward of the dune line and the beach-to-swamp tree line stays open */
export function shorePolygon(): Pt[] {
  const line = (id: string) => FOREST_BANDS.find((b) => b.id === id)?.pts ?? [];
  // past the beach-to-swamp line the shore follows the ferry's north side round its bow, so the ground north of the
  // hull stays forest and the ferry closes the beach (shortcut S3 is the bow hatch)
  return [
    ...line("dune-w"),
    ...line("dune-c"),
    ...line("dune-e"),
    ...line("beach-mangrove"),
    [69.8, 98.2],
    [72.6, 99.6],
    [76, 97.6],
    [104, 97],
    [110, 130],
    [-116, 130],
    [-116, 82.4],
  ];
}
type Circle = [number, number, number];
/** the authored things that bring their own small clearing. Encounter points, animals and patrols do not: they must
 *  stand on designed open ground (the lint and tools/levelcheck.mjs check it), so they never punch holes in a mass */
function clearings(): Circle[] {
  const A = F.around;
  const out: Circle[] = [...F.clearings];
  // interior sockets stand inside a building or a hull: a clearing round one would punch through its wall
  for (const s of CONTAINER_SOCKETS) if (!s.in) out.push([s.x, s.z, A.socket]);
  for (const s of CRATES) out.push([s.x, s.z, A.socket]);
  for (const e of ENTRIES) out.push([e.x, e.z, A.entry]);
  for (const d of SUPPLY_DROPS_ALL) out.push([d.x, d.z, A.drop]);
  for (const p of PORTALS) out.push([p.a.x, p.a.z, A.story]);
  for (const p of Object.values(POI)) out.push([p.x, p.z, A.story]);
  for (const c of STORY_SOCKETS.caches) out.push([c.x, c.z, A.story]);
  out.push([STORY_SOCKETS.keeperCamp.x, STORY_SOCKETS.keeperCamp.z, A.story]);
  out.push([STORY_SOCKETS.rootCellar.x, STORY_SOCKETS.rootCellar.z, A.story]);
  for (const l of LANDMARKS_LEVEL) for (const [x, z] of l.approaches) out.push([x, z, A.landmark]);
  return out;
}
/** mark every cell within half of a polyline open (or, value 0, forest) */
function stampLine(open: Uint8Array, pts: readonly Pt[], half: number, value = 1) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - half - F.x0) / F.cell));
    const c1 = Math.min(W - 1, Math.ceil((Math.max(ax, bx) + half - F.x0) / F.cell));
    const r0 = Math.max(0, Math.floor((Math.min(az, bz) - half - F.z0) / F.cell));
    const r1 = Math.min(H - 1, Math.ceil((Math.max(az, bz) + half - F.z0) / F.cell));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) if (segDist(cx(c), cz(r), ax, az, bx, bz) < half) open[r * W + c] = value;
    }
  }
}
/** 1 = open (walkable ground), 0 = forest */
function openMask(): Uint8Array {
  const open = new Uint8Array(W * H);
  const shore = shorePolygon();
  const zones = ZONES.filter((z) => F.zoneApron[z.id] !== undefined).map((z) => ({
    pts: z.pts,
    apron: F.zoneApron[z.id],
  }));
  for (const a of AREA_LABELS)
    if (F.zoneApron[a.id] !== undefined) zones.push({ pts: a.pts, apron: F.zoneApron[a.id] });
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      const x = cx(c);
      const z = cz(r);
      const k = r * W + c;
      if (!inSlice(x, z) || inPoly(shore, x, z)) open[k] = 1;
      else if (zones.some((q) => polySigned(q.pts, x, z) > -q.apron)) open[k] = 1;
    }
  }
  for (const band of FOREST_BANDS) stampLine(open, band.pts, band.w / 2, 0);
  for (const road of ROADS) {
    const half = (road.corridor ?? F.corridor[road.cls ?? "main"] ?? F.corridor.main) / 2;
    if (half > 0) stampLine(open, road.pts, half);
  }
  stampLine(open, CREEK.pts, F.corridor.creek / 2);
  for (const [x, z, rad] of clearings())
    stampLine(
      open,
      [
        [x, z],
        [x + 0.001, z],
      ],
      rad,
    );
  return open;
}
/** flip connected regions of `value` smaller than minCells (4-connected) */
function dropSmall(mask: Uint8Array, value: number, minCells: number) {
  const seen = new Uint8Array(W * H);
  const stack: number[] = [];
  const region: number[] = [];
  for (let i = 0; i < W * H; i++) {
    if (seen[i] || mask[i] !== value) continue;
    region.length = 0;
    stack.push(i);
    seen[i] = 1;
    while (stack.length) {
      const k = stack.pop()!;
      region.push(k);
      const c = k % W;
      for (const n of [c > 0 ? k - 1 : -1, c < W - 1 ? k + 1 : -1, k - W, k + W]) {
        if (n < 0 || n >= W * H || seen[n] || mask[n] !== value) continue;
        seen[n] = 1;
        stack.push(n);
      }
    }
    if (region.length < minCells) for (const k of region) mask[k] = 1 - value;
  }
}
/** exact squared Euclidean distance transform (Felzenszwalb and Huttenlocher), in cells, to the cells where f is 0 */
function edt(f: Float32Array) {
  const INF = 1e20;
  const n = Math.max(W, H);
  const v = new Int32Array(n);
  const zz = new Float32Array(n + 1);
  const g = new Float32Array(n);
  const d = new Float32Array(n);
  const pass = (len: number, get: (i: number) => number, set: (i: number, x: number) => void) => {
    for (let i = 0; i < len; i++) g[i] = get(i);
    let k = 0;
    v[0] = 0;
    zz[0] = -INF;
    zz[1] = INF;
    for (let q = 1; q < len; q++) {
      let s = (g[q] + q * q - (g[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= zz[k]) {
        k--;
        s = (g[q] + q * q - (g[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      zz[k] = s;
      zz[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (zz[k + 1] < q) k++;
      d[q] = (q - v[k]) * (q - v[k]) + g[v[k]];
    }
    for (let i = 0; i < len; i++) set(i, d[i]);
  };
  for (let c = 0; c < W; c++)
    pass(
      H,
      (r) => f[r * W + c],
      (r, x) => {
        f[r * W + c] = x;
      },
    );
  for (let r = 0; r < H; r++)
    pass(
      W,
      (c) => f[r * W + c],
      (c, x) => {
        f[r * W + c] = x;
      },
    );
}
let sdf: Float32Array | null = null;
let openCells: Uint8Array | null = null;
/** the signed distance field (u): > 0 in the open, < 0 in the forest */
function field() {
  if (sdf) return sdf;
  const open = openMask();
  dropSmall(open, 0, Math.round(F.minMass / (F.cell * F.cell)));
  dropSmall(open, 1, Math.round(F.minPocket / (F.cell * F.cell)));
  const toForest = new Float32Array(W * H);
  const toOpen = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    toForest[i] = open[i] ? 1e20 : 0;
    toOpen[i] = open[i] ? 0 : 1e20;
  }
  edt(toForest);
  edt(toOpen);
  sdf = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) sdf[i] = open[i] ? Math.sqrt(toForest[i]) * F.cell : -Math.sqrt(toOpen[i]) * F.cell;
  openCells = open;
  return sdf;
}
/** signed distance to the forest's edge (u): > 0 in the open, < 0 inside a mass. Far from any forest: a big number */
export function forestDist(x: number, z: number) {
  const fx = (x - F.x0) / F.cell - 0.5;
  const fz = (z - F.z0) / F.cell - 0.5;
  if (fx < 0 || fz < 0 || fx > W - 1.001 || fz > H - 1.001) return 1e9;
  const f = field();
  const c = Math.floor(fx);
  const r = Math.floor(fz);
  const u = fx - c;
  const t = fz - r;
  const i = r * W + c;
  const d = (f[i] * (1 - u) + f[i + 1] * u) * (1 - t) + (f[i + W] * (1 - u) + f[i + W + 1] * u) * t;
  if (d > 8) return d;
  // the wobble only ever grows the forest into the open: a narrow band (the dune line, the yard's sides) never thins
  // into a gap, and a corridor's designed width is its widest
  return d + Math.min(0, (fbm(x * F.wobbleFreq + 31, z * F.wobbleFreq - 17) - 0.5) * 2 * F.wobble);
}
/** the raster (levelcheck and the map's measurements): 1 = open, its cell and origin */
export function forestRaster() {
  field();
  return { open: openCells!, w: W, h: H, cell: F.cell, x0: F.x0, z0: F.z0 };
}
