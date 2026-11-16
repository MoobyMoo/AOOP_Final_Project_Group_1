// The demo's road network as a graph (research/look/level/DEMO_LEVEL_DESIGN.md §1). Data only: grove.ts splines each
// edge into a painted Road, tools/levelcheck.mjs counts its loops and routes. Duckov's Ground Zero roads are one warm
// dirt colour at a steady width, winding round tree clumps and meeting at Y junctions, with a traced cycle rank of 5
// (LEVEL_DESIGN_FINDINGS §3, frames umfz4kNMTR8_00-21 and _00-23); ours run 4 to 7 by lock state.
// x = east, z = south. Widths: main 4.5 u, path 2.6 u, spur 2.4 u; planks keep the boardwalk's 3.4 u.
import type { Pt } from "./types";

export type RoadClass = "main" | "path" | "spur" | "board" | "trail";
/** how each class is drawn and painted: width (u), ground, and the spline's wobble (u) */
export const ROAD_CLASS: Record<RoadClass, { w: number; ground: "dirt" | "sand" | "plank"; wob: number }> = {
  main: { w: 4.5, ground: "dirt", wob: 0.45 },
  path: { w: 2.6, ground: "dirt", wob: 0.35 },
  spur: { w: 2.4, ground: "dirt", wob: 0.3 },
  board: { w: 3.4, ground: "plank", wob: 0 },
  /** game trails: narrow, half-hidden ways through the forest (painted faintly) */
  trail: { w: 1.3, ground: "dirt", wob: 0.5 },
};
/** named junctions and ends */
export const NODES: Record<string, Pt> = {
  "cove": [-75.5, 99.2], "cove-mouth": [-68.8, 100.2], "creek-bridge": [-57.5, 99.4], "picnic": [-40, 98.4],
  "skiff-fork": [-45, 98.2], "spit-fork": [-12.8, 99.4], "hatch": [-8, 99.4], "zip-landing": [20.5, 99.8],
  "gull-fork": [28, 101.6], "ferry-stern": [56.8, 100.4], "bow-hatch": [71.2, 105.8], "east-beach": [80, 101.6],
  "dune-j": [-4.4, 90.4], "checkpoint": [-0.8, 82], "fork": [-2.4, 73], "saucer-fork": [-30, 64.6],
  "lookout": [-36, 63.5], "signal-fork": [-43, 58.6], "camp-gate": [-60, 44], "saucer": [-30, 27.5],
  "breach": [-44.4, 25.8], "w-gate": [-21.4, 25], "s-gate": [-2, 40.6], "farmyard": [2, 22], "e-gate": [29.4, 13],
  "halfway": [38, 9], "colony-lock": [47.4, 3.2], "rockslide": [0, 2.2], "ramp": [27.4, 58.6], "hub": [48, 54],
  "rootwalk": [56, 50], "board-end": [67.4, 36.4], "ford": [-71.6, 64.6], "yard": [-0.2, 50],
  "signal": [-87, 63.2], "back-gate": [-77, 41.4], "gap": [-64, 84.4], "cellar": [68.4, 57.6],
  "east-shore": [86, 74], "keeper-j": [39.5, 44.5], "spit": [-15.4, 116.6], "skiff": [-46.5, 113.2],
  "headland": [-101, 111.2], "gull": [30.2, 112.4], "cove-boat": [-88.4, 103.4], "spring": [-66.4, 52.4], "jetty-end": [46, 70],
  "saucer-yard": [-31, 47], "saucer-mouth": [-33, 56], "yard-west": [-14.2, 49.4], "fence-j": [36.4, 35], "fence-gap": [26.6, 33],
};
/** a road between two nodes: id (unique, the Road id), class, waypoints between them, name, purpose */
export type RoadEdge = { id: string; a: string; b: string; cls: RoadClass; via: Pt[]; name: string; why: string;
  /** a narrower walkable corridor than the class's (u), where a forest band must stand beside the road */
  corridor?: number };
const E = (id: string, a: string, b: string, cls: RoadClass, via: Pt[], name: string, why = "", corridor?: number): RoadEdge =>
  ({ id, a, b, cls, via, name, why, corridor });
export const EDGES: RoadEdge[] = [
  E("coast-cove", "cove", "cove-mouth", "main", [], "Coast Road", "into the cove between its rock arms"),
  E("coast-w1", "cove-mouth", "creek-bridge", "main", [[-63.6, 99.8]], "Coast Road", "over the creek bridge"),
  E("coast-w2", "creek-bridge", "skiff-fork", "main", [[-51, 97.6]], "Coast Road"),
  E("coast-w3", "skiff-fork", "picnic", "main", [], "Coast Road"),
  E("coast-w4", "picnic", "spit-fork", "main", [[-32, 96.4], [-23, 97.6], [-17.6, 101.4]], "Coast Road",
    "bends inland round the beach picnic and the flotsam, not through them"),
  E("coast-w5", "spit-fork", "hatch", "main", [], "Coast Road"),
  E("coast-e1", "hatch", "zip-landing", "main", [[-1, 101.2], [6, 100.2], [13, 98.6]], "Coast Road",
    "the empty stretch now leads to the zipline landing and Gull Point"),
  E("coast-e2", "zip-landing", "gull-fork", "main", [[24.5, 100.6]], "Coast Road", "past the first-build wreck"),
  E("coast-e3", "gull-fork", "ferry-stern", "main", [[31.6, 98], [36, 98], [42, 98.2], [50, 99.6]], "Coast Road",
    "to the ferry's stern boards (the hold)"),
  E("coast-e4", "ferry-stern", "bow-hatch", "path", [[55.2, 105.4], [59.4, 108.6], [65, 108.6]], "Coast Road",
    "along the hull's sea side to the bow hatch (shortcut S3)"),
  E("coast-e5", "bow-hatch", "east-beach", "path", [[76, 104.6]], "Coast Road", "Wreckers' Shore"),
  E("checkpoint-1", "hatch", "dune-j", "main", [[-6.8, 94.6]], "Checkpoint Road",
    "an S-bend up the dune (it was a ruler line)"),
  E("checkpoint-2", "dune-j", "checkpoint", "main", [[-2, 86.4]], "Checkpoint Road"),
  E("checkpoint-3", "checkpoint", "fork", "main", [[1.6, 78.4], [0.4, 75.4]], "Checkpoint Road",
    "the fork sits 24.7 u from the foreman: outside his 22 u sight"),
  E("dune-path", "zip-landing", "dune-j", "path", [[15.4, 95.6], [9, 92.8], [2, 91.6]], "Dune Path",
    "the dune foot: a second way off the east beach"),
  E("lookout-1", "fork", "saucer-fork", "main", [[-8, 74.4], [-13.6, 73.6], [-18.4, 71.2], [-23, 68], [-26.8, 66.8]],
    "Lookout Road", "the west bypass", 14),
  E("lookout-2", "saucer-fork", "lookout", "main", [], "Lookout Road"),
  E("lookout-3", "lookout", "signal-fork", "main", [[-39.5, 62]], "Lookout Road"),
  E("lookout-4", "signal-fork", "camp-gate", "main", [[-47.4, 54.6], [-50.6, 49.4], [-56, 46.6]], "Lookout Road",
    "down to the camp's south gate", 16),
  E("yard-road", "fork", "yard", "main", [[-0.8, 68], [1.4, 62.4], [1, 56]], "Yard Road",
    "the direct road through the foreman's yard", 10),
  E("yard-road-b", "yard", "s-gate", "main", [[-1, 44]], "Yard Road"),
  E("lane-1", "s-gate", "farmyard", "main", [[1, 35], [3.5, 29]], "Plantation Lane"),
  E("lane-2", "farmyard", "rockslide", "main", [[1.2, 15], [1.8, 8]], "Plantation Lane",
    "to the rockslide in the ridge gap (closed in the demo)"),
  E("farm-east-1", "farmyard", "e-gate", "main", [[8, 17], [15, 13.6], [23, 12.4]], "Farm Road East"),
  E("farm-east-2", "e-gate", "halfway", "main", [[33.6, 10.6]], "Farm Road East"),
  E("farm-east-3", "halfway", "colony-lock", "main", [[43.4, 5.8]], "Farm Road East", "to the colony rockfall (closed)"),
  E("boardwalk-road", "fork", "ramp", "main", [[3.6, 72.2], [8.6, 70.2], [14.4, 68.6], [19, 64.6], [24, 60.6]],
    "Boardwalk Road", "the east bypass, 24 u from the foreman at its closest", 12),
  E("boardwalk-1", "ramp", "hub", "board", [[30, 58], [38, 57]], "Mangrove Boardwalk", "Keeper's Landing"),
  E("boardwalk-2", "hub", "rootwalk", "board", [], "Mangrove Boardwalk"),
  E("boardwalk-3", "rootwalk", "board-end", "board", [[66, 42]], "Mangrove Boardwalk", "the collapsed span (closed)"),
  E("jetty", "hub", "jetty-end", "board", [[44, 64]], "Keepers' Jetty", "the jetty's landed supplies"),
  E("saucer-path-1", "saucer-fork", "saucer-mouth", "path", [[-31.6, 60.4]], "Saucer Path",
    "the west boss bypass; the smoke column leads you"),
  E("saucer-path-1a", "saucer-mouth", "saucer-yard", "path", [], "Saucer Path", "out of Lookout Bend's south side"),
  E("saucer-path-1b", "saucer-yard", "saucer", "path", [[-33, 38], [-31, 31.5]], "Saucer Path"),
  E("saucer-path-2", "saucer", "w-gate", "path", [[-25.6, 25.6]], "Saucer Path"),
  E("camp-shortcut", "breach", "saucer", "path", [[-39, 27.6], [-34, 27.2]], "Camp Shortcut",
    "shortcut S1, through the breakable palisade"),
  E("keeper-spur", "hub", "keeper-j", "board", [[43.5, 49]], "Keeper's Trail", "planks off the hub to dry ground"),
  E("keeper-trail", "keeper-j", "fence-j", "path", [[37.4, 40.4]], "Keeper's Trail", "the east boss bypass"),
  E("keeper-trail-b", "fence-j", "halfway", "path", [[35.2, 29], [36.6, 22.6], [36, 17.4], [37.8, 13.4]],
    "Keeper's Trail"),
  E("signal-path-1", "signal-fork", "ford", "path", [[-48.6, 61.6], [-54, 62.2], [-59, 64.4], [-65.4, 63.8]],
    "Signal Path", "into the west jungle, across the creek's ford"),
  E("signal-path-2", "ford", "signal", "path", [[-77, 65.4], [-81, 66]], "Signal Path"),
  E("smugglers-1", "cove", "gap", "path", [[-73.2, 94.2], [-71, 87.2]], "Smugglers' Path",
    "the cove's back door, through the creek gorge"),
  E("smugglers-2", "gap", "ford", "path", [[-66.8, 80.4], [-69.4, 76.4], [-71.8, 71.4], [-72.8, 67.6]],
    "Smugglers' Path", "up the creek's west bank to the ford"),
  E("spring-camp", "camp-gate", "spring", "trail", [[-63.6, 48.6]], "Spring trail", "the gang's way down to their water"),
  E("creek-bank", "ford", "spring", "trail", [[-70.2, 59.6], [-68.6, 55.6]], "Creek bank",
    "a game trail up the creek to the spring pool"),
  E("back-gate-path", "signal", "back-gate", "path", [[-82.6, 56], [-82.8, 50], [-81.4, 45]], "Back-Gate Path",
    "Signal Rock to the camp's back gate", 6.5),
  E("rootwalk", "rootwalk", "cellar", "board", [[60.4, 51.4], [63.6, 55.2]], "Rootwalk",
    "planks to the great mangrove"),
  E("east-shore-1", "cellar", "east-shore", "path", [[73.6, 55.8], [79.4, 61.6], [82.6, 68.6]], "East Shore Track",
    "out of the swamp along the cliff foot"),
  E("east-shore-2", "east-shore", "east-beach", "path", [[89.5, 82], [88, 91], [84, 97.4]], "East Shore Track"),
  E("spit-track", "spit-fork", "spit", "spur", [[-13.4, 106], [-14.6, 111.6]], "Spit track", "the sea chest"),
  E("skiff-track", "skiff-fork", "skiff", "spur", [[-45.4, 106]], "Skiff track", "the stranded skiff"),
  E("gull-track", "gull-fork", "gull", "spur", [[29.2, 107]], "Gull Point track", "the lighthouse"),
  E("cove-landing", "cove", "cove-boat", "spur", [[-77.4, 103.6], [-82.4, 106]], "Cove landing", "the cove boat (exit)"),
  E("headland-track", "cove-boat", "headland", "spur", [[-95, 103.8], [-98.8, 107.4]], "Headland track",
    "Saltbeard's cache and the view of the ship"),
  E("spring-trail", "signal-fork", "spring", "trail", [[-48, 55.4], [-53.6, 53.8], [-58, 53.4], [-63, 52.6]],
    "Spring trail", "a game trail to the spring pool"),
  E("hunter-trail", "saucer-yard", "yard-west", "trail", [[-25.6, 49.6], [-20.8, 51.4], [-17.2, 50.2]], "Hunter's trail",
    "a game trail onto the yard's west flank: a sneak approach to the foreman"),
  E("fence-trail", "fence-j", "fence-gap", "trail", [[33.6, 34.2], [30.4, 33.4]], "Fence trail",
    "a game trail from the Keeper's Trail to the plantation's broken east fence"),
];
/** ends the demo closes (route locks): a road runs to them, nothing passes */
export const LOCKED_ENDS = new Set(["rockslide", "colony-lock", "board-end"]);
/** edges that cross a breakable shortcut, and the breakable (grid gate id). The palisade breach is a node joined to the
 *  camp's yard only once the palisade is broken (tools/levelcheck.mjs graph) */
export const SHORTCUT_EDGES: Record<string, string> = { "coast-e5": "bow-hatch" };
