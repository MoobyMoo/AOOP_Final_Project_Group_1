import type { MapId } from "../ai/encounters";
export type ShelterRecord = { id: string; map: MapId; x: number; z: number };
export const sleepState = { active: false, x: 0, y: 0, z: 0, wakeX: 0, wakeZ: 0, morning: 0 };
export const isSleeping = () => sleepState.active;
export function sanitizeShelters(raw: unknown): ShelterRecord[] {
  if (!Array.isArray(raw)) return [];
  const ids = new Set<string>();
  return raw.slice(0, 12).flatMap((entry) => {
    if (!entry || typeof entry.id !== "string" || ids.has(entry.id) || !["ground-zero", "smugglers-reef", "crash-site"].includes(entry.map) ||
      !Number.isFinite(entry.x) || !Number.isFinite(entry.z) || Math.abs(entry.x) > 1000 || Math.abs(entry.z) > 1000) return [];
    ids.add(entry.id);
    return [{ id: entry.id.slice(0, 80), map: entry.map as MapId, x: entry.x, z: entry.z }];
  });
}
