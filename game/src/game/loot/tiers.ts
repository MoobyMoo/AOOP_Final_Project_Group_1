// ITEM TIERS: Duckov's item quality, our names and colours (Moo 2026-11-15: "guns, armor etc like Duckov can have
// rarity"). Mechanism: research/duckov-re/POLISH_FINDINGS.md 17 "Item quality". Seven levels, index = Duckov quality
// 0..6. Pure data: safe in saves, the loot sim and node tests.
//   reveal  search time per quality (TIER_REVEAL, used by loot/containers.ts): 0.35 s for q0 up to 3.2 s for q6, our tuning
//   colour  one colour per level; the loot cell, the tag stripe, the HUD gun card rim and the ground beam all use it
//   drops   containers weigh pool entries by tier (loot/containers.ts qualityWeights, L01)
//   value   tier sets a gun's or armour piece's price band (TIER_VALUE)
import type { Rarity } from "../contracts";

export const TIER_KEYS: readonly Rarity[] = ["junk", "common", "fine", "uncommon", "rare", "epic", "legendary"];
export type TierDef = { key: Rarity; q: number; name: string; color: string; beam: boolean };
/** names: the island's money ladder (ours). Colours follow Duckov's per-quality roles (displayQuality: q1 white, q2
 *  green, q3 blue, q4 purple, q5 orange, q6 red; q0 has no colour) in the Corner office palette (ui/rarity.css
 *  --rar-*).
 *  Unlike Duckov's data, where most loot has no display quality, every item shows its tier (POLISH_FINDINGS 17,
 *  PROPOSED rule). beam = the ground item throws a light column (rare finds beam). The four pre-tier keys keep their
 *  quality (common 1, uncommon 3, rare 4, epic 5), so their colours move to Duckov's roles: uncommon green -> blue,
 *  rare blue -> purple, epic purple -> orange. */
export const TIERS: Record<Rarity, TierDef> = {
  junk: { key: "junk", q: 0, name: "Scrap", color: "#8a8172", beam: false },
  common: { key: "common", q: 1, name: "Petty", color: "#e6decd", beam: false },
  fine: { key: "fine", q: 2, name: "Standard", color: "#86d23c", beam: false },
  uncommon: { key: "uncommon", q: 3, name: "Premium", color: "#3db4ea", beam: false },
  rare: { key: "rare", q: 4, name: "Executive", color: "#a862f2", beam: true },
  epic: { key: "epic", q: 5, name: "Boardroom", color: "#ff8a3a", beam: true },
  legendary: { key: "legendary", q: 6, name: "Offshore", color: "#ff4b4b", beam: true },
};
export const tierOf = (r: Rarity | undefined): TierDef => TIERS[r ?? "common"] ?? TIERS.common;
export const tierQuality = (r: Rarity | undefined): number => tierOf(r).q;
export const tierColor = (r: Rarity | undefined): string => tierOf(r).color;
export const tierAtLeast = (r: Rarity | undefined, min: Rarity): boolean => tierQuality(r) >= TIERS[min].q;
/** search reveal per quality 0..6, seconds: OUR tuning (Moo, 2026-11-28: looting time depends on rarity, as in Duckov).
 *  Duckov reads its curve from GameplayDataSettings looting.inspectingTimes, which the export doesn't contain
 *  (research/duckov-re/CODE_FINDINGS.md 8.3), so these aren't its numbers. Each tier is slower than the one below, so a
 *  slow reveal tells you something good is coming */
export const TIER_REVEAL = [0.35, 0.55, 0.8, 1.1, 1.6, 2.3, 3.2] as const;
/** Duckov's map bonus: a draw from U[(1 - 1/Q) W, W] over the cumulative weights in tier order cuts the low end instead
 *  of multiplying rare weights (RandomContainer.cs:34). Q = 1 is no bonus. Returns the index picked. */
export function truncatedPick(weights: readonly number[], q: number, u: number): number {
  const total = weights.reduce((a, b) => a + b, 0),
    low = q > 1 ? (1 - 1 / q) * total : 0;
  let r = low + u * (total - low);
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r < 0) return i;
  }
  return weights.length - 1;
}
