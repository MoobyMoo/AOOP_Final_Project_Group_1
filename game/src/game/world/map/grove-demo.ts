// Banana Grove's placements: the G1.5 demo slice (row 13): the seals, barricades and rockfalls that close the routes
// north, and the cove boat.
// world/map/grove.ts calls these in order (split from it, code-health D). The place calls draw from the map's seeded
// stream (grove-kit.ts rnd) in this order: keep it.
import type { Pt } from "./types";
import { OUTCROPS } from "./level-forest";
import { UNDER_X } from "./outline";
import { P, WALLS_, H, put, group } from "./grove-kit";

export const DEMO = !(typeof location !== "undefined" && /[?&]north\b/.test(location.search));
/** the demo's west seal, the cliff to the camp's north-west corner (west to east: the closed side is on its left) */
export const WEST_SEAL: Pt[] = [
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
export const TUNNEL_LOCK = { x: 182.6, z: 34.8, dx: 0.67, dz: 0.74 };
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

export function placeDemoSlice() {
  // ================================================================ G1.5 demo slice (row 13)
  // Moo: "make a very polished first area and lock the routes to the next". The demo runs from Exile Beach to the Old
  // Plantation (with the Mangrove Boardwalk between them, which is open swamp: walling it off would take 150 u of made-
  // up
  // barrier across open ground, while the colony's own walls already make a border). Everything north of the line below
  // stays in the data; ?north opens it again for development. The line, west to east: a rock ridge from the cliff to
  // the
  // camp, the Peel Gang barricade in the camp's north gate, a ridge from the camp to the central ridge, the rockslide
  // in
  // the central ridge's gap (the north road), the central ridge, a rockfall in the colony's west gate (the farm road),
  // the colony's south wall with the collapsed boardwalk and its fallen arch, and a ridge from the colony to the east
  // cliff. The grotto's two ways in (the cove cave and the camp well) are shut too. Duckov closes its routes the same
  // way: a visible, solid thing in the world plus a mark on the map (POLISH_FINDINGS 5); the pieces and the names are
  // ours.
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
        // lint probes 5 u past the line (its left side walking from the first point: the polylines run with the slice
        // on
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
      // on the farm-yard side of the locked gate, board pointing east off the path (inside the strip behind the gate
      // its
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
    // ---- the collapsed boardwalk: its last span and the ramp are gone; a broken section hangs into the water, the
    // piles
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
}
