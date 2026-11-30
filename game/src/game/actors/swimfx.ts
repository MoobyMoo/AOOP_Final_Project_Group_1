// The sea's feedback (actors/swim.ts): rings on the water, rising bubbles and the blue screen edge while drowning.
// Cosmetic only, so its randomness is Math.random (CODE_STANDARDS 6). One small pool, kept across raids: a ring or a
// bubble is a mesh that is shown, scaled and hidden again, so nothing is allocated per frame once the pool is warm.
import * as THREE from "three";
import { waterSurface } from "../world/terrain-height";
import { cosmeticRandom } from "../core/rngs";

type Particle = { m: THREE.Mesh; t: number; life: number; r0: number; r1: number; vy: number; bubble: boolean };
const pool: Particle[] = [];
let group: THREE.Group | null = null;
const RING = new THREE.RingGeometry(0.82, 1, 28).rotateX(-Math.PI / 2);
const BUBBLE = new THREE.IcosahedronGeometry(0.09, 1);
const RING_MAT = new THREE.MeshBasicMaterial({ color: "#e9fbff", transparent: true, opacity: 0.6, depthWrite: false });
const BUBBLE_MAT = new THREE.MeshBasicMaterial({
  color: "#f2fdff",
  transparent: true,
  opacity: 0.85,
  depthWrite: false,
});

function take(scene: THREE.Scene, bubble: boolean): Particle {
  if (!group) {
    group = new THREE.Group();
    group.name = "swimfx";
  }
  if (group.parent !== scene) scene.add(group);
  let p = pool.find((q) => q.t >= q.life && q.bubble === bubble);
  if (!p) {
    const mat = (bubble ? BUBBLE_MAT : RING_MAT).clone();
    const m = new THREE.Mesh(bubble ? BUBBLE : RING, mat);
    m.renderOrder = 3;
    group.add(m);
    p = { m, t: 0, life: 1, r0: 0, r1: 0, vy: 0, bubble };
    pool.push(p);
  }
  p.m.visible = true;
  return p;
}

/** a ring on the water at (x, z), growing to r1 u over life s */
export function ring(scene: THREE.Scene, x: number, z: number, r1: number, life: number) {
  const p = take(scene, false);
  p.t = 0;
  p.life = life;
  p.r0 = 0.25;
  p.r1 = r1 * 2.2;
  p.m.position.set(x, waterSurface(x, z) + 0.02, z);
}

/** n bubbles rising round (x, z) */
export function bubbles(scene: THREE.Scene, x: number, z: number, n: number) {
  for (let i = 0; i < n; i++) {
    const p = take(scene, true);
    p.t = 0;
    p.life = 0.7 + cosmeticRandom() * 0.5;
    p.vy = 0.8 + cosmeticRandom() * 0.8;
    p.r0 = 0.6 + cosmeticRandom() * 1.2;
    p.m.position.set(x + (cosmeticRandom() - 0.5) * 0.7, waterSurface(x, z) + 0.1, z + (cosmeticRandom() - 0.5) * 0.7);
  }
}

/** per frame: grow and fade what is showing */
export function updateSwimFx(dt: number) {
  for (const p of pool) {
    if (p.t >= p.life) continue;
    p.t += dt;
    if (p.t >= p.life) {
      p.m.visible = false;
      continue;
    }
    const k = p.t / p.life;
    const mat = p.m.material as THREE.MeshBasicMaterial;
    if (p.bubble) {
      p.m.position.y += p.vy * dt;
      p.m.scale.setScalar(p.r0 * (1 + k * 0.6));
      mat.opacity = 0.85 * (1 - k);
    } else {
      p.m.scale.setScalar(p.r0 + (p.r1 - p.r0) * Math.sqrt(k));
      mat.opacity = 0.55 * (1 - k);
    }
  }
}

// ---------------------------------------------------------------- the blue edge (drowning)
const TINT_CSS =
  "position:fixed;inset:0;pointer-events:none;z-index:9;opacity:0;transition:opacity .35s;" +
  "background:radial-gradient(ellipse 75% 70% at 50% 50%,rgba(20,90,160,0) 45%," +
  "rgba(18,86,168,.55) 80%,rgba(10,52,120,.85) 100%)";
let tintEl: HTMLDivElement | null = null;
let tintV = -1;
/** the screen edge's blue, 0..1 (only the local player's screen has one) */
export function setTint(v: number) {
  if (typeof document === "undefined") return;
  if (!tintEl) {
    tintEl = document.createElement("div");
    tintEl.className = "swim-tint";
    tintEl.style.cssText = TINT_CSS;
    document.body.appendChild(tintEl);
  }
  const q = Math.round(v * 50) / 50;
  if (q === tintV) return;
  tintV = q;
  tintEl.style.opacity = String(q);
}
/** the tint as shown (tests) */
export const tintNow = () => Math.max(0, tintV);
