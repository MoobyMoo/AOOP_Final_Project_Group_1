// The level's readability colours in one place (level pass 3, 2026-11-28): the road against the ground beside it, the
// forest floor at a wall's foot and the wall's crowns. fable/look-v2 owns the global grade (tone mapping, exposure,
// saturation) and re-grades these here; the layout only needs the road to stay the lightest, warmest surface next to
// its neighbours and the wall the darkest mass (Duckov frame NloRvSN2O0I 17:57). Hex in sRGB; the kit trees'
// own colours are baked into their GLBs (public/models/nature).
export const LEVEL_PALETTE = {
  /** a dirt road, and its darker worn patches */
  road: "#ceb47f",
  roadWorn: "#bba06c",
  /** a dirt road laid over sand (the beach's tracks): packed, darker earth, so it reads on the sand */
  roadOnSand: "#9a7b4f",
  /** the forest floor along a wall's foot: turf, then bare loam */
  forestTurf: "#5e7d3e",
  forestLoam: "#6f6748",
  /** Banana Creek's water (world/terrain.ts creekWaterMesh) */
  creekWater: "#3a8a96",
  /** the kit trees and undergrowth of a forest wall's edge (world/forestedge.ts, dress-edges.ts): their baked foliage
   *  colour times this, so they sit with the canopy behind them instead of reading lime against it */
  wallTreeShade: 0.72,
  /** the wall's canopy (world/backdrop.ts): deep greens, a step darker than the open turf */
  wallCrowns: ["#3d5a29", "#47652e", "#365224", "#4e6c34", "#304a21", "#557236"],
};
