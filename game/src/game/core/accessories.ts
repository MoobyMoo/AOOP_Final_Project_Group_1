import type { SaveV1 } from "../contracts";
import { own } from "../loot/instances";
import { note } from "./wallet";

export const ACCESSORY_REWARDS = [
  { id: "goggles", extracts: 1 }, { id: "banditmask", extracts: 3 }, { id: "monocle", extracts: 5 },
  { id: "heartglasses", extracts: 10 }, { id: "snorkel", extracts: 20 },
] as const;
export function sanitizeAccessoryClaims(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter((id): id is string =>
    typeof id === "string" && ACCESSORY_REWARDS.some((reward) => reward.id === id)))] : [];
}
export function claimAccessory(save: SaveV1, id: string) {
  const reward = ACCESSORY_REWARDS.find((entry) => entry.id === id);
  if (!reward || save.activeRaid || save.stats.extracts < reward.extracts || sanitizeAccessoryClaims(save.accessoryClaims).includes(id)) return null;
  const next = structuredClone(save);
  const item = own(id);
  next.accessoryClaims = [...sanitizeAccessoryClaims(save.accessoryClaims), id];
  (next.delivery ??= []).push(item);
  note(next, "accessory", { in: [item], note: id });
  return next;
}
