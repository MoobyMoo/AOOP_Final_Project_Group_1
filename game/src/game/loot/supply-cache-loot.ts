/** Random event caches are a small emergency top-up; enemy inventories use their own unchanged drops. */
export function supplyCacheLoot(kind: "supply" | "medical", rng: () => number) {
  const pool = kind === "supply" ? ["ammo45~6", "spring", "bandage"] : ["bandage", "bandage", "firstaid"];
  return [pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))]];
}
