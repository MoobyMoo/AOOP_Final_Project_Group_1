// The mangrove's open water (Moo, 2026-11-28: "also in mangrove boardwalk... in the water we should be swimming
// right?"). Data only; world/swamp.ts shapes the beds and makes the deep middles swim water. Each pool is also a
// clearing in the forest (map/level-forest.ts FOREST.clearings reads this list). The boardwalks run between and over
// them on their causeways, so the planks stay the dry, fast way round and a pool is the slow, open shortcut.
/** centre and radius (u) of each pool's water: Keeper's Landing, the great mangrove, the croc pool. clearing: the
 *  forest clearing round it when that differs from the water (Keeper's Landing's water sits west of the planks'
 *  crossing; its clearing stays where the level pass set it). The jetty's end keeps a dry clearing for its crates */
export const SWAMP_POOLS: {
  id: string;
  x: number;
  z: number;
  r: number;
  clearing?: [number, number, number];
}[] = [
  { id: "landing", x: 41.5, z: 60.5, r: 8.6, clearing: [44, 58, 9] },
  { id: "great-mangrove", x: 70, z: 59, r: 8 },
  { id: "croc-pool", x: 60, z: 65, r: 7.5 },
];
/** the bed's shape: the wading band inside the pool's rim (u), the depth in the middle (u of water), how far the bed
 *  takes to fall from the band's inner edge to that depth (u), and beside a road or a boardwalk: the ground under it
 *  untouched, a wadeable shoal by `roadClear` u off its edge, swim water from `roadFull` u */
export const POOL_BED = { wade: 2.6, deep: 1.35, fall: 2.2, roadClear: 0.7, roadFull: 1.7 };
