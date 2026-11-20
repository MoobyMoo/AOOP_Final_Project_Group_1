// The hostile animals: the boar (crouches, charges, gores) and the croc (lurks in the water, snaps), their numbers
// (FAUNA) and their models. ai/fauna.ts spawns them and steps them. Split from ai/fauna.ts (code-health C).
import * as THREE from "three";
import { flat, type Enemy } from "../core/state";
import { walkable } from "../world/grid-core";
import { hurtPlayer } from "../actors/player-hit";
import { sfx } from "../core/audio";
import { burst } from "../../fx";
import type { Player } from "../core/state";
import { simRandom } from "../core/state";

/** the numbers (ours; tuned for a 2 u monkey walking 4.6 u/s) */
export const FAUNA = {
  crab: { scare: 4, hear: 12, speed: 4.2, burrow: [6, 10] as const },
  parrot: { scare: 7, hear: 18, fly: 9, noise: 13 },
  frog: { scare: 3, hear: 10, hop: 1.3 },
  // wind-ups are 0.9 s and 0.6 s since the ground lanes went (owner, BOSS_FINDINGS 1.8): the pose has to carry the tell
  boar: {
    hp: 110,
    notice: 5.5,
    noticeSprint: 7.5,
    noticeShot: 9,
    wind: 0.9,
    charge: 10,
    chargeLen: 12,
    hit: 18,
    recover: 1.6,
    calm: 6,
    radius: 0.55,
    height: 0.9,
    drops: ["meat", "meat", "hide"],
  },
  croc: {
    hp: 220,
    ambush: 3.6,
    wind: 0.6,
    bite: 25,
    reach: 1.9,
    sink: 2,
    cooldown: 8,
    radius: 1.0,
    height: 0.5,
    drops: ["hide", "hide"],
  },
} as const;
export type PlayOpts = { once?: boolean; speed?: number; reverse?: boolean; restart?: boolean; fade?: number };
export type Model = {
  root: THREE.Group;
  parts: Record<string, THREE.Object3D>;
  glb: boolean;
  mixer?: THREE.AnimationMixer;
  play?: (name: string, o?: PlayOpts) => void;
  phase?: () => number;
};
/** a hostile animal's Rig (contracts.ts): bounds, a head socket for headshots, and the knockout pose (the death clip,
 *  or the stand-in tipping over). Everything else is driven by fauna.ts per state */
export const models = new Map<Enemy, Model>();
// ---------------------------------------------------------------- per sim step
export const tmp = new THREE.Vector3();
// ---------------------------------------------------------------- the boar: neutral, then a telegraphed charge
/** Fable's boar strides (planted hooves): walk 0.7 m a 0.8 s loop, run 1.3 m a 0.4 s loop, charge 1.8 m a 0.333 s
 *  loop */
const BOAR_STRIDE = { walk: 0.7 / 0.8, run: 1.3 / 0.4, charge: 1.8 / 0.3333 };
const hitT = new WeakMap<Enemy, number>();
function boarClip(e: Enemy, dt: number, hurt: boolean) {
  const m = models.get(e);
  if (!m?.glb) return;
  let h = (hitT.get(e) ?? 0) - dt;
  if (hurt && e.state !== "charge") {
    h = 0.4;
    m.play!("hit", { once: true, restart: true, fade: 0.05 });
  }
  hitT.set(e, h);
  if (h > 0) return; // the flinch plays out, then it goes back to idle's first frame
  const sp = Math.hypot(e.vel.x, e.vel.z);
  if (e.state === "windup")
    m.play!("charge_windup"); // a loop: held for the whole telegraph
  else if (e.state === "charge") m.play!("charge", { speed: FAUNA.boar.charge / BOAR_STRIDE.charge });
  else if (sp > 2.5) m.play!("run", { speed: sp / BOAR_STRIDE.run });
  else if (sp > 0.15) m.play!("walk", { speed: sp / BOAR_STRIDE.walk });
  else m.play!("idle");
}
/** the boar's wind-up squash: k 0 (standing) .. 1 (fully crouched, about to charge) */
const CROUCH = { sx: 0.08, sy: -0.14, sz: 0.06, pitch: 0.16 };
function boarCrouch(body: THREE.Object3D, k: number) {
  const base = (body.userData.baseScale ??= body.scale.x);
  body.scale.set(base * (1 + CROUCH.sx * k), base * (1 + CROUCH.sy * k), base * (1 + CROUCH.sz * k));
  body.rotation.x = CROUCH.pitch * k;
}
export function boar(hero: Player, e: Enemy, dt: number, hurt: boolean) {
  const b = FAUNA.boar,
    d = flat(e.p, hero.pp);
  e.t -= dt;
  boarClip(e, dt, hurt);
  // the anticipation (no ground lane: the owner's call, BOSS_FINDINGS 1.8): head down, hindquarters up, squashed and
  // leaning into the charge while it paws; hoof dust and the lock glint are ai/telegraph.ts. Springs back on the charge
  const body = models.get(e)?.parts.body;
  if (body) boarCrouch(body, e.state === "windup" ? Math.min(1, 1 - e.t / b.wind) : 0);
  switch (e.state) {
    case "patrol": {
      if (hurt || d < (hero.sprinting ? b.noticeSprint : b.notice)) {
        e.state = "windup";
        e.t = b.wind;
        sfx("grunt");
        e.vel.set(0, 0, 0);
        break;
      }
      if (e.t <= 0) {
        e.t = 2 + simRandom() * 3;
        const a = simRandom() * 6.28,
          r = simRandom() * 4;
        tmp.set(e.home.x + Math.cos(a) * r - e.p.x, 0, e.home.z + Math.sin(a) * r - e.p.z);
        e.vel.copy(tmp.lengthSq() > 0.1 ? tmp.setLength(1.1) : tmp.set(0, 0, 0));
      }
      if (e.vel.lengthSq() > 0.01) e.face = Math.atan2(e.vel.x, e.vel.z);
      break;
    }
    case "windup": // the telegraph: it squares up and paws (ai/enemies.ts windCue shows the "!")
      e.face = Math.atan2(hero.pp.x - e.p.x, hero.pp.z - e.p.z);
      e.vel.set(0, 0, 0);
      if (e.t <= 0) {
        e.state = "charge";
        e.actionT = 0;
        e.home.set(e.p.x, 0, e.p.z);
        e.vel.set(Math.sin(e.face), 0, Math.cos(e.face)).multiplyScalar(b.charge);
        sfx("squeal");
      }
      break;
    case "charge": {
      e.actionT += b.charge * dt;
      e.vel.setLength(b.charge);
      if (d < b.radius + 0.75) {
        hurtPlayer(hero, e.p, "gore", b.hit);
        hero.vel.addScaledVector(tmp.set(Math.sin(e.face), 0, Math.cos(e.face)), 7);
        e.state = "recover";
        e.t = b.recover;
        e.vel.set(0, 0, 0);
        break;
      }
      if (e.actionT > b.chargeLen || !walkable(e.p.x + Math.sin(e.face) * 0.8, e.p.z + Math.cos(e.face) * 0.8)) {
        e.state = "recover";
        e.t = b.recover;
        e.vel.set(0, 0, 0);
        burst(e.p.clone().setY(0.3), 8, "#b89a6a", 0.6);
      }
      break;
    }
    case "recover":
      e.vel.multiplyScalar(0.8);
      if (e.t <= 0) {
        if (d < 14) {
          e.state = "windup";
          e.t = b.wind;
          sfx("grunt");
        } else {
          e.state = "patrol";
          e.t = b.calm;
        }
      }
      break;
    default:
      e.state = "patrol";
  }
}
// ------------------------------------------------------------ the croc: lurks, ambushes at the edge, bites once, sinks
/** Fable's croc: the origin is the water line (ai/enemies.ts keeps it there), the bind pose is surfaced; lurk sits 0.15
 *  m lower, surface rises, bite snaps shut 0.95 m ahead at 0.47 of its 0.6 s, retreat backs off 0.7 m and goes under */
export function croc(hero: Player, e: Enemy, dt: number, hurt: boolean) {
  const c = FAUNA.croc,
    d = flat(e.p, hero.pp),
    m = models.get(e)!,
    body = m.parts.body;
  const sink = (to: number, k: number) => {
    if (!m.glb) body.position.y += (to - body.position.y) * Math.min(1, dt * k);
  };
  e.t -= dt;
  switch (e.state) {
    case "patrol":
      sink(-0.32, 4);
      e.vel.set(0, 0, 0);
      m.play?.("lurk");
      if (e.t <= 0 && (d < c.ambush || (hurt && d < 12))) {
        e.state = "windup";
        e.t = c.wind;
        sfx("splash");
        burst(e.p.clone().setY(0.1), 14, "#bfe8e2", 0.8);
        e.face = Math.atan2(hero.pp.x - e.p.x, hero.pp.z - e.p.z);
        m.play?.("surface", { once: true, speed: 0.8 / c.wind }); // the 0.8 s surfacing squeezed into the telegraph
      }
      break;
    case "windup":
      sink(0, 10);
      if (e.t <= 0) {
        e.state = "bite";
        e.t = 0.6;
        e.actionT = 0;
        e.vel.set(Math.sin(e.face), 0, Math.cos(e.face)).multiplyScalar(m.glb ? 1.2 : 6);
        m.play?.("bite", { once: true, fade: 0.05 });
      }
      break;
    case "bite": {
      // the jaws close 0.95 m ahead of the origin at 0.47 of the clip (0.28 s in); the stand-in bites on contact
      const snap = m.glb ? 0.6 - e.t >= 0.28 : true,
        jaw = tmp.set(e.p.x + Math.sin(e.face) * 0.95, 0, e.p.z + Math.cos(e.face) * 0.95);
      if (snap && e.actionT !== 1 && (m.glb ? flat(jaw, hero.pp) < 0.95 : d < c.reach)) {
        hurtPlayer(hero, e.p, "bite", c.bite);
        e.actionT = 1;
      }
      if (m.glb && 0.6 - e.t > 0.3) e.vel.multiplyScalar(0.6);
      if (e.t <= (m.glb ? 0 : 0.35)) {
        e.state = "return";
        e.t = c.sink;
        e.actionT = 0;
        e.vel.set(0, 0, 0);
        m.play?.("retreat", { once: true, fade: 0.05 });
      }
      break;
    }
    case "return": // backs off and sinks (retreat ends under the water line), then glides home under it
      tmp.set(e.home.x - e.p.x, 0, e.home.z - e.p.z);
      if (!m.glb || c.sink - e.t > 1) {
        e.vel.copy(tmp.lengthSq() > 0.04 ? tmp.setLength(2.5) : tmp.set(0, 0, 0));
        if (!m.glb) e.face = Math.atan2(-tmp.x, -tmp.z);
      }
      sink(-0.32, 2);
      if (e.t <= 0) {
        e.state = "patrol";
        e.t = c.cooldown;
      }
      break;
    default:
      e.state = "patrol";
  }
}
