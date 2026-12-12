// The graphics settings store (G1.5 brief row 56; research/perf/PERF_PLAN.md section 7). One preset (Low, Medium,
// High) or Custom, kept in localStorage "bv_gfx" so it survives reloads and new sessions (DUCKOV_PLAYER_PAIN.md F10).
// The audio buses stay in "bv_settings" (ui/settings.ts). ?gfx=low|medium|high overrides the stored choice for one page
// load without saving it, so capture and test tools keep fixed setups. Presets are data: render/gfx_presets.ts.
import { PRESETS, type GfxSettings, type Preset, type PresetChoice } from "./gfx_presets";

export type Detected = { tier: Preset; gpu: string; benchMs: number | null; why: string };
type Stored = { preset: PresetChoice; custom?: GfxSettings; detected?: Detected };
type KeyValueStore = Pick<Storage, "getItem" | "setItem">;
export const GFX_KEY = "bv_gfx";

const PRESET_IDS = Object.keys(PRESETS) as Preset[];
const SETTING_KEYS = Object.keys(PRESETS.high) as (keyof GfxSettings)[];

function parsePreset(v: string | null | undefined): Preset | null {
  return PRESET_IDS.find((p) => p === v) ?? null;
}
function readStored(storage: KeyValueStore | null): Stored | null {
  try {
    const s = JSON.parse(storage?.getItem(GFX_KEY) ?? "null") as Stored | null;
    const valid = !!s && (s.preset === "custom" || parsePreset(s.preset) !== null);
    return valid ? s : null;
  } catch {
    return null;
  }
}
/** the preset these settings match exactly, or custom */
export function matchPreset(g: GfxSettings): PresetChoice {
  const same = PRESET_IDS.find((p) => SETTING_KEYS.every((k) => PRESETS[p][k] === g[k]));
  return same ?? "custom";
}

/** a settings store over a key-value storage (localStorage in the game, a Map-backed stand-in in tests) */
export function createGfxStore(storage: KeyValueStore | null, search: string, osReducedTransparency = false) {
  const stored = readStored(storage);
  const urlPreset = parsePreset(new URLSearchParams(search).get("gfx"));
  const choice: PresetChoice = urlPreset ?? stored?.preset ?? "high";
  const gfx: GfxSettings = choice === "custom" ? { ...PRESETS.high, ...stored?.custom } : { ...PRESETS[choice] };
  const state = { preset: choice, detected: stored?.detected, firstRun: !stored && !urlPreset };
  if (state.firstRun && osReducedTransparency) gfx.reducedTransparency = true;
  const listeners: ((g: GfxSettings) => void)[] = [];

  const persist = () => {
    const out: Stored = { preset: state.preset, detected: state.detected };
    if (state.preset === "custom") out.custom = { ...gfx };
    try {
      storage?.setItem(GFX_KEY, JSON.stringify(out));
    } catch {
      // storage full or blocked: the choice lasts this session
    }
  };
  const changed = () => {
    for (const f of listeners) f(gfx);
  };
  const setPreset = (p: Preset) => {
    state.preset = p;
    Object.assign(gfx, PRESETS[p]);
    persist();
    changed();
  };
  return {
    gfx,
    state,
    /** systems that react to a change register here; called once now with the current settings */
    onGfx(f: (g: GfxSettings) => void) {
      listeners.push(f);
      f(gfx);
    },
    setPreset,
    /** change one setting: the choice becomes Custom unless it lands exactly on a preset */
    setGfx<K extends keyof GfxSettings>(k: K, v: GfxSettings[K]) {
      gfx[k] = v;
      state.preset = matchPreset(gfx);
      persist();
      changed();
    },
    /** first launch or "Detect": remember what was found and adopt its preset */
    adopt(d: Detected) {
      state.detected = d;
      state.firstRun = false;
      setPreset(d.tier);
    },
  };
}

function browserStorage(): KeyValueStore | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
const prefersReduced = !!globalThis.matchMedia?.("(prefers-reduced-transparency: reduce)").matches;
const store = createGfxStore(browserStorage(), globalThis.location?.search ?? "", prefersReduced);

/** the live settings every system reads */
export const gfx = store.gfx;
export const gfxState = store.state;
export const onGfx = store.onGfx;
export const setPreset = store.setPreset;
export const setGfx = store.setGfx;
export const adoptDetected = store.adopt;

/** The UI's glass panels read the reduced-transparency class for their solid fallback. Called once by main.ts at boot,
 *  in its fixed order (it used to run when this module loaded) */
export function initGraphicsClass() {
  onGfx((g) => document.documentElement.classList.toggle("reduced-transparency", g.reducedTransparency));
}
