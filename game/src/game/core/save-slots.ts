const META_KEY = "bv_characters";
export const SAVE_SLOTS = [0, 1, 2] as const;
export type SaveSlot = (typeof SAVE_SLOTS)[number];
type SlotMeta = { selected: SaveSlot; names: string[] };
export const slotSaveKey = (slot: SaveSlot) => slot === 0 ? "bv_g1" : `bv_g1:character:${slot + 1}`;
const validSlot = (slot: number): slot is SaveSlot => SAVE_SLOTS.some((n) => n === slot);
export function saveSlotQuestIds(slot:SaveSlot):string[]{
  try{const raw=JSON.parse(globalThis.localStorage.getItem(slotSaveKey(slot))??"null");return Array.isArray(raw?.quests?.done)?raw.quests.done.filter((id:unknown)=>typeof id==="string"):[];}catch{return [];}
}
export function saveSlotPetData(slot:SaveSlot):unknown{try{return JSON.parse(globalThis.localStorage.getItem(slotSaveKey(slot))??"null")?.pets;}catch{return undefined;}}

function metadata(): SlotMeta {
  const fallback: SlotMeta = { selected: 0, names: ["Character 1", "Character 2", "Character 3"] };
  try {
    const raw = JSON.parse(globalThis.localStorage?.getItem(META_KEY) ?? "null");
    if (!raw || typeof raw !== "object") return fallback;
    return {
      selected: validSlot(raw.selected) ? raw.selected : 0,
      names: SAVE_SLOTS.map((slot) => typeof raw.names?.[slot] === "string"
        ? raw.names[slot].trim().slice(0, 24) || fallback.names[slot]
        : fallback.names[slot]),
    };
  } catch {
    return fallback;
  }
}

/** Stable for this page: an unfinished switch can never redirect the running character's autosaves. */
export const currentSaveSlot: SaveSlot = metadata().selected;
export const saveSlotName = (slot: SaveSlot) => metadata().names[slot];

export function renameSaveSlot(slot: SaveSlot, name: string) {
  if (!validSlot(slot)) throw new Error("Invalid character slot");
  const meta = metadata();
  meta.names[slot] = name.trim().slice(0, 24) || `Character ${slot + 1}`;
  globalThis.localStorage.setItem(META_KEY, JSON.stringify(meta));
}

/** The caller saves the current character first, then reloads to activate this selection. */
export function selectSaveSlot(slot: SaveSlot) {
  if (!validSlot(slot)) throw new Error("Invalid character slot");
  globalThis.localStorage.setItem(META_KEY, JSON.stringify({ ...metadata(), selected: slot }));
}

export function saveSlotSummary(slot: SaveSlot) {
  try {
    const raw = globalThis.localStorage.getItem(slotSaveKey(slot));
    if (raw === null) return { empty: true, readable: true, raids: 0, money: 0, extracts: 0 };
    const save = JSON.parse(raw);
    if (!save || typeof save !== "object" || Array.isArray(save) || !save.look ||
      !Number.isSafeInteger(save.raids) || !Number.isSafeInteger(save.money)) throw new Error("Invalid save");
    return { empty: false, readable: true, raids: save.raids, money: save.money, extracts: save.stats?.extracts ?? 0 };
  } catch {
    return { empty: false, readable: false, raids: 0, money: 0, extracts: 0 };
  }
}
