import type { SaveV1 } from "../contracts";
import { ITEMS } from "../loot/items";
import { itemType } from "../loot/instances";

export function sanitizeDiscoveries(raw: unknown): string[] {
  return Array.isArray(raw)
    ? [...new Set(raw.filter((id): id is string => typeof id === "string" && Object.hasOwn(ITEMS, id)))]
    : [];
}

/** Only owned items count. Unsearched crates and the raid's world ledger reveal no discoveries. */
export function itemDiscoveries(save: SaveV1, includeHistory = false): string[] {
  const found = new Set(sanitizeDiscoveries(save.discoveredItems));
  const add = (inst: string | null | undefined) => {
    if (!inst) return;
    const type = itemType(inst);
    if (Object.hasOwn(ITEMS, type)) found.add(type);
  };
  for (const inst of [
    ...(save.pack ?? []), ...save.locker, ...save.reserved, ...(save.delivery ?? []),
    ...(save.satchel?.items ?? []), ...Object.values(save.gear), save.boundWeapons?.briefcase,
    ...(save.activeRaid?.pack ?? []), ...Object.values(save.activeRaid?.gear ?? {}),
    ...(save.activeRaid?.consumed ?? []),
  ]) add(inst);
  for (const gun of [...save.guns, ...(save.activeRaid?.guns ?? [])]) {
    if (!gun) continue;
    add(gun.inst);
    for (const attachment of Object.values(gun.atts)) add(attachment);
  }
  if (includeHistory) {
    for (const raid of save.settlements ?? []) {
      for (const inst of [...raid.kept, ...raid.lost, ...raid.consumed]) add(inst);
    }
  }
  return [...found];
}

/** Called when persisting a save; checkpoints scan carried items rather than the full history. */
export function rememberItemDiscoveries(save: SaveV1, includeHistory = false) {
  save.discoveredItems = itemDiscoveries(save, includeHistory);
}
