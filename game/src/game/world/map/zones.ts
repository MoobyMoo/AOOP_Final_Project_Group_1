// The zones: names, ground paint and scatter biome (never walkability; placed things decide that). First match wins.
// Data only.
import type { Pt, Zone } from "./types";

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
