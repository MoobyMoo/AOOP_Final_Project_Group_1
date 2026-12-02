import type { SaveV1 } from "../contracts";
import { migrate, SAVE_VERSION } from "./save";
import { identifySave, validateOwnership } from "./settlement";
import { slotSaveKey, type SaveSlot } from "./save-slots";

export const MAX_BACKUP_SIZE = 10 * 1024 * 1024;
const FORMAT = "bananaville-character";
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const whole = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const strings = (value: unknown) => Array.isArray(value) && value.every((item) => typeof item === "string");

export function createSaveBackup(save: SaveV1, name: string) {
  if (save.activeRaid || save.deployReceipt) throw new Error("Return to the vault before exporting a backup.");
  validateOwnership(save);
  return JSON.stringify({ format: FORMAT, version: 1, exportedAt: new Date().toISOString(), name, save }, null, 2);
}

export function parseSaveBackup(text: string): { save: SaveV1; name: string; exportedAt: string | null } {
  if (text.length > MAX_BACKUP_SIZE) throw new Error("This backup is too large. The limit is 10 MB.");
  let envelope: unknown;
  try { envelope = JSON.parse(text); } catch { throw new Error("Select a valid JSON backup file."); }
  if (!object(envelope)) throw new Error("This file does not contain a character save.");
  const wrapped = envelope.format !== undefined;
  if (wrapped && (envelope.format !== FORMAT || envelope.version !== 1)) {
    throw new Error("This backup format is not supported.");
  }
  const raw = wrapped ? envelope.save : envelope;
  if (!object(raw) || ![1, 2, SAVE_VERSION].includes(raw.v as number) || !object(raw.look) || !object(raw.gear) ||
    !whole(raw.money) || !whole(raw.raids) || !object(raw.stats) || !whole(raw.stats.extracts) ||
    !whole(raw.stats.bonkOuts) || !whole(raw.stats.best) || !strings(raw.locker) || !strings(raw.reserved) ||
    typeof raw.createdAt !== "string" || !Number.isFinite(Date.parse(raw.createdAt))) {
    throw new Error("The character data is incomplete or uses an unsupported save version.");
  }
  if (raw.activeRaid || raw.deployReceipt) throw new Error("Use a backup exported after returning to the vault.");
  for (const field of ["pack", "delivery", "achievementClaims", "discoveredItems"]) {
    if (raw[field] !== undefined && !strings(raw[field])) throw new Error(`Invalid ${field} in this backup.`);
  }
  if (raw.settlements !== undefined && (!Array.isArray(raw.settlements) || raw.settlements.some((entry) =>
    !object(entry) || typeof entry.id !== "string" || typeof entry.reason !== "string" ||
    !["kept", "lost", "consumed", "abandoned", "before", "after"].every((key) => strings(entry[key])) ||
    typeof entry.elapsed !== "number" || !Number.isFinite(entry.elapsed) || entry.elapsed < 0 ||
    !whole(entry.value) || !whole(entry.bonus)))) {
    throw new Error("The raid history in this backup is invalid.");
  }
  const save = identifySave(migrate(raw));
  if (save.createdAt !== raw.createdAt || save.money !== raw.money || save.raids !== raw.raids) {
    throw new Error("This backup could not be loaded without losing character data.");
  }
  validateOwnership(save);
  return {
    save,
    name: typeof envelope.name === "string" ? envelope.name.slice(0, 50) : "Imported character",
    exportedAt: typeof envelope.exportedAt === "string" && Number.isFinite(Date.parse(envelope.exportedAt))
      ? envelope.exportedAt : null,
  };
}

export const recoveryKey = (slot: SaveSlot) => `${slotSaveKey(slot)}:before-restore`;

/** Keep the replaced JSON before writing. A failed recovery write leaves the target untouched. */
export function restoreSaveBackup(save: SaveV1, slot: SaveSlot) {
  if (save.activeRaid || save.deployReceipt) throw new Error("Cannot restore an active raid.");
  const next = structuredClone(save);
  validateOwnership(next);
  const key = slotSaveKey(slot);
  const previous = globalThis.localStorage.getItem(key);
  if (previous !== null) globalThis.localStorage.setItem(recoveryKey(slot), previous);
  globalThis.localStorage.setItem(key, JSON.stringify(next));
  return next;
}
