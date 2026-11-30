// The island's outline: the coast, the west side, the piers and the river line, and the shapes the map is cut from.
// Data only (world/map/grove.ts places everything inside it).
import type { EdgeKind, Shape } from "./types";
import { organic } from "./organic";

// ---------------------------------------------------------------- the outline
export const RIVER_Z = -114;
// north of this is the river
export const SEA_Z = 112;
// south of this is the sea waterline (Exile Beach)
export const UNDER_X = 120;
// the grotto sub-level lives east of this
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
export const OVER: [number, number, EdgeKind][] = [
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
