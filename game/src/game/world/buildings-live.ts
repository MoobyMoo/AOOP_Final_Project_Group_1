// Buildings during a raid (code-health D, split from world/buildings.ts): roofs and walls fading when you're inside
// or behind them, the dark-room and underground light, doors opening, keys and broken doors, and the reset for the next
// raid.
import * as THREE from "three";
import { type HouseDef } from "./kit_house";
import type { Placed } from "../contracts";
import { G } from "../core/state";
import { groundHeight } from "./terrain-height";
import { stepFade } from "../render/fade";
import { gate, setGate } from "./grid";
import { itemDef } from "../loot/items";
import { sfx } from "../core/audio";
import { burst } from "../../fx";
import { localPlayer } from "../core/players";
import { cosmeticRandom } from "../core/rngs";

export type Door = {
  id: string;
  gateId: string;
  leaf: THREE.Object3D;
  closed: number;
  open: number;
  k: number;
  locked?: string;
  startOpen: boolean;
};
export type Chunk = {
  o: THREE.Object3D;
  p0: THREE.Vector3;
  q0: THREE.Quaternion;
  v: THREE.Vector3;
  w: THREE.Vector3;
  rest: boolean;
};
export type Crack = {
  gateId: string;
  intact: THREE.Object3D;
  debris: THREE.Object3D;
  remains: THREE.Object3D;
  chunks: Chunk[];
  t: number;
};
export type House = {
  id: string;
  kind: string;
  p: Placed;
  def: HouseDef;
  y: number;
  roof: { value: number };
  near: { value: number };
  want: number;
  inside: boolean;
  /** footprint centre and half extents in building space, wall height (occlusion test) */
  cx: number;
  cz: number;
  hx: number;
  hz: number;
  h: number;
  doors: Door[];
  cracks: Crack[];
  root: THREE.Object3D;
  roofParts: THREE.Object3D[];
  nearParts: THREE.Object3D[];
};
export const houses: House[] = [];
export const lp = new THREE.Vector3();
const lc = new THREE.Vector3();
export function toLocal(h: House, v: THREE.Vector3, out: THREE.Vector3) {
  const dx = v.x - h.p.x,
    dz = v.z - h.p.z,
    c = Math.cos(h.p.yaw ?? 0),
    s = Math.sin(h.p.yaw ?? 0);
  return out.set(dx * c - dz * s, v.y - h.y, dx * s + dz * c);
}
/** interior pad for roof/wall fade (generous, starts fading at the doorway) and acoustics (tighter, inside the room) */
const INDOOR_FADE_PAD = 0.2;
export const INDOOR_ACOUSTIC_PAD = 0.1;
/** is a world point inside one of a building's interior volumes */
function insideHouse(h: House, v: THREE.Vector3, pad = INDOOR_ACOUSTIC_PAD) {
  toLocal(h, v, lp);
  for (const i of h.def.interiors)
    if (Math.abs(lp.x - i.x) < i.w / 2 + pad && Math.abs(lp.z - i.z) < i.d / 2 + pad) return true;
  return false;
}
/** is a world point inside any placed building's interior volumes */
export function inAnyHouse(v: THREE.Vector3, pad = INDOOR_ACOUSTIC_PAD): boolean {
  for (const h of houses) if (insideHouse(h, v, pad)) return true;
  return false;
}
/** does the segment camera -> point pass through the building's box (slab test in its local space) */
function occludes(h: House, cam: THREE.Vector3, pt: THREE.Vector3) {
  toLocal(h, cam, lc);
  toLocal(h, pt, lp);
  const d = lp.clone().sub(lc),
    lo = [h.cx - h.hx - 0.3, 0, h.cz - h.hz - 0.3],
    hi = [h.cx + h.hx + 0.3, h.h + 1.8, h.cz + h.hz + 0.3],
    o = [lc.x, lc.y, lc.z],
    dir = [d.x, d.y, d.z];
  let t0 = 0,
    t1 = 0.97; // stop just short of the player: standing against the wall outside is not "behind"
  for (let a = 0; a < 3; a++) {
    if (Math.abs(dir[a]) < 1e-6) {
      if (o[a] < lo[a] || o[a] > hi[a]) return false;
      continue;
    }
    let ta = (lo[a] - o[a]) / dir[a],
      tb = (hi[a] - o[a]) / dir[a];
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return false;
  }
  return true;
}
/** Indoors and underground: how far the dark-room fade has gone, the light it started from, and the underground
 *  fade. */
const dark = {
  /** how dark the daylight is right now (0 = outside, 1 = deep inside a room) */
  darkK: 0,
  base: null as { sun: number; hemi: number; bounce: number; sky: THREE.Color; ground: THREE.Color } | null,
  /** 0 on the surface, 1 in the grotto (eased): the cave's own light blend (G1.5 council fix round, track C) */
  underK: 0,
};
// The grotto: the judges read it as dimmed daylight (one brown value, long shared shadows, g11-g13). Underground the
// directional light drops by UNDER_SUN on top of the dark-room cut, and a restrained cool fill (the hemisphere, tinted
// blue-grey) takes over the ambient, so the warm local pools (fire, lanterns) and the crystals' cool ones carry the
// shape. The judges' starting point was half; at half the cave floor went to 68-87% of the frame under luma 45 (master
// 35-52%) and the paths stopped reading, so the cut is 30% with the fill up 60%: medians 45-52, the pools distinct.
// ?usun= ?ufill= ?usky= tune it.
const UQ = new URLSearchParams(location.search);
// UNDER_SUN 0.3 -> 0.15 with the ground tune's sun 6.3 -> 5.2: the same absolute directional light in the grotto
const UNDER_SUN = Number(UQ.get("usun") ?? 0.15),
  UNDER_FILL = Number(UQ.get("ufill") ?? 0.6),
  UNDER_SKY = new THREE.Color("#" + (UQ.get("usky") ?? "9fb2dc")),
  UNDER_GROUND = new THREE.Color("#2e3440");
const chest = new THREE.Vector3(),
  aimAt = new THREE.Vector3();
/** start of a raid: doors as authored, cracked walls whole again unless the save keeps them open */
export function resetHouses() {
  for (const h of houses) {
    h.roof.value = h.near.value = 0;
    h.want = 0;
    h.inside = false;
    for (const d of h.doors) {
      d.k = d.startOpen ? 1 : 0;
      d.leaf.visible = true;
      d.leaf.rotation.y = d.startOpen ? d.open : d.closed;
      setGate(d.gateId, d.startOpen);
    }
    for (const c of h.cracks) {
      const open = G.save.fixtures.includes("open:" + c.gateId);
      c.t = -1;
      setGate(c.gateId, open);
      if (c.intact) c.intact.visible = !open;
      if (c.debris) c.debris.visible = false;
      if (c.remains) c.remains.visible = open;
      for (const k of c.chunks) {
        k.o.position.copy(k.p0);
        k.o.quaternion.copy(k.q0);
        k.rest = true;
      }
    }
  }
  dark.darkK = 0;
  restoreSky();
}
/** put the sky fill back to the surface colours (the vault and a new raid) */
export function restoreSky() {
  if (dark.base) {
    G.stage.hemi.color.copy(dark.base.sky);
    G.stage.hemi.groundColor.copy(dark.base.ground);
  }
  dark.underK = 0;
}
const dq = new THREE.Quaternion(),
  ev = new THREE.Euler();
/** per render frame: roof/wall fade, dark-room tint, door swing, flying debris */
export function updateHouses(dt: number, under = false) {
  const me = localPlayer();
  const st = G.stage;
  dark.base ??= {
    sun: st.sun.intensity,
    hemi: st.hemi.intensity,
    bounce: st.bounce.intensity,
    sky: st.hemi.color.clone(),
    ground: st.hemi.groundColor.clone(),
  };
  chest.copy(me.pp).setY(me.pp.y + 1.1);
  aimAt.copy(me.aimPoint).setY(me.aimPoint.y + 1.0);
  let inside = false;
  for (const h of houses) {
    const d = Math.hypot(me.pp.x - h.p.x, me.pp.z - h.p.z);
    let inn = false,
      occ = false;
    if (d < 44) {
      inn = insideHouse(h, me.pp, INDOOR_FADE_PAD);
      // the sight line to the hero or to the aim point crosses the building: its roof is in the way
      occ = !inn && (occludes(h, st.camera.position, chest) || occludes(h, st.camera.position, aimAt));
      inside ||= inn;
    }
    h.inside = inn;
    h.want = inn || occ ? 1 : 0;
    stepFade(h.roof, h.want, dt);
    stepFade(h.near, inn ? 1 : 0, dt);
    for (const o of h.roofParts) o.visible = h.roof.value < 1;
    for (const o of h.nearParts) o.visible = h.near.value < 1;
    for (const dr of h.doors) {
      const g = gate(dr.gateId),
        to = g?.open ? 1 : 0;
      if (dr.k !== to) {
        dr.k += Math.sign(to - dr.k) * Math.min(Math.abs(to - dr.k), dt * 4.5);
        dr.leaf.rotation.y = dr.closed + (dr.open - dr.closed) * (dr.k * dr.k * (3 - 2 * dr.k));
      }
    }
    for (const c of h.cracks) {
      if (c.t < 0) continue;
      c.t += dt;
      for (const k of c.chunks) {
        if (k.rest) continue;
        k.v.y -= 16 * dt;
        k.o.position.addScaledVector(k.v, dt);
        k.o.quaternion.multiply(dq.setFromEuler(ev.set(k.w.x * dt, k.w.y * dt, k.w.z * dt)));
        if (k.o.position.y < 0.14) {
          k.o.position.y = 0.14;
          if (Math.abs(k.v.y) < 1.4) k.rest = true;
          k.v.y *= -0.3;
          k.v.x *= 0.5;
          k.v.z *= 0.5;
          k.w.multiplyScalar(0.4);
        }
      }
      if (c.t > 9) {
        c.debris.visible = false;
        c.t = -1;
      }
    }
  }
  // the grotto is darker still: only its lamps and the cave mouth light it
  dark.darkK += ((under ? 1.45 : inside ? 1 : 0) - dark.darkK) * Math.min(1, dt * 4);
  dark.underK += ((under ? 1 : 0) - dark.underK) * Math.min(1, dt * 4);
  const dirK = 1 - UNDER_SUN * dark.underK;
  st.sun.intensity = dark.base.sun * (1 - 0.5 * dark.darkK) * dirK;
  st.hemi.intensity = dark.base.hemi * (1 - 0.3 * dark.darkK) * (1 + UNDER_FILL * dark.underK);
  st.bounce.intensity = dark.base.bounce * (1 - 0.5 * dark.darkK) * dirK;
  st.hemi.color.copy(dark.base.sky).lerp(UNDER_SKY, dark.underK);
  st.hemi.groundColor.copy(dark.base.ground).lerp(UNDER_GROUND, dark.underK);
}
export const doorOf = (gateId: string) => {
  for (const h of houses) for (const d of h.doors) if (d.gateId === gateId) return d;
  return null;
};
export const hasKey = (id: string) => {
  const me = localPlayer();
  return me.pack.some((inst) => inst.split(/[#@]/)[0] === id) || G.save.keys.includes(id);
};
/** E/F on a door: returns the toast text when it can't move, "" when it did */
export function useDoor(gateId: string): string {
  const me = localPlayer();
  const d = doorOf(gateId),
    g = gate(gateId);
  if (!d || !g) return "";
  if (!g.open && d.locked && !hasKey(d.locked)) {
    sfx("nope");
    return `Locked. It needs the ${itemDef(d.locked).name}`;
  }
  if (
    g.open &&
    (Math.hypot(me.pp.x - g.x, me.pp.z - g.z) < 0.95 ||
      G.enemies.some((e) => !e.down && Math.hypot(e.p.x - g.x, e.p.z - g.z) < 1.1))
  )
    return "Something is in the doorway"; // never shut a door on anyone
  setGate(gateId, !g.open);
  sfx("door");
  return "";
}
/** a door or a cracked wall of a building gave way (combat calls this through props.breakWallVisual) */
export function breakDoorVisual(gateId: string) {
  const me = localPlayer();
  const g = gate(gateId);
  if (!g) return;
  const at = new THREE.Vector3(g.x, groundHeight(g.x, g.z) + 1.1, g.z);
  const d = doorOf(gateId);
  if (d) {
    d.leaf.visible = false;
    burst(at, 22, "#b08a5a", 1.3);
    burst(at, 8, "#e8dcc0", 0.9);
    return;
  }
  for (const h of houses)
    for (const c of h.cracks) {
      if (c.gateId !== gateId) continue;
      burst(at, 26, "#b9ab94", 1.4);
      burst(at, 10, "#e8dcc0", 1.0);
      if (c.intact) c.intact.visible = false;
      if (c.remains) c.remains.visible = true;
      if (!c.debris) return;
      c.debris.visible = true;
      c.t = 0;
      const hit = c.debris.worldToLocal(me.pp.clone().setY(at.y));
      for (const k of c.chunks) {
        const dir = k.p0.clone().sub(hit);
        dir.y = 0;
        const l = dir.length() || 1;
        k.v
          .copy(dir.multiplyScalar(1 / l))
          .multiplyScalar(2.2 + cosmeticRandom() * 3.2)
          .setY(2.5 + cosmeticRandom() * 3.5);
        k.w.set((cosmeticRandom() - 0.5) * 9, (cosmeticRandom() - 0.5) * 9, (cosmeticRandom() - 0.5) * 9);
        k.rest = false;
      }
    }
}
