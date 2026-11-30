// The demo's road network as a graph (research/look/level/DEMO_LEVEL_DESIGN.md §1). Data only: grove.ts splines each
// edge into a painted Road, tools/levelcheck.mjs counts its loops and routes. Duckov's Ground Zero roads are one warm
// dirt colour at a steady width, winding round tree clumps and meeting at Y junctions, with a traced cycle rank of 5
// (LEVEL_DESIGN_FINDINGS §3, frames umfz4kNMTR8_00-21 and _00-23); ours run 4 to 7 by lock state.
// x = east, z = south. Widths: main 5.6 u, path 3.4 u, spur 2.4 u (main and path widened 2026-11-28 so the road is
// the plainest thing on screen, Moo: "the pathing should be clear like duckov Ground Zero"); planks keep 3.4 u.
import { EDGES_A } from "./roads-edges-a";
import { EDGES_B } from "./roads-edges-b";
import type { Pt } from "./types";
import { RoadClass, RoadEdge } from "./roads-types";
/** how each class is drawn and painted: width (u), ground, and the spline's wobble (u) */
export const ROAD_CLASS: Record<RoadClass, { w: number; ground: "dirt" | "sand" | "plank"; wob: number }> = {
  main: { w: 5.6, ground: "dirt", wob: 0.45 },
  path: { w: 3.4, ground: "dirt", wob: 0.35 },
  spur: { w: 2.4, ground: "dirt", wob: 0.3 },
  board: { w: 3.4, ground: "plank", wob: 0 },
  /** game trails: narrow, half-hidden ways through the forest (painted faintly) */
  trail: { w: 1.3, ground: "dirt", wob: 0.5 },
};
/** named junctions and ends */
export const NODES: Record<string, Pt> = {
  cove: [-75.5, 99.2],
  "cove-mouth": [-68.8, 100.2],
  "creek-bridge": [-57.5, 99.4],
  picnic: [-40, 98.4],
  "skiff-fork": [-45, 98.2],
  "spit-fork": [-12.8, 99.4],
  hatch: [-8, 99.4],
  "zip-landing": [20.5, 99.8],
  "gull-fork": [28, 101.6],
  "ferry-stern": [56.8, 100.4],
  "bow-hatch": [71.2, 105.8],
  "east-beach": [80, 101.6],
  "dune-j": [-4.4, 90.4],
  checkpoint: [-0.8, 82],
  fork: [-2.4, 73],
  "saucer-fork": [-30, 64.6],
  lookout: [-36, 63.5],
  "signal-fork": [-43, 58.6],
  "camp-gate": [-60, 44],
  saucer: [-30, 27.5],
  breach: [-44.4, 25.8],
  "w-gate": [-21.4, 25],
  "s-gate": [-2, 40.6],
  farmyard: [2, 22],
  "e-gate": [29.4, 13],
  halfway: [38, 9],
  "colony-lock": [47.4, 3.2],
  rockslide: [0, 2.2],
  ramp: [27.4, 58.6],
  hub: [48, 54],
  rootwalk: [56, 50],
  "board-end": [67.4, 36.4],
  ford: [-71.6, 64.6],
  yard: [-0.2, 50],
  signal: [-87, 63.2],
  "back-gate": [-77, 41.4],
  gap: [-64, 84.4],
  cellar: [65.8, 56.2],
  "east-shore": [86, 74],
  "keeper-j": [39.5, 44.5],
  spit: [-15.4, 116.6],
  skiff: [-46.5, 113.2],
  headland: [-101, 111.2],
  gull: [30.2, 112.4],
  "cove-boat": [-88.4, 103.4],
  spring: [-66.4, 52.4],
  "jetty-end": [46, 70],
  "saucer-yard": [-31, 47],
  "saucer-mouth": [-33, 56],
  "yard-west": [-14.2, 49.4],
  "fence-j": [36.4, 35],
  "fence-gap": [26.6, 33],
};

export const EDGES: RoadEdge[] = [...EDGES_A, ...EDGES_B];
/** ends the demo closes (route locks): a road runs to them, nothing passes */
export const LOCKED_ENDS = new Set(["rockslide", "colony-lock", "board-end"]);
/** edges that cross a breakable shortcut, and the breakable (grid gate id). The palisade breach is a node joined to the
 *  camp's yard only once the palisade is broken (tools/levelcheck.mjs graph) */
export const SHORTCUT_EDGES: Record<string, string> = { "coast-e5": "bow-hatch" };
