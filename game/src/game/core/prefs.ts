// Player preferences outside the audio buses and the graphics preset, in localStorage "bv_settings". One owner for
// the key so the pause screen and the bindings never overwrite each other's fields. Unknown or old fields (the
// retired "controls" key-list toggle) are dropped on load.
const LS = "bv_settings";

/** keyboard and mouse slots per action: [key, alternate]; null = not set. Only actions changed from the defaults */
export type KeyBinds = Record<string, [string | null, string | null]>;
/** controller button per action ("b0".."b16", standard mapping); null = not set. Only changed actions */
export type PadBinds = Record<string, string | null>;
export type PadPrefs = { deadL: number; deadR: number; aimSens: number; assist: boolean };

export const PAD_DEFAULTS: PadPrefs = { deadL: 0.15, deadR: 0.15, aimSens: 1, assist: true };

type Prefs = { survivalNumbers: boolean; keys: KeyBinds; pad: PadBinds; stick: PadPrefs };

function load(): Prefs {
  const out: Prefs = { survivalNumbers: true, keys: {}, pad: {}, stick: { ...PAD_DEFAULTS } };
  let raw: Record<string, unknown> = {};
  try {
    raw = JSON.parse(globalThis.localStorage?.getItem(LS) ?? "{}") ?? {};
  } catch {
    return out;
  }
  if (typeof raw.survivalNumbers === "boolean") out.survivalNumbers = raw.survivalNumbers;
  if (raw.keys && typeof raw.keys === "object") out.keys = raw.keys as KeyBinds;
  if (raw.pad && typeof raw.pad === "object") out.pad = raw.pad as PadBinds;
  if (raw.stick && typeof raw.stick === "object") Object.assign(out.stick, raw.stick);
  return out;
}

export const prefs = load();
export function savePrefs() {
  globalThis.localStorage?.setItem(LS, JSON.stringify(prefs));
}
