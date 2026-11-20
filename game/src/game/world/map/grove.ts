// Banana Grove v3, the G1 raid map, authored as placements (G1_BRIEF "Map v3"). Open ground is the default; the
// things placed here are what block you. Mechanism sources: research/duckov-re MAP_FINDINGS (every raid subscene
// carries Door, Breakable, OcclusionFade, DarkRoomFade, point lights, teleporters) and research/duckov-map section 2
// (built places joined by funnelled connectors) + rule 9 (break every connector each 4-6 s). Layout, names and gags
// are ours (LORE.md); nothing here copies a Duckov layout.
//
// x = east, z = south (toward the camera). Overworld x -104..104, z -116..114; the grotto sub-level is at x 136..200.
// Metrics (combat/weapons.ts): walk 4.6 u/s, sprint 6.6, roll 3.2 u, player radius 0.45, pistol range 16, sight 9-11.
//   A doorway is 1.4 u, a gate 3 u, a road 3-4 u; cover is 0.9-1.1 u high; 4-6 s of walking = 18-28 u.
// Time budget (human; bot = / 1.33): chicken run to the hatch 2.5-3.5 min, raft run 5-6.5 min. Nothing worth having
// sits next to the spawn: the first crates are 30+ u out, gold and the key are 100+ u out behind guards.
// Buildings stand at half-integer coordinates with yaw in quarter turns, so walls and doorways land on nav cells.
import type { Placed } from "../../contracts";
import { BOSS } from "../../ai/bossdata";
import type { Zone, Road, Shape, Wall, Portal, CrateSocket, Spawn, Pt, EdgeKind, SpawnKind } from "./types";
import { toWorld } from "./types";
import { pinVariant } from "./colliders";
import { plugGaps } from "./seal";
import { organic, spline } from "./organic";
import { NODES, EDGES, ROAD_CLASS } from "./roads";
import { CAMP_RING, CAMP_GAPS, OUTCROPS, TREE_LINES } from "./level";
import { outcrop, treeLine, ring, planks, stream, clearRoads } from "./build";
import { sitePieces, BOW_HATCH } from "./sites";

// ---------------------------------------------------------------- authoring helpers (deterministic)
const P: Placed[] = [];
/** where replaced authoring goes (the level pass's ridges): drawn for its rng rolls, never placed */
const RETIRED: Placed[] = [];
const WALLS_: Wall[] = [];
let sd = 20261115;
const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647,
  rr = (a: number, b: number) => a + rnd() * (b - a);
const H = Math.PI / 2;
function put(k: string, x: number, z: number, yaw = 0, s = 1, o?: Record<string, unknown>, id?: string) {
  P.push({ k, x, z, yaw, s, o, id });
}
/** several pieces around a point: [kind, dx, dz, yaw?, scale?, opts?] rotated by yaw */
type Item = [string, number, number, number?, number?, Record<string, unknown>?];
function group(x: number, z: number, yaw: number, items: Item[]) {
  for (const [k, dx, dz, y = 0, s = 1, o] of items) {
    const [wx, wz] = toWorld({ x, z, yaw }, dx, dz);
    put(k, wx, wz, yaw + y, s, o);
  }
}
/** a straight run of wall modules from a to b */
function wall(kind: Wall["kind"], ax: number, az: number, bx: number, bz: number) {
  const len = Math.hypot(bx - ax, bz - az);
  if (len < 0.4) return;
  put(`wall:${kind}`, (ax + bx) / 2, (az + bz) / 2, Math.atan2(bx - ax, bz - az), 1, { len });
}
function breakable(
  id: string,
  kind: Wall["kind"],
  ax: number,
  az: number,
  bx: number,
  bz: number,
  hp: number,
  persist: boolean,
  reveals: string,
) {
  WALLS_.push({
    id,
    pts: [
      [ax, az],
      [bx, bz],
    ],
    kind,
    breakable: { hp, persist, reveals },
  });
}
type Gap = {
  side: "n" | "s" | "e" | "w";
  at: number;
  w: number;
  gate?: boolean;
  posts?: string;
  breakId?: string;
  hp?: number;
  persist?: boolean;
  reveals?: string;
};
/** bent runs (organic zone pass, 2026-11-16): a long straight stretch of a compound's wall is split at uneven points
 *  and each inner point pushed outward a little, so the fence follows the ground with bends and uneven post spacing
 *  instead of ruling a rectangle. Corners, gates and breakable sections stay exactly where they were; sides: which
 *  ones bend */
type Bend = { sides: string; amp: number; seed: number };
/** runs shorter than minRun stay straight; longer than longRun take two bends; break points jitter by +-jitter/2 of
 *  the run; each bend pushes out minPush plus up to pushRange of amp */
const BEND = { minRun: 6, longRun: 14, jitter: 0.18, minPush: 0.55, pushRange: 0.45 };
/** a walled compound: wall runs on all four sides with authored gaps (gates, breakable sections) */
function enclosure(
  kind: Wall["kind"],
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  gaps: Gap[],
  skip = "",
  bend?: Bend,
) {
  let bs = bend?.seed ?? 1;
  const br = () => (bs = (bs * 16807) % 2147483647) / 2147483647;
  for (const side of ["n", "s", "e", "w"] as const) {
    if (skip.includes(side)) continue;
    const alongX = side === "n" || side === "s",
      fixed = side === "n" ? z0 : side === "s" ? z1 : side === "w" ? x0 : x1;
    const a0 = alongX ? x0 : z0,
      a1 = alongX ? x1 : z1;
    const at = (t: number): Pt => (alongX ? [t, fixed] : [fixed, t]);
    const gs = gaps.filter((g) => g.side === side).sort((a, b) => a.at - b.at);
    const out = side === "n" || side === "w" ? -1 : 1; // outward from the compound
    const run = (t0: number, t1: number) => {
      const len = t1 - t0;
      if (!bend || !bend.sides.includes(side) || len < BEND.minRun) {
        wall(kind, ...at(t0), ...at(t1));
        return;
      }
      const n = len > BEND.longRun ? 3 : 2;
      const ts = [t0];
      for (let i = 1; i < n; i++) ts.push(t0 + len * (i / n + (br() - 0.5) * BEND.jitter));
      ts.push(t1);
      const pts = ts.map((t, i): Pt => {
        const [px, pz] = at(t);
        const inner = i > 0 && i < ts.length - 1;
        const o = inner ? out * bend.amp * (BEND.minPush + br() * BEND.pushRange) : 0;
        return alongX ? [px, pz + o] : [px + o, pz];
      });
      for (let i = 0; i < pts.length - 1; i++) wall(kind, ...pts[i], ...pts[i + 1]);
    };
    let cur = a0;
    for (const g of gs) {
      const s0 = g.at - g.w / 2,
        s1 = g.at + g.w / 2;
      run(cur, s0);
      cur = s1;
      if (g.breakId) breakable(g.breakId, kind, ...at(s0), ...at(s1), g.hp ?? 6, g.persist ?? true, g.reveals ?? "");
      if (g.gate) put("gate", ...at(g.at), alongX ? 0 : H, 1, { open: true });
      if (g.posts) {
        put(g.posts, ...at(s0 - 0.2), rr(0, 6));
        put(g.posts, ...at(s1 + 0.2), rr(0, 6));
      }
    }
    run(cur, a1);
  }
}
/** a rock ridge: big boulders shoulder to shoulder along a polyline (a hard funnel you walk around) */
/** into: where the boulders go. A ridge the level pass replaced still runs into a throwaway list, so every later
 *  authored piece keeps its rng rolls (its look) */
function ridge(pts: Pt[], s = 2.0, into: Placed[] = P) {
  const add = (k: string, x: number, z: number, yaw: number, sc: number) => {
    into.push({ k, x, z, yaw, s: sc });
  };
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i],
      [bx, bz] = pts[i + 1],
      len = Math.hypot(bx - ax, bz - az),
      n = Math.max(1, Math.round(len / (1.7 * s)));
    for (let k = 0; k <= n; k++) {
      if (k === n && i < pts.length - 2) continue;
      const t = k / n,
        big = rnd() < 0.3;
      add(
        big ? "boulders" : "rockl",
        ax + (bx - ax) * t + rr(-0.5, 0.5),
        az + (bz - az) * t + rr(-0.5, 0.5),
        rr(0, 6.28),
        (big ? 0.75 : 1) * s * rr(0.9, 1.2),
      );
      if (rnd() < 0.5)
        add(
          rnd() < 0.5 ? "bush" : "fern",
          ax + (bx - ax) * t + rr(-2.2, 2.2),
          az + (bz - az) * t + rr(-2.2, 2.2),
          rr(0, 6.28),
          rr(0.9, 1.3),
        );
    }
  }
}
/** a stick fence from a to b */
const fence = (ax: number, az: number, bx: number, bz: number) => wall("fence", ax, az, bx, bz);
/** rows of banana plants (the plantation fields) */
function rows(x0: number, z0: number, x1: number, z1: number, stepX = 2.4, stepZ = 2.6) {
  for (let x = x0; x <= x1; x += stepX)
    for (let z = z0; z <= z1; z += stepZ)
      if (rnd() < 0.86) put("banana", x + rr(-0.2, 0.2), z + rr(-0.3, 0.3), rr(0, 6.28), rr(0.9, 1.25));
}
/** boardwalk sections along a polyline (4 u each, sunk so the deck sits on the causeway the road raises) */
function boardwalk(pts: Pt[]) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i],
      [bx, bz] = pts[i + 1],
      len = Math.hypot(bx - ax, bz - az),
      n = Math.max(1, Math.round(len / 4)),
      yaw = Math.atan2(-(bz - az), bx - ax);
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      put(rnd() < 0.25 ? "boardwalk_b" : "boardwalk_a", ax + (bx - ax) * t, az + (bz - az) * t, yaw, 1, {
        len: len / n,
        deck: true,
      });
    }
  }
}

// ---------------------------------------------------------------- the outline
export const RIVER_Z = -114; // north of this is the river
export const UNDER_X = 120; // the grotto sub-level lives east of this
export const BOUNDS = { minX: -112, maxX: 204, minZ: -124, maxZ: 124 };
/** decks over water: walkable, but the ground under them is river bed (terrain.ts carves it and lifts the walk height
 *  to the deck). The landing pier runs north from the beach; a stub of its west arm still stands (G1 council fix round
 *  1: the dock was a board strip on dry sand, the water a sliver in the corner of the frame). */
export const PIER_Y = 0.36;
export const PIERS = [
  { id: "dock", x0: 15.55, x1: 18.45, z0: -115.8, z1: -103.4 },
  { id: "dock-west", x0: 13.7, x1: 15.55, z0: -109.3, z1: -106.7 },
];
const PIER_PTS: [number, number, EdgeKind][] = [
  [18.45, -106.2, "river"],
  [18.45, -115.8, "river"],
  [15.55, -115.8, "river"],
  [15.55, -109.3, "river"],
  [13.7, -109.3, "river"],
  [13.7, -106.8, "river"],
];
/** The south coast, west to east (organic coast pass, 2026-11-16). It was a ruler line along z 110-114. Now: the cove a
 *  real bay between a rocky western headland and its east rock arm, crescent bays between points along Exile Beach (a
 *  rocky point at x -47, a sand spit at x -15, a rocky point at x 31), the beach 20 to 35 u deep. Every control point
 *  keeps 2+ u of sand seaward of the props it passes (the bottle, the palm groups, the ferry's drift, the crab
 *  beds); nothing moved for it. The billboard stays in the shallows off x 80, the Ferris rock out at sea, and the sea
 *  south of the cove (x -98..-60, z 116+) stays open for the Rum Runners' anchored ship. */
const SOUTH_COAST_PTS: [number, number][] = [
  [-104.6, 118.6],
  [-101.6, 115.6],
  [-99.6, 111],
  [-97.2, 107.2],
  [-93, 106.3],
  [-87.5, 108.6],
  [-82, 109.7],
  [-77.5, 111.7],
  [-74, 114.4],
  [-70.6, 117.2],
  [-66.4, 116],
  [-61, 113.6],
  [-55, 112.8],
  [-50.6, 115.2],
  [-47.2, 119.4],
  [-43, 118.8],
  [-39.4, 114.8],
  [-34, 112.8],
  [-27.6, 113.4],
  [-21.6, 115.6],
  [-17.2, 120.2],
  [-13.2, 120.6],
  [-10.4, 116.6],
  [-6, 112.6],
  [0, 111],
  [7, 111.4],
  [14, 112.6],
  [21, 111.8],
  [27, 113.6],
  [31, 117.6],
  [35, 117],
  [39, 112.8],
  [45, 111],
  [51, 111.6],
  [56, 113.4],
  [61, 112],
  [66, 110.8],
  [71, 111],
  [76, 110.2],
  [80, 109.6],
  [85, 111],
  [89.6, 113.2],
];
/** sampling step (u), wobble (u) and seed of each organic edge */
const COAST_CURVE = { step: 2.6, wob: 0.55, seed: 3 };
const WEST_CURVE = { step: 2.8, wob: 0.6, seed: 7 };
const SOUTH_COAST = organic(
  SOUTH_COAST_PTS.map(([x, z]): [number, number, EdgeKind] => [x, z, "coast"]),
  COAST_CURVE.step,
  COAST_CURVE.wob,
  COAST_CURVE.seed,
);
/** The west side, north to south, from the camp's latitude round the cove headland (it read as one straight edge on
 *  the map): a cliff bulge, a deep jungle inlet at z 53, a second cliff bulge, the cove's cliff, then the headland's
 *  sea face. North of z 18 it is as it was (the demo seal starts there). */
const WEST_SIDE_PTS: [number, number, EdgeKind][] = [
  [-102, 18, "jungle"],
  [-106.5, 25, "cliff"],
  [-110.4, 32, "cliff"],
  [-104, 39.5, "cliff"],
  [-97, 44.2, "jungle"],
  [-89.6, 47.6, "jungle"],
  [-83.6, 53, "jungle"],
  [-86.2, 58.6, "jungle"],
  [-95, 62.2, "jungle"],
  [-104, 66.2, "cliff"],
  [-109.8, 72.6, "cliff"],
  [-108.6, 79, "cliff"],
  [-104.2, 84.2, "cliff"],
  [-103.4, 89, "cliff"],
  [-105, 95.2, "cliff"],
  [-108.4, 101, "coast"],
  [-109.6, 107, "coast"],
  [-109, 113, "coast"],
  [-107.2, 117.4, "coast"],
];
const WEST_SIDE = organic(WEST_SIDE_PTS, WEST_CURVE.step, WEST_CURVE.wob, WEST_CURVE.seed);
const OVER: [number, number, EdgeKind][] = [
  ...SOUTH_COAST,
  // the east side (G1.5, the map cut: a straight wall read as a tilted block): a rocky point off the beach, coves and
  // headlands down the mangrove shore, a broken cliff line past the colony
  [93.4, 109.6, "cliff"],
  [96.5, 104.5, "cliff"],
  [102, 99, "cliff"],
  [98, 91, "cliff"],
  [103, 84, "jungle"],
  [100, 75, "jungle"],
  [92, 68, "jungle"],
  [99, 57, "jungle"],
  [108, 48, "cliff"],
  [101, 39, "cliff"],
  [92, 31, "jungle"],
  [100, 22, "jungle"],
  [103, 14, "cliff"],
  [109, 4, "cliff"],
  [102, -6, "jungle"],
  [94, -16, "jungle"],
  [101, -26, "jungle"],
  [108, -38, "cliff"],
  [104, -48, "cliff"],
  [102, -56, "cliff"],
  [96, -70, "cliff"],
  [74, -71, "cliff"],
  [73, -87, "cliff"],
  [59, -87, "cliff"],
  [58, -71, "cliff"],
  [52, -74, "cliff"],
  [50, -92, "jungle"],
  [54, -108, "river"],
  [40, -109.5, "river"],
  [30, -106.5, "river"],
  [22, -105.8, "river"],
  ...PIER_PTS,
  [12, -107, "river"],
  [4, -106.6, "river"],
  [0, -109, "river"],
  [-1.5, -116, "river"],
  [-30, -116, "river"],
  [-70, -112, "river"],
  // the west side: the same idea, coves cut into the jungle wall and rocky points out of the cliffs
  [-90, -100, "jungle"],
  [-95, -92, "jungle"],
  [-101, -84, "cliff"],
  [-93, -77, "cliff"],
  [-103, -66, "cliff"],
  [-110, -56, "cliff"],
  [-102, -47, "jungle"],
  [-99, -38, "jungle"],
  [-104, -30, "jungle"],
  [-101, -20, "jungle"],
  [-90, -13, "jungle"],
  [-102, -4, "cliff"],
  [-110, 2, "cliff"],
  [-101, 9, "jungle"],
  ...WEST_SIDE,
];
/** the land alone: the outline without the pier decks (what the terrain and the shore paint follow) */
export const LAND: [number, number, EdgeKind][] = OVER.filter((q) => !PIER_PTS.includes(q));
/** walkable outline. The grotto is carved space (chambers + corridors), which is what a cave is */
export const SHAPES: Shape[] = [
  { t: "poly", pts: OVER },
  { t: "ellipse", x: 150, z: 62, rx: 11, rz: 8, under: true },
  { t: "ellipse", x: 168, z: 26, rx: 15, rz: 11, under: true },
  { t: "ellipse", x: 154, z: -24, rx: 11, rz: 9, under: true },
  { t: "ellipse", x: 192, z: 44, rx: 6, rz: 5, under: true },
  {
    t: "capsule",
    pts: [
      [153, 55],
      [158, 44],
      [162, 35],
    ],
    w: 5.6,
    under: true,
  },
  {
    t: "capsule",
    pts: [
      [164, 17],
      [159, 2],
      [156, -15],
    ],
    w: 5.6,
    under: true,
  },
  {
    t: "capsule",
    pts: [
      [180, 31],
      [185, 37],
      [189, 41],
    ],
    w: 5.0,
    under: true,
  },
];

// ------------------------------------------------------- zones (names, ground paint, scatter biome; never walkability)
const rect = (x0: number, z0: number, x1: number, z1: number): Pt[] => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];
const oval = (x: number, z: number, rx: number, rz: number, n = 14): Pt[] =>
  Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * 6.2832) * rx, z + Math.sin((i / n) * 6.2832) * rz] as Pt);
/** first match wins: small zones go before the big ones they sit in */
export const ZONES: Zone[] = [
  {
    id: "wreck",
    name: "The Prison Ferry",
    pts: rect(58.5, 97.2, 71.5, 104.8),
    ground: "plank",
    biome: "yard",
    flat: true,
  },
  // the cove: the old oval (x -100..-68, z 85..107) and the rocky headland that now closes its bay on the west; the
  // label stays where the oval put it
  {
    id: "cove",
    name: "Smuggler's Cove",
    ground: "sand",
    biome: "beach",
    label: [-84, 96],
    pts: [
      [-68, 96],
      [-70, 103],
      [-76, 108.5],
      [-86, 108.5],
      [-96, 106.5],
      [-100, 111],
      [-104, 120],
      [-111, 119],
      [-112, 104],
      [-105, 94],
      [-100, 88],
      [-92, 85.4],
      [-84, 85],
      [-74, 87.6],
    ],
  },
  {
    id: "beach",
    name: "Exile Beach",
    ground: "sand",
    biome: "beach",
    pts: [
      [-70, 93],
      [-30, 90],
      [30, 90],
      [72, 92],
      [96, 96],
      [98, 124],
      [-112, 124],
      [-112, 106],
      [-96, 104],
    ],
  },
  {
    id: "palms",
    name: "Palm Edge",
    pts: [
      [-30, 90],
      [30, 90],
      [28, 58],
      [-26, 58],
    ],
    ground: "grass",
    biome: "jungle",
  },
  { id: "westbend", name: "Lookout Bend", pts: oval(-38, 61, 9, 7), ground: "grass", biome: "jungle" },
  { id: "camp", name: "Peel Gang Camp", pts: rect(-79, 11, -45, 41), ground: "dirt", biome: "yard", flat: true },
  {
    id: "mangrove",
    name: "Mangrove Boardwalk",
    pts: [
      [30, 76],
      [56, 80],
      [96, 76],
      [98, 40],
      [84, 30],
      [56, 34],
      [34, 46],
    ],
    ground: "mud",
    biome: "swamp",
    water: -0.16,
  },
  { id: "plantation", name: "Old Plantation", pts: rect(-20, 1, 28, 41), ground: "dirt", biome: "farm", flat: true },
  { id: "shrine", name: "???", pts: rect(56.6, -22, 66.4, -11.6), ground: "stone", biome: "ruin", flat: true },
  {
    id: "vault",
    name: "The Warden's Vault",
    pts: rect(75.5, -32, 87, -22.5),
    ground: "stone",
    biome: "ruin",
    flat: true,
  },
  { id: "ruin", name: "Penal Colony", pts: rect(49, -23, 88, 16), ground: "stone", biome: "ruin", flat: true },
  { id: "radio", name: "The Radio Shack", pts: oval(-28, -15, 9, 7), ground: "dirt", biome: "yard", flat: true },
  { id: "planecrash", name: "Bomber Wreck", pts: oval(-66, -44, 16, 12), ground: "dirt", biome: "crash" },
  {
    id: "falls-nook",
    name: "Behind the Falls",
    pts: rect(59, -87, 73, -76),
    ground: "stone",
    biome: "falls",
    flat: true,
  },
  { id: "waterfall", name: "Waterfall Pool", pts: oval(66, -62, 13, 10), ground: "grass", biome: "falls" },
  { id: "hollow", name: "The Sleeper's Hollow", pts: oval(0, -58, 17, 14), ground: "dirt", biome: "hollow" },
  {
    id: "riverbank",
    name: "Raft Landing",
    pts: [
      [-66, -96],
      [-20, -92],
      [46, -94],
      [54, -108],
      [20, -118],
      [-30, -118],
      [-70, -114],
    ],
    ground: "sand",
    biome: "beach",
  },
  // the grotto: an underground sub-level (darker light, cave ground); three ways in, one secret way out
  { id: "grotto-a", name: "Grotto Mouth", pts: oval(150, 62, 12, 9), ground: "cave", biome: "cave", under: true },
  { id: "tunnel", name: "Smuggler Tunnel", pts: oval(192, 44, 7, 6), ground: "cave", biome: "cave", under: true },
  { id: "grotto-b", name: "Smugglers' Hall", pts: oval(168, 26, 16, 12), ground: "cave", biome: "cave", under: true },
  { id: "grotto-c", name: "Root Chamber", pts: oval(154, -24, 12, 10), ground: "cave", biome: "cave", under: true },
];

/** named places that are not zones: a name only (no ground paint, no scatter biome, no flattening), so they never
 *  change how a place looks. They cover only cells no zone covers. The foreman's yard (the boss arena, between Palm
 *  Edge and the Old Plantation) read "Exile Beach" on the HUD (G1.5 council packet) */
export const AREA_LABELS: { id: string; name: string; pts: Pt[] }[] = [
  { id: "yard", name: "Foreman's Yard", pts: rect(-14, 41, 16, 58) },
];
// -------------------------------------------------------- roads (ground paint; the funnels are the things beside them)
/** the full map's switch, read here because ROADS is built before DEMO below */
const NORTH_MODE = typeof location !== "undefined" && /[?&]north\b/.test(location.search);
/** the beach's tracks are sand; the rest of the network is dirt and planks (map/roads.ts) */
const SAND_ROADS = new Set([
  "coast-cove",
  "coast-w1",
  "coast-w2",
  "coast-w3",
  "coast-w4",
  "coast-w5",
  "coast-e1",
  "coast-e2",
  "coast-e3",
  "coast-e4",
  "coast-e5",
  "spit-track",
  "skiff-track",
  "gull-track",
  "cove-landing",
  "headland-track",
  "dune-path",
]);
/** the road network's edges as painted roads: splined (planks stay straight, on their causeway) */
const NETWORK: Omit<Road, "bb">[] = EDGES.map((e, i) => {
  const c = ROAD_CLASS[e.cls];
  const pts: Pt[] = [NODES[e.a], ...e.via, NODES[e.b]];
  const ground = c.ground === "dirt" && SAND_ROADS.has(e.id) ? "sand" : c.ground;
  return {
    id: e.id,
    pts: e.cls === "board" ? pts : spline(pts, 1.6, c.wob, i + 1),
    w: c.w,
    ground,
    cls: e.cls,
    raise: e.cls === "board" ? 0.02 : undefined,
    corridor: e.corridor,
  };
});
const ROADS_: Omit<Road, "bb">[] = [
  ...NETWORK,
  // the boardwalk on past the collapse to the colony: the full map only (?north); the demo keeps no causeway under
  // the missing span, so it ends in the water
  ...(NORTH_MODE
    ? [
        {
          id: "boardwalk-colony",
          pts: [
            [66, 42],
            [68, 32],
            [68, 16],
          ] as Pt[],
          w: 3.4,
          ground: "plank" as const,
          raise: 0.02,
        },
      ]
    : []),
  {
    id: "camp-yard",
    pts: [
      [-60, 42.4],
      [-61, 30],
      [-64, 20],
      [-64, 12],
    ],
    w: 3.0,
    ground: "dirt",
  },
  {
    id: "camp-north",
    pts: [
      [-64, 12],
      [-66, -4],
      [-66, -24],
      [-66, -36],
    ],
    w: 3.0,
    ground: "dirt",
  },
  {
    id: "ridge-road",
    pts: [
      [0, 1],
      [-2, -12],
      [0, -28],
      [0, -44],
    ],
    w: 3.4,
    ground: "dirt",
  },
  {
    id: "radio-spur",
    pts: [
      [-2, -12],
      [-14, -13],
      [-24, -14],
    ],
    w: 2.6,
    ground: "dirt",
  },
  {
    id: "bomber-furrow",
    pts: [
      [-44, -52],
      [-56, -47],
      [-66, -44],
    ],
    w: 5.0,
    ground: "dirt",
  },
  {
    id: "bomber-hollow",
    pts: [
      [-54, -49],
      [-36, -54],
      [-17, -58],
    ],
    w: 3.0,
    ground: "dirt",
  },
  {
    id: "colony-north",
    pts: [
      [71, -22],
      [70, -36],
      [66, -50],
      [64, -56],
    ],
    w: 3.0,
    ground: "dirt",
  },
  {
    id: "falls-hollow",
    pts: [
      [54, -62],
      [36, -60],
      [17, -58],
    ],
    w: 3.0,
    ground: "dirt",
  },
  {
    id: "river-road",
    pts: [
      [2, -72],
      [8, -84],
      [10, -98],
    ],
    w: 3.4,
    ground: "dirt",
  },
  {
    id: "west-beach",
    pts: [
      [-66, -56],
      [-74, -74],
      [-70, -92],
      [-52, -100],
      [-20, -102],
      [8, -102],
    ],
    w: 2.8,
    ground: "sand",
  },
  {
    id: "dock",
    pts: [
      [17, -100.4],
      [17, -103.6],
    ],
    w: 3.0,
    ground: "plank",
  },
  {
    id: "grotto-ab",
    pts: [
      [151, 58],
      [158, 44],
      [164, 32],
    ],
    w: 3.0,
    ground: "cave",
  },
  {
    id: "grotto-bc",
    pts: [
      [164, 18],
      [159, 2],
      [156, -16],
    ],
    w: 3.0,
    ground: "cave",
  },
  {
    id: "grotto-tunnel",
    pts: [
      [178, 30],
      [185, 37],
      [191, 43],
    ],
    w: 2.6,
    ground: "cave",
  },
];
export const ROADS: Road[] = ROADS_.map((r) => ({
  ...r,
  bb: [
    Math.min(...r.pts.map((p) => p[0])) - r.w - 6,
    Math.max(...r.pts.map((p) => p[0])) + r.w + 6,
    Math.min(...r.pts.map((p) => p[1])) - r.w - 6,
    Math.max(...r.pts.map((p) => p[1])) + r.w + 6,
  ],
}));

// ================================================================ the places
// ---------------------------------------------------------------- Exile Beach + the hatch
/** the bunker hatch: home, the start, the first exit. POI.hatch, START and the brass plate are placed from it */
const HATCH = { x: -8, z: 102 };
put("hatch", HATCH.x, HATCH.z, 0, 1, undefined, "hatch");
group(HATCH.x, HATCH.z, 0, [
  ["barrel_teal", 3.4, 2.2],
  ["sack", 3.9, 1.1, 0.6],
  ["driftwood", -4, 3, 0.4, 1.2],
  ["palmlean", -5.5, -3.5, 2.2],
  ["shells", 2.5, 4.5],
  ["beachgrass", -3.5, -1.5],
  ["beachgrass", 5.5, -2.5, 1],
  ["rockm", 6.5, 3.5, 0.3],
]);
put("bottle", -34, 108.5, 0.4, 1, undefined, "bottle");
// cargo the tide brought in, up the beach from the hatch (G1.5 council track C). Build assets only: nature pieces draw
// the dressing rng, and adding them would move the rule scatter everywhere after them
group(-28, 108.4, 0.5, [
  ["crate_wood_b", 0, 0, 0.3],
  ["barrel_wood", 1.4, 0.6],
  ["sack", -1.1, 0.8, 0.4],
]);
group(-34, 107, 0, [
  ["driftwood", 2.5, -0.5, 1.1, 1.3],
  ["shells", -2, 0.5],
  ["rockm", -3.5, -2, 0, 1.1],
  ["beachgrass", 1.5, -3],
]);
// a beached rowboat's worth of flotsam at each end of the sand: the reason to walk the beach
group(-40, 100, 0.3, [
  ["crate_wood_b", 2.2, 0.6, 0.5],
  ["barrel_wood", -1.6, 1.2],
  ["sack_pile", 0.4, -2.0, 0.2],
  ["driftwood", 3, 2.6, 2],
  ["palm", -3.5, -2.6],
  ["rockl", -5.2, 0.8, 1, 1.1],
  ["beachgrass", 4.5, -1.5],
]);
group(34, 104, -0.2, [
  ["barrel_rust", 1.8, 0.4],
  ["barrel_teal", 2.6, 1.2],
  ["driftwood", -2.5, 1.5, 0.7, 1.4],
  ["log", -0.5, -2.4, 1.3],
  ["palmlean", 3.5, -3, 4],
  ["rockm", -4, -0.5],
  ["shells", 0.5, 2.8],
]);
group(1, 95, 0.2, [
  ["driftwood", -2.4, 0.6, 0.4, 1.3],
  ["rockm", 2.6, 1.4],
  ["crate_wood_b", 3.4, -1.6, 0.5],
  ["barrel_rust", -3.6, -1.4],
  ["log", 0.4, -3.2, 1.1],
  ["rockl", -5.5, 2.5, 0, 1.1],
  ["sack", 2.2, -2.6],
]); // what the tide left by the hatch road
group(-12, 97, 0, [
  ["rockm", -1.4, 1.2],
  ["driftwood", 1.6, -1.2, 2, 1.2],
  ["palm", -3.4, -2.4],
  ["rocks", 2.4, 2.2, 0, 1.3],
  ["barrel_wood", -4.6, 1.6],
]);
put("zip_end", 20, 99, 0, 1, undefined, "zip-end");
group(20, 99, 0, [
  ["barrel_wood", 3.2, 1.5],
  ["signpost_a", -2.6, 1.8, 0.4],
  ["rockm", 4.5, -1.5],
  ["beachgrass", -3.5, -1],
]);
for (const [x, z] of [
  [-58, 104],
  [-22, 96],
  [10, 106],
  [46, 97],
  [78, 104],
  [-66, 108],
  [56, 108],
  [-14, 108],
  [86, 99],
])
  group(x, z, rr(0, 6), [
    [rnd() < 0.5 ? "palmlean" : "palm", 0, 0, rr(0, 6), rr(0.9, 1.2)],
    ["beachgrass", 1.6, 0.8],
    ["rockm", -1.8, 1.2, rr(0, 6), rr(0.8, 1.2)],
    ["driftwood", 0.5, -2.2, rr(0, 6)],
  ]);

// ----------------------------------------------------------- The Prison Ferry (enterable hull; the stern boards break)
put("ferry", 64, 101, 0, 1, undefined, "ferry");
breakable("hull-boards", "hull", 60, 98.5, 60, 103.5, 4, false, "The ferry's hold"); // broken stays broken for the raid
WALLS_.push(BOW_HATCH); // shortcut S3: the planks between the bow and the rocks (map/sites.ts)
group(64, 101, 0, [
  ["barrel_rust", 2.25, -0.9],
  ["sack_pile", 2.0, 5.2, 0.2],
  ["crate_wood_b", -1.6, -0.6, 0.3],
  /* off the bow deck and the drifts; the sacks sat under the hold's planks */ ["barrel_teal", -6.6, -3.4],
  ["barrel_teal", -7.4, 2.6],
  ["driftwood", -8.5, 0.5, 1.4, 1.5],
  ["rockl", 9.5, 2, 0, 1.4],
  ["rockl", 8.5, -4.5, 2, 1.2],
  ["rockm", -6, 5.6],
  ["log", -9, -3, 0.4],
  ["signpost_a", -7.6, -0.8, 1.2],
]);

// ---------------------------------------------------------------- Smuggler's Cove (cave portal into the grotto)
put("portal_cave", -97, 91, H, 1, undefined, "cove-cave");
ridge(
  [
    [-66, 90],
    [-70, 96],
  ],
  1.8,
);
ridge(
  [
    [-71, 104],
    [-74, 109],
  ],
  1.8,
); // the cove's rock arms; the gap between them is the way in
ridge(
  [
    [-92, 82],
    [-80, 84],
    [-70, 86],
  ],
  2.0,
  RETIRED,
); // the dune ridge replaces it (level pass, below)
group(-82, 98, 0, [
  ["tarp", -3, -4.5, 0.3],
  ["bedroll_a", -3.2, -4.6, 0.6],
  ["barrel_wood", 3.6, -2.2],
  ["barrel_rust", 4.4, -1.4],
  ["crate_green", 5.2, -3.4, 0.4],
  ["sack_pile", 1.2, -6, 0.2],
  ["campfire", 1, -1.5],
  ["log_bench", 2.6, 0.4, 0.4],
  ["lantern_post", -5.8, -1.5, 1],
  ["driftwood", -1, 5, 0.6, 1.4],
  ["rockl", -8, 3.5, 0, 1.3],
  ["rockm", 7.5, 3.5],
  ["palmlean", -6.5, 7, 1],
  ["shells", 4, 6],
  ["banana_stash", -0.8, -5.2, 0.5],
]);

// ---------------------------------------------------------------- the new coast's rocky points (organic coast pass)
// Rocks in the water off the headland, the cove's east arm and the two rocky points of Exile Beach, so each point
// reads as rock running out into the sea. All outside the walkable outline (their own rng stream: the rest of the
// authored list keeps its rolls). Single rocks only: swimmers reach them, and the multi-rock boulders' mesh runs past
// their collider (glitch "collider").
/** [x, z, how many rocks, their scale] for each rocky point */
const POINT_ROCKS: [number, number, number, number][] = [
  [-105.8, 122.8, 5, 0.9],
  [-112.6, 110.6, 3, 0.7],
  [-67.6, 120.8, 4, 0.8],
  [-47.8, 123.2, 5, 0.9],
  [-43.6, 122.4, 2, 0.7],
  [31.8, 121.4, 4, 0.9],
  [35.8, 120.4, 2, 0.7],
  [92.8, 116.6, 3, 0.8],
];
{
  let cs = 7041;
  const cr = () => (cs = (cs * 16807) % 2147483647) / 2147483647;
  const crr = (a: number, b: number) => a + cr() * (b - a);
  for (const [x, z, n, a] of POINT_ROCKS) {
    for (let i = 0; i < n; i++) {
      const r = crr(0, 2.6);
      const t = crr(0, 6.28);
      cr(); // was the boulders-or-rock pick: drawn still, so every later rock keeps its roll
      const yaw = crr(0, 6.28);
      put("rockl", x + Math.cos(t) * r, z + Math.sin(t) * r * 0.7 + i * 0.5, yaw, a * crr(1.1, 1.6));
    }
  }
}

// ------------------------------------------------------------- Palm Edge: the checkpoint (first building, first guard)
// the Palm Edge boulder rows: the level pass's dune ridge and the forest replace them (below)
ridge(
  [
    [-103, 82],
    [-88, 80],
    [-70, 82],
    [-52, 80],
    [-36, 82],
    [-22, 80],
    [-11, 81],
  ],
  2.0,
  RETIRED,
);
ridge(
  [
    [12, 81],
    [22, 79],
    [30, 78],
  ],
  2.0,
  RETIRED,
);
fence(-9.6, 81, -2.4, 81);
/* starts at the boulders' edge, not inside them */ put("gate", -0.8, 81, 0, 1, { open: true });
fence(0.8, 81, 3.5, 81);
put("building:guard_hut", 6.5, 78.5, -H, 1, { open: true }, "hut-south");
group(0, 80, 0, [
  ["signpost_a", -3.4, 2.2, 0.3],
  ["barrel_wood", 3.2, 3.4],
  ["sack", 3.8, 2.6],
  ["lantern_post", -2.6, -1.6, 2],
  ["log_bench", -4.6, -3.4, 1.3],
  ["crate_wood", -5.6, 1.9, 0.2],
  ["rockm", -7.5, -2],
  ["barrel_rust", 9.6, -3.6],
  ["tarp", -7, -7, 0.2],
  ["bedroll_b", -7, -7.2, 0.4],
]);
group(-14, 72, 0, [
  ["palm", 0, 0],
  ["palm", 3.5, 2.5, 1],
  ["log", 1.8, -2.2, 0.8],
  ["bush", -2, 1.6],
  ["fern", 4.5, -1],
]);
group(14, 70, 0, [
  ["palm", 0, 0, 2],
  ["tree", -3.6, 2.4],
  ["rockl", 2.6, 2.4, 0, 1.2],
  ["stump", -1.6, -2.4],
  ["bigleaf", 3.6, -1.4],
]);
// the fork: three ways on (rule 9: a decision, a sign, a wreck)
group(0, 64, 0, [
  ["signpost_key", -2.8, -1.6, 0.6],
  ["signpost_raft", 2.6, -2.4, -0.4],
  ["lantern_post", 2.9, 1.9, 1],
  ["log_bench", -3.4, 2.4, 0.3],
  ["rockm", 4.5, 3.5],
]);
group(-18, 66, 0.2, [
  ["crate_wood_b", 0, 0, 0.4],
  ["barrel_wood", 1.3, 0.5],
  ["barrel_wood", 1.9, -0.6],
  ["sack_pile", -2.3, 0.9, 1],
  ["log", -0.6, 2.2, 0.2],
  ["stump", 2.8, 1.9],
]); // a looted cart's load
// (the overgrown middle road's logs gave way to the foreman's loading yard, G1.5: see the Old Plantation)

// ---------------------------------------------------------------- Lookout Bend (a bandit lookout over the west trail)
group(-38, 60, 0, [
  ["campfire", 0, 0],
  ["log_bench", -2.2, 0.8, 1.2],
  ["log_bench_b", 1.4, 2.2, 0.2],
  ["tent_b", -3.5, -4.2, 0.4],
  ["barrel_wood", 3.4, -2.6],
  ["sack", 2.8, -3.4],
  ["signpost_key", 5.5, 3.5, -0.6],
  ["lantern_post", -5, 2.5, 2.4],
  ["rockl", 6, -4.5, 0, 1.3],
  ["bedroll_a", -1.4, -2.2, 0.4],
]);
ridge(
  [
    [-44, 66],
    [-34, 70],
    [-24, 70],
  ],
  1.7,
  RETIRED,
); // the lookout tower's rise stands here now
group(-50, 50, 0, [
  ["log", -2.2, 1.6, 0.9],
  ["rockl", 3.4, 2.6, 0, 1.4],
  ["rockl", -4, -2.6, 0, 1.2],
  ["stump", 1.2, -2.4],
  ["fern", 0, 3.4],
]); // the choke before the camp gate

// ---------------------------------------------- Peel Gang Camp (palisade compound; the key crate is up the watchtower)
// the palisade follows the ground (level pass, map/level.ts CAMP_RING): a bowed west wall, a jogged south wall, the
// breakable east stretch and a back gate toward Signal Rock; the north wall is the demo border and stays straight
{
  const camp = ring("palisade", CAMP_RING, CAMP_GAPS);
  P.push(...camp.placed);
  WALLS_.push(...camp.walls);
}
put("watchtower", -73, 17, 0.25, 1, undefined, "watchtower");
put("well", -52, 22, 0.3, 1, undefined, "camp-well");
put("campfire", -62, 27, 0, 1, undefined, "campfire");
group(-62, 27, 0, [
  ["log_bench", -2.3, 0.7, 1.25],
  ["log_bench_b", 1.3, 2.3, 0.15],
  ["log_bench_b", 1.9, -1.6, -0.9],
  ["lantern", -1.9, 1.9],
  ["bedroll_a", -3.6, -1.6, 0.6],
  ["satchel", -0.9, 3.6, 0.7],
]);
group(-60, 22, 0, [
  ["stump", -2.4, 0.6],
  ["barrel_wood", 3.2, -1.4],
  ["barrel_teal", 4.1, -0.8],
  ["sack_pile", -4.4, -2.2, 0.6],
  ["log", 1.4, -3.4, 0.4],
  ["crate_wood_b", -5.6, 1.4, 0.3],
  ["lantern", 0.6, 1.6],
  ["bedroll_b", 4.6, 2.4, 1.2],
]); // the yard between the fire and the north gate
put("tent_a", -71, 26, 0.5);
put("tent_b", -66.5, 16.5, 0.35);
put("tent_b", -55.5, 16, -0.3);
group(-52, 34, -0.4, [
  ["tarp", 0, 0],
  ["bedroll_b", -0.3, -0.3, 0.4],
  ["crate_wood_b", 1.4, -1.0, 0.3],
  ["lantern_post", -3.2, 2.2, 0.4],
]);
group(-56, 30, 0, [
  ["crate_green", 1.7, -0.8, -0.25],
  ["barrel_wood", 0.4, 1.6],
  ["barrel_rust", 1.4, 1.3],
  ["sack_pile", 2.8, 1.4, 0.4],
  ["ammo_box", -0.8, 1.6, 0.5],
  ["sack", 0.7, -1.7, 1],
]);
group(-66, 35, 0, [
  ["lemon_stand", 0, 0, 0.3],
  ["barrel_teal", 2.2, 0.8],
  ["sack", -1.4, 0.9],
  ["banana_stash", -3, -0.6, 0.2],
]);
group(-70, 21, 0, [
  ["banana_stash", 1.2, 2.4, 0.2],
  ["barrel_wood", -5.5, 1.4],
  ["sack_pile", -5, 6.5, 1.2],
  ["lantern_post", 4.6, -2.6, 2.2],
  ["barrel_rust", -6, -6.4],
]);
group(-49, 15, 0, [
  ["barrel_wood", 0, 0],
  ["barrel_wood", 1, 0.8],
  ["sack_pile", -2.4, 0.6, 0.3],
  ["lantern_post", 0.8, 3.5, 3],
]);
group(-64.4, 46.8, 0, [
  ["signpost_a", 3.2, 1.6, 0.3],
  ["barrel_wood", -3, 0.6],
  ["rockm", 4.5, 3],
  ["log", -4.8, 2.6, 0.5],
]);
// G1 council fix round 1: the camp read as equipment spaced out on clean sand. It is lived in now: a sandbag post
// covering the south gate with a decoy sentry behind it, the gang's washing strung by the stores, a lean-to bunk,
// crates stacked where they were unloaded, a second decoy propped by the fire.
group(-57.0, 38.0, 0.2, [
  ["sandbags", 0, 0],
  ["dummy_seated", 0.4, -1.3, -0.2],
  ["barrel_wood", 2.2, -1.1],
  ["ammo_box", -1.2, -1.0, 0.4],
]);
put("sandbags", -63.9, 38.9, -0.12);
put("washing_line", -57.2, 34.2, 0.25);
put("lean_to", -67.6, 30.9, 0.35);
group(-67.6, 30.9, 0.35, [
  ["lantern", 2.2, 2.4],
  ["sack", 0.5, 2.3, 0.4],
  ["barrel_teal", 2.6, -0.6],
]); // clear of the roof and its corner stakes
put("crate_stack", -47.8, 32.6, 0.3);
put("crate_stack", -74.2, 37.0, -0.25);
put("dummy_seated", -62.7, 24.3, 0.1);
group(-69.4, 20.4, 0, [
  ["sack_pile", 0, 0, 0.8],
  ["bedroll_a", 1.9, 0.9, 0.3],
  ["lantern", -1.4, 1.0],
]);
// the shortcut track east of the breakable palisade
group(-34, 26, 0.1, [
  ["barrel_wood", 0, 1.9],
  ["barrel_rust", 1, 2.6],
  ["crate_wood_b", -1.4, 2.4, 0.6],
  ["sack", 0.4, 3.4],
  ["stump", -2.6, -2.2],
  ["rockm", 3, -2.4],
]);

// --------------------------- Old Plantation (farmhouse + barn, fields, tractor, the molasses vat, the zipline lookout)
enclosure(
  "fence",
  -18,
  3,
  26,
  40,
  [
    { side: "s", at: -2, w: 3.2, gate: true },
    { side: "n", at: 0, w: 3.2, gate: true },
    { side: "w", at: 24, w: 3.2, gate: true },
    { side: "e", at: 12, w: 3.2, gate: true },
    { side: "s", at: 16, w: 4.5 },
    { side: "w", at: 9, w: 3.5 }, // broken stretches: fences are low cover, not locks
    // two more broken stretches (organic zone pass): the pens sag and gap
    { side: "e", at: 33, w: 2.6 },
    { side: "n", at: 15, w: 2.4 },
    // the south run faces the foreman's yard and the banana rows: it stays as it was
  ],
  "",
  { sides: "new", amp: 0.8, seed: 4402 },
);
put("building:farmhouse", -6.5, 11.5, 0, 1, undefined, "farmhouse");
put("building:barn", 17.5, 24.5, -H, 1, { open: true }, "barn");
put("tractor", 6, 31, 0.4, 1, undefined, "tractor");
// the asset base sits 0.54 u under its origin: lifted so the staves stand on the ground
put("vat", -9, 31, 0, 1, { lift: 0.4 }, "vat");
put("zip_tower", 21, 8, 0, 1, undefined, "zip-tower");
rows(-16, 22, -12, 27);
rows(8, 34, 23, 38.5);
rows(-16, 34.5, -4, 38.5, 2.4, 2.2);
group(2, 22, 0, [
  ["barrel_wood", 3.5, -2.5],
  ["barrel_wood", 4.4, -1.8],
  ["sack_pile", 4.2, 0.4, 1.4],
  ["log_bench", -3, 3.5, 0.2],
  ["lantern_post", -3.2, -2.6, 1],
  ["crate_wood_b", 5.6, 3.2, 0.3],
  ["banana_stash", -4.5, 0.4, 1.2],
]);
// The foreman's loading yard (G1.5 boss arena): the stretch of road between the fork and the plantation's south gate,
// where Foreman Knucklebark checks every bunch that leaves. Cover in a loose ring 6-10 u out so a throw can be broken
// (two crate stacks and the cart load are tall; the sandbags and logs are waist-high and shots pass), the road itself
// kept clear (x -2..2), the yard open to the south so you can back out toward the fork and the west trail.
group(1, 50, 0, [
  // the two sandbag runs are per-raid now (BOSS_PROPS): his charge bursts them
  ["crate_stack", -9, -3.4, 0.25],
  ["crate_stack", 8.6, 3.4, -0.3],
  ["barrel_rust", 10.2, -2.6],
  ["barrel_wood", 11.1, -1.7],
  ["crate_green", -10.6, 3.4, 0.4],
  ["barrel_teal", -11.9, 2.1],
  ["log", 4.2, 9.2, 1.35],
  ["stump", 6.6, 9.8],
  ["log_bench", 12.6, 6.4, -0.4],
  ["lantern_post", 12.4, 4.6, 2.2],
  ["sack_pile", -12.8, -2.4, 0.5],
  ["banana_stash", -4.6, -6.6, 0.1],
  ["banana_stash", 4.4, -7.4, -0.2],
  ["signpost_a", 2.8, 10.6, 0.2],
  ["rockm", -13.6, 8.4],
  ["bush", -14.4, 10.2],
  ["banana", 15.6, 0.6],
  ["banana", 14.8, -4.2],
  ["fern", -15.2, 4.6],
]);
// a stack waiting to be loaded at the yard's east side, clear of the porch-to-barn path and the fighting lane (G1.5
// council track C: the yard read as a bare square)
group(9, 13.5, 0.2, [
  ["crate_stack", 0, 0, 0.3],
  ["crate_wood_b", 1.7, 0.9, 0.6],
  ["sack", -1.4, 0.9, 0.4],
]);
group(6, 31, 0, [
  ["barrel_rust", 3, 1.6],
  ["sack", -2.6, 1.2],
  ["crate_wood", -2.8, -1.8, 0.5],
  ["log", 1, 3.6, 0.3],
]);
group(-9, 31, 0, [
  ["barrel_wood", 3.2, -2.4],
  ["barrel_wood", 3.9, -1.5],
  ["barrel_rust", 3.6, 3.4],
]);
group(21, 8, 0, [
  ["barrel_wood", -3, 1.5],
  ["sack_pile", -3.2, -1.6, 0.4],
  ["signpost_a", 2.6, 3, 0.2],
  ["crate_wood_b", 3, -2, 0.2],
]);
group(-6.5, 18.5, 0, [
  ["log_bench", -2.4, 0.4],
  ["barrel_teal", 3.6, 0.2],
  ["lantern_post", 1.6, 1.8, 1],
  ["sack", -4.4, 0.6],
]);
group(-22, 23, 0, [
  ["signpost_a", 0.6, -2.4, 1.2],
  ["banana_stash", 0.4, 2.2],
  ["barrel_wood", -1.2, 2.8],
]);
group(38, 9, 0, [
  ["barrel_wood", -0.6, 2.4],
  ["barrel_rust", 0.4, 3.2],
  ["lantern_post", 1.6, -2.4, 0.4],
  ["log_bench", -2.4, -2.6, 0.2],
  ["rockl", 3.6, 3.4, 0, 1.3],
  ["rockl", -4.4, -4.2, 0, 1.2],
  ["sack", 1.4, 2.4],
]); // the halfway post on the colony road

// ----------------------------------------------------- the central ridge (north of the plantation) and the radio shack
// the central ridge: an outcrop the terrain lifts behind (level pass, below), not a boulder row
ridge(
  [
    [-44, -2],
    [-30, -3],
    [-16, -1],
    [-4, -2],
  ],
  2.1,
  RETIRED,
);
ridge(
  [
    [4, -2],
    [18, -1],
    [32, -3],
    [44, -6],
  ],
  2.1,
  RETIRED,
);
put("building:radio_shack", -27.5, -15.5, 0, 1, undefined, "radio");
group(-27.5, -15.5, 0, [
  ["barrel_rust", 4.2, 0.6],
  ["barrel_rust", 4.4, -0.6],
  ["crate_wood_b", -4.4, 1.4, 0.3],
  ["lantern_post", 2.4, 3.6, 1],
  ["signpost_a", 5.5, 4, 0.6],
  ["sack_pile", -4.2, -1.4, 1.2],
  ["wall_palisade_post", -1.6, -3.4, 0, 1.5],
  ["rockl", -6.5, 3.5, 0, 1.2],
  ["log_bench_b", 0.4, 4.4, 0.1],
]);
group(-2, -12, 0, [
  ["signpost_raft", 2.6, 0.6, -0.3],
  ["rockm", -3.2, 1.6],
  ["log", 3.6, -2.4, 0.9],
  ["stump", -3.4, -2.2],
]);
put("bridge", 0, -28, H); // a plank bridge over the dry creek
group(0, -28, 0, [
  ["rockl", -4.2, 0.6, 0, 1.3],
  ["rockl", 4.4, -0.4, 0, 1.2],
  ["rockm", -5.6, -2.4],
  ["rockm", 5.8, 2.2],
  ["reeds", -3, 2.6],
  ["reeds", 3.2, -2.8],
  ["log", 6.5, -3, 0.4],
]);
group(1, -40, 0, [
  ["signpost_a", -2.8, 0.6, 2.6],
  ["rockl", 3.4, 1.4, 0, 1.3],
  ["stump", -3.6, -1.6],
  ["stump", 3, -2.6],
  ["log", -4.6, 2.6, 1],
]); // the warning before the hollow

// ------------------------------------------ Mangrove Boardwalk (causeway over the swamp; wade off it at your own risk)
boardwalk([
  [30, 58],
  [48, 54],
]);
boardwalk([
  [48, 54],
  [56, 50],
]);
boardwalk([
  [56, 50],
  [66, 42],
]);
boardwalk([
  [66, 42],
  [68, 32],
]);
boardwalk([
  [48, 54],
  [44, 64],
]);
boardwalk([
  [44, 64],
  [46, 70],
]);
put("boardwalk_ramp", 27.4, 58.6, 0.22, 1, { deck: true });
put("boardwalk_ramp", 68, 29.4, H, 1, { deck: true });
for (const [x, z, s] of [
  [38, 62, 1.1],
  [36, 50, 1],
  [44.6, 48.4, 1.2],
  [54, 58, 1.1],
  [60, 54, 1],
  [52, 44, 1.1],
  [62, 46, 0.9],
  [72, 46, 1.2],
  [62, 36, 1],
  [74, 36, 1.1],
  [40, 70, 1.2],
  [52, 68, 1],
  [50, 74, 1.1],
  [80, 56, 1.2],
  [70, 62, 1],
  [84, 44, 1.1],
  [34, 66, 1],
  [60, 68, 1.2],
  [88, 64, 1],
  [78, 70, 1.1],
  [66, 74, 1],
])
  // (44.6, 48.4 was 44, 48: its stilt feet closed a 4-cell nav pocket with the two scatter trees west of it)
  put("mangrove", x + rr(-0.6, 0.6), z + rr(-0.6, 0.6), rr(0, 6.28), s);
group(48, 54, 0, [
  ["barrel_teal", 1.5, -2.0],
  ["sack", -1.6, -1.9],
  ["lantern_post", 2.2, 1.9, 2],
]);
group(46, 70, 0, [
  ["barrel_wood", 1.3, 1.2],
  ["crate_wood_b", -1.4, 1.5, 0.3],
  ["lantern_post", 1.6, -1.4, 1],
]);
group(66, 42, 0, [
  ["barrel_rust", 1.9, 1.4],
  ["sack_pile", -2.2, -1.2, 0.5],
]);
group(68, 24, 0, [
  ["signpost_a", 2.6, 1.4, 0.2],
  ["rockm", -3, 0.6],
  ["log", 3.4, -2.6, 1.2],
  ["barrel_wood", -2.6, -2.4],
]);

// --------------------------------------- Penal Colony (stone compound, the cellblock, the cracked wall, the vine door)
enclosure("stone", 50, -22, 86, 14, [
  { side: "s", at: 68, w: 4.4, posts: "pillar_a" },
  { side: "w", at: 2, w: 4.4, posts: "pillar_b" },
  { side: "n", at: 71, w: 4.0, posts: "pillar_b" },
  { side: "n", at: 80, w: 5.2 }, // the vine door stands in the north wall
  { side: "e", at: 4, w: 5.0 }, // the east wall has fallen in: rubble you can climb round, and a view of the swamp
]);
put("building:cellblock", 66.5, -7.5, 0, 1, { open: ["block_door", "cell2"] }, "cellblock");
put("vine_door", 80, -22, 0, 1, undefined, "vine-door");
put("vault", 81.2, -27.4, 0, 1, undefined, "vault");
put("fusebox", 84.2, -21, -0.4, 1, undefined, "fusebox");
for (let i = 0; i < 4; i++)
  for (let k = 0; k < 2; k++) put(`ruin_floor_${"abc"[(i + k) % 3]}`, 60 + i * 4.1, 2.4 + k * 4.1, (i + k) % 2 ? H : 0);
group(68, 6, 0, [
  ["pillar_a", -9.6, -3.4],
  ["pillar_b", -3.2, -3.8],
  ["pillar_c", 3.4, -3.6, 0.2],
  ["pillar_a", 9.8, -3.2],
  ["pillar_b", -9.8, 5.4],
  ["pillar_a", 9.6, 5.2],
  ["rubble_pile", 5.6, 1.4, 0.6],
  ["barrel_wood", -6.0, 3.4],
  ["crate_wood_b", -5.2, 1.9, 0.3],
  ["ruin_wall_broken", -13, 4.6, H],
  ["rubble_pile", -11.5, -1.6],
  ["lantern_post", 2.6, 6.2, 1],
  ["barrel_rust", 12.6, 2.4],
  ["sack_pile", 13.2, -2.6, 1.2],
]);
put("ruin_arch", 68, 14.2, 0);
put("ruin_steps", 68, 16.2, Math.PI);
group(86, 4, 0, [
  ["rubble_pile_rock", -0.6, -1.6],
  ["rubble_pile", 0.4, 1.4, 1],
  ["rubble_pile_rock", 1.2, -0.2, 2],
  ["rockl", 2.6, 3.6, 0, 1.2],
  ["pillar_c", -2.4, 2.6, 1.9],
]);
group(53, -16, 0, [
  ["rubble_pile", -1.4, -2.6],
  ["barrel_wood", 0.6, -3.6],
  ["pillar_b", 0.4, 2.6],
]);
group(72, -17, 0, [
  ["ruin_wall_broken", 2.4, 1.6, 0.3],
  ["crate_wood", -2.5, -2.8, 0.2],
  ["rubble_pile", 5, -2.6, 1],
  ["pillar_a", 9.5, 1.8],
  ["barrel_rust", 12.6, -2.2],
]);
group(80, -22, 0, [
  ["rubble_pile", -4.2, 2.2],
  ["lantern_post", -3.4, 1.6, 1],
  ["pillar_b", 3.6, 3.2],
]);
// the secret shrine: a walled court behind the cellblock. The only way in is through the cracked back wall of cell 1
wall("stone", 56.5, -22, 56.5, -11.7);
wall("stone", 66.5, -22, 66.5, -11.7);
put("statue", 61.5, -18.6, 0, 1, undefined, "statue");
put("ruin_floor_c", 61.5, -18.4, 0);
group(61.5, -17, 0, [
  ["pillar_b", -3.6, -3.6],
  ["pillar_b", 3.6, -3.6],
  ["rubble_pile", -3.2, 3.6],
  ["lantern", -1.6, 0.4],
  ["lantern", 1.6, 0.4],
  ["banana_stash", 3.2, 3.4, 1],
  ["fern", -3.6, 0.6],
  ["bigleaf", 3.8, 0.2],
]);
// the vault's own walls: the rock it is cut into (west side low so the camera sees in)
ridge(
  [
    [75.6, -24.2],
    [75.2, -31.6],
  ],
  1.25,
);
// (two runs here, 73.7-76.4 and 83.6-86, doubled the compound's own north wall in the same place: coplanar stone,
// removed G1.5-12)

// ---------------------------------------------------------------- Bomber Wreck (EGG ep03) and the road from the camp
put("bomber", -66, -44, 0.3, 1, undefined, "bomber");
group(-66, -44, 0.3, [
  ["rubble_pile_rock", -7.6, 1.2],
  ["rubble_pile_rock", -8.4, -1.4, 1],
  ["barrel_rust", 3.4, 3.2],
  ["barrel_rust", 5.0, 4.6],
  ["crate_wood_b", 2.2, -3.4, 0.4],
  ["sack_pile", 5.6, -3.2, 0.3],
  ["stump", -4.4, 5.6],
  ["stump", -6.4, -4.0],
  ["log", 9.5, 5, 0.6],
  ["tarp", 9, -5.5, 0.4],
  ["bedroll_a", 9.2, -5.6, 1],
  ["campfire", 6.5, -8.5],
  ["log_bench_b", 4.6, -9.6, 0.4],
  ["rockl", -10, 6, 0, 1.3],
  ["lantern_post", 11.5, -2.4, 2],
]);
put("bomber_debris_a", -56.4, -46.2, 0.8);
put("bomber_debris_b", -59.6, -51.6, 2.1);
put("bomber_debris_c", -70.6, -51.4, 0.4);
put("bomber_debris_a", -70.4, -38.4, 3.6);
put("bomber_debris_c", -52.6, -48.8, 1.4);
put("bomber_debris_b", -47.6, -51.2, 0.3);
group(-58, -40, 0, [
  ["rubble_pile_rock", 0, 0],
  ["stump", 2.4, 1.6],
  ["stump", -1.6, 2.6],
  ["log", 3.6, -1.6, 0.6],
  ["rockm", -3.2, -1.4],
  ["barrel_rust", 1.2, -2.8],
  ["sack", -2.4, -2.6],
  ["rubble_pile_rock", 4.6, 2.6, 1],
]); // what the bomber shed along its furrow
group(-70, -6, 0, [
  ["tarp", 0, 0, 1.1],
  ["crate_wood_b", 0.4, 0.2, 0.3],
  ["barrel_wood", -2.6, 1.6],
  ["sack_pile", 2.4, -2, 0.4],
  ["bedroll_b", -0.6, -0.8, 1.2],
  ["lantern_post", 3.4, 2.4, 1],
  ["rockl", -4.5, -2.5, 0, 1.2],
]); // a smuggler stash on the way
group(-64, -22, 0, [
  ["log", -3.6, 0.6, 0.2],
  ["log", 3.4, -0.4, -0.2],
  ["stump", -5.2, -1.8],
  ["rockl", 5.6, 2, 0, 1.3],
  ["rockm", -6, 2.4],
  ["signpost_a", 2.4, 2.6, 0.5],
]); // a log barricade
ridge(
  [
    [-48, -30],
    [-40, -38],
    [-32, -42],
  ],
  1.8,
);
group(-36, -53, 0, [
  ["stump", -2, 1.4],
  ["stump", 1.4, 2.2],
  ["stump", 3, -1.2],
  ["stump", -3.4, -2.2],
  ["log", 0.4, -3.2, 0.3],
  ["log", -1, 3.8, 1.2],
  ["sack_pile", 4.6, 1.8, 0.4],
  ["crate_wood_b", -4.8, 0.4, 0.2],
  ["barrel_wood", 5.2, -2.6],
]); // the logging site

// ------------------------------------------ The Sleeper's Hollow (giant tree, the audit notice, roots into the grotto)
put("giant", -6, -66, 0, 1, undefined, "giant-tree");
put("audit", -6, -63.1, 0, 1, undefined, "audit");
put("portal_roots", -15, -68, 0.5, 1, undefined, "hollow-roots");
for (const [x, z, s] of [
  [-17, -50, 1.5],
  [-20, -60, 1.3],
  [16, -48, 1.4],
  [20, -58, 1.5],
  [17, -68, 1.3],
  [10, -72, 1.2],
  [-8, -74, 1.4],
  [8, -45, 1.2],
  [-9, -45, 1.3],
])
  put(rnd() < 0.35 ? "boulders" : "rockl", x, z, rr(0, 6.28), s);
for (const [x, z] of [
  [-13, -47],
  [13, -45],
  [22, -52],
  [21, -64],
  [14, -71],
  [-2, -74],
  [-21, -55],
  [-19, -64],
  [4, -48],
])
  put("tree", x + rr(-0.5, 0.5), z + rr(-0.5, 0.5), rr(0, 6.28), rr(1.0, 1.25));
group(2, -58, 0, [
  ["bedroll_b", 0, 0.6, 0.3, 2.2],
  ["banana_stash", 3.4, 2.2, 0.5],
  ["barrel_wood", -4.6, 3.4],
  ["sack_pile", 4.2, -2.4, 1],
  ["stump", -3.4, -3.2],
  ["log", 6.5, 4.4, 0.4],
  ["rockm", -7, 0.4],
]);

// ------------------------------------ Waterfall Pool (walk through the falls to the nook) and the road from the colony
put("waterfall", 66, -72, 0, 1, undefined, "falls");
put("pool", 66, -63.5, 0, 1, { r: 6.4 });
ridge(
  [
    [74.5, -71.5],
    [84, -70],
    [96, -69],
  ],
  2.4,
);
ridge(
  [
    [57.5, -71.5],
    [52.5, -73],
  ],
  2.2,
);
group(66, -62, 0, [
  ["rockl", -8.5, 1.5, 0, 1.4],
  ["rockl", 8.8, 2.4, 0, 1.3],
  ["rockm", -7, 5.4],
  ["rockm", 6.6, 6],
  ["reeds", -6, -2],
  ["reeds", 6.4, -1.6],
  ["reeds", 4.6, 5.2],
  ["lily", -2.4, 1.6],
  ["lily", 2.6, -0.8],
  ["lily", 0.4, 3.6],
  ["log", -10.5, -3.5, 0.6],
  ["flowers", -9, 7],
  ["flowers", 9.5, 6.5],
  ["banana", 11, -2],
  ["bigleaf", -11, 3.5],
]);
group(66, -81, 0, [
  ["lantern", -3.4, 1.2],
  ["barrel_wood", 4.2, -2.4],
  ["sack_pile", -4, -3, 0.4],
  ["bedroll_a", 3, 1.6, 0.4],
  ["rockm", 5, 2.4],
  ["crystal", -5, -1.2],
]);
group(69, -36, 0, [
  ["pillar_c", -3, 0.6, 0.4],
  ["pillar_b", 3.2, -1.4],
  ["rubble_pile", 1, 2.4],
  ["ruin_wall_broken", -4.4, -3.2, 0.5],
  ["barrel_wood", 4.4, 2.6],
  ["stump", -5.4, 3.4],
]); // a fallen colonnade
group(36, -61, 0, [
  ["mushroom", -2.4, 1.4, 0, 1.6],
  ["mushroom", 2.2, 2.4, 0, 1.4],
  ["mushroom", 0.4, -2.8, 0, 1.8],
  ["rockl", -4.4, -2, 0, 1.3],
  ["log", 3.8, -1.6, 0.6],
  ["stump", -3.4, 3.4],
  ["flowers", 4.6, 3.4],
]); // the mushroom ring

// ---------------------------------------------- the north ridge, the river checkpoint, Raft Landing (boathouse + dock)
ridge(
  [
    [-60, -84],
    [-44, -82],
    [-28, -84],
    [-12, -82],
    [1, -84],
  ],
  2.2,
);
ridge(
  [
    [17.4, -84.6],
    [28, -82],
    [40, -84],
    [50, -86],
  ],
  2.2,
); // starts clear of the north hut (its first boulder stood in the hut corner)
fence(2.4, -84.5, 6.4, -84.5);
put("gate", 8, -84.5, 0, 1, { open: true });
fence(9.6, -84.5, 15, -84.5);
put("building:guard_hut", 13.5, -88.5, -H, 1, undefined, "hut-north");
group(8, -86, 0, [
  ["signpost_raft", -3.6, 3.4, 0.2],
  ["barrel_wood", 2.6, 3.6],
  ["lantern_post", -2.8, -2.2, 2],
  ["sack_pile", -4.4, -3.6, 0.4],
  ["log_bench", 3.4, -5.6, 0.3],
  ["barrel_rust", -5.6, -2.2],
]);
put("building:boathouse", -6.5, -110.5, Math.PI, 1, { open: true }, "boathouse");
// The landing: a pier on piles over the river. Sections are 4 u; the deck rides PIER_Y above the water line, a ramp
// brings it down to the sand. The west arm broke off years ago: one section hangs on, its piles march on into the bay.
const DOCK = { y: PIER_Y - 0.1 };
put("boardwalk_ramp", 17, -102.3, -H, 1, DOCK);
put("dock_a", 17, -105.6, H, 1, DOCK);
put("dock_b", 17, -109.6, H, 1, DOCK);
put("dock_a", 17, -113.6, H, 1, DOCK);
put("dock_broken", 13.55, -108, Math.PI, 1, DOCK);
put("dock_piles", 9.2, -108.1, 0.1, 1, DOCK);
put("dock_piles", 5.4, -108.5, -0.25, 1, DOCK);
put("raft", 17, -118.1, 0, 1, { y: -0.34 }, "raft");
group(17, -102, 0, [
  ["barrel_teal", 3.0, 0.3],
  ["barrel_teal", 3.8, -0.6],
  ["barrel_rust", 3.4, 1.3],
  ["sack_pile", -3.4, 0.5, 0.4],
  ["lantern_post", 2.4, -2.5, 1],
  ["crate_stack", -2.8, 3.6, 0.5],
  ["signpost_raft", -2.3, 1.9, 0.3],
  ["log_bench", 5.6, 2.4, 0.3],
  ["sandbags", 6.0, -0.8, 0.5],
]);
// what the river leaves on the high-water line (the wrack line the ground shader paints runs through these)
for (const [x, z, yaw] of [
  [5.6, -104.6, 0.4],
  [9.4, -105.0, 2.1],
  [12.6, -105.1, 1.2],
  [21.6, -103.9, 0.2],
  [25.2, -104.2, 2.6],
  [28.8, -104.6, 0.9],
  [33.5, -105.6, 1.7],
  [38.5, -107.3, 0.3],
])
  group(x, z, yaw, [
    ["driftwood", 0, 0, 0, rr(1.0, 1.4)],
    ["shells", 0.9, 0.3],
    ["pebbles", -0.8, 0.4],
    ["rocks", 0.3, -0.7, rr(0, 6), rr(0.8, 1.2)],
  ]);
group(7.6, -103.4, 0, [
  ["rockm", 0, 0, 0.4, 1.1],
  ["beachgrass", 1.6, 1.2],
  ["rockl", -3.4, 0.9, 1, 1.1],
  ["beachgrass", -2.0, 2.2, 2],
]);
group(26, -102, 0, [
  ["palmlean", 0, 0, 3.4],
  ["rockm", 2.4, 0.6],
  ["beachgrass", -1.6, 1.4],
  ["crate_wood_b", 3.6, -1.2, 0.4],
  ["barrel_wood", 4.5, -0.4],
]);
group(-6.5, -104.5, 0, [
  ["barrel_wood", 5.6, 0.4],
  ["barrel_rust", 6.2, 1.4],
  ["driftwood", -7, -2, 1, 1.4],
  ["log_bench", 0, -1.6, 0.1],
  ["lantern_post", -5.2, -1.2, 1],
  ["sack_pile", -7, 2.4, 1.3],
  ["palmlean", 8.6, 1.2, 2],
]);
group(36, -100, 0, [
  ["palm", 0, 0],
  ["rockl", 3.4, 2.4, 0, 1.3],
  ["driftwood", -2.6, -3.4, 0.3, 1.3],
  ["beachgrass", 2, -2],
  ["barrel_wood", -3.2, 1.6],
  ["shells", 0.6, 3.4],
]);
group(-30, -103, 0, [
  ["palmlean", 0, 0, 1],
  ["driftwood", 3, -2, 1.2, 1.3],
  ["rockm", -3, 1.6],
  ["beachgrass", 2.4, 2.6],
  ["crate_wood_b", -1.6, -2.6, 0.5],
  ["barrel_wood", -2.8, -1.6],
]);
group(-56, -98, 0, [
  ["rockl", 0, 0, 0, 1.4],
  ["rockl", 3.4, -2.6, 0, 1.2],
  ["palm", -3.6, 2.6],
  ["driftwood", 2.4, 3.4, 0.6],
  ["beachgrass", -2, -3],
]);
group(-74, -74, 0, [
  ["log", 0, 0, 0.3],
  ["rockl", 3.6, 2.4, 0, 1.3],
  ["stump", -2.6, -2.4],
  ["fern", 2, -3],
  ["signpost_a", -3, 2.6, 0.4],
]); // the west path's marker

// -------------------------------------- the grotto (underground): mouth, smugglers' hall, root chamber, the tunnel out
put("portal_cave_dark", 141.5, 63, H, 1, undefined, "cove-cave-back");
put("portal_roots", 150, -31.4, 0, 1, undefined, "hollow-roots-back");
breakable("grotto-rubble", "rock", 184.6, 32.4, 180.6, 37.2, 10, true, "The Smuggler Tunnel: a new way home");
// (G1.5 council fix round, track C: the halls' loose barrels, boxes and sacks grouped into working clusters, a supply
// stack, a camp, a store, with soil, spills and the trodden ways between them painted under them in dress.ts)
group(150, 62, 0, [
  ["crate_wood_b", 5.2, -3.6, 0.4],
  ["barrel_wood", 6.2, 2.4],
  ["lantern", 3.4, 3.6],
  ["stalagmite", -2.4, -5.2, 0, 1.2],
  ["mushroom", 1.6, 5.4],
  ["crystal", -4.4, 4.6],
  ["sack", 4.3, -2.7],
]);
group(168, 26, 0, [
  ["tarp", -6.5, -4.5, 0.4],
  ["bedroll_a", -6.4, -4.8, 0.6],
  ["barrel_rust", 6.4, -5.6],
  ["barrel_wood", 7.4, -4.6],
  ["crate_green", 5.2, 5.4, 0.3],
  ["sack_pile", 5.0, -6.6, 0.4],
  ["campfire", -1.6, 1.4],
  ["log_bench_b", -3.6, 2.6, 1.2],
  ["lantern_post", 8.4, 1.4, 2],
  ["stalagmite", 2.4, -7.4, 0, 1.3],
  ["stalagmite", -10.5, -1.4],
  ["crystal", 9.6, 6.4],
  ["banana_stash", 0.6, -4.4, 0.4],
  ["caverock", -9.5, 6.5, 0, 1.2],
]);
group(154, -24, 0, [
  ["roots", -4.4, -5.4],
  ["roots", 5.2, -4.6, 2],
  ["roots", 6.4, 3.2, 4],
  ["mushroom", -5.6, 3.4, 0, 1.4],
  ["mushroom", 2.4, 5.6],
  ["crystal", -6.4, -1.2],
  ["barrel_wood", -0.9, 6.6],
  ["sack_pile", -3, 5.6, 0.4],
  ["stalagmite", 7.6, -1.2],
]);
group(192, 44, 0, [
  ["barrel_wood", -3.4, 2.4],
  ["lantern", 2.4, -2.6],
  ["crate_wood_b", -2.6, -2.8, 0.4],
  ["crystal", 3.6, 2.4],
]);
for (const [x, z] of [
  [155.6, 50],
  [160.4, 40],
  [162.6, 8],
  [157.4, -6],
])
  group(x, z, rr(0, 6), [
    ["stalagmite", 1.7, 0.4, 0, rr(0.8, 1.2)],
    ["mushroom", -1.6, -0.6, 0, rr(0.9, 1.5)],
    ["crystal", -1.9, 1.2],
  ]);

// ================================================================ G1.5 demo slice (row 13)
// Moo: "make a very polished first area and lock the routes to the next". The demo runs from Exile Beach to the Old
// Plantation (with the Mangrove Boardwalk between them, which is open swamp: walling it off would take 150 u of made-up
// barrier across open ground, while the colony's own walls already make a border). Everything north of the line below
// stays in the data; ?north opens it again for development. The line, west to east: a rock ridge from the cliff to the
// camp, the Peel Gang barricade in the camp's north gate, a ridge from the camp to the central ridge, the rockslide in
// the central ridge's gap (the north road), the central ridge, a rockfall in the colony's west gate (the farm road),
// the colony's south wall with the collapsed boardwalk and its fallen arch, and a ridge from the colony to the east
// cliff. The grotto's two ways in (the cove cave and the camp well) are shut too. Duckov closes its routes the same
// way: a visible, solid thing in the world plus a mark on the map (POLISH_FINDINGS 5); the pieces and the names are
// ours.
export const DEMO = !(typeof location !== "undefined" && /[?&]north\b/.test(location.search));
/** the demo's west seal, the cliff to the camp's north-west corner (west to east: the closed side is on its left) */
const WEST_SEAL: Pt[] = [
  [-101.8, 10.6],
  [-97, 8.4],
  [-92, 7.6],
  [-87, 9.6],
  [-83.4, 11.5],
  [-80.6, 12.0],
];
/** border lines the terrain lifts into a rock band on their closed (left) side, so the demo's edge reads as ground
 *  rising into rock and jungle rather than a row of boulders on a ruler line (terrain.ts). Demo only */
export const BORDER_BANDS: { pts: Pt[]; rise: number; fadeX?: [number, number] }[] = DEMO
  ? [
      { pts: WEST_SEAL, rise: 2.8, fadeX: [-86, -79.5] },
      ...OUTCROPS.filter((o) => o.rise > 0).map((o) => ({ pts: o.pts, rise: o.rise })),
    ]
  : [];
/** inside the demo slice (x, z). The grotto and everything north of the line above is out. Used to park sockets and
 *  spawns */
export function inDemo(x: number, z: number) {
  if (!DEMO) return true;
  // the grotto is in the demo (Moo: an underground level with its own map tab); past the cave-in in the Smuggler
  // Tunnel (toward the north exit) is out
  if (x > UNDER_X) {
    // out = past the cave-in AND in the dead-end tunnel chamber (a bare half-plane also cut into the Grotto Mouth)
    const ax = x - TUNNEL_LOCK.x,
      az = z - TUNNEL_LOCK.z;
    return ax * TUNNEL_LOCK.dx + az * TUNNEL_LOCK.dz < 1.5 || ax * ax + az * az > 26 * 26;
  }
  return x < -46 ? z > 12.5 : x <= 50 ? z > (x > 44 ? -8 : -3) : z > 14.6;
}
/** the cave-in across the Smuggler Tunnel: its centre and the way along the tunnel toward the north exit */
const TUNNEL_LOCK = { x: 182.6, z: 34.8, dx: 0.67, dz: 0.74 };
/** a "route closed" record for the map (the lead's M map draws these; see ROUTE_LOCKS below) */
export type RouteLock = {
  id: string;
  kind: "barricade" | "rockslide" | "bridge" | "cave-in";
  label: string;
  note: string;
  x: number;
  z: number;
  under?: boolean;
  /** a point on the demo side and one just past it: the lint checks the first is reachable and the second is not */
  inside: Pt;
  beyond: Pt;
};
export const ROUTE_LOCKS: RouteLock[] = DEMO
  ? [
      {
        id: "camp-north",
        kind: "barricade",
        label: "Peel Gang barricade",
        note: "The gang nailed their north gate shut. The road to the bomber and the radio shack is closed.",
        x: -64,
        z: 11.2,
        inside: [-64, 15],
        beyond: [-64, 7],
      },
      {
        id: "north-road",
        kind: "rockslide",
        label: "Rockslide",
        note: "The ridge came down across the north road. The way to the hollow and the river is closed.",
        x: 0,
        z: -2.4,
        inside: [0, 1.6],
        beyond: [0, -7],
      },
      {
        id: "colony-road",
        kind: "rockslide",
        label: "Rockfall at the colony gate",
        note: "Boulders off the ridge fill the colony's west gate.",
        x: 48.6,
        z: 2,
        inside: [44, 4.5],
        beyond: [53, 2],
      },
      {
        id: "colony-boardwalk",
        kind: "bridge",
        label: "Collapsed boardwalk",
        note: "The boardwalk's last span fell into the swamp and the colony arch came down behind it.",
        x: 68,
        z: 22,
        inside: [66, 38],
        beyond: [68, 10],
      },
      // the grotto is open (lead, 2026-11-15): the cave-in moved from the cove cave's mouth to the Smuggler Tunnel, and
      // the root climb from the Root Chamber up to the Sleeper's Hollow is choked
      {
        id: "smuggler-tunnel",
        kind: "cave-in",
        label: "Cave-in",
        note: "The Smuggler Tunnel has fallen in past the hall. The way out to the north is closed.",
        x: 182.6,
        z: 34.8,
        under: true,
        inside: [179.4, 31.2],
        beyond: [190.6, 42.6],
      },
      {
        id: "hollow-roots",
        kind: "cave-in",
        label: "Choked roots",
        note: "The root tunnel up to the Sleeper's Hollow is packed with fallen earth.",
        x: 150,
        z: -30.2,
        under: true,
        inside: [150, -27],
        beyond: [-13.4, -65.2],
      },
    ]
  : [];
/** points just past every sealing line: the lint checks a monkey can't reach any of them (grid.ts exactReach) */
export const SEAL_PROBES: Pt[] = [];
/** the cove boat: the second way home inside the slice (a smuggler's rowboat at the cove's waterline) */
export const COVE_BOAT = { x: -90, z: 104.5, boat: { x: -92.6, z: 108.8, yaw: 0.62 } };
// its collider: props.ts draws the house kit's boat at 1.25 scale on the slope, this piece puts the hull in the grid
// (dress.ts skips drawing it). It was a 1.6 u tall walk-through (G1.5 zero-glitch gate)
put("cove_boat", COVE_BOAT.boat.x, COVE_BOAT.boat.z, COVE_BOAT.boat.yaw, 1.25, undefined, "cove-boat");
if (DEMO) {
  // a separate stream so the slice never shifts the look of anything authored above
  let ls = 151103;
  const lr = () => (ls = (ls * 16807) % 2147483647) / 2147483647,
    lrr = (a: number, b: number) => a + lr() * (b - a);
  /** boulders and big rocks shoulder to shoulder, overlapping enough that a monkey can't squeeze between (radius
   *  0.45) */
  const seal = (pts: Pt[], s = 1.9, step = 1.25) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i],
        [bx, bz] = pts[i + 1],
        len = Math.hypot(bx - ax, bz - az),
        n = Math.max(1, Math.round(len / (step * s)));
      // lint probes 5 u past the line (its left side walking from the first point: the polylines run with the slice on
      // the right)
      for (let t = 0; t <= len; t += 1.5)
        SEAL_PROBES.push([
          ax + ((bx - ax) * t) / len + ((bz - az) / len) * 5,
          az + ((bz - az) * t) / len - ((bx - ax) / len) * 5,
        ]);
      for (let k = 0; k <= n; k++) {
        if (k === n && i < pts.length - 2) continue;
        const t = k / n,
          big = lr() < 0.35;
        put(
          big ? "boulders" : "rockl",
          ax + (bx - ax) * t + lrr(-0.25, 0.25),
          az + (bz - az) * t + lrr(-0.25, 0.25),
          lrr(0, 6.28),
          (big ? 0.8 : 1) * s * lrr(0.95, 1.12),
        );
        if (lr() < 0.45)
          put(
            lr() < 0.5 ? "bush" : "fern",
            ax + (bx - ax) * t + lrr(-2.2, 2.2),
            az + (bz - az) * t + lrr(1.2, 2.6),
            lrr(0, 6.28),
            lrr(0.9, 1.3),
          );
      }
    }
  };
  // ---- west: the cliff to the camp's north-west corner, the camp's north-east corner to the central ridge
  // (organic coast pass: it ran ruler-straight along z 11-12; now it wanders north over a rock band the terrain lifts
  // behind it, BORDER_BANDS below)
  // ends clear of the camp corner: the plugs close the last metre
  seal(WEST_SEAL, 1.9);
  seal(
    [
      [-44.4, 10.4],
      [-44.6, 4.8],
      [-44.2, -1.4],
    ],
    1.7,
  ); // clear of the palisade corner (rock in a wall reads as a glitch)
  // ---- the Peel Gang barricade: the north gate shut, sandbags behind it, the gang's junk piled outside, a painted
  // sign
  {
    const g = P.find((p) => p.k === "gate" && Math.abs(p.x + 64) < 0.1 && Math.abs(p.z - 12) < 0.1);
    if (g) g.o = { ...(g.o ?? {}), open: false };
  }
  put("sandbags", -64, 12.78, 0);
  group(-64, 10.6, 0, [
    ["crate_stack", -1.4, -0.3, 0.12],
    ["barrel_rust", 1.6, -0.1],
    ["barrel_wood", 2.3, -0.9],
    ["log", 0.4, -1.9, 0.18],
    ["wall_palisade_post", -3.2, -0.6, 0.2],
    ["wall_palisade_post", 3.2, 0.2, 2.1],
    ["signpost_a", 3.4, -1.6, 0.5],
    ["sack_pile", -3.4, -2.2, 0.4],
    ["rocks", 0.6, -3.2, 0.3, 1.2],
  ]);
  group(-64, 15.2, 0, [
    ["crate_wood_b", 2.4, 0.2, 0.3],
    ["lantern", -2.6, -0.8],
  ]); // the lantern stands outside tent_b's door, not in its canvas
  // ---- the rockslide in the central ridge's gap: the north road ends in a slope of fresh rock and a buried signpost
  seal(
    [
      [-4.6, -2.6],
      [-1.6, -3.4],
      [1.4, -3.0],
      [4.4, -2.2],
    ],
    2.0,
    1.05,
  );
  group(0, -2.4, 0, [
    ["rockm", -1.9, 2.2, 0.4, 1.2],
    ["rockm", 1.7, 2.5, 2.2, 1.1],
    ["rocks", -2.4, 3.6, 0.2, 1.3],
    ["rocks", 2.2, 3.9, 1.6, 1.1],
    ["rocks", 0.4, 4.6, 3.1, 1.2],
    ["rockm", 3.6, 2.8, 0.6],
    ["log", -3.2, 2.9, 0.7],
    ["signpost_raft", 3.0, 7.0, 3.14],
    // on the farm-yard side of the locked gate, board pointing east off the path (inside the strip behind the gate its
    // board collider closed a 19-24 cell nav pocket)
  ]);
  // ---- east: the central ridge's end to the colony's west wall; the rockfall in the colony's west gate
  seal(
    [
      [44.8, -6.4],
      [46.0, -7.0],
      [46.8, -7.4],
    ],
    1.8,
  );
  put("rockm", 48.7, -7.9, 1.1, 1.3); // the last metre to the colony wall
  seal(
    [
      [53.2, 0.4],
      [53.2, 2.0],
      [53.2, 3.6],
    ],
    1.7,
    1.0,
  ); // just inside the gateway, clear of its pillars and the wall
  put("rockm", 51.6, -0.9, 0.7, 1.3);
  put("rockm", 51.6, 4.7, 2.3, 1.3); // the corners between the pillars and the pile
  group(48, 2.2, 0, [
    ["rockm", -1.2, -1.4, 0.6, 1.1],
    ["rockm", -1.4, 1.6, 2.4, 1.0],
    ["rocks", -2.6, 0.2, 0.4, 1.3],
    ["rocks", -3.6, 2.6, 1.9, 1.0],
    ["rockm", -2.2, -2.8, 0.2],
  ]);
  // ---- the collapsed boardwalk: its last span and the ramp are gone; a broken section hangs into the water, the piles
  // stand on; behind it the colony's south arch has fallen into its own gateway
  for (let i = P.length - 1; i >= 0; i--) {
    const p = P[i];
    if (
      ((p.k === "boardwalk_a" || p.k === "boardwalk_b") && p.z < 36 && p.x > 66) ||
      (p.k === "boardwalk_ramp" && p.x === 68)
    )
      P.splice(i, 1);
  }
  put("dock_broken", 67.6, 33.8, H + 0.12, 1, { deck: true, tilt: [0.16, 0.05] });
  put("dock_piles", 68.4, 31.4, H + 0.2);
  put("dock_piles", 67.2, 29.2, H - 0.3);
  group(68, 26, 0, [
    ["driftwood", -1.6, 0.4, 0.9, 1.3],
    ["driftwood", 1.4, -1.2, 2.6, 1.2],
    ["reeds", -2.6, 1.6],
    ["reeds", 2.8, 0.8],
    ["rocks", 0.4, -2.4, 0.4, 1.1],
  ]);
  for (let i = P.length - 1; i >= 0; i--) {
    const p = P[i];
    if ((p.k === "ruin_arch" || p.k === "ruin_steps") && p.x === 68) P.splice(i, 1);
  }
  // the fallen arch: a slab of its wall across the gateway (pillar to pillar), rubble either side
  put("ruin_wall_broken", 68, 14.0, 0, 0.95);
  put("rubble_pile_rock", 68.2, 12.3, 1.3, 1.15);
  put("rubble_pile", 67.4, 15.7, 3.3, 1.1);
  put("pillar_c", 69.6, 17.2, 1.2, 0.9);
  put("rocks", 66.2, 16.8, 0.8, 1.2);
  put("rocks", 70.6, 15.6, 2.2, 1.1);
  // ---- the colony's south-east corner to the east cliff
  seal(
    [
      [88.6, 15.2],
      [94, 15.4],
      [102.8, 14.4],
    ],
    1.9,
  );
  // ---- the cove cave has fallen in; the camp well is boarded over (the grotto's two ways in)
  // the Smuggler Tunnel has fallen in past the hall (the breakable rubble that opened it is gone in the demo): cave
  // rock and rubble across the corridor, loose stones spilled back toward the hall
  for (let i = WALLS_.length - 1; i >= 0; i--) if (WALLS_[i].id === "grotto-rubble") WALLS_.splice(i, 1);
  for (const [lx, s, k] of [
    [-2.6, 1.25, "caverock"],
    [-0.9, 1.5, "rockl"],
    [0.9, 1.4, "rockl"],
    [2.6, 1.25, "caverock"],
  ] as [number, number, string][])
    put(k, TUNNEL_LOCK.x + TUNNEL_LOCK.dz * lx, TUNNEL_LOCK.z - TUNNEL_LOCK.dx * lx, lrr(0, 6.28), s);
  for (let t = 3; t <= 11; t += 2)
    // the lint: past it is out of reach
    SEAL_PROBES.push([TUNNEL_LOCK.x + TUNNEL_LOCK.dx * t, TUNNEL_LOCK.z + TUNNEL_LOCK.dz * t]);
  group(TUNNEL_LOCK.x - 1.6, TUNNEL_LOCK.z - 1.8, 0.7, [
    ["rubble_pile_rock", 0, 0, 0.4, 1.1],
    ["rocks", -1.4, 0.8, 1.2, 1.2],
    ["rocks", 1.2, -0.6, 2.2, 1.1],
    ["stalagmite", 2.4, 1.2, 0, 0.9],
  ]);
  // the root climb up to the Hollow: packed earth and roots in front of it
  group(150, -30.2, 0, [
    ["rubble_pile_rock", 0.9, -0.7, 0.6, 1.0],
    ["rocks", 2.6, 1.8, 0.5, 1.2],
    ["rocks", -0.4, 0.6, 1.9, 1.1],
    ["mushroom", -3.0, 1.4, 0, 1.2],
  ]); // in the climb's mouth, clear of the chamber's own roots
  // (the camp well's own model has boards over its shaft: the read says the gang nailed them down, props.ts)
  // ---- the cove boat: the smugglers' rowboat pulled up at the waterline, a lantern on a post, oars and a crate
  group(-88.6, 104.2, 0.62, [
    ["lantern_post", 2.4, 1.6, 2.2],
    ["crate_wood_b", -2.6, 0.8, 0.4],
    ["barrel_wood", -3.2, -0.6],
    ["rocks", 2.6, -1.4, 0.4, 1.1],
    ["signpost_a", -2.0, 2.6, 0.9],
  ]);
}

/** worn footpaths (ground decals, dress.ts): where feet go every day. Drawn darker and patchy on the dirt */
// ================================================================ the level pass
// (research/look/level/DEMO_LEVEL_DESIGN.md)
// Outcrops and tree lines instead of boulder rows, the new sites and landmarks, the planks of the new boardwalk spurs.
// Their own rng stream: the authored list above keeps its rolls
{
  const lr = stream(160451);
  for (const o of OUTCROPS) P.push(...outcrop(o.pts, lr, o.id === "ferry-spur" ? 1.4 : 1.55, o.id.startsWith("dune")));
  for (const t of TREE_LINES) P.push(...treeLine(t.pts, lr));
  P.push(...sitePieces());
  for (const e of EDGES.filter((q) => q.id === "keeper-spur" || q.id === "rootwalk")) {
    P.push(...planks([NODES[e.a], ...e.via, NODES[e.b]], lr));
  }
  // the great mangrove stands where one of the swamp's ordinary mangroves did
  for (let i = P.length - 1; i >= 0; i--)
    if (P[i].k === "mangrove" && Math.hypot(P[i].x - 71.6, P[i].z - 61.6) < 4.5) P.splice(i, 1);
}
/** the foreman's yard: the boss worker's arena, its props stay exactly where they are */
const BOSS_YARD = (x: number, z: number) => x > -16 && x < 18 && z > 39 && z < 60;
clearRoads(
  P,
  NETWORK.filter((r) => r.cls !== "board" && r.cls !== "trail"),
  BOSS_YARD,
);
/** lines whose gaps a monkey must not squeeze through (seal.ts plugs them with the demo border) */
const LEVEL_SEALS: Pt[][] = [
  ...OUTCROPS.filter((o) => o.seal).map((o) => o.pts),
  ...TREE_LINES.filter((t) => t.seal).map((t) => t.pts),
];
export const PATHS: Pt[][] = [
  [
    [-60, 39.6],
    [-60.6, 34],
    [-61.4, 29.6],
  ],
  [
    [-62.6, 25.2],
    [-63.6, 20],
    [-64, 13],
  ], // gate to fire to gate
  [
    [-64.6, 26.6],
    [-68.4, 27.6],
  ],
  [
    [-66.2, 18.6],
    [-63.4, 24.6],
  ],
  [
    [-55.8, 18.2],
    [-60.4, 25.2],
  ], // tent mouths to the fire
  [
    [-60.2, 26.4],
    [-55.4, 24],
    [-53.4, 23],
  ],
  [
    [-60.6, 28.8],
    [-55, 31.4],
    [-53, 32.8],
  ], // to the well, to the stores
  [
    [-63.6, 28.4],
    [-66.2, 30.6],
  ],
  [
    [-63.2, 24.8],
    [-69.6, 19.2],
    [-71.6, 18.2],
  ], // to the lean-to, to the tower
  [
    [10, -98],
    [13.4, -100.4],
    [16.6, -101.4],
  ],
  [
    [8, -102],
    [12.6, -102.4],
    [15.8, -102.2],
  ], // down to the dock
  [
    [-64, -42],
    [-60.6, -46.4],
    [-57, -47.8],
  ], // round the wreck
  // G1.5 row 09, the demo slice: where feet and wheels go at the checkpoint, the plantation, the foreman's yard, the
  // cove
  [
    [4.2, 77.6],
    [1.6, 79.4],
    [-0.6, 80.2],
  ],
  [
    [-6.6, 73.4],
    [-4.2, 76.8],
    [-1.6, 79.6],
  ], // hut door and bunk to the gate
  [
    [-5.2, 17.2],
    [0.4, 19.8],
    [6.4, 22.6],
    [12.8, 24.2],
  ],
  [
    [-6.2, 29.4],
    [-2.2, 29.8],
    [0.4, 28.6],
  ], // porch to barn, vat to the yard
  [
    [5.2, 29.6],
    [2.6, 26.4],
    [1.6, 22.6],
  ],
  [
    [19.2, 20.4],
    [22.4, 15.6],
    [25.2, 12.4],
  ], // tractor to the yard, barn to the east gate
  [
    [-1.3, 41.6],
    [-1.6, 47.6],
    [-1.1, 53.6],
    [-0.6, 59.8],
  ],
  [
    [1.3, 41.8],
    [1.0, 47.8],
    [1.5, 53.8],
    [2.0, 59.6],
  ], // cart ruts through the foreman's yard
  [
    [-80.6, 97.2],
    [-84.4, 100.6],
    [-88.6, 103.6],
  ], // the smugglers' path to their boat
  // the grotto (track C): from the corridor mouths to the fire, the store and the gold; the root chamber's stash
  [
    [163.4, 33.4],
    [165.8, 29.6],
    [167.4, 27.8],
  ],
  [
    [166.6, 26.4],
    [170.4, 23.2],
    [173.4, 20.8],
  ],
  [
    [164.6, 17.2],
    [165.6, 22.4],
    [166.2, 26],
  ],
  [
    [166.8, 28.6],
    [170.4, 31.2],
    [172.8, 32.6],
  ],
  [
    [155.8, -16.4],
    [153.8, -18.2],
    [152.2, -18.6],
  ],
  [
    [155.8, -16.4],
    [156.6, -21.6],
    [157.2, -26],
  ],
];
P.forEach(pinVariant); // multi-rock and leaning nature pieces get a fixed variant (colliders.ts)
/** the demo's border, west to east, as one line that must be closed: the west seal, the camp's north wall (its gate is
 *  the barricade), the north-east seal, the central ridge with the rockslide in its gap, the ridge end to the colony,
 *  the colony's west and south walls (the rockfall and the fallen arch in their gates), the east seal. Ridges authored
 *  for looks had gaps a monkey fits through; seal.ts finds them and plugs them with more rock */
export const DEMO_BORDER: Pt[] = [
  [-103.5, 10.5],
  ...WEST_SEAL.slice(1, -1),
  [-78.6, 12.2],
  [-78, 12],
  [-46, 12],
  [-45, 5.5],
  [-44.2, -1.4],
  [-44, -2],
  [-30, -3],
  [-16, -1],
  [-4.6, -2.4],
  [-1.6, -3.4],
  [1.4, -3.0],
  [4.4, -2.2],
  [18, -1],
  [32, -3],
  [44, -6],
  [47.4, -7.4],
  [50, -8],
  [50, -0.6],
  [53, -0.6],
  [53, 4.4],
  [50, 4.4],
  [50, 14],
  [86, 14],
  [94, 15.4],
  [103.5, 14.4],
];
const BORDER_PLUGS: Placed[] = DEMO
  ? (() => {
      let ps = 902011;
      return plugGaps(P, [DEMO_BORDER, ...LEVEL_SEALS], OVER, () => (ps = (ps * 16807) % 2147483647) / 2147483647);
    })()
  : [];
P.push(...BORDER_PLUGS);
export const PLACED: Placed[] = P;
export const WALLS: Wall[] = WALLS_;

// ================================================================ gameplay sockets
const placedById = (id: string) => {
  const p = P.find((q) => q.id === id);
  if (!p) throw new Error(`grove: no placed piece "${id}"`);
  return p;
};
/** a point in a placed piece's local space, in world coordinates */
const at = (id: string, lx: number, lz: number) => {
  const [x, z] = toWorld(placedById(id), lx, lz);
  return { x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 };
};

/** the vine door: shut until the Vine Key has been extracted once (then the vault opens from raid 2) */
export const DOOR = { x: 80, z: -22, yaw: 0, w: 3.4 };
/** sub-level entrances (fade + move): a = where you stand outside, b = where you arrive. The well is a one-way drop */
export const PORTALS: Portal[] = [
  { id: "cove-cave", a: { x: -93.6, z: 91 }, b: { x: 145, z: 63 }, label: "Enter the grotto" },
  { id: "camp-well", a: { x: -52.6, z: 24.2 }, b: { x: 170, z: 22 }, label: "Jump down the well", oneWay: true },
  { id: "hollow-roots", a: { x: -13.4, z: -65.2 }, b: { x: 150, z: -28 }, label: "Climb into the roots" },
];
/** one-way zipline from the plantation lookout down to the beach: a fast way home from the middle of the map */
export const ZIPLINES = [{ id: "lookout", from: { x: 21, z: 8, h: 6 }, to: { x: 20, z: 99, h: 1.2 } }];
export const POI = {
  hatch: { x: HATCH.x, z: HATCH.z },
  coveBoat: { x: -90, z: 104.5 },
  boss: { x: 1, z: 48.5 },
  raft: { x: 17, z: -113.4 },
  tunnelExit: { x: 193.5, z: 44.5 },
  campfire: { x: -62, z: 27 },
  watchtower: { x: -73, z: 17 },
  ruinCenter: { x: 68, z: 4 },
  raftSign: { x: 0.6, z: -11.4 },
  sleeperBed: { x: 2, z: -57.4 },
  giantTree: { x: -6, z: -66 },
  vat: { x: -9, z: 31 },
  plane: { x: -66, z: -44 },
  falls: { x: 66, z: -72 },
};
/** landmarks: unique set pieces (and where the easter eggs live, LORE.md) */
export const LANDMARKS = [
  { id: "ferry", x: 64, z: 101, note: "the wrecked prison ferry that brought the Businessman (Act 1: Exile)" },
  { id: "bottle", x: -34, z: 108.5, note: "message in a bottle: a readable note from the last exile" },
  { id: "watchtower", x: -73, z: 17, note: "bandit lookout; the key crate sits on its platform" },
  { id: "lemon", x: -66, z: 35, note: "EGG ep02: a bandit with lemon juice on his face who thinks you can't see him" },
  { id: "vat", x: -9, z: 31, note: "EGG ep01: a burst molasses vat; the sticky puddle slows everyone" },
  { id: "tractor", x: 6, z: 31, note: "a rusted plantation tractor (cover)" },
  {
    id: "bomber",
    x: -66,
    z: -44,
    note: "EGG ep03: a crashed bomber, bullet holes only on the wings (survivorship bias)",
  },
  { id: "fusebox", x: 84.2, z: -21, note: "EGG ep04: the vault's fuse box, wired backwards: PULL TO OPEN closes it" },
  {
    id: "statue",
    x: 61.5,
    z: -18.6,
    note: "secret shrine: a golden statue of a monkey in a bowler, plaque 'IN BANANAS WE TRUST'",
  },
  { id: "audit", x: -6, z: -63, note: "a NOTICE OF AUDIT nailed to the giant tree (foreshadows the ending gag)" },
  { id: "falls", x: 66, z: -72, note: "a waterfall you can walk through to a hidden nook" },
];
/** Generic crate sockets: the fixed ones (key, vault, Sleeper, shrine, radio) and the north's tiered crates. The demo
 *  slice's own loot is in CONTAINER_SOCKETS (typed, G1.5-27); loot/sockets.ts picks per raid from both.
 *  Tiers rise with distance from the hatch and behind contested doors. */
export const CRATES: CrateSocket[] = [
  // (G1.5-27: the slice's generic sockets in the ferry, the cove, the lookout, the camp, the plantation and the
  // mangrove became typed containers, CONTAINER_SOCKETS below.) Peel Gang camp: the key is up the tower, far from both
  // gates
  { ...at("watchtower", 0.2, 0.25), tier: "gold", fixed: "key", y: 3.07 },
  // Penal Colony: the yard, the locked evidence cell, the back yard; the vault and the shrine are gated
  { x: 59.4, z: 9.4, tier: "wood" },
  { ...at("cellblock", 5.4, 2.8), tier: "gold", in: "cellblock" },
  { x: 79, z: 9, tier: "wood" },
  { x: 82.2, z: -28.4, tier: "gold", fixed: "vault", y: 0.44 },
  { x: 64.2, z: -19.6, tier: "gold", fixed: "secret" },
  // the radio shack, the stash on the camp's north road, the bomber
  { ...at("radio", 0.3, 0.2), tier: "green", fixed: "radio", in: "radio" },
  {
    x: -72,
    z: -8.7,
    tier: "wood",
  } /* sockets nudged 0.5-0.9 u clear of the next collider (G1.5-12): an outdoor crate turns at random */,
  { x: -59.6, z: -50.3, tier: "green" },
  { x: -73.5, z: -39, tier: "wood" },
  // the hollow: the Sleeper's own chest and a stash at the tree's back
  { x: 8, z: -64, tier: "gold", fixed: "sleeper" },
  { x: -13, z: -54, tier: "green" },
  { x: -33.4, z: -55.6, tier: "wood" },
  // the falls: beside the pool, and in the nook behind the water
  { x: 55.4, z: -58.6, tier: "wood" },
  { x: 68.6, z: -83, tier: "green" },
  { x: 74.6, z: -40.4, tier: "wood" },
  // the river checkpoint and the landing
  { ...at("hut-north", -0.7, 0), tier: "wood", in: "hut-north" },
  { ...at("boathouse", 1.1, 0.4), tier: "green", in: "boathouse" },
  { x: 31.5, z: -104.5, tier: "wood" },
  { x: -54.4, z: -100.6, tier: "wood" },
  // the grotto
  { x: 173.6, z: 33, tier: "gold" },
  { x: 157.6, z: -27.6, tier: "gold" },
  { x: 146.6, z: 67.4, tier: "wood" },
];
/** Foreman Knucklebark's encounter (ai/boss.ts, Sol's numbers): the loading yard on the road from the fork to the
 *  plantation's south gate. radius = his yard (ai/bossdata.ts BOSS.yard; there is no leash: once he has seen you he
 *  hunts you for the raid). The retreat is the way out you can always take (south to the fork, then west along the
 *  trail); npm run sim checks it, and that a sprinting hero beats him from the yard to the hatch. */
/** Typed containers (G1.5-27): Sol's five pools (loot/containers.ts CONTAINERS) placed by his rules, which follow the
 *  room: ammo tins at guard posts, food baskets in kitchens and camps, parts crates by workshops and boats, medical
 *  boxes at rest and treatment spots, weapon crates in the two secured places. Budget 8 food, 6 ammo, 8 parts, 4
 *  medical, 2 weapon (DEMO_CONTAINER_BUDGET); loot/sockets.ts spawns a type-balanced share of them each raid. Each is
 *  its own model (kit_build container(type)), so it reads before you open it. Interior ones square up with their
 *  building. */
export type ContainerSocket = {
  id: string;
  type:
    | "weapon"
    | "food"
    | "ammo"
    | "parts"
    | "medical"
    | "lunchbox"
    | "toolbox"
    | "medcabinet"
    | "safe"
    | "trash"
    | "sack"
    | "jacket";
  x: number;
  z: number;
  y?: number;
  in?: string;
  yaw?: number;
  note: string;
  /** spawns every raid (the grotto's den: worth the trip) */
  always?: boolean;
  /** hung on a wall (Fable's cont_medcabinet and cont_jacket: the origin on the wall plane at its foot, the box 0.8
   *  up): no floor blocker; yaw turns its front (+z) into the room */
  wall?: boolean;
};
const cs = (
  id: string,
  type: ContainerSocket["type"],
  p: { x: number; z: number },
  note: string,
  o: Partial<ContainerSocket> = {},
): ContainerSocket => ({ id, type, x: p.x, z: p.z, note, ...o });
export const CONTAINER_SOCKETS: ContainerSocket[] = [
  // food: picnics, galleys, harvests, kitchens
  cs("beach-picnic", "food", { x: -44.2, z: 97.2 }, "beach picnic by the flotsam"),
  cs("ferry-galley", "food", at("ferry", -0.4, -0.6), /* was behind cell 01's bars */ "the ferry's galley", {
    in: "ferry",
  }),
  cs("palm-harvest", "food", { x: 10.6, z: 67.4 }, "a palm harvest under the trees"),
  cs("camp-kitchen", "food", { x: -58.6, z: 27.6 }, "the camp's kitchen fire"),
  cs("farm-kitchen", "food", at("farmhouse", 3.6, 1.7), "the farmhouse kitchen", { in: "farmhouse" }),
  cs("cove-picnic", "food", { x: -78.4, z: 100.4 }, "the smugglers' picnic"),
  cs("lookout-fire", "food", { x: -35.0, z: 61.8 }, "the lookout's cookfire"),
  cs("farm-porch", "food", { x: -1.6, z: 17.8 }, "the farmhouse porch"),
  // ammo: guard posts
  cs(
    "ferry-locker",
    "ammo",
    at("ferry", -2.0, 2.0),
    /* off the sand drift, clear of the way in */ "the ferry's guard locker",
    { in: "ferry" },
  ),
  cs("hut-post", "ammo", { x: 11.0, z: 74.6 }, "the checkpoint guard's post"),
  cs("camp-gatepost", "ammo", { x: -54.8, z: 39.0 }, "the camp's south gate post"),
  cs("barn-sentry", "ammo", at("barn", -1.0, -2.0), "the barn sentry", { in: "barn" }),
  cs("lookout-post", "ammo", { x: -40.9, z: 57.8 }, "the bandit lookout"),
  cs("yard-tin", "ammo", { x: -7.4, z: 43.4 }, "the foreman's yard"),
  // parts: workshops, wrecks, boats, machines
  cs("beach-wreck", "parts", { x: 31.4, z: 101.2 }, "a wreck's worth of flotsam on the beach"),
  cs("ferry-engine", "parts", { x: 58.8, z: 103.2 }, "by the ferry's stern"),
  cs("hut-bench", "parts", { x: 9.0, z: 74.2 }, "the checkpoint hut's workbench, round the back"),
  cs("camp-workshop", "parts", { x: -71.4, z: 36.8 }, "the camp's workshop by the crate stacks"),
  cs("barn-parts", "parts", at("barn", 1.0, 1.2), "the barn's parts bins", { in: "barn" }),
  cs("cove-repair", "parts", { x: -84.8, z: 102.6 }, "the cove boat's repair kit"),
  cs("tractor", "parts", { x: 10.4, z: 29 }, "the rusted tractor"),
  cs("zip-tower", "parts", { x: 16.7, z: 7.5 }, "the zipline tower"),
  // medical: rest and treatment
  cs(
    "ferry-aid",
    "medical",
    at("ferry", 1.3, -0.6),
    /* was on the steps up to the bow deck */ "the ferry's first aid",
    { in: "ferry" },
  ),
  cs("checkpoint-bunk", "medical", { x: -4.8, z: 72.6 }, "the checkpoint's bunk"),
  cs("camp-tent", "medical", { x: -57.4, z: 22 }, "the camp's treatment tent"),
  cs("farm-bedside", "medical", at("farmhouse", -3.4, 1.4), "the farmhouse bedside", { in: "farmhouse" }),
  // weapon: the secured places
  cs(
    "hut-rack",
    "weapon",
    { x: 11.4, z: 76.6 },
    // inside, the hut is too small to stand beside it (bot softlock, G1.5 matrix)
    "the checkpoint's locked rack, behind the hut",
  ),
  // the population pass (G1.5): the small, frequent containers (Duckov's trash cans, toolboxes, cabinets) where they
  // make sense: junk and sacks round the camps and the beach, toolboxes by benches, lunchboxes where people eat,
  // pockets in jackets left on bunks and lines, safes in the office, the gang boss's corner and the smugglers' hall
  cs("beach-junk", "trash", { x: -39.2, z: 100.6 }, "the flotsam pile"),
  cs("beach-sack", "sack", { x: 36.6, z: 102.6 }, "a washed-up supply sack"),
  cs("cove-sack", "sack", { x: -85.6, z: 95.6 }, "the smugglers' supplies"),
  cs("bunk-lunch", "lunchbox", { x: -5.9, z: 72 }, "the guard's lunch"),
  cs("cart-sack", "sack", { x: -16.2, z: 68.4 }, "the looted cart's load"),
  cs("cart-tools", "toolbox", { x: -20.8, z: 63.6 }, "the cart's toolbox"),
  cs("lookout-lunch", "lunchbox", { x: -39.2, z: 61.4 }, "the lookout's lunch"),
  cs("yard-tools", "toolbox", { x: 12.3, z: 55 }, "the foreman's bench"),
  cs("camp-junk", "trash", { x: -48.5, z: 17 }, "the camp midden"),
  cs("camp-tools", "toolbox", { x: -70, z: 32 }, "the lean-to bench"),
  cs("tower-sack", "sack", { x: -72.4, z: 22.6 }, "under the watchtower"),
  cs("boss-safe", "safe", { x: -73.9, z: 28.9 }, "the gang boss's corner"),
  cs("fire-lunch", "lunchbox", { x: -63.6, z: 22 }, "by the cookfire"),
  cs("office-safe", "safe", at("farmhouse", -0.6, 1.4), "the plantation office", { in: "farmhouse" }),
  cs("farm-lunch", "lunchbox", at("farmhouse", -0.4, -1.0), "the farmhouse table", { in: "farmhouse" }),
  cs("yard-junk", "trash", { x: 8.6, z: 18.6 }, "the yard's scrap heap"),
  cs("field-sack", "sack", { x: -7.6, z: 34.6 }, "a harvest sack by the rows"),
  cs("jetty-sack", "sack", { x: 44.4, z: 68.4 }, "the jetty's landed supplies"),
  cs("bw-ammo", "ammo", { x: 64.4, z: 43.4 }, "a sentry's tin on the boardwalk"),
  cs("swamp-food", "food", { x: 55, z: 52 }, "a basket left on the boardwalk"),
  cs("hub-tools", "toolbox", { x: 46.2, z: 51.6 }, "the boardwalk hub"),
  cs("bw-junk", "trash", { x: 66.6, z: 45.6 }, "rubbish on the boardwalk"),
  cs("hall-safe", "safe", { x: 174.6, z: 30.2 }, "the smugglers' strongroom"),
  cs("hall-junk", "trash", { x: 160.4, z: 22.6 }, "the smugglers' midden"),
  cs("mouth-sack", "sack", { x: 157, z: 60 }, "a sack by the grotto mouth"),
  cs("roots-tools", "toolbox", { x: 157.8, z: -21.2 }, "a toolbox in the root chamber"),
  cs("hall-lunch", "lunchbox", { x: 162.6, z: 28.2 }, "the smugglers' supper"),
  cs("roots-cabinet", "medical", { x: 151.2, z: -19.6 }, "a medicine chest in the root chamber"),
  // the medicine cabinet hangs on the farmhouse partition's west face, between its door and the table (the north wall's
  // free stretch is a window) Fable's coat rack (cont_jacket): wall-mounted like the cabinet (the origin on the wall's
  // inner face at its foot, the rack 0.8 up, 0.30 proud, 1.22 wide), facing into the room. Each sits on a bare stretch
  // of wall, read from the building's own colliders: clear of its windows (the low wall segments), doors, shelves,
  // beds, the desk and the stove. The farmhouse: the main room's west wall between the corner shelf and the side door;
  // the plantation office: the partition's east face beside the beds. The camp has no huts with walls: its rack hangs
  // on the palisade's inner face
  cs("hut-jacket", "jacket", { x: 5.8, z: 76.69 }, "the guard's coat on the hut wall", {
    in: "hut-south",
    yaw: 0,
    wall: true,
  }),
  cs("farm-jacket", "jacket", at("farmhouse", -5.84, -1.6), "a coat by the farmhouse side door", {
    in: "farmhouse",
    yaw: Math.PI / 2,
    wall: true,
  }),
  cs("office-jacket", "jacket", at("farmhouse", 2.16, -1.9), "the overseer's coat in the plantation office", {
    in: "farmhouse",
    yaw: Math.PI / 2,
    wall: true,
  }),
  cs("ferry-jacket", "jacket", at("ferry", 0.2, -2.74), "the ferry guard's coat on the hull", {
    in: "ferry",
    yaw: 0,
    wall: true,
  }),
  cs("camp-jacket", "jacket", { x: -77.7, z: 31.5 }, "a coat on the camp palisade", { yaw: Math.PI / 2, wall: true }),
  cs("farm-cabinet", "medcabinet", at("farmhouse", 1.84, 1.35), "the farmhouse medicine cabinet", {
    in: "farmhouse",
    yaw: -Math.PI / 2,
    wall: true,
  }),
  // the grotto (open in the demo): a smugglers' den, so ammo, parts and a weapon crate, every raid
  cs("hall-ammo", "ammo", { x: 166, z: 33.2 }, "the smugglers' hall", { always: true }),
  cs("hall-parts", "parts", { x: 178, z: 24.6 }, "the smugglers' stores", { always: true }),
  cs("mouth-weapon", "weapon", { x: 151, z: 59.4 }, "a smugglers' cache in the grotto mouth", { always: true }),
  cs("barn-shelf", "weapon", at("barn", -0.6, 4.0), "the barn's secured shelf", { in: "barn" }),
  // the level pass (DEMO_LEVEL_DESIGN.md §4): the new places' clusters, and the isolated discoveries each with its
  // reason (map/level.ts ISOLATED_WHY)
  cs("keeper-larder", "food", { x: 25.8, z: 107.6 }, "the lighthouse keeper's larder"),
  cs("light-locker", "ammo", { x: 28.6, z: 112 }, "the keeper's locker at the lighthouse door"),
  cs("signal-tools", "toolbox", { x: -88.6, z: 59.2 }, "the flare-maker's kit at Signal Rock"),
  cs("signal-lunch", "lunchbox", { x: -91.2, z: 66.2 }, "the beacon watch's rations"),
  cs("signal-sack", "sack", { x: -84.4, z: 66.6 }, "smuggled goods waiting for the boat"),
  cs("crash-tools", "toolbox", { x: -27, z: 29.6 }, "the gang's salvage kit at the saucer"),
  cs("tape-sack", "sack", { x: -24.2, z: 27.6 }, "what the gang dragged off the saucer"),
  cs("east-drop", "lunchbox", { x: 82, z: 103.2 }, "a smugglers' drop past the ferry"),
  cs("east-tin", "ammo", { x: 78.6, z: 99.4 }, "the wreckers' tin"),
  cs("spit-chest", "sack", { x: -15.6, z: 118 }, "a sea chest the tide dropped on the spit"),
  cs("skiff-tools", "toolbox", { x: -46.6, z: 113.2 }, "the stranded skiff's toolbox"),
  cs("spring-lunch", "lunchbox", { x: -66.8, z: 49.8 }, "a smuggler's lunch by the spring"),
  cs("post-tin", "ammo", { x: 37.6, z: 5 }, "the Halfway Post's sentry tin"),
  cs("blind-kit", "medical", { x: 40.8, z: 30.6 }, "a hunter's kit in the blind"),
  cs("ford-sack", "sack", { x: -75.6, z: 62.6 }, "dropped at the ford in a hurry"),
];
/** portals the demo shuts (the grotto's two ways in) */
// the cove cave is open: the grotto is in the demo
export const portalOpen = (id: string) => !DEMO || (id !== "camp-well" && id !== "hollow-roots");
export const BOSS_ENCOUNTER = {
  x: 1,
  z: 48.5,
  retreat: { x: -24, z: 74 },
  radius: BOSS.yard,
  spawns: [
    { kind: "brute", x: 1, z: 48.5, group: "plantation-boss", tag: "plantation-foreman" },
    { kind: "wild", x: -5, z: 51.6, group: "plantation-boss", tag: "foreman-escort-0" },
    { kind: "wild", x: 6.4, z: 49.2, group: "plantation-boss", tag: "foreman-escort-1" },
  ] satisfies Spawn[],
};
/** the foreman's per-raid yard props (ai/bossfight.ts; BOSS_FINDINGS "arena"): the two waist-high sandbag runs
 *  (shots pass; from phase 2 his charge and slam burst them), three molasses drums he smashes in phase 3 (each leaves
 *  a sticky puddle of radius r; a charge into one bursts it early), where his two Basic-tier Hired Guns walk in from
 *  the plantation and where they walk off when the contract ends */
export const BOSS_PROPS = {
  sandbags: [
    { x: -4.2, z: 56.4, yaw: 0.08 },
    { x: 7.4, z: 44.6, yaw: -0.18 },
  ],
  drums: [
    { x: -4.6, z: 46.6, r: 2.6 },
    { x: 6.2, z: 52.2, r: 2.6 },
    { x: -0.8, z: 55.6, r: 2.4 },
  ],
  hiredIn: [
    { x: -2.4, z: 38.4 },
    { x: 3.2, z: 37.6 },
  ],
  hiredOut: { x: 0, z: 30 },
  /** where he supervises from at the start of phase 2: the far end of his yard, by the signpost */
  office: { x: 2.4, z: 57.6 },
};
/** the map's static danger area for the boss (before he is spotted; ai/enemies.ts bossMarkers() takes over in a
 *  raid) */
export const BOSS_ARENA = {
  id: "plantation-foreman",
  label: "Foreman Knucklebark",
  kind: "danger-area" as const,
  x: BOSS_ENCOUNTER.x,
  z: BOSS_ENCOUNTER.z,
  radius: BOSS_ENCOUNTER.radius,
};
const base: Spawn[] = [
  ...BOSS_ENCOUNTER.spawns,
  { kind: "bandit", x: -60, z: 31, group: "camp" },
  { kind: "bandit", x: -66, z: 21, group: "camp" },
  { kind: "bandit", x: -63.4, z: 37.2, group: "camp", tag: "lemon", carry: "radio_key" },
  { kind: "bandit", x: -54, z: 27, group: "camp" },
  { kind: "brute", x: 4, z: 24 },
  { kind: "sleeper", x: 2, z: -57.4 },
];
/** two patrol sets; one is picked per raid. Only enemies within 32 u simulate; at most 6 awake at once. Reward routes
 *  are contested: the colony's cells, the bomber, both ways into the raft landing (pacing report issue 2): a brute
 *  holds the river checkpoint and the landing gang stands in sight of the raft ring, so the 3 s stand-still is
 *  earned. */
export const SPAWNS: Spawn[][] = [
  [
    ...base,
    { kind: "bandit", x: 0.6, z: 84.6 },
    { kind: "wild", x: -4.8, z: 71.6 },
    { kind: "wild", x: 15.6, z: 66.4 },
    { kind: "bandit", x: -37.4, z: 62.4 },
    { kind: "wild", x: 47, z: 58.6 },
    { kind: "wild", x: 45, z: 5.4 },
    { kind: "bandit", x: 62, z: 6, group: "ruin" },
    { kind: "bandit", x: 65.5, z: -5.4, group: "ruin" },
    { kind: "bandit", x: 77.5, z: -14, group: "ruin" },
    { kind: "bandit", x: -62, z: -40, group: "plane" },
    { kind: "bandit", x: -58, z: -51, group: "plane" },
    { kind: "wild", x: 60, z: -56 },
    { kind: "brute", x: 8, z: -90.5, group: "landing" },
    { kind: "bandit", x: -7.7, z: -111.5, group: "landing" },
    { kind: "bandit", x: 24.6, z: -101.2, group: "landing" },
    { kind: "bandit", x: 32.6, z: -102.2, group: "landing" },
    { kind: "wild", x: 30, z: -99, group: "landing" },
    { kind: "bandit", x: 166, z: 24, group: "grotto" },
    { kind: "bandit", x: 172, z: 29, group: "grotto" },
  ],
  [
    ...base,
    { kind: "wild", x: 8, z: 70 },
    { kind: "wild", x: -80, z: 95 },
    { kind: "wild", x: 37.5, z: 56.6 },
    /* was 42, 58: in the pool under the Keeper's deck, no path to the start */ { kind: "wild", x: 64, z: 46 },
    { kind: "bandit", x: 16.5, z: 63.5 } /* was 4, 50: the foreman's yard now */,
    { kind: "wild", x: 72, z: 8, group: "ruin" },
    { kind: "bandit", x: 69.5, z: -5.4, group: "ruin" },
    { kind: "bandit", x: 76, z: -15, group: "ruin" },
    { kind: "bandit", x: -24, z: -11 },
    { kind: "wild", x: -60, z: -16.5 },
    { kind: "bandit", x: -70, z: -48, group: "plane" },
    { kind: "wild", x: -56, z: -40 },
    { kind: "wild", x: 36, z: -58 },
    { kind: "brute", x: 8, z: -90, group: "landing" },
    { kind: "bandit", x: 24.2, z: -100.8, group: "landing" },
    { kind: "bandit", x: 33, z: -102.6, group: "landing" },
    { kind: "bandit", x: -7.7, z: -111.5, group: "landing" },
    { kind: "wild", x: -40, z: -101 },
    { kind: "wild", x: 33, z: -100, group: "landing" },
    { kind: "bandit", x: 165, z: 32, group: "grotto" },
    { kind: "wild", x: 153, z: -21 },
  ],
];
// ---------------------------------------------------------------- encounters (G1.5 population pass, SYSTEMS_PORT A05)
/** An encounter group, rolled once per raid: a count in [min, max] drawn at its candidate points (no two closer than
 *  3 u, none within exclusionRadius of where you deploy), each member's role by weight. conditions: a presence chance.
 *  No respawn during a raid; members wake staggered (ai/enemies.ts). The boss yard is its own fixed encounter
 *  (BOSS_ENCOUNTER). Points sit 20-35 u apart across areas, Duckov's nearest-neighbour spacing between spawn clouds on
 *  its denser maps (MAP_FINDINGS: 19.8 m Ground Zero, 29.3 m Warehouse, 33 m Farm) */
export type EncounterDef = {
  id: string;
  points: Pt[];
  min: number;
  max: number;
  weightedRoles: [SpawnKind, number][];
  conditions: { chance?: number }[];
  oncePerRaid: true;
  exclusionRadius: number;
  ring: number;
  note: string;
};
const enc = (
  id: string,
  note: string,
  points: Pt[],
  min: number,
  max: number,
  weightedRoles: [SpawnKind, number][],
  ring = 14,
  chance = 1,
): EncounterDef => ({
  id,
  note,
  points,
  min,
  max,
  weightedRoles,
  conditions: chance < 1 ? [{ chance }] : [],
  oncePerRaid: true,
  exclusionRadius: 18,
  ring,
});
export const ENCOUNTERS: EncounterDef[] = [
  enc(
    "checkpoint",
    "a sentry at the palm checkpoint",
    [
      [2.4, 79.2],
      [-3.6, 78.4],
      [4.6, 84.6],
    ],
    1,
    2,
    [
      ["bandit", 3],
      ["wild", 1],
    ],
    10,
  ),
  enc(
    "palm-edge",
    "a patrol on the Palm Edge roads",
    [
      [-4.8, 71.6],
      [12, 70.4],
      [6, 74.8],
      [-12, 73.2],
      [-21, 69.4],
    ],
    1,
    2,
    [
      ["wild", 3],
      ["bandit", 1],
    ],
  ),
  enc(
    "lookout",
    "the bandit lookout over the west trail",
    [
      [-37.4, 62.4],
      [-32.5, 58.5],
      [-43, 58],
      [-42, 69.6],
    ],
    1,
    2,
    [
      ["bandit", 3],
      ["wild", 1],
    ],
    10,
  ),
  enc(
    "camp",
    "the Peel Gang campers",
    [
      [-60, 31],
      [-66, 21],
      [-54, 27],
      [-58, 19],
      [-70.3, 30.5],
      [-52, 36],
    ],
    3,
    4,
    [["bandit", 1]],
    19,
  ),
  enc(
    "plantation",
    "the plantation's hands and its brute",
    [
      [4, 24],
      [-12, 25],
      [14, 36],
      [20, 10],
      [-4.2, 18.2],
    ],
    1,
    2,
    [
      ["brute", 1],
      ["wild", 2],
      ["bandit", 1],
    ],
  ),
  enc(
    "mangrove",
    "swamp monkeys on the boardwalk",
    [
      [47, 58.6],
      [37.5, 56.6],
      [64, 46],
      [68.4, 60.6],
      [61.6, 64.2],
    ],
    1,
    2,
    [
      ["wild", 2],
      ["bandit", 1],
    ],
  ),
  enc(
    "coast",
    "beachcombers at the ferry and the cove",
    [
      [36.4, 112.4],
      [76.6, 100.2],
      [83, 105],
      [-80, 95],
      [-60, 103],
      [-46.6, 109],
    ],
    1,
    2,
    [
      ["wild", 2],
      ["bandit", 1],
    ],
    12,
  ),
  enc(
    "brush",
    "a lone wild monkey in the brush",
    [
      [45, 5.4],
      [23, 12.4],
      [-27, 20.6],
      [-82.4, 51.4],
      [-48.6, 52.6],
    ],
    1,
    1,
    [["wild", 1]],
    8,
  ),
  enc(
    "grotto",
    "smugglers in the grotto",
    [
      [166, 24],
      [172, 29],
      [165, 32],
      [153, -21],
      [150, 58],
      [176, 22],
    ],
    2,
    3,
    [
      ["bandit", 2],
      ["wild", 1],
    ],
    14,
  ),
];
// ---------------------------------------------------------------- wildlife (G1.5 population pass, ai/fauna.ts)
export type FaunaId = "crab" | "parrot" | "frog" | "boar" | "croc";
/** where each animal lives: a count in [min, max] seeded per raid at these points (parrots perch on the nearest
 *  palm) */
export const FAUNA_SPAWNS: { id: FaunaId; min: number; max: number; points: Pt[]; note: string }[] = [
  {
    id: "crab",
    min: 7,
    max: 10,
    note: "Exile Beach and the cove sand",
    points: [
      [-48, 106],
      [-26, 104],
      [-16, 109],
      [6, 108],
      [24, 108],
      [40, 107],
      [52, 106],
      [74, 106],
      [-70, 106],
      [-78, 103],
      [-90, 100],
      [-64, 98],
    ],
  },
  {
    id: "parrot",
    min: 6,
    max: 8,
    note: "palms on the beach, Palm Edge and the cove",
    points: [
      [-58, 104],
      [-22, 96],
      [10, 106],
      [46, 97],
      [78, 104],
      [-14, 72],
      [14, 70],
      [-66, 108],
      [56, 108],
      [-82, 92],
      [-38, 64],
      [20, 60],
    ],
  },
  {
    id: "frog",
    min: 5,
    max: 7,
    note: "the mangrove's water and the grotto",
    points: [
      [38, 62],
      [44, 48],
      [56, 62],
      [60, 60],
      [65.6, 39],
      [66.6, 46],
      [48.6, 72.4],
      [74, 57],
      [158, 24],
      [170, 34],
      [152, -18],
    ],
  },
  {
    id: "boar",
    min: 2,
    max: 3,
    note: "the plantation fields and the jungle edge",
    points: [
      [-14, 25],
      [15, 37],
      [-24, 32],
      [35.4, 28],
      [-30, 46],
      [24, 36],
      [-10, 36],
    ],
  },
  {
    id: "croc",
    min: 2,
    max: 2,
    note: "the mangrove water",
    points: [
      [60, 65],
      [62, 62],
      [57, 67],
      [44, 62],
      [72, 58],
    ],
  },
];
/** the camp's fixed member: the lemon bandit with the Radio Shack Key (LORE.md EGG ep02) */
export const FIXED_SPAWNS: Spawn[] = [
  { kind: "bandit", x: -63.4, z: 37.2, group: "camp", tag: "lemon", carry: "radio_key" },
];
/** allies share an alert only inside their group's ring (CODE_FINDINGS rule 11) */
export const GROUP_RINGS: Record<string, { x: number; z: number; r: number }> = {
  "plantation-boss": { x: BOSS_ENCOUNTER.x, z: BOSS_ENCOUNTER.z, r: BOSS_ENCOUNTER.radius },
  ...Object.fromEntries(
    ENCOUNTERS.map((e) => [
      e.id,
      {
        x: e.points.reduce((a, q) => a + q[0], 0) / e.points.length,
        z: e.points.reduce((a, q) => a + q[1], 0) / e.points.length,
        r: e.ring,
      },
    ]),
  ),
  camp: { x: -62, z: 26, r: 19 },
  plane: { x: -64, z: -45, r: 14 },
  grotto: { x: 168, z: 26, r: 14 },
  ruin: { x: 68, z: -4, r: 20 },
  landing: { x: 8, z: -98, r: 26 },
};
/** dynamic event: a bandit supply balloon crash-lands one gold crate (with red smoke) 90-150 s into a raid */
export const SUPPLY_DROPS_ALL = [
  { x: 12, z: 16, area: "plantation" },
  { x: -54, z: -54, area: "planecrash" },
  { x: 76, z: -58, area: "waterfall" },
  { x: -72.4, z: 102, area: "cove" },
];
export const SUPPLY_DROPS = SUPPLY_DROPS_ALL.filter((d) => inDemo(d.x, d.z));
/** where the player starts a raid (just outside the hatch ring) */
export const START = { x: HATCH.x + 2.5, z: HATCH.z - 4.6 };

// ---------------------------------------------------------------- STORY (G1.5 row 40; the quests worker's data entry)
/** Story sockets: the Grove Keeper trader's camp (land side of the mangrove jetty), the Keepers' root cellar (the
 *  secret their job reveals, under the great mangrove at the swamp's east edge), and where the lore notes and job items
 *  turn up. container = a CONTAINER_SOCKETS id: the item is added to that container's search (and, while a job still
 *  wants it, the container is forced present that raid); otherwise it lies loose at x, z. story/raid.ts reads these. */
export const STORY_SOCKETS = {
  keeperCamp: { x: 42.9, z: 58.7, yaw: 3.1 },
  rootCellar: { x: 66.4, z: 57.4, yaw: 0.4 }, // under the great mangrove (level pass)
  /** secret caches a note reveals (loot/storyitems.ts NoteDef.reveals): marked on the map once read, there every
   *  raid */
  caches: [
    { id: "saltbeard", x: -100.6, z: 110.4, yaw: 0.3 }, // out on the headland (level pass): a dead end's payoff
    { id: "gang", x: -50.5, z: 33.5, yaw: 1.2 },
  ],
  items: [
    { item: "road_map", container: "hut-jacket" },
    { item: "note_guard_log", container: "bunk-lunch" },
    { item: "note_foreman_ledger", container: "office-safe" },
    { item: "note_merc_invoice", container: "office-jacket" },
    { item: "note_pirate_iou", container: "cove-picnic" },
    { item: "note_alien_report", container: "tower-sack" },
    { item: "note_ferry_manifest", container: "ferry-jacket" },
    { item: "note_courier_slip", container: "ferry-locker" },
    { item: "note_timeshare_brochure", container: "beach-junk" },
    { item: "note_lookout_second", container: "lookout-lunch" },
    { item: "note_gang_dues", container: "boss-safe" },
    { item: "note_robot_memo", container: "barn-parts" },
    { item: "note_grove_board", x: 42.6, z: 63.4 },
  ] as { item: string; container?: string; x?: number; z?: number }[],
};

/** the story bible's two new reads (section 8 props 1 and 2): the corroded brass plate on the hatch frame, and the
 *  Thrift & Trust paperweight on the foreman's desk beside the office safe (world/props.ts reads them) */
export const STORY_READS = { brassPlate: { x: HATCH.x - 2.1, z: HATCH.z + 0.4 }, paperweight: { x: 0, z: 0 } };
{
  const safe = CONTAINER_SOCKETS.find((q) => q.id === "office-safe");
  if (safe) STORY_READS.paperweight = { x: safe.x - 2.25, z: safe.z - 2.5 };
} // the office desk: clear of every container (2.4 m) and door (3.4 m), which take E first
