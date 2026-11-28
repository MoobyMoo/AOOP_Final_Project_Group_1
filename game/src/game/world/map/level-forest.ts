// The level pass's forest: rocky outcrops, the forest bands that wall the roads, and the forest's numbers. Data
// only.
import type { Pt } from "./types";
import { SWAMP_POOLS } from "./swamp-pools";

/** rock outcrops: rocks in clumps along a line, deeper on its closed (left) side. The dune lines are the forest's
 *  seaward edge (the forest seals them); seal: plug the line's gaps (seal.ts); rise: a terrain band behind it */
export const OUTCROPS: { id: string; pts: Pt[]; rise: number; seal: boolean }[] = [
  {
    id: "dune-w",
    pts: [
      [-109, 82.4],
      [-103, 82],
      [-96, 81],
      [-88, 80.6],
      [-80, 81.6],
      [-72, 82.6],
      [-68.6, 83],
    ],
    rise: 0,
    seal: false,
  },
  {
    id: "dune-c",
    pts: [
      [-55.6, 84],
      [-50, 81.6],
      [-44, 80.8],
      [-36, 82.4],
      [-28, 81.2],
      [-20, 80.4],
      [-12, 81],
      [-9.8, 81],
    ],
    rise: 0,
    seal: false,
  },
  {
    id: "dune-e",
    pts: [
      [9.4, 80.4],
      [12, 80.8],
      [16, 80.2],
      [21, 79.4],
      [26, 78.8],
      [30, 78.6],
    ],
    rise: 0,
    seal: false,
  },
  {
    id: "ferry-spur",
    pts: [
      [72, 108.6],
      [72.8, 112],
      [73.6, 115],
    ],
    rise: 0,
    seal: true,
  },
  // the central ridge (the demo border): its plugs come from grove.ts DEMO_BORDER, its band from BORDER_BANDS
  {
    id: "central-w",
    pts: [
      [-44.2, -1.6],
      [-30, -2.6],
      [-16, -0.6],
      [-5, -2],
    ],
    rise: 2.4,
    seal: false,
  },
  {
    id: "central-e",
    pts: [
      [5, -1.8],
      [18, -0.6],
      [32, -2.6],
      [44, -5.6],
    ],
    rise: 2.4,
    seal: false,
  },
];
/** narrow forest bands (part of the forest raster: they join the masses, get the same dressing and seal by
 *  construction): the foreman's yard opens only on the Yard Road and the hunter's trail; the Lookout Road's camp leg
 *  and the Saucer Path stay apart; the cove's jungle wall; Lookout Bend and the creek gorge */
export const FOREST_BANDS: { id: string; pts: Pt[]; w: number }[] = [
  {
    id: "yard-south-w",
    pts: [
      [-24, 64.6],
      [-20, 62.6],
      [-15.5, 61.2],
      [-12, 61.6],
      [-8.6, 60.8],
      [-5, 60.2],
    ],
    w: 3.6,
  },
  {
    id: "yard-south-e",
    pts: [
      [5.4, 60.2],
      [8.4, 61],
      [12.4, 61.4],
      [16.4, 60.6],
      [18.4, 57],
      [18.8, 52],
      [18.4, 47],
      [17.8, 42.4],
    ],
    w: 3.6,
  },
  {
    id: "saucer-west",
    pts: [
      [-39.6, 52],
      [-39.2, 46],
      [-38.6, 41],
      [-38.4, 36],
    ],
    w: 3.6,
  },
  {
    id: "cove-jungle",
    pts: [
      [-95, 79.6],
      [-90, 78.4],
      [-86, 78],
      [-82, 77.4],
    ],
    w: 4,
  },
  {
    id: "lookout-gorge",
    pts: [
      [-52, 67],
      [-55, 69.4],
      [-58, 72],
      [-60.4, 75.4],
    ],
    w: 4,
  },
  // the shore's edge: the dune lines and the beach-to-swamp line join the forest, so their rocks and trees are part of
  // one mass (never loose clutter) and the funnel holds by construction. The shore polygon (world/forest.ts) follows
  // them
  {
    id: "dune-w",
    pts: [
      [-109, 82.4],
      [-103, 82],
      [-96, 81],
      [-88, 80.6],
      [-80, 81.6],
      [-72, 82.6],
      [-68.6, 83],
    ],
    w: 3,
  },
  {
    id: "dune-c",
    pts: [
      [-55.6, 84],
      [-50, 81.6],
      [-44, 80.8],
      [-36, 82.4],
      [-28, 81.2],
      [-20, 80.4],
      [-12, 81],
      [-9.8, 81],
    ],
    w: 3,
  },
  {
    id: "dune-e",
    pts: [
      [9.4, 80.4],
      [12, 80.8],
      [16, 80.2],
      [21, 79.4],
      [26, 78.8],
      [30, 78.6],
    ],
    w: 3,
  },
  {
    id: "beach-mangrove",
    pts: [
      [30, 78.6],
      [34, 80.8],
      [38, 82.6],
      [42, 84.2],
      [46, 86],
      [49.5, 88],
      [52.5, 90.6],
      [55.4, 93.4],
      [58.2, 96.6],
      [59.6, 97.8],
    ],
    w: 3,
  },
  // the beach's palm groves (Moo, 2026-11-28: "too open rn and ppl would get lost"): the open sand between the dune
  // line and the Coast Road becomes forest, so the beach is one plain lane along the sea with the ways inland as clear
  // gaps (the checkpoint road, the dune path, the smugglers' path)
  {
    id: "beach-grove-w",
    pts: [
      [-62, 87],
      [-52, 88],
      [-40, 88.5],
      [-28, 88],
      [-14, 87.5],
    ],
    w: 10,
  },
  {
    id: "beach-grove-e",
    pts: [
      [12.5, 86],
      [20, 86.5],
      [30, 87],
      [40, 89],
      [47, 91.5],
    ],
    w: 9,
  },
];
// ---------------------------------------------------------------- the forest (the owner, 2026-11-16: "like how Ground
// Zero has trees blocking your path... so it's not too open"). Everything in the demo slice that is not a corridor, an
// open zone or a clearing is forest: a hole in the walkable outline with a jungle edge, so the grid blocks it, the
// terrain raises its berm, the edge dressing grows brush in front and trees behind (low on the camera side), and the
// backdrop's instanced canopy fills it (world/forest.ts). Widths are full corridor widths (u); see
// research/duckov-re/FOREST_FINDINGS.md for the Ground Zero numbers they are set from.
export const FOREST = {
  /** the raster the forest is worked out on: its cell (u) and extent */
  cell: 0.5,
  x0: -112,
  x1: 106,
  z0: -12,
  z1: 124,
  /** walkable corridor width per road class, and Banana Creek's */
  corridor: { main: 14.5, path: 8, spur: 6, board: 9, trail: 3, creek: 7 } as Record<string, number>,
  /** how far an open zone's ground reaches past its outline (u): the cleared apron round a compound */
  zoneApron: { camp: 1.5, plantation: 4.5, westbend: 4.5, yard: 4 } as Record<string, number>,
  /** clearings round authored things so each stands in the open (radius, u) */
  around: { socket: 2, entry: 6, story: 3, drop: 4, landmark: 2.6 },
  /** clearings: the POI glades (x, z, radius) */
  clearings: [
    [-88, 63.5, 9],
    [-30, 26, 9.5],
    [38, 9, 6.5],
    [-69.6, 51.2, 4.5],
    [-2.4, 73, 7.5],
    [4, 78, 8],
    [-42, 66.6, 6.5],
    [-15.8, 31.4, 4],
    // the colony's fallen south arch: a glade in the forest, so its rubble stands on level ground
    [68.6, 16.4, 4.5],
    // and the collapsed boardwalk span's driftwood
    [68, 27, 5],
    [40.4, 31, 3.4],
    [-75.6, 62.6, 2.6],
    // the mangrove forest's open water (the boardwalks run between them; map/swamp-pools.ts)
    ...SWAMP_POOLS.map((p) => p.clearing ?? [p.x, p.z, p.r]),
    // the jetty's end: dry ground for its landed supplies
    [46, 70, 5],
  ] as [number, number, number][],
  /** the edge's wobble (u) and its noise frequency, so a forest edge never runs parallel to its road */
  wobble: 1.3,
  wobbleFreq: 0.11,
  /** forest specks smaller than this (u²) are cleared, open pockets smaller than this are filled */
  minMass: 60,
  minPocket: 20,
};
