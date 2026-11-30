// Wildlife and supply drops (G1.5 population pass, ai/fauna.ts): where each animal lives and the patrol rings. Data
// only.
import type { Pt, Spawn } from "./types";
import { BOSS_ENCOUNTER } from "./boss-encounter";
import { ENCOUNTERS } from "./encounters";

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
    // the mangrove's points sit on the pools' wading bands (map/swamp-pools.ts), not in their swim water
    note: "the mangrove's water and the grotto",
    points: [
      [33.6, 60.5],
      [44, 48],
      [54.2, 62.4],
      [60.4, 57.8],
      [65.6, 39],
      [66.6, 46],
      [48.6, 72.4],
      [76.8, 56.5],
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
    // in the wading band round the pools (map/swamp-pools.ts): they lurk at the edge of the swim water and take
    // whoever wades or swims past; they never cross the deep middle
    note: "the mangrove water's edge",
    points: [
      [66, 66.6],
      [55, 68.6],
      [62.6, 59],
      [44, 65.7],
      [76.6, 60.8],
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
