// Player preferences outside the audio buses and the graphics preset, in localStorage "bv_settings". One owner for
// the key so the pause screen and the bindings never overwrite each other's fields. Unknown or old fields (the
// retired "controls" key-list toggle) are dropped on load.
const LS = "bv_settings";

/** keyboard and mouse slots per action: [key, alternate]; null = not set. Only actions changed from the defaults */
type KeyBinds = Record<string, [string | null, string | null]>;
/** controller button per action ("b0".."b16", standard mapping); null = not set. Only changed actions */
type PadBinds = Record<string, string | null>;
export type PadPrefs = { deadL: number; deadR: number; aimSens: number; assist: boolean };

export const PAD_DEFAULTS: PadPrefs = { deadL: 0.15, deadR: 0.15, aimSens: 1, assist: true };

type Prefs = { survivalNumbers: boolean; hudCardScale: number; textScale: number; hudClock: boolean; hudWishlist: boolean; reduceMotion: boolean; keys: KeyBinds; pad: PadBinds; stick: PadPrefs };

function load(): Prefs {
  const out: Prefs = { survivalNumbers: true, hudCardScale: 1, textScale: 1, hudClock: true, hudWishlist: true, reduceMotion:false, keys: {}, pad: {}, stick: { ...PAD_DEFAULTS } };
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(globalThis.localStorage?.getItem(LS) ?? "{}") ?? {};
  } catch {
    return out;
  }
  if (typeof raw.survivalNumbers === "boolean") out.survivalNumbers = raw.survivalNumbers;
  if ([.85, 1, 1.15].includes(Number(raw.hudCardScale))) out.hudCardScale = Number(raw.hudCardScale);
  if([1,1.15,1.3].includes(Number(raw.textScale)))out.textScale=Number(raw.textScale);
  if (typeof raw.hudClock === "boolean") out.hudClock = raw.hudClock;
  if (typeof raw.hudWishlist === "boolean") out.hudWishlist = raw.hudWishlist;
  if (typeof raw.reduceMotion === "boolean") out.reduceMotion = raw.reduceMotion;
  if (raw.keys && typeof raw.keys === "object") out.keys = raw.keys as KeyBinds;
  if (raw.pad && typeof raw.pad === "object") out.pad = raw.pad as PadBinds;
  if (raw.stick && typeof raw.stick === "object") Object.assign(out.stick, raw.stick);
  return out;
}

export const prefs = load();
export function savePrefs() {
  globalThis.localStorage?.setItem(LS, JSON.stringify(prefs));
}
export function resetInterfacePrefs() {
  Object.assign(prefs,{ survivalNumbers:true,hudCardScale:1,textScale:1,hudClock:true,hudWishlist:true,reduceMotion:false });
  savePrefs();applyHudPreferences();
}
let shownHud = "";
export function applyHudPreferences() {
  const key = `${prefs.hudCardScale}|${prefs.textScale}|${prefs.hudClock}|${prefs.hudWishlist}|${prefs.reduceMotion}`;
  if (key === shownHud) return;
  shownHud = key;
  const root = document.documentElement;
  root.style.setProperty("--hud-card-scale", String(prefs.hudCardScale));
  root.style.setProperty("--ui-text-scale",String(prefs.textScale));
  root.dataset.hudClock = prefs.hudClock ? "on" : "off";
  root.dataset.hudWishlist = prefs.hudWishlist ? "on" : "off";
  root.dataset.reducedMotion = prefs.reduceMotion ? "on" : "system";
}
