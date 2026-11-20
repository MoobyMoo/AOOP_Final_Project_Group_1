// The painted roads: ground paint and widths along the road graph (world/map/roads.ts); the funnels are the things
// placed beside them. Data only.
import type { Road, Pt } from "./types";
import { EDGES, ROAD_CLASS, NODES } from "./roads";
import { spline } from "./organic";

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
export const NETWORK: Omit<Road, "bb">[] = EDGES.map((e, i) => {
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
