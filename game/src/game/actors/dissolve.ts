// The matter transmitter (Moo, 2026-11-28: "for the teleporter the animation doesnt make sense he should be
// disintegrated like the new tech... not just phase thru the pipes like its nothing"). Two pieces the Banana Express
// (home/vault-launch.ts) and the raid's arrival (core/arrival.ts) share:
//   dissolver(root)  a rig's dissolve: actors/charmat.ts eats the body from the head down in small cubes with a hot
//                    edge as k goes 0..1. Anything not drawn with the character material (a held gun) blinks out at
//                    HIDE_AT, the shadow goes with the first bite, and at 1 the rig is hidden.
//   Motes            banana-yellow motes, one Points draw: shed at the dissolve's front and drawn up a tube, or
//                    rained down a column onto the front as a body builds. Allocation-free per frame.
// Everything here is the look only: cosmeticRandom, no game state.
import * as THREE from "three";
import { cosmeticRandom } from "../core/rngs";
import { tween, easeInOut } from "../../fx";

/** how tall a dissolve runs, feet to the top of a hat */
export const DIS_H = 2.1;
/** past this much of the dissolve, parts not drawn in the character material (the held gun) are gone */
const HIDE_AT = 0.35;
type DisUniforms = { uDis: { value: number }; uDisY: { value: number }; uDisH: { value: number } };
export type Dissolver = { set(k: number, feetY: number): void; end(): void };

/** a rig's dissolve handle: set(k) every frame of the effect (0 = whole, 1 = gone), end() puts everything back */
export function dissolver(root: THREE.Object3D): Dissolver {
  const sets: DisUniforms[] = [],
    shadows: THREE.Mesh[] = [],
    others: THREE.Object3D[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material],
      own = mats.map((q) => q.userData.dissolve as DisUniforms | undefined).filter((q): q is DisUniforms => !!q);
    if (own.length) sets.push(...own);
    else if (m.visible) others.push(m);
    if (m.castShadow) shadows.push(m);
  });
  const visible = root.visible;
  return {
    set(k, feetY) {
      for (const u of sets) {
        u.uDis.value = k;
        u.uDisY.value = feetY;
        u.uDisH.value = DIS_H;
      }
      for (const m of shadows) m.castShadow = k <= 0;
      for (const o of others) o.visible = k < HIDE_AT;
      root.visible = k < 1;
    },
    end() {
      for (const u of sets) u.uDis.value = 0;
      for (const m of shadows) m.castShadow = true;
      for (const o of others) o.visible = true;
      root.visible = visible;
    },
  };
}

// ---------------------------------------------------------------- motes
const N = 320;
const MOTE = "#ffd84a";
/** the motes' column: drawn up into a tube (the pod's cap at `top`) or rained down onto a body */
export type MoteMode = "up" | "down";
export class Motes {
  readonly points: THREE.Points;
  private pos = new Float32Array(N * 3);
  private vel = new Float32Array(N * 3);
  private life = new Float32Array(N);
  private next = 0;
  private x = 0;
  private z = 0;
  private top = 0;
  private maxR = 1;
  private mode: MoteMode = "up";
  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.PointsMaterial({
      color: new THREE.Color(MOTE).multiplyScalar(2.2),
      size: 0.15,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this.points = new THREE.Points(g, m);
    this.points.name = "dissolve_motes";
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.life.fill(0);
  }
  /** move the column (a body that walks off while it builds) */
  follow(x: number, z: number) {
    this.x = x;
    this.z = z;
  }
  /** a column at (x, z): `top` is where "up" motes vanish (the tube's mouth) and "down" motes start; maxR keeps them
   *  inside a glass of that radius */
  start(mode: MoteMode, x: number, z: number, top: number, maxR: number) {
    this.mode = mode;
    this.x = x;
    this.z = z;
    this.top = top;
    this.maxR = maxR;
    this.life.fill(0);
    this.pos.fill(0);
    this.points.visible = true;
  }
  /** shed n motes on the ring round a body at height y (the dissolve's front) */
  shed(n: number, y: number) {
    for (let i = 0; i < n; i++) {
      const k = this.next++ % N,
        a = cosmeticRandom() * Math.PI * 2,
        r = 0.12 + cosmeticRandom() * 0.26,
        j = k * 3;
      const startY = this.mode === "up" ? y : this.top + cosmeticRandom() * 0.8;
      this.pos[j] = this.x + Math.cos(a) * (this.mode === "up" ? r : r * 2.2);
      this.pos[j + 1] = startY;
      this.pos[j + 2] = this.z + Math.sin(a) * (this.mode === "up" ? r : r * 2.2);
      // a small sideways spin and a start up (or down)
      this.vel[j] = -Math.sin(a) * 0.9;
      this.vel[j + 1] = this.mode === "up" ? 1.2 + cosmeticRandom() * 0.8 : -(1.5 + cosmeticRandom());
      this.vel[j + 2] = Math.cos(a) * 0.9;
      this.life[k] = this.mode === "up" ? 1.4 : (startY - y) / 3 + 0.25;
    }
  }
  /** step every live mote: "up" swirls in to the axis and accelerates to the tube's mouth, "down" falls and gathers */
  update(dt: number) {
    if (!this.points.visible) return;
    let live = 0;
    for (let k = 0; k < N; k++) {
      if (this.life[k] <= 0) continue;
      const j = k * 3;
      this.life[k] -= dt;
      const dx = this.pos[j] - this.x,
        dz = this.pos[j + 2] - this.z,
        pull = this.mode === "up" ? 5 : 3.2;
      this.vel[j] -= dx * pull * dt;
      this.vel[j + 2] -= dz * pull * dt;
      this.vel[j + 1] += (this.mode === "up" ? 16 : -2) * dt;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
      // inside the glass, and gone at the tube's mouth
      const r = Math.hypot(this.pos[j] - this.x, this.pos[j + 2] - this.z);
      if (r > this.maxR) {
        this.pos[j] = this.x + ((this.pos[j] - this.x) / r) * this.maxR;
        this.pos[j + 2] = this.z + ((this.pos[j + 2] - this.z) / r) * this.maxR;
      }
      if (this.mode === "up" && this.pos[j + 1] >= this.top) this.life[k] = 0;
      if (this.life[k] <= 0)
        this.pos[j + 1] = -50; // parked under the floor
      else live++;
    }
    (this.points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    if (!live) this.points.visible = false;
  }
  /** every live mote's distance from the axis and height (the pipe check in tools/launchcheck.mjs) */
  extent() {
    let r = 0,
      y = -Infinity;
    for (let k = 0; k < N; k++) {
      if (this.life[k] <= 0) continue;
      const j = k * 3;
      r = Math.max(r, Math.hypot(this.pos[j] - this.x, this.pos[j + 2] - this.z));
      y = Math.max(y, this.pos[j + 1]);
    }
    return { r, y };
  }
  stop() {
    this.life.fill(0);
    this.points.visible = false;
  }
}

// ---------------------------------------------------------------- arriving
/** the raid's arrival: the curtain fades over this long first (home/dispatch.ts hideCurtain), then motes rain down and
 *  the body builds from the feet up over ARRIVE_S */
const ARRIVE_DELAY = 0.45,
  ARRIVE_S = 0.85;
/** rebuild a body where it stands: the reverse of the Banana Express's send (home/pod-send.ts). Cosmetic only: the
 *  body can move and be hit while it builds, nothing waits for it (CODE_STANDARDS 6). A co-op partner's avatar plays
 *  it too (net/avatar.ts), so each player sees the other arrive. Returns a stop that snaps it whole */
export function materialize(root: THREE.Object3D, scene: THREE.Scene, onStart?: () => void) {
  const d = dissolver(root),
    motes = new Motes();
  scene.add(motes.points);
  let done = false,
    lastK = 0;
  d.set(1, root.position.y);
  const finish = () => {
    if (done) return;
    done = true;
    d.end();
    motes.stop();
    motes.points.removeFromParent();
    motes.points.geometry.dispose();
    (motes.points.material as THREE.Material).dispose();
  };
  // the motes fall a beat ahead of the body, then shed onto its front as it builds
  tween(
    ARRIVE_S + 0.35,
    (k) => {
      if (done) return;
      const dt = Math.max(0, (k - lastK) * (ARRIVE_S + 0.35)),
        kb = Math.max(0, (k * (ARRIVE_S + 0.35) - 0.25) / ARRIVE_S),
        dis = 1 - easeInOut(Math.min(1, kb));
      motes.follow(root.position.x, root.position.z);
      d.set(dis, root.position.y);
      lastK = k;
      if (k < 0.85) motes.shed(3, root.position.y + DIS_H * (1 - dis));
      motes.update(dt);
    },
    finish,
    ARRIVE_DELAY,
  );
  tween(
    0.01,
    () => {},
    () => {
      if (done) return;
      motes.start("down", root.position.x, root.position.z, root.position.y + 3.2, 1.2);
      onStart?.();
    },
    ARRIVE_DELAY,
  );
  return finish;
}
