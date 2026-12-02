import type { Gear, GunSlots, SaveV1 } from "../contracts";
import { SLOTS, equipDef } from "../loot/equipment";
import { ATT_SLOTS, EMPTY_GUN, sanitizeGun } from "../loot/attachments";
import { gunOf } from "../combat/guns";
import { itemType, randomId } from "../loot/instances";
import { itemDef } from "../loot/items";
import { stashUsed, stashCapacity } from "../home/facilities";

export type LoadoutPreset = { id: string; name: string; gear: Gear; guns: GunSlots };
export function sanitizeLoadouts(raw: unknown): LoadoutPreset[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw.slice(0, 6).flatMap((entry) => {
    if (!entry || typeof entry.id !== "string" || seen.has(entry.id) || typeof entry.name !== "string") return [];
    seen.add(entry.id);
    const gear = Object.fromEntries(SLOTS.map((slot) => {
      const inst = entry.gear?.[slot];
      return [slot, typeof inst === "string" && equipDef(inst)?.slot === slot ? itemType(inst) : null];
    })) as Gear;
    const guns = [0, 1].map((index) => {
      const source = entry.guns?.[index];
      if (!source || typeof source.inst !== "string" || !gunOf(source.inst)) return null;
      const atts = sanitizeGun(source.atts, gunOf(source.inst)!.slots);
      for (const slot of ATT_SLOTS) if (atts[slot]) atts[slot] = itemType(atts[slot]!);
      return { inst: itemType(source.inst), atts };
    }) as GunSlots;
    return [{ id: entry.id.slice(0, 80), name: entry.name.trim().slice(0, 32) || "Loadout", gear, guns }];
  });
}
export function captureLoadout(save: SaveV1, name: string): LoadoutPreset {
  return sanitizeLoadouts([{ id: randomId(), name, gear: save.gear, guns: save.guns }])[0];
}
export function applyLoadout(save: SaveV1, preset: LoadoutPreset): { save?: SaveV1; message: string } {
  if (save.activeRaid) return { message: "Return to the vault before changing loadouts." };
  const next = structuredClone(save);
  const pool = [...next.locker, ...Object.values(next.gear).filter((i): i is string => !!i)];
  for (const gun of next.guns) if (gun) pool.push(gun.inst, ...Object.values(gun.atts).filter((i): i is string => !!i));
  const missing: string[] = [];
  const take = (type: string | null) => {
    if (!type) return null;
    const index = pool.findIndex((item) => itemType(item) === itemType(type));
    if (index < 0) { missing.push(itemDef(type).name); return null; }
    return pool.splice(index, 1)[0];
  };
  for (const slot of SLOTS) next.gear[slot] = take(preset.gear[slot]);
  next.guns = preset.guns.map((gun) => {
    if (!gun) return null;
    const inst = take(gun.inst);
    const atts = { ...EMPTY_GUN };
    for (const slot of ATT_SLOTS) atts[slot] = take(gun.atts[slot]);
    return inst ? { inst, atts } : null;
  }) as GunSlots;
  if (missing.length) return { message: `Missing from equipped gear or locker: ${missing.join(", ")}. No equipment changed.` };
  next.locker = pool;
  if (stashUsed(next) > stashCapacity(next)) return { message: "Make room in the stash for the equipment being removed." };
  return { save: next, message: "Loadout equipped and saved." };
}
