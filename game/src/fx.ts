// Juice helpers: tweens, parabolic transfers, squash, particles, floating text.
// Rules from research/idle-arcade + research/game-feel: transfers fly on quadratic arcs (<0.22 s),
// landings squash, nothing moves linearly.
import * as THREE from "three";
import { claimLabel, newLabelBox, placeLabel, releaseLabel, type LabelBox } from "./game/ui/labelstack";

type Tw = { t: number; d: number; delay: number; f: (k: number) => void; done?: () => void };
const tweens: Tw[] = [];
let scene: THREE.Scene, camera: THREE.Camera;
export function initFx(s: THREE.Scene, c: THREE.Camera) { scene = s; camera = c; }

export const backOut = (k: number) => { const s = 2.2; return 1 + (s + 1) * Math.pow(k - 1, 3) + s * Math.pow(k - 1, 2); };
export const easeOut = (k: number) => 1 - Math.pow(1 - k, 3);
export const easeInOut = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

export function tween(d: number, f: (k: number) => void, done?: () => void, delay = 0) { tweens.push({ t: 0, d, delay, f, done }); }

export function updateFx(dt: number) {
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i];
    if (tw.delay > 0) { tw.delay -= dt; continue; }
    tw.t += dt;
    const k = Math.min(1, tw.t / tw.d);
    tw.f(k);
    if (k >= 1) { tweens.splice(i, 1); tw.done?.(); }
  }
  for (let i = parts.length - 1; i >= 0; i--) {
    const q = parts[i]; q.life -= dt; q.v.y -= 14 * dt; q.o.position.addScaledVector(q.v, dt);
    // shrink from the particle's own size. This used to drop the size and scale by life alone, so every spark ballooned
    // to a 1 u flat-shaded sphere on its first frame: the "flat cream polygon" beside a hit brute (G1 council bug 4).
    q.o.scale.setScalar(Math.max(0.01, q.s * Math.min(1, (q.life / q.max) * 1.7)));
    if (q.life <= 0) { q.o.removeFromParent(); parts.splice(i, 1); spare.push(q); }
  }
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i]; f.t += dt; f.pos.y += dt * 1.4;
    const s = floatScratch.copy(f.pos).project(camera);
    // transform only (no layout per frame): UI v6 feel rule
    const x = (s.x * 0.5 + 0.5) * innerWidth + f.dx, y0 = (-s.y * 0.5 + 0.5) * innerHeight + f.dy;
    // its size is read once, on its first frame; after that it stacks clear of older labels (ui/labelstack.ts)
    if (!f.box.live) claimLabel(f.box, x, y0, f.el.offsetWidth, f.el.offsetHeight);
    const y = Math.max(floatClear.top, placeLabel(f.box, x, y0, dt));
    f.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%)`;
    f.el.style.opacity = String(1 - easeOut(Math.max(0, f.t - 0.55) / 0.5));
    if (f.t > 1.05) { f.el.remove(); releaseLabel(f.box); floaters.splice(i, 1); }
  }
}

/** scale an object in from nothing with overshoot */
export function popIn(o: THREE.Object3D, delay = 0, d = 0.42, to = 1) {
  o.scale.setScalar(0.001);
  tween(d, (k) => { const s = backOut(k) * to; o.scale.set(s, Math.max(0.001, s * (k < 0.45 ? 1.2 : 1)), s); }, undefined, delay);
}
/** squash-and-stretch bounce around a base scale */
export function squash(o: THREE.Object3D, amt = 0.25, d = 0.3, base = 1) {
  tween(d, (k) => { const w = Math.sin(k * Math.PI) * amt * (1 - k * 0.6); o.scale.set(base * (1 + w), base * (1 - w), base * (1 + w)); },
    () => o.scale.setScalar(base));
}
/** fly an object along a quadratic arc from a point to a (possibly moving) target */
export function arc(o: THREE.Object3D, from: THREE.Vector3, to: () => THREE.Vector3, d = 0.2, lift = 1.2, done?: () => void) {
  const a = from.clone();
  if (!o.parent) scene.add(o);
  tween(d, (k) => {
    const b = to();
    const mid = a.clone().lerp(b, 0.5); mid.y = Math.max(a.y, b.y) + lift;
    const e = easeInOut(k);
    const p = a.clone().multiplyScalar((1 - e) * (1 - e)).addScaledVector(mid, 2 * (1 - e) * e).addScaledVector(b, e * e);
    o.position.copy(p);
  }, () => { o.position.copy(to()); done?.(); });
}

type P = { o: THREE.Mesh; v: THREE.Vector3; life: number; max: number; s: number };
/** most burst particles alive at once (each is its own draw call); set by the graphics preset (render/gfxworld.ts) */
export const fxLimits = { max: 999 };
/** how many of a burst's n particles fit under the cap with `alive` already out */
export function cappedBurst(n: number, alive: number, max: number) {
  return Math.min(n, Math.max(0, max - alive));
}
const parts: P[] = [], spare: P[] = []; // spent particles are kept and reused (G1.5 row 03: pool everything)
const partGeo = new THREE.SphereGeometry(1, 6, 4);
const partMats = new Map<string, THREE.MeshBasicMaterial>();
/** a pop of small sparks or dust. size scales the particles (1 = 0.06-0.13 u radius: sparks; 2 reads as kicked-up dust) */
export function burst(at: THREE.Vector3, n: number, color: string, power = 1, size = 1) {
  n = cappedBurst(n, parts.length, fxLimits.max);
  const mat = partMats.get(color) ?? partMats.set(color, new THREE.MeshBasicMaterial({ color })).get(color)!;
  for (let i = 0; i < n; i++) {
    const q = spare.pop() ?? { o: new THREE.Mesh(partGeo, mat), v: new THREE.Vector3(), life: 0, max: 0, s: 0 };
    const m = q.o; m.material = mat;
    const s = (0.06 + Math.random() * 0.07) * size;
    m.scale.setScalar(s); m.position.copy(at); scene.add(m);
    const life = 0.5 + Math.random() * 0.4;
    q.v.set((Math.random() - 0.5) * 6 * power, (2 + Math.random() * 4) * power, (Math.random() - 0.5) * 6 * power); q.life = life; q.max = life; q.s = s;
    parts.push(q);
  }
}

const floaters: { el: HTMLDivElement; pos: THREE.Vector3; t: number; dx: number; dy: number; box: LabelBox }[] = [];
const floatScratch = new THREE.Vector3();
/** the floaters wear a dark ink stroke, so a dark fill (the old default brown, the lilac "skrrt") would vanish into it:
 *  lift any dark colour 60% toward white, keeping its hue */
function inkable(color: string) {
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (!m) return color;
  const v = parseInt(m[1], 16), rgb = [v >> 16, (v >> 8) & 255, v & 255];
  const lum = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
  if (lum >= 0.45) return color;
  return `rgb(${rgb.map((c) => Math.round(c + (255 - c) * 0.6)).join(",")})`;
}
/** screen px from the top that floating words keep their middle below: the boss bar while it shows (ui/hud.ts sets
 *  it). A Hired Gun's line slid under the bar (Fable's hunt review 2026-11-20) */
export const floatClear = { top: 0 };
/** rising text at a world point. dx/dy shift it in screen pixels, so a number can keep clear of whatever else is
 *  anchored at the same point (enemy health bar, alert badge) at any zoom */
export function floatText(text: string, at: THREE.Vector3, color = "#2a1a12", size = 22, dx = 0, dy = 0) {
  const el = document.createElement("div");
  el.className = "floater";
  const word = document.createElement("i");
  word.textContent = text;
  // a comic tilt each way (mockup "Fight": -7 to +6 deg); cosmetic randomness stays on Math.random (CODE_STANDARDS 6)
  word.style.setProperty("--tilt", `${(Math.random() * 12 - 6).toFixed(1)}deg`);
  el.appendChild(word);
  el.style.color = inkable(color); el.style.fontSize = size + "px";
  el.style.transform = "translate(-9999px,0)";
  document.body.appendChild(el);
  floaters.push({ el, pos: at.clone(), t: 0, dx, dy, box: newLabelBox() });
}
