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
export function toScreen(p: THREE.Vector3) {
  proj.copy(p).project(G.stage.camera);
  return {
    x: (proj.x * 0.5 + 0.5) * innerWidth,
    y: (-proj.y * 0.5 + 0.5) * innerHeight,
    on: Math.abs(proj.x) < 1 && Math.abs(proj.y) < 1 && proj.z < 1,
  };
}
export type Note = { html: string; kind: NoteKind; t0: number; merged?: string };
