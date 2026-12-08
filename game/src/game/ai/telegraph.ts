// Attack telegraphs (G1.5 council fix round, track C; reworked in the boss pass at the owner's direction: "for the
// attack areas we shouldn't use actual line indicators for the gorilla ground pounds, boar charges etc., it makes the
// game look kinda cheap"). Duckov draws no ground decals or aim lasers either (BOSS_FINDINGS 1.8): its telegraphs
// live in animation, sound and effects. So every tell is on the attacker, in the cartoon world:
//  - a small constant SYMBOL_PX symbol beside the health bar (sizeAttenuation off, over foliage and water): claw
//    slashes for a bite, a charge or a swing; a crosshair for a gun about to fire. Timed from the windup it belongs to
//  - the anticipation pose and its sound live with each animal (ai/fauna.ts, ai/enemies.ts, ai/bosstells.ts); the
//    shared effects are here: dust kicked up at the attacker's feet while it winds up, water ripples round a
//    surfacing croc, a glint (a white flash on the body and a star at eye level) the instant the attack locks, and
//    the impact dust ring, which only ever appears where a hit has already landed. Nothing is drawn on the floor ahead
import * as THREE from "three";
import { G, type Enemy } from "../core/state";
import { burst as puff } from "../../fx";
import { cosmeticRandom } from "../core/rngs";

/** the symbol's height on a 1080-line screen (the judges' 28-36 px) */
const SYMBOL_PX = 32;
const SPRITE_PX = SYMBOL_PX / 0.875; // the burst fills 0.875 of its canvas
/** where the symbol's centre sits from the health bar's anchor (head + 0.35 u), in px at 1080p: right of the bar's end
 *  (the bar spans -32..32 px with its brass caps) and up, so the two never share pixels */
const OFF_X = 54,
  OFF_Y = 18;

export const cueCanvas = (draw: (x: CanvasRenderingContext2D) => void) => {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const x = c.getContext("2d")!;
  x.lineJoin = "round";
  x.lineCap = "round";
  draw(x);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};
const burst = (x: CanvasRenderingContext2D) => {
  x.translate(64, 64);
  x.fillStyle = "#e8402e";
  x.strokeStyle = "#2a1a12";
  x.lineWidth = 9;
  x.beginPath();
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2 - Math.PI / 2,
      r = i % 2 ? 38 : 56;
    x.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  x.closePath();
  x.stroke();
  x.fill();
  x.strokeStyle = "#fff6e0";
  x.fillStyle = "#fff6e0";
  x.lineWidth = 9;
};
/** claw slashes on the red burst: a bite, a charge, a swing */
const clawTex = cueCanvas((x) => {
  burst(x);
  for (const o of [-17, 0, 17]) {
    x.beginPath();
    x.moveTo(o + 10, -22);
    x.quadraticCurveTo(o + 2, 0, o - 12, 22);
    x.stroke();
  }
});
/** a crosshair on the red burst: a gun about to fire */
const gunTex = cueCanvas((x) => {
  burst(x);
  x.lineWidth = 8;
  x.beginPath();
  x.arc(0, 0, 18, 0, Math.PI * 2);
  x.stroke();
  for (const [a, b] of [
    [0, -30],
    [0, 30],
    [-30, 0],
    [30, 0],
  ]) {
    x.beginPath();
    x.moveTo(a * 0.45, b * 0.45);
    x.lineTo(a, b);
    x.stroke();
  }
  x.beginPath();
  x.arc(0, 0, 4.5, 0, Math.PI * 2);
  x.fill();
});
const clawMat = new THREE.SpriteMaterial({
  map: clawTex,
  depthTest: false,
  depthWrite: false,
  sizeAttenuation: false,
  toneMapped: false,
});
const gunMat = new THREE.SpriteMaterial({
  map: gunTex,
  depthTest: false,
  depthWrite: false,
  sizeAttenuation: false,
  toneMapped: false,
});
// Distinct silhouettes make throws and charges readable without a ground overlay.
const throwTex = cueCanvas(x => {
  burst(x); x.beginPath(); x.moveTo(-30, 12); x.lineTo(-6, -20); x.quadraticCurveTo(0, -28, 6, -20);
  x.lineTo(30, 12); x.lineTo(7, -1); x.quadraticCurveTo(0, -5, -7, -1); x.closePath(); x.stroke();
});
const chargeTex = cueCanvas(x => {
  burst(x); for (const y of [-17, 12]) { x.beginPath(); x.moveTo(-21, y + 9); x.lineTo(0, y - 9); x.lineTo(21, y + 9); x.stroke(); }
});
const throwMat = new THREE.SpriteMaterial({ ...{ depthTest: false, depthWrite: false, sizeAttenuation: false, toneMapped: false }, map: throwTex });
const chargeMat = new THREE.SpriteMaterial({ ...{ depthTest: false, depthWrite: false, sizeAttenuation: false, toneMapped: false }, map: chargeTex });

const meterMat = new THREE.SpriteMaterial({ color: "#ffe7a0", depthTest: false, depthWrite: false, sizeAttenuation: false, toneMapped: false });
const meterBackMat = new THREE.SpriteMaterial({ color: "#251b16", depthTest: false, depthWrite: false, sizeAttenuation: false, toneMapped: false });
type Cue = { sprite: THREE.Sprite; meter: THREE.Sprite; meterBack: THREE.Sprite; state: string; total: number; locked: boolean; dustT: number };
const cues = new WeakMap<Enemy, Cue>();
const ws = new THREE.Vector3();

// ---------------------------------------------------------------- shared diegetic effects
const starTex = cueCanvas((x) => {
  x.translate(64, 64);
  x.fillStyle = "#fffbe6";
  x.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2,
      r = i % 2 ? 12 : 56;
    x.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  x.closePath();
  x.fill();
});
const starMat = new THREE.SpriteMaterial({
  map: starTex,
  depthTest: false,
  depthWrite: false,
  toneMapped: false,
  transparent: true,
});
// Every tell effect is pooled (PERF_PLAN follow-up 10: no material or geometry made per shot or per hit): a glint
// is a sprite with its own material, a ring a flat mesh with its own material, both made the first time the pool runs
// short and reused after. The shared star texture and ring geometry are made once.
type FxKind = "glint" | "ripple" | "impact";
type Fx = {
  kind: FxKind;
  obj: THREE.Sprite | THREE.Mesh;
  mat: THREE.SpriteMaterial | THREE.MeshBasicMaterial;
  t: number;
  life: number;
  size: number;
  alpha: number;
};
const live: Fx[] = [];
const spare: Record<"sprite" | "ring", Fx[]> = { sprite: [], ring: [] };
const ringGeo = new THREE.RingGeometry(0.82, 1, 40).rotateX(-Math.PI / 2);
/** how each effect plays: seconds, and the ring's starting opacity */
const FX = { glint: { life: 0.3 }, ripple: { life: 0.7, alpha: 0.6 }, impact: { life: 0.38, alpha: 0.75 } };

function takeSprite(): Fx {
  const f = spare.sprite.pop();
  if (f) return f;
  const mat = starMat.clone();
  const obj = new THREE.Sprite(mat);
  obj.renderOrder = 23;
  return { kind: "glint", obj, mat, t: 0, life: 0, size: 0, alpha: 1 };
}
function takeRing(color: string, alpha: number): Fx {
  const f = spare.ring.pop() ?? newRing();
  (f.mat as THREE.MeshBasicMaterial).color.set(color);
  f.mat.opacity = alpha;
  f.alpha = alpha;
  return f;
}
function newRing(): Fx {
  const mat = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, depthWrite: false });
  const obj = new THREE.Mesh(ringGeo, mat);
  obj.renderOrder = 2;
  return { kind: "ripple", obj, mat, t: 0, life: 0, size: 0, alpha: 1 };
}
function play(f: Fx, kind: FxKind, life: number, size: number) {
  f.kind = kind;
  f.t = 0;
  f.life = life;
  f.size = size;
  G.stage.scene.add(f.obj);
  live.push(f);
  tick(f, 0);
}
function tick(f: Fx, k: number) {
  if (f.kind === "glint") {
    const z = Math.sin((Math.min(1, k * 2.2) * Math.PI) / 2) * (1 - k * 0.4);
    f.obj.scale.setScalar(0.9 * z);
    f.mat.opacity = 1 - k * k;
    (f.mat as THREE.SpriteMaterial).rotation = k * 1.2;
  } else if (f.kind === "ripple") {
    f.obj.scale.setScalar(0.3 + f.size * k);
    f.mat.opacity = f.alpha * (1 - k);
  } else {
    f.obj.scale.setScalar(f.size * (0.25 + 0.75 * Math.sqrt(k)));
    f.mat.opacity = f.alpha * (1 - k);
  }
}
function retire(i: number) {
  const f = live[i];
  f.obj.removeFromParent();
  live.splice(i, 1);
  (f.kind === "glint" ? spare.sprite : spare.ring).push(f);
}

/** the attack has locked: a white flash on the body and a star that pops at eye level and fades (0.3 s) */
export function glint(e: Enemy, at?: THREE.Vector3) {
  e.flash = Math.max(e.flash, 0.14);
  const f = takeSprite();
  if (at) f.obj.position.copy(at);
  else {
    const eye = e.rig.bounds.height * 0.86;
    f.obj.position.set(e.p.x + Math.sin(e.face) * 0.35, e.p.y + eye, e.p.z + Math.cos(e.face) * 0.35);
  }
  play(f, "glint", FX.glint.life, 0);
}
/** dust kicked up at a point (a hoof scrape, knuckles digging in, feet planting): small and brown, at the attacker.
 *  `back` (a direction) throws it behind the point. fx burst is pooled and copies the point, so one scratch serves */
const dustAt = new THREE.Vector3();
export function dust(at: THREE.Vector3, n = 4, backX = 0, backZ = 0) {
  dustAt.set(at.x - backX * 0.5, at.y + 0.15, at.z - backZ * 0.5);
  puff(dustAt, n, "#b89a6a", 0.55, 1.2);
}
const tellAt = new THREE.Vector3();
/** a ring on the water round a surfacing croc (at the croc, never ahead of it) */
function ripple(at: THREE.Vector3, y: number, size = 1.2) {
  const f = takeRing("#e8fbff", FX.ripple.alpha);
  f.obj.position.set(at.x, y + 0.03, at.z);
  play(f, "ripple", FX.ripple.life, size);
}
/** the impact itself, after the hit has landed: a cartoon dust ring that bursts out from the point of impact */
export function impactRing(at: THREE.Vector3, radius: number, color = "#c9a46a") {
  const f = takeRing(color, FX.impact.alpha);
  f.obj.position.set(at.x, at.y + 0.08, at.z);
  play(f, "impact", FX.impact.life, radius);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    dustAt.set(at.x + Math.cos(a) * radius * 0.6, at.y + 0.2, at.z + Math.sin(a) * radius * 0.6);
    puff(dustAt, 2, color, 0.6, 1.4);
  }
}
/** once a frame (ai/enemies.ts updateEnemies) */
export function updateTells(dt: number) {
  for (let i = live.length - 1; i >= 0; i--) {
    const f = live[i];
    f.t += dt;
    const k = Math.min(1, f.t / f.life);
    tick(f, k);
    if (k >= 1) retire(i);
  }
}
/** a new raid: every effect back in its pool */
export const clearTells = () => {
  for (let i = live.length - 1; i >= 0; i--) retire(i);
};
/** stage.warm's stand-ins (render/stage.ts): one glint and one ring, so their programs compile behind the curtain */
export function tellWarmKit(): THREE.Object3D[] {
  const sprite = takeSprite();
  const ring = newRing();
  spare.sprite.push(sprite);
  spare.ring.push(ring);
  return [sprite.obj, ring.obj];
}

// Track B's notices (ui/hud.ts: the toast slot, which in a fight holds the compact completion notice, and the banner)
// sit at the top centre. A cue under one would be hidden by it, so while one is on screen a cue that would meet it
// drops below it, still right of the health bar's end. Read once a frame, and only when a cue is showing.
let noticeAt = -1;
const notices: DOMRect[] = [];
function noticeRects() {
  if (noticeAt === G.time) return notices;
  noticeAt = G.time;
  notices.length = 0;
  for (const q of document.querySelectorAll(".h3-toast.on, .h3-banner.on .bn")) {
    const r = q.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) notices.push(r);
  }
  return notices;
}
const ap = new THREE.Vector3();
/** the cue's vertical offset (px at 1080p, up from the bar's anchor) that keeps it clear of any notice on screen */
function clearOfNotices(e: Enemy, k: number) {
  const rs = noticeRects();
  if (!rs.length) return OFF_Y;
  ap.set(e.p.x, e.p.y + e.rig.bounds.height + 0.35, e.p.z).project(G.stage.camera);
  const ax = (ap.x * 0.5 + 0.5) * innerWidth,
    ay = (-ap.y * 0.5 + 0.5) * innerHeight,
    half = (SYMBOL_PX / 2) * k;
  let off = OFF_Y;
  for (const r of rs) {
    const cx = ax + OFF_X * k,
      cy = ay - off * k;
    if (cx + half < r.left - 6 || cx - half > r.right + 6 || cy + half < r.top - 6 || cy - half > r.bottom + 6)
      continue;
    off = Math.max(-70, Math.min(off, (ay - r.bottom - 8) / k - SYMBOL_PX / 2));
  }
  return off;
}
/** is e telegraphing an attack this frame, and which symbol: the windup states of every non-boss enemy */
function windupOf(e: Enemy, sleeperAim: number): "claw" | "gun" | "throw" | "charge" | null {
  if (e.down || !e.active) return null;
  if (e.state === "windup") return e.fauna === "boar" ? "charge" : e.kind === "wild" && !e.fauna ? "throw" : "claw";
  if (e.state === "gunwind") return "gun";
  if (e.state === "cutlass") return "claw";
  if (e.kind === "sleeper" && e.state === "aim") return "charge";
  return null;
}
/** run e's telegraph for this frame (ai/enemies.ts windCue, for everyone, the foreman included): the symbol, plus the
 *  shared world tells for the animals and the brute (the boar's hoof dust, the croc's ripples, the brute's foot dust,
 *  the glint when the attack locks: the last 0.22 s, or the Sleeper's locked half) */
export function threatCue(e: Enemy, sleeperAim: number) {
  const kind = windupOf(e, sleeperAim);
  let c = cues.get(e);
  if (!kind) {
    if (c) {
      c.sprite.visible = false;
      c.meter.visible = c.meterBack.visible = false;
      c.state = "";
      c.locked = false;
    }
    return;
  }
  if (!c) {
    const sprite = new THREE.Sprite(clawMat);
    sprite.renderOrder = 22;
    e.rig.root.add(sprite);
    const meter = new THREE.Sprite(meterMat), meterBack = new THREE.Sprite(meterBackMat);
    meter.name = "attack-readiness"; meterBack.renderOrder = 23; meter.renderOrder = 24;
    meter.center.set(0, .5); meterBack.center.set(0, .5);
    e.rig.root.add(meterBack, meter);
    c = { sprite, meter, meterBack, state: "", total: 1, locked: false, dustT: 0 };
    cues.set(e, c);
  }
  if (c.state !== e.state) {
    c.state = e.state;
    c.locked = false;
    c.dustT = 0;
    c.total = e.kind === "sleeper" && e.state === "aim" ? sleeperAim : Math.max(0.05, e.t);
  } // timed from this windup's own length
  if (e.alertMark) e.alertMark.visible = false;
  const k = Math.min(1, Math.max(0, 1 - e.t / c.total)),
    pop = Math.min(1, k / 0.12 + 0.35),
    q = pop - 1,
    over = 1 + 2.7 * q * q * q + 1.7 * q * q;
  // pixel size: with sizeAttenuation off a sprite's screen height is scale * P[1][1] * H / 2 (three's sprite shader)
  const cam = G.stage.camera,
    p11 = cam.projectionMatrix.elements[5],
    parent = e.rig.root.getWorldScale(ws).y || 1;
  const px = ((SPRITE_PX * innerHeight) / 1080) * Math.max(0.2, over * (0.92 + 0.14 * k) + Math.sin(k * k * 34) * 0.05);
  const sc = (px * 2) / (p11 * innerHeight) / parent;
  c.sprite.material = kind === "gun" ? gunMat : kind === "throw" ? throwMat : kind === "charge" ? chargeMat : clawMat;
  c.sprite.center.set(0.5 - OFF_X / SPRITE_PX, 0.5 - clearOfNotices(e, innerHeight / 1080) / SPRITE_PX);
  c.sprite.position.set(0, (e.rig.bounds.height + 0.35) / parent, 0);
  c.sprite.scale.set(sc, sc, 1);
  c.sprite.visible = true;
  // A filling strip at the attacker communicates timing even without animation or color cues.
  // Keep a readable minimum at small window sizes; never draw a ground attack area.
  const unit = 2 / (p11 * innerHeight) / parent, height = (e.rig.bounds.height + .35) / parent;
  const width = Math.max(24, 36 * innerHeight / 1080) * unit;
  for (const meter of [c.meterBack, c.meter]) {
    meter.visible = true;
    meter.position.set(28 * unit, height - 11 * unit, 0);
  }
  c.meterBack.scale.set(width, 5 * unit, 1);
  c.meter.scale.set(width * Math.max(.02, k), 3 * unit, 1);
  // guns have their muzzle glint (ai/gunners.ts); the foreman runs his own tells (ai/bosstells.ts)
  if (kind === "gun" || e.tag === "plantation-foreman") return;
  // world tells at the attacker
  const fx = Math.sin(e.face),
    fz = Math.cos(e.face),
    dt = 1 / 60;
  c.dustT -= dt;
  if (c.dustT <= 0) {
    if (e.fauna === "boar") {
      c.dustT = 0.13;
      dust(e.p, 3, fx, fz);
    } // hooves scraping, dirt thrown back
    else if (e.fauna === "croc") {
      c.dustT = 0.22;
      ripple(e.p, e.p.y, 1.1 + k * 0.6);
    } else if (e.kind === "brute" || e.kind === "sleeper") {
      c.dustT = 0.16;
      const jitter = () => (cosmeticRandom() - 0.5) * 1.4;
      dust(tellAt.set(e.p.x + jitter(), e.p.y, e.p.z + jitter()), 2);
    }
  }
  const lockAt = e.kind === "sleeper" ? 0.5 : Math.max(0, 1 - 0.22 / c.total);
  if (!c.locked && k >= lockAt) {
    c.locked = true;
    glint(e);
  }
}
