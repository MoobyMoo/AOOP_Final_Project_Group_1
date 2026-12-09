import type { SaveV1 } from "../contracts";
import { ITEMS } from "../loot/items";
import { countItems } from "../loot/stacks";
import { qs, questOf } from "./quests";
export function addStoryWishlist(save: SaveV1) {
  const requirements = new Map<string,number>();
  for (const id of qs(save).active) {
    const q = questOf(id); if (!q || !q.main || qs(save).done.includes(id)) continue;
    for (const t of q.tasks) if (t.t === "fetch") requirements.set(t.item,(requirements.get(t.item) ?? 0)+t.n);
  }
  const entries = sanitizeWishlist(save.wishlist); let skipped = 0;
  for (const [item, need] of requirements) {
    const target = Math.min(999,need), owned = wishlistProgress({ ...save, wishlist:[{item,target}] })[0]?.have ?? 0;
    if (owned >= target) continue;
    const existing = entries.find(e => e.item === item);
    if (existing) existing.target = Math.max(existing.target,target);
    else if (entries.length < 12) entries.push({item,target});
    else skipped++;
  }
  return { entries, skipped };
}
export type WishlistEntry = { item: string; target: number };
export function sanitizeWishlist(raw: unknown): WishlistEntry[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw.slice(0, 12).flatMap((entry) => {
    if (!entry || typeof entry.item !== "string" || !Object.hasOwn(ITEMS, entry.item) || seen.has(entry.item) ||
      !Number.isSafeInteger(entry.target) || entry.target < 1 || entry.target > 999) return [];
    seen.add(entry.item);
    return [{ item: entry.item, target: entry.target }];
  });
}
export function wishlistProgress(save: SaveV1, livePack?: string[]) {
  const guns = save.activeRaid?.guns ?? save.guns;
  const items = [...save.locker, ...save.reserved, ...(save.delivery ?? []),
    ...(livePack ?? save.activeRaid?.pack ?? save.pack ?? []),
    ...Object.values(save.activeRaid?.gear ?? save.gear).filter((i): i is string => !!i),
    ...guns.flatMap((g) => g ? [g.inst, ...Object.values(g.atts).filter((i): i is string => !!i)] : [])];
  return sanitizeWishlist(save.wishlist).map((entry) => ({ ...entry, have: countItems(items, entry.item) }));
}
