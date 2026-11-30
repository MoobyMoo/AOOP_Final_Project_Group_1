// Keycaps and controller glyphs for an action, from the live bindings (core/bindings.ts) and the last device used:
// keyboard keycaps (HANDOFF: #EAEAE7, 20 px, radius 4, dark 13 px 800), or Xbox or PlayStation glyphs for a pad.
// Every cap carries data-cap="<action>", so refreshCaps() can redraw them in place when the device or a binding changes
// (the HUD compares glyphs.version once a frame and calls it only then). Our own drawings: letters and simple shapes.
import { binding, glyphs } from "../core/bindings";
import { buttonIndex } from "../core/gamepad";

/** the layout's label for a physical key (an AZERTY player sees Z where the code says KeyW), when the browser
 *  tells us */
const layout = new Map<string, string>();
type LayoutNav = Navigator & { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } };
(typeof navigator === "undefined" ? undefined : (navigator as LayoutNav))?.keyboard
  ?.getLayoutMap?.()
  .then((m) => {
    m.forEach((v, k) => layout.set(k, v.toUpperCase()));
    glyphs.version++;
  })
  .catch(() => {});

const NAMES: Record<string, string> = {
  Space: "Space",
  ShiftLeft: "Shift",
  ShiftRight: "R Shift",
  ControlLeft: "Ctrl",
  ControlRight: "R Ctrl",
  AltLeft: "Alt",
  AltRight: "Alt Gr",
  Tab: "Tab",
  Escape: "Esc",
  Enter: "Enter",
  Backspace: "Backspace",
  CapsLock: "Caps",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Semicolon: ";",
  Quote: "'",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Mouse0: "Left click",
  Mouse1: "Middle click",
  Mouse2: "Right click",
  Mouse3: "Mouse 4",
  Mouse4: "Mouse 5",
};
/** a key code as words ("KeyW" -> "W", "Mouse2" -> "Right click") */
export function keyName(code: string | null) {
  if (!code) return "";
  if (layout.has(code) && /^(Key|Digit)/.test(code)) return layout.get(code)!;
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Numpad")) return "Num " + code.slice(6);
  return NAMES[code] ?? code;
}
const mouseSvg = (b: number) =>
  `<svg viewBox="0 0 12 16" aria-hidden="true"><rect x="1" y="1" width="10" height="14" rx="5" fill="none" ` +
  `stroke="currentColor" stroke-width="1.6"/>${
    b === 0
      ? `<path d="M6 1.2a4.8 4.8 0 0 0-4.8 4.8V7H6z" fill="currentColor"/>`
      : b === 2
        ? `<path d="M6 1.2a4.8 4.8 0 0 1 4.8 4.8V7H6z" fill="currentColor"/>`
        : `<rect x="5" y="3" width="2" height="4" rx="1" fill="currentColor"/>`
  }` +
  `<path d="M6 1v6" stroke="currentColor" stroke-width="1.2"/></svg>`;

/** a keyboard key or mouse button's cap contents */
export function keyInner(code: string) {
  const m = /^Mouse([0-2])$/.exec(code);
  return m ? mouseSvg(Number(m[1])) : keyName(code);
}

// ---- controller glyphs (standard mapping). Face buttons are round with their colour; the rest are pills
const FACE_X = [
  ["A", "#6fd36a"],
  ["B", "#ff6b6b"],
  ["X", "#5aa8ff"],
  ["Y", "#ffd84a"],
];
const PS_SHAPE = [
  `<path d="M4 4l8 8M12 4l-8 8" stroke="#8fb8ff" stroke-width="2.2" stroke-linecap="round"/>`,
  `<circle cx="8" cy="8" r="4.6" fill="none" stroke="#ff7f8a" stroke-width="2.1"/>`,
  `<rect x="3.6" y="3.6" width="8.8" height="8.8" rx="1" fill="none" stroke="#f3a3dc" stroke-width="2.1"/>`,
  `<path d="M8 3.2l5 8.6H3z" fill="none" stroke="#5fd8b4" stroke-width="2" stroke-linejoin="round"/>`,
];
const PILL: Record<"xbox" | "ps", string[]> = {
  xbox: ["", "", "", "", "LB", "RB", "LT", "RT", "View", "Menu", "LS", "RS", "", "", "", "", "Home"],
  ps: ["", "", "", "", "L1", "R1", "L2", "R2", "Create", "Options", "L3", "R3", "", "", "", "", "PS"],
};
/** the dpad: a cross with the pressed arm filled */
const dpad = (arm: number) => {
  const arms = ["M6 1h4v5H6z", "M6 10h4v5H6z", "M1 6h5v4H1z", "M10 6h5v4h-5z"];
  return `<svg viewBox="0 0 16 16" aria-hidden="true">${arms
    .map((d, i) => `<path d="${d}" fill="${i === arm ? "currentColor" : "rgba(22,24,26,.28)"}"/>`)
    .join("")}</svg>`;
};
const STICK_NAME: Record<string, Record<"xbox" | "ps", string>> = {
  LS: { xbox: "Left stick", ps: "Left stick" },
  RS: { xbox: "Right stick", ps: "Right stick" },
};
/** words for a pad input ("Right trigger" style names stay out: the glyph's own letters are what players know) */
export function padName(code: string | null, kind = glyphs.pad) {
  if (!code) return "";
  if (STICK_NAME[code]) return STICK_NAME[code][kind];
  const b = buttonIndex(code);
  if (b >= 0 && b < 4) return kind === "ps" ? ["Cross", "Circle", "Square", "Triangle"][b] : FACE_X[b][0];
  if (b >= 12 && b <= 15) return ["D-pad up", "D-pad down", "D-pad left", "D-pad right"][b - 12];
  return PILL[kind][b] ?? code;
}
/** a pad input's cap: [class, inner html] */
export function padCap(code: string, kind = glyphs.pad): [string, string] {
  if (STICK_NAME[code]) return ["kc stick", code === "LS" ? "L" : "R"];
  const b = buttonIndex(code);
  if (b >= 0 && b < 4) {
    if (kind === "ps") return ["kc face", `<svg viewBox="0 0 16 16" aria-hidden="true">${PS_SHAPE[b]}</svg>`];
    return ["kc face", `<b style="color:${FACE_X[b][1]}">${FACE_X[b][0]}</b>`];
  }
  if (b >= 12 && b <= 15) return ["kc dpad", dpad(b - 12)];
  return ["kc", PILL[kind][b] || code];
}

/** what an action's cap shows right now: [class, inner, label]; null when it has nothing on the current device */
function capParts(id: string): [string, string, string] | null {
  const b = binding(id);
  if (glyphs.device === "pad") {
    if (!b.pad) return null;
    const [cls, inner] = padCap(b.pad);
    return [cls, inner, padName(b.pad)];
  }
  const code = b.key ?? b.alt;
  return code ? ["kc", keyInner(code), keyName(code)] : null;
}
/** an action's keycap or glyph as HTML (empty when it has nothing bound on this device) */
export function cap(id: string, extra = "") {
  const p = capParts(id);
  const cls = `${p ? p[0] : "kc"}${extra ? " " + extra : ""}`;
  return `<kbd class="${cls}" data-cap="${id}"${p ? ` aria-label="${p[2]}"` : " hidden"}>${p ? p[1] : ""}</kbd>`;
}
/** a controller button's glyph (standard mapping index) that shows only while the pad is the device in use: the
 *  menus' fixed buttons (A confirm, B back, X move, Y the screen's second action, LB and RB tabs) */
export function padButton(b: number) {
  const [cls, inner] = padCap(`b${b}`);
  return `<kbd class="${cls} padonly" data-padbtn="${b}" aria-label="${padName(`b${b}`)}">${inner}</kbd>`;
}
/** a menu's way back: the Menu key's cap (Esc) on the keyboard, B on a pad (UI v6 phase 3: "B backs out everywhere") */
export const backCap = () => `${cap("menu", "kbonly")}${padButton(1)}`;
/** a menu's confirm: A on a pad (the keyboard and mouse click the button itself) */
export const confirmCap = () => padButton(0);
/** redraw every cap under `root` for the current device and bindings */
export function refreshCaps(root: ParentNode) {
  for (const el of root.querySelectorAll<HTMLElement>("[data-padbtn]")) {
    const [cls, inner] = padCap(`b${el.dataset.padbtn}`);
    el.className = `${cls} padonly`;
    el.innerHTML = inner;
  }
  for (const el of root.querySelectorAll<HTMLElement>("[data-cap]")) {
    const p = capParts(el.dataset.cap!);
    const keep = [...el.classList].filter((c) => !["kc", "face", "stick", "dpad"].includes(c));
    el.className = [...(p ? p[0].split(" ") : ["kc"]), ...keep].join(" ");
    el.hidden = !p;
    el.innerHTML = p ? p[1] : "";
    if (p) el.setAttribute("aria-label", p[2]);
  }
}
let capsAt = -1;
/** redraw the caps under root once the device or a binding changed (the vault and the creator call it every step;
 *  the raid HUD keeps its own count: ui/hud-frame.ts) */
export function watchCaps(root: ParentNode) {
  if (glyphs.version === capsAt) return;
  capsAt = glyphs.version;
  refreshCaps(root);
}
/** the old literal key labels in prompts and guidance ("E · Search", key: "B") to their actions */
const LEGACY: Record<string, string> = {
  E: "use",
  F: "use",
  R: "reload",
  Q: "heal",
  V: "melee",
  M: "map",
  N: "mini",
  B: "build",
  Tab: "pack",
  TAB: "pack",
  Space: "dash",
  X: "cancel",
  "1": "gun1",
  "2": "gun2",
  J: "jobs",
};
/** a cap for an old literal key label: the action it stands for when there is one, else the label as printed */
export function legacyCap(label: string, ctx: "raid" | "vault" = "raid") {
  let id = LEGACY[label];
  if (id === "pack" && ctx === "vault") id = "jobs";
  return id ? cap(id) : `<kbd class="kc">${label}</kbd>`;
}
