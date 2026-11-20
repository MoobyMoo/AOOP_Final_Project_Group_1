// The critters' behaviours (code-health D, split from ai/fauna.ts): the crab scuttles sideways and pinches, the frog
// hops off when you come close, the parrot squawks and gives you away.
import * as THREE from "three";
import { G, flat, simRandom } from "../core/state";
import { walkable } from "../world/grid-core";
import { groundHeight } from "../world/terrain-height";
import { sfx } from "../core/audio";
import { burst } from "../../fx";
import type { Player } from "../core/state";
import { FAUNA, Model, tmp } from "./fauna-hostile";

// ---------------------------------------------------------------- ambient animals
export type Ambient = {
  id: "crab" | "parrot" | "frog";
  m: Model;
  p: THREE.Vector3;
  home: THREE.Vector3;
  face: number;
  state: string;
  t: number;
  v: THREE.Vector3;
  perchY: number;
  seed: number;
};
/** The wildlife's shared state: the palms a parrot can sit in (refreshed per raid) and the noise hook a parrot's give-
 *  away reports to. */
export const faunaState = {
  palms: [] as { x: number; z: number; y: number }[],
  noiseHook: null as ((at: THREE.Vector3, r: number, kind: string) => void) | null,
};
export function nearestPalm(
  x: number,
  z: number,
  not?: { x: number; z: number },
  min = 0,
  max = 60,
  used?: Set<(typeof faunaState.palms)[number]>,
) {
  let best: (typeof faunaState.palms)[number] | null = null,
    bd = 1e9;
  for (const p of faunaState.palms) {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < min || d > max || (not && Math.hypot(p.x - not.x, p.z - not.z) < 2) || used?.has(p)) continue;
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}
export function scare(hero: Player, a: Ambient, from: { x: number; z: number }) {
  if (a.id === "parrot") {
    if (a.state === "perch") flush(hero, a);
    return;
  }
  if (a.state === "burrowed" || a.state === "flee" || a.state === "hop" || a.state === "emerge") return;
  const dx = a.p.x - from.x,
    dz = a.p.z - from.z,
    l = Math.hypot(dx, dz) || 1;
  a.face = Math.atan2(dx, dz);
  a.v.set(dx / l, 0, dz / l);
  if (a.id === "crab") {
    a.state = "flee";
    a.t = 1.2;
    sfx("scuttle", Math.max(0, 1 - Math.hypot(a.p.x - hero.pp.x, a.p.z - hero.pp.z) / 14));
  } else {
    a.state = "hop";
    a.t = 3;
  }
}
/** a parrot takes off: a squawk, and the noise of it is at your position (it gives you away) */
function flush(hero: Player, a: Ambient) {
  a.state = "fly";
  a.t = 0;
  sfx("squawk"); // "fly" starts with the takeoff on the perch
  const land = nearestPalm(a.p.x, a.p.z, a.home, 18, 45);
  a.home.set(
    land ? land.x + 0.3 : a.p.x + (a.p.x - hero.pp.x) * 4,
    land ? land.y : a.p.y + 14,
    land ? land.z : a.p.z + (a.p.z - hero.pp.z) * 4,
  );
  a.v.copy(a.p); // the take-off point
  faunaState.noiseHook?.(hero.pp.clone(), FAUNA.parrot.noise, "parrot");
}
export function crab(hero: Player, a: Ambient, d: number, dt: number, sprint: boolean) {
  const body = a.m.parts.body,
    m = a.m;
  if (a.state === "idle") {
    if (d < FAUNA.crab.scare * (sprint ? 1.5 : 1)) return scare(hero, a, hero.pp);
    // a sideways shuffle round home: along its own +x (its left), which is how Fable's scuttle reads
    if (a.t > 1.5) {
      a.t = 0;
      a.v
        .set(Math.cos(a.face), 0, -Math.sin(a.face))
        .multiplyScalar(simRandom() < 0.4 ? 0 : simRandom() < 0.5 ? 0.6 : -0.6);
      if (flat(a.p, a.home) > 2) {
        a.v.set(a.home.x - a.p.x, 0, a.home.z - a.p.z).setLength(0.6);
        a.face = Math.atan2(a.v.x, a.v.z) - Math.PI / 2;
      }
    }
    step(a, a.v, dt);
    if (m.glb) m.play!(a.v.lengthSq() > 0.01 ? "scuttle" : "idle", { speed: 0.6 + a.v.length() * 0.6 });
    else body.position.y = Math.abs(Math.sin(G.time * 18 + a.seed)) * 0.02 * a.v.length();
  } else if (a.state === "flee") {
    // sideways: its left (+x) along the run, so it faces a quarter turn off its heading
    const run = tmp.copy(a.v).multiplyScalar(FAUNA.crab.speed);
    step(a, run, dt);
    a.face = Math.atan2(a.v.x, a.v.z) - Math.PI / 2;
    if (m.glb) m.play!("flee");
    else body.position.y = Math.abs(Math.sin(G.time * 30 + a.seed)) * 0.04;
    if (a.t > 1.2) {
      a.state = "burrowed";
      a.t = 0;
      burst(a.p.clone().setY(a.p.y + 0.1), 6, "#e3cf9e", 0.5);
      if (m.glb) m.play!("burrow", { once: true });
    }
  } else if (a.state === "burrowed") {
    // Fable's burrow ends with nothing above the sand (the eyes show from 0.6 to 0.8): hide it once it is under
    if (m.glb) {
      if (a.t > 1.25) a.m.root.visible = false;
    } else body.position.y = Math.max(-0.35, body.position.y - dt * 1.4);
    if (a.t > FAUNA.crab.burrow[0] + (a.seed % 1) * (FAUNA.crab.burrow[1] - FAUNA.crab.burrow[0]) && d > 7) {
      a.state = "emerge";
      a.t = 0;
      if (m.glb) {
        a.m.root.visible = true;
        m.play!("burrow", { once: true, reverse: true });
      }
    }
  } else if (m.glb) {
    if (a.t > 1.2) {
      a.state = "idle";
      a.t = 0;
    }
  } else {
    body.position.y = Math.min(0, body.position.y + dt * 0.8);
    if (body.position.y >= 0) {
      a.state = "idle";
      a.t = 0;
    }
  }
}
export function frog(hero: Player, a: Ambient, d: number, dt: number) {
  const body = a.m.parts.body,
    m = a.m;
  if (a.state === "idle") {
    if (!m.glb) body.scale.y = 1 + Math.sin(G.time * 5 + a.seed) * 0.05;
    else m.play!("idle");
    if (d < FAUNA.frog.scare) scare(hero, a, hero.pp);
    return;
  }
  if (m.glb) {
    // three hops on Fable's clip (0.8 s, the arc baked in): slide the root only while airborne, 0.24-0.78 of it
    const hopT = 0.8,
      n = Math.floor(a.t / hopT),
      k = (a.t % hopT) / hopT;
    if (n !== Math.floor((a.t - dt) / hopT) || a.t <= dt) m.play!("hop", { once: true, restart: true, fade: 0.05 });
    if (k > 0.24 && k < 0.78) step(a, tmp.copy(a.v).multiplyScalar(FAUNA.frog.hop / ((0.78 - 0.24) * hopT)), dt);
    if (a.t > hopT * 3) {
      a.state = "idle";
      a.t = 0;
      a.home.copy(a.p);
      m.play!("idle");
    }
    return;
  }
  // the stand-in: three hops, an arc each 0.45 s
  const k = (a.t % 0.45) / 0.45;
  body.position.y = Math.sin(Math.min(1, k / 0.8) * Math.PI) * 0.35;
  if (k < 0.8) step(a, tmp.copy(a.v).multiplyScalar(FAUNA.frog.hop / 0.36), dt);
  if (a.t > 1.35) {
    a.state = "idle";
    a.t = 0;
    body.position.y = 0;
    a.home.copy(a.p);
  }
}
export function parrot(hero: Player, a: Ambient, d: number, dt: number, sprint: boolean) {
  const w = a.m.parts,
    m = a.m,
    flap = (amp: number, f: number) => {
      if (w.wingL) w.wingL.rotation.z = Math.sin(G.time * f + a.seed) * amp;
      if (w.wingR) w.wingR.rotation.z = -Math.sin(G.time * f + a.seed) * amp;
    };
  if (a.state === "perch") {
    if (m.glb) m.play!("perch_idle");
    else {
      flap(0.05, 3);
      w.body.rotation.y = Math.sin(G.time * 0.7 + a.seed) * 0.6;
    }
    if (d < FAUNA.parrot.scare * (sprint ? 1.4 : 1)) flush(hero, a);
    return;
  }
  // takeoff (0.6 s on the perch), the flight arc to the landing palm with the wings beating, the landing (0.67 s).
  // The origin is the perch point under its feet: the game moves the root, the clips chain takeoff > fly > land > perch
  const TO = 0.6,
    T = Math.max(1.6, flat(a.v, a.home) / FAUNA.parrot.fly),
    LAND = 0.67;
  if (a.state === "fly" && a.t < TO) {
    if (m.glb) m.play!("takeoff", { once: true });
    else flap(0.9, 26);
    return;
  }
  if (a.state === "fly") {
    if (m.glb) m.play!("fly", { fade: 0.05 });
    else flap(0.9, 26);
    const k = Math.min(1, (a.t - TO) / T);
    a.p.set(
      a.v.x + (a.home.x - a.v.x) * k,
      a.v.y + (a.home.y - a.v.y) * k + Math.sin(k * Math.PI) * 5,
      a.v.z + (a.home.z - a.v.z) * k,
    );
    a.face = Math.atan2(a.home.x - a.v.x, a.home.z - a.v.z);
    if (k >= 1) {
      a.state = "land";
      a.t = 0;
      a.perchY = a.home.y;
      if (m.glb) m.play!("land", { once: true, fade: 0.05 });
    }
    return;
  }
  if (a.state === "land") {
    if (!m.glb) flap(0.4, 14);
    if (a.t > LAND) {
      a.state = "perch";
      a.t = 0;
    }
  }
}
function step(a: Ambient, v: THREE.Vector3, dt: number) {
  const nx = a.p.x + v.x * dt,
    nz = a.p.z + v.z * dt;
  if (walkable(nx, nz)) {
    a.p.x = nx;
    a.p.z = nz;
  } else {
    v.multiplyScalar(-1);
    a.face += Math.PI;
  }
  a.p.y = groundHeight(a.p.x, a.p.z);
}
