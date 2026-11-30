// The live action map: the defaults in bindings-data.ts with the player's changes from Settings > Controls applied,
// saved in the settings (core/prefs.ts, only what differs from a default). Keyboard/mouse and the controller both
// feed core/input.ts through it. A rebind that lands on a key another action already uses in an overlapping scene is
// a conflict: the panel offers Swap (the other action takes this one's old key) or Cancel (STATUS 2026-11-19).
// `glyphs.version` bumps on every change and on a device switch, so the HUD redraws its keycaps only then.
import { ACTIONS, type ActionDef, type Ctx } from "./bindings-data";
import { prefs, savePrefs } from "./prefs";

export type Slot = "key" | "alt" | "pad";
export type Bound = { key: string | null; alt: string | null; pad: string | null };
export type Conflict = { id: string; slot: Slot };

const DEF = new Map<string, ActionDef>(ACTIONS.map((d) => [d.id, d]));
const live = new Map<string, Bound>();
/** keyboard code or pad button -> the actions bound to it */
const byInput = new Map<string, string[]>();

/** the input device the player used last, and a counter the HUD compares to know when to redraw keycaps */
export const glyphs = { device: "kbm" as "kbm" | "pad", pad: "xbox" as "xbox" | "ps", version: 0 };

export const actionDef = (id: string) => DEF.get(id);
export const binding = (id: string): Bound => live.get(id) ?? { key: null, alt: null, pad: null };
const overlap = (a: Ctx, b: Ctx) => a === "any" || b === "any" || a === b;

function rebuild() {
  byInput.clear();
  for (const d of ACTIONS) {
    const k = prefs.keys[d.id],
      p = prefs.pad[d.id];
    const b: Bound = { key: k ? k[0] : d.key, alt: k ? k[1] : d.alt, pad: p !== undefined ? p : d.pad };
    live.set(d.id, b);
    for (const code of [b.key, b.alt, b.pad]) if (code) byInput.set(code, [...(byInput.get(code) ?? []), d.id]);
  }
  glyphs.version++;
}
rebuild();

/** the actions a key code or pad button triggers */
export const actionsOf = (code: string): readonly string[] => byInput.get(code) ?? [];
/** is `code` bound to `id` (either keyboard slot, or the pad button) */
export function bindsTo(code: string, id: string) {
  const b = live.get(id);
  return !!b && (b.key === code || b.alt === code || b.pad === code);
}
export function isDefault(id: string, slot: Slot) {
  const d = DEF.get(id);
  return !d || binding(id)[slot] === d[slot];
}

/** who already uses `code` in a scene that overlaps `id`'s (keyboard slots compare with keyboard slots, the pad
 *  with the pad); null when it's free */
export function conflictFor(id: string, slot: Slot, code: string): Conflict | null {
  const me = DEF.get(id);
  if (!me) return null;
  const slots: Slot[] = slot === "pad" ? ["pad"] : ["key", "alt"];
  const context = (d: ActionDef) => (slot === "pad" ? (d.padCtx ?? d.ctx) : d.ctx);
  for (const d of ACTIONS) {
    if (d.id === id || !overlap(context(d), context(me))) continue;
    for (const s of slots) if (binding(d.id)[s] === code) return { id: d.id, slot: s };
  }
  return null;
}

function persist(id: string) {
  const d = DEF.get(id)!,
    b = binding(id);
  if (b.key === d.key && b.alt === d.alt) delete prefs.keys[id];
  else prefs.keys[id] = [b.key, b.alt];
  if (b.pad === d.pad) delete prefs.pad[id];
  else prefs.pad[id] = b.pad;
}
function write(id: string, slot: Slot, code: string | null) {
  const b = { ...binding(id), [slot]: code };
  // one action never holds the same key twice: the other keyboard slot lets it go
  if (code && slot === "key" && b.alt === code) b.alt = null;
  if (code && slot === "alt" && b.key === code) b.key = null;
  live.set(id, b);
  persist(id);
}
function commit() {
  savePrefs();
  rebuild();
}

/** bind without a conflict check (the panel checks first) */
export function setBind(id: string, slot: Slot, code: string | null) {
  if (DEF.get(id)?.lock) return;
  write(id, slot, code);
  commit();
}
/** Swap: `id` takes `code`, and the action that had it takes `id`'s old one */
export function swapBind(id: string, slot: Slot, code: string, other: Conflict) {
  const mine = binding(id)[slot];
  write(other.id, other.slot, mine);
  write(id, slot, code);
  commit();
}
/** Reset to defaults: the keyboard and mouse, or the controller */
export function resetBinds(kind: "keys" | "pad") {
  if (kind === "keys") prefs.keys = {};
  else prefs.pad = {};
  commit();
}
/** the last device used changed: keycaps or pad glyphs everywhere */
export function setDevice(device: "kbm" | "pad", pad?: "xbox" | "ps") {
  if (glyphs.device === device && (!pad || glyphs.pad === pad)) return;
  glyphs.device = device;
  if (pad) glyphs.pad = pad;
  glyphs.version++;
  // pad-only hints (the loot screen's Y on Take all) show by a root class, so no screen re-renders for them
  if (typeof document !== "undefined") document.documentElement.classList.toggle("bv-pad", device === "pad");
}
