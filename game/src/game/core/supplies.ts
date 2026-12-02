import type { SaveV1 } from "../contracts";
import { countItems, quantity, takeUnits } from "../loot/stacks";
import { itemType, randomId, withCount } from "../loot/instances";
import { note } from "./wallet";
export const SUPPLY_ITEMS = ["bandage", "firstaid", "smoothie", "banana", "coconut", "vine_rope", "spring", "plank", "scrap_tin", "ammo45", "ammo_rifle", "ammo_shell"];
export type SupplyPending = {
  id: string; server: string; profile: string; action: "create" | "give" | "claim";
  payload: { item?: string; quantity?: number; offerItem?: string; offerQuantity?: number; orderId?: string; mailId?: string };
  items: string[];
};
export function sanitizeSupplyPending(raw: unknown): SupplyPending[] {
  if (!Array.isArray(raw)) return [];
  const ids = new Set<string>();
  return raw.slice(0, 20).flatMap((entry) => {
    if (!entry || typeof entry.id !== "string" || !/^[a-zA-Z0-9_-]{8,80}$/.test(entry.id) || ids.has(entry.id) ||
      typeof entry.server !== "string" || typeof entry.profile !== "string" || !["create", "give", "claim"].includes(entry.action) ||
      !entry.payload || !Array.isArray(entry.items) || entry.items.some((i: unknown) => typeof i !== "string" || !SUPPLY_ITEMS.includes(itemType(i)))) return [];
    ids.add(entry.id);
    return [{ id: entry.id, server: entry.server, profile: entry.profile, action: entry.action, payload: { ...entry.payload }, items: [...entry.items] } as SupplyPending];
  });
}
export function supplyCount(save: SaveV1, item: string) {
  return countItems([...(save.pack ?? []), ...save.reserved, ...(save.delivery ?? [])], item);
}
export function reserveSupply(save: SaveV1, request: Omit<SupplyPending, "id" | "items">, item?: string, amount = 0) {
  if (save.activeRaid) throw new Error("Return to the vault to exchange supplies.");
  if (sanitizeSupplyPending(save.supplyPending).length >= 20) throw new Error("Resolve a pending transaction first.");
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > 10 || (amount && (!item || !SUPPLY_ITEMS.includes(item)))) throw new Error("Invalid supply quantity.");
  if (item && supplyCount(save, item) < amount) throw new Error("Not enough supplies in your pack, stash or delivery.");
  const next = structuredClone(save);
  const items: string[] = [];
  let remaining = amount;
  for (const source of [next.pack ?? [], next.reserved, next.delivery ?? []]) {
    const n = item ? Math.min(remaining, countItems(source, item)) : 0;
    if (n) items.push(...takeUnits(source, item!, n).map((inst) => withCount(inst, quantity(inst))));
    remaining -= n;
  }
  const operation: SupplyPending = { ...request, id: randomId(), items };
  next.supplyPending = [...sanitizeSupplyPending(next.supplyPending), operation];
  return { save: next, operation };
}
export function finishSupply(save: SaveV1, id: string, refund: boolean, parcel?: { id: string; items: string[] }) {
  const operation = sanitizeSupplyPending(save.supplyPending).find((entry) => entry.id === id);
  if (!operation) return save;
  const next = structuredClone(save);
  next.supplyPending = sanitizeSupplyPending(next.supplyPending).filter((entry) => entry.id !== id);
  if (refund) (next.delivery ??= []).push(...operation.items);
  else if (parcel) {
    const key = `${operation.server}:${operation.profile}:${parcel.id}`;
    if (!(next.supplyReceipts ?? []).includes(key)) {
      if (parcel.items.some((inst) => typeof inst !== "string" || !SUPPLY_ITEMS.includes(itemType(inst)))) throw new Error("Invalid supply parcel.");
      (next.delivery ??= []).push(...parcel.items);
      next.supplyReceipts = [...(next.supplyReceipts ?? []), key].slice(-1000);
      note(next, "supply", { in: parcel.items, note: parcel.id });
    }
  } else if (operation.items.length) note(next, "supply", { out: operation.items, note: operation.id });
  return next;
}
