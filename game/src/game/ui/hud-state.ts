// The HUD's shared state (code-health D, split from ui/hud.ts): its elements, what each was last drawn with, the
// timers and the notification queue, and the projection to screen pixels.
import * as THREE from "three";
import { G } from "../core/state";
import { type BarEls } from "./hudbar";
import type { NoteKind } from "./hudport";

export const root = () => document.getElementById("ui")!;
/** The HUD's state between frames: its elements, what each was last drawn with (writes are skipped when nothing
changed), the timers of the toast, banner and prompt, and the notification queue. */
export const hs = {
  E: {} as Record<string, HTMLElement>,
  bar: null as BarEls | null,
  /** the bindings/device the keycaps were last drawn for (core/bindings.ts glyphs.version) */
  shownGlyphs: -1,
  lastHeard: "",
  lastEhp: "",
  lastArrows: "",
  lastClock: "",
  lastHp: -1,
  lastPrompt: "",
  lastStam: "",
  lastRl: "",
  lastSearch: "",
  toastT: 0,
  bannerT: 0,
  promptT: 0,
  shownScatter: 0,
  shownRest: 0,
  lastCross: "",
  lastCrossPos: "",
  actA: 0,
  actK: 0,
  actLabel: "",
  wpT: 0,
  lastWp: "",
  held: null as Note | null,
  cur: null as Note | null,
  queue: [] as Note[],
  lastHurtAt: -1e9,
  bannerAt: -1e9,
  bannerDone: false,
  bannerForced: false,
};
const proj = new THREE.Vector3();
const screenOut = { x: 0, y: 0, on: false };
export function toScreen(p: THREE.Vector3) {
  proj.copy(p).project(G.stage.camera);
  screenOut.x = (proj.x * 0.5 + 0.5) * innerWidth;
  screenOut.y = (-proj.y * 0.5 + 0.5) * innerHeight;
  screenOut.on = Math.abs(proj.x) < 1 && Math.abs(proj.y) < 1 && proj.z < 1;
  return screenOut;
}
const animTick = new WeakMap<HTMLElement, number>();
let frameSeq = 1;
/** advance once per HUD frame so multiple hits in one tick restart once without flipping back */
export function nextHudFrame() {
  frameSeq++;
}
/** restart a CSS keyframe animation with alternating :where(.alt) keyframes (zero forced synchronous layout) */
export function restartAnim(el: HTMLElement, cls: string) {
  if (!el.classList.contains(cls)) {
    el.classList.add(cls);
    animTick.set(el, frameSeq);
    return;
  }
  if (animTick.get(el) === frameSeq) return;
  animTick.set(el, frameSeq);
  el.classList.toggle("alt");
}
export type Note = { html: string; kind: NoteKind; t0: number; merged?: string };
