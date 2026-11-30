// Controller input through the browser Gamepad API with the W3C "standard" mapping (buttons b0-b16, axes 0-3).
// Polled once per sim step (60 Hz) by core/input.ts; nothing here allocates per poll except the browser's own
// getGamepads() array.
// Sticks use a radial dead zone with rescale: anything inside the dead zone reads exactly 0 (no drift at rest), and
// the ring from the dead zone to 95% tilt maps to 0..1 with the direction kept, so the first bit of tilt past the dead
// zone is a slow walk rather than a jump. Triggers count as pressed past 0.35 and released under 0.2 (hysteresis, so
// a half-pulled trigger doesn't chatter).
export type Stick = { x: number; y: number; m: number };
const PAD_BUTTONS = 17;
const OUTER = 0.95;
const TRIGGER_ON = 0.35,
  TRIGGER_OFF = 0.2,
  BUTTON_ON = 0.5;
/** a stick tilt that counts as "the player picked up the pad" (well past any dead zone, so drift never switches) */
const ACTIVE_TILT = 0.4;

/** radial dead zone with rescale; `curve` > 1 softens small tilts */
export function radialStick(x: number, y: number, dead: number, out: Stick, curve = 1): Stick {
  const r = Math.hypot(x, y);
  if (!(r > dead)) {
    out.x = 0;
    out.y = 0;
    out.m = 0;
    return out;
  }
  const m = Math.pow(Math.min(1, (r - dead) / Math.max(1e-3, OUTER - dead)), curve);
  out.x = (x / r) * m;
  out.y = (y / r) * m;
  out.m = m;
  return out;
}

/** PlayStation pads report Sony's vendor id (054c; a DualShock 4 is just "Wireless Controller") or their name;
 *  everything else gets Xbox glyphs */
export const padKind = (id: string): "xbox" | "ps" =>
  /054c|playstation|dualshock|dualsense/i.test(id) ? "ps" : "xbox";

export class PadReader {
  connected = false;
  kind: "xbox" | "ps" = "xbox";
  /** held state per standard button, this poll and the last */
  down = new Uint8Array(PAD_BUTTONS);
  prev = new Uint8Array(PAD_BUTTONS);
  left: Stick = { x: 0, y: 0, m: 0 };
  right: Stick = { x: 0, y: 0, m: 0 };
  /** a button went down or a stick was pushed well past its dead zone this poll */
  active = false;

  poll(deadL: number, deadR: number) {
    this.prev.set(this.down);
    const pad = pick();
    this.connected = !!pad;
    this.active = false;
    if (!pad) {
      this.down.fill(0);
      radialStick(0, 0, 1, this.left);
      radialStick(0, 0, 1, this.right);
      return;
    }
    this.kind = padKind(pad.id);
    for (let i = 0; i < PAD_BUTTONS; i++) {
      const b = pad.buttons[i],
        v = b ? b.value || (b.pressed ? 1 : 0) : 0;
      const trigger = i === 6 || i === 7;
      const on = trigger ? (this.prev[i] ? v > TRIGGER_OFF : v > TRIGGER_ON) : v > BUTTON_ON || !!b?.pressed;
      this.down[i] = on ? 1 : 0;
      if (on && !this.prev[i]) this.active = true;
    }
    const ax = pad.axes;
    radialStick(ax[0] ?? 0, ax[1] ?? 0, deadL, this.left);
    radialStick(ax[2] ?? 0, ax[3] ?? 0, deadR, this.right, 1);
    if (Math.hypot(ax[0] ?? 0, ax[1] ?? 0) > ACTIVE_TILT || Math.hypot(ax[2] ?? 0, ax[3] ?? 0) > ACTIVE_TILT) {
      this.active = true;
    }
  }
  held(button: number) {
    return this.down[button] === 1;
  }
  hit(button: number) {
    return this.down[button] === 1 && this.prev[button] === 0;
  }
}

/** the first connected pad, preferring the standard mapping */
function pick(): Gamepad | null {
  const list = typeof navigator !== "undefined" && navigator.getGamepads ? navigator.getGamepads() : [];
  let any: Gamepad | null = null;
  for (const p of list) {
    if (!p || !p.connected) continue;
    if (p.mapping === "standard") return p;
    any ??= p;
  }
  return any;
}
/** "b7" -> 7 */
export const buttonIndex = (code: string | null) => (code && code[0] === "b" ? Number(code.slice(1)) : -1);
