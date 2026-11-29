// The encounter table (G1.5 population pass, SYSTEMS_PORT A05): where groups of enemies may turn up, how many and
// of which roles. Data only; ai/encounters.ts rolls them.
import type { Pt, SpawnKind } from "./types";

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
    "swamp monkeys on the boardwalk (the pools between are swim water: map/swamp-pools.ts)",
    [
      [47, 58.6],
      [37.5, 56.6],
      [64, 46],
      [65.8, 55.4],
      [57.4, 58.2],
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
