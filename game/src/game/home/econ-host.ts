// What the vault's economy screens share (code-health D, split from home/econ-ui.ts): the vault they draw into
// (EconHost, which home/bunker.ts hands initEconUi when you enter), escaping and number formats, reduced motion, and
// the next roll's draw (crypto, unless a test forced one).
import * as THREE from "three";

export type EconHost = {
  reopen(station: string, uid?: number): void;
  money(): void;
  refresh(): void;
  float(text: string, fac: string, color?: string): void;
  closePanel(): void;
  showPanel(html: string, cls?: string): void;
  /** the Fence's window object (null if it isn't built) and the vault camera's close shot (home/bunker.ts camShot) */
  fence(): THREE.Object3D | null;
  cam: { w: number; focus: THREE.Vector3; dist: number; pitch: number; yaw: number | null };
};
export let host: EconHost | null = null;
export const initEconUi = (h: EconHost) => {
  host = h;
};
export const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
export const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
export const fmt = (n: number) => n.toLocaleString("en-US");
/** the next roll's uniform draw: crypto, unless a test forced one (?dev window.__econ.force) */
export const forced: number[] = [];
export const draw = () =>
  forced.length ? forced.shift()! : crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
