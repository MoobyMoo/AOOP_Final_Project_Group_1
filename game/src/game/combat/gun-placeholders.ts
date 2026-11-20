// The code-built placeholder guns: a class silhouette (pistol, SMG, rifle, shotgun, sniper, LMG) in each gun's own
// colours, used until (or if) its GLB loads. combat/gunmodels.ts builds the views.
import { type GunDef, GUNS } from "./guns";
import type { AttSlot } from "../contracts";
import * as THREE from "three";
import { tierColor } from "../loot/tiers";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { SOCKET_OF } from "./kingpin-asset";
import { gunMat } from "./kingpin-mat";
import {
  pistol,
  type Sock,
  type Style,
  C,
  Kit,
  smg,
  rifle,
  shotgun,
  sniper,
  lmg,
  BODY,
  MOVER,
  MAG,
} from "./gun-shapes";

// ================================================================================================ motion (both paths)
/** per-gun motion, from its class and fire mode. recoil: body kick-up (rad) at the shot; back/up: body shove (u);
 *  travel: how far the slide/bolt/pump runs back (u); slow: a bolt or pump throw instead of a blow-back;
 *  tiltX/tiltZ: the body's reload tilt (rad; the Kingpin's clip turns up and rolls left about this much); drop: how
 *  far the magazine falls (u) */
type Motion = {
  recoil: number;
  roll: number;
  back: number;
  up: number;
  travel: number;
  slow: boolean;
  tiltX: number;
  tiltZ: number;
  drop: number;
};
export function motionOf(d: GunDef): Motion {
  const k = Math.min(1.5, Math.max(0.5, d.kick)),
    slow = d.fire === "bolt";
  const travel =
    d.cls === "pistol" ? 0.13 : d.cls === "sniper" ? 0.18 : d.cls === "shotgun" ? (slow ? 0.16 : 0.1) : 0.1;
  const pistol = d.cls === "pistol";
  return {
    // the Kingpin's fire clip peaks at 0.08 rad up, 0.024 rad roll, 0.028 u back, 0.01 u up (kick 1)
    recoil: 0.08 * k,
    roll: 0.024 * k,
    back: 0.028 * Math.min(2, Math.max(0.6, d.kick)),
    up: 0.01 * k,
    travel,
    slow,
    tiltX: pistol ? -0.38 : -0.2,
    tiltZ: pistol ? -0.45 : -0.38,
    drop: pistol ? 0.34 : 0.42,
  };
}
type Placeholder = {
  geo: [THREE.BufferGeometry, THREE.BufferGeometry | null, THREE.BufferGeometry | null];
  mover: "slide" | "bolt";
  muzzle: THREE.Vector3;
  eject: THREE.Vector3;
  sockets: Sock[];
  /** the off hand (gun space, or the mover's on a pump) and the stock's reach behind the grip */ support: {
    pos: THREE.Vector3;
    onMover: boolean;
  } | null;
  stockReach: number;
};
/** per-gun looks of the kit guns (every id in combat/guns.ts KIT_GUN_IDS; tools/rulescheck.mjs checks): furniture,
 *  metal and magazine colours, size, on top of the class silhouette */
const KIT_LOOKS: Record<string, Partial<Style>> = {
  pocket_change: { metal: C.tin, frame: C.steel, furn: C.walnut, mag: C.dark, scale: 0.87 },
  golden_parachute: { metal: C.gold, furn: C.walnut, mag: C.gold, scale: 1.04 },
  peel_sprayer: { metal: C.tin, frame: C.steel, furn: C.poly, mag: C.steel },
  cash_flow: { furn: "#2d4a33", mag: C.dark },
  insider_trader: { metal: C.poly, frame: C.dark, mag: C.dark },
  bootleg_rifle: { metal: C.steel, furn: C.walnut, furn2: C.oak, mag: C.rust },
  contraband_carbine: { furn: C.olive, furn2: C.olive, mag: C.dark },
  board_meeting: { furn: C.poly, furn2: C.walnut, mag: C.dark },
  pipe_dream: { metal: C.pipe, frame: C.rust, furn: C.oak, furn2: C.oak },
  coconut_cracker: { furn: C.walnut, furn2: C.oak },
  the_audit: { metal: C.poly, furn: C.dark, furn2: C.poly, mag: C.dark },
  bean_counter: { furn: C.oak, furn2: C.oak, mag: C.dark },
  long_ledger: { furn: C.walnut, furn2: C.walnut, frame: C.brass, mag: C.dark },
  hostile_takeover: { furn: C.poly, mag: C.olive },
};
/** per-gun looks: furniture, metal and magazine colours, size (on top of the class silhouette) */
function styleOf(d: GunDef): Style {
  const accent = "#" + new THREE.Color(tierColor(d.tier)).multiplyScalar(0.62).getHexString();
  const s: Style = {
    metal: C.gunmetal,
    frame: C.graphite,
    furn: C.poly,
    furn2: C.poly,
    mag: C.steel,
    accent,
    scale: 1,
  };
  Object.assign(s, KIT_LOOKS[d.id]);
  return s;
}
/** the bottom of the gun under the bore at z (the hand's place under a handguard): the lowest vertex of `pos` (moved by
 *  m) within 0.06 u of z and within 0.4 u under the bore; just under the bore if nothing is there */
function underBore(
  pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  m: THREE.Matrix4 | null,
  z: number,
  boreY: number,
): number {
  const v = new THREE.Vector3();
  let best = Infinity;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    if (m) v.applyMatrix4(m);
    if (Math.abs(v.z - z) > 0.06 || Math.abs(v.x) > 0.12 || v.y > boreY || v.y < boreY - 0.4) continue;
    if (v.y < best) best = v.y;
  }
  return best === Infinity ? boreY - 0.12 : best;
}
/** where the off hand goes on a gun with no fore-grip socket and no pump: 60% of the way from the grip to the muzzle,
 *  but no further forward than 0.12 u behind the front of the handguard (the furthest point of `pos` hanging more
 *  than 0.07 u under the bore: not the bare barrel), at the bottom of the gun there */
export function handguardPoint(
  pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  m: THREE.Matrix4 | null,
  muzzle: THREE.Vector3,
): THREE.Vector3 {
  const v = new THREE.Vector3();
  let front = 0;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    if (m) v.applyMatrix4(m);
    if (v.y < muzzle.y - 0.07 && Math.abs(v.x) < 0.12 && v.z > front) front = v.z;
  }
  const z = Math.max(0.1, Math.min(muzzle.z * 0.6, front - 0.12));
  return new THREE.Vector3(0, underBore(pos, m, z, muzzle.y), z);
}
const PLACEHOLDERS = new Map<string, Placeholder>();
function placeholder(id: string): Placeholder {
  const hit = PLACEHOLDERS.get(id);
  if (hit) return hit;
  const d = GUNS[id],
    k = new Kit(d),
    st = styleOf(d);
  switch (d.cls) {
    case "pistol":
      pistol(k, st);
      break;
    case "smg":
      smg(k, st, !!d.suppressed);
      break;
    case "rifle":
      rifle(k, st);
      break;
    case "shotgun":
      shotgun(k, st, d.mag <= 1 ? "single" : d.fire === "bolt" ? "pump" : "box");
      break;
    case "sniper":
      sniper(k, st, d.id === "long_ledger");
      break;
    case "lmg":
      lmg(k, st);
      break;
  }
  const merge = (gs: THREE.BufferGeometry[]) => {
    if (!gs.length) return null;
    const g = mergeGeometries(gs, false)!;
    for (const p of gs) p.dispose();
    if (st.scale !== 1) g.scale(st.scale, st.scale, st.scale);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  };
  const s = st.scale,
    geo: Placeholder["geo"] = [merge(k.parts[BODY])!, merge(k.parts[MOVER]), merge(k.parts[MAG])];
  const pump = d.cls === "shotgun" && d.fire === "bolt",
    muzzle = k.muzzle.multiplyScalar(s),
    sockets = k.sockets.map((q) => ({ ...q, p: q.p.multiplyScalar(s) }));
  // the off hand: on the fore-grip socket, on the pump, or under the handguard 60% of the way to the muzzle
  const grip = sockets.find((q) => q.slot === "grip");
  const support: Placeholder["support"] =
    d.cls === "pistol"
      ? null
      : grip
        ? { pos: grip.p.clone(), onMover: false }
        : pump && geo[1]
          ? { pos: geo[1].boundingBox!.getCenter(new THREE.Vector3()), onMover: true }
          : { pos: handguardPoint(geo[0].attributes.position, null, muzzle), onMover: false };
  const p: Placeholder = {
    geo,
    mover: d.cls === "pistol" || pump ? "slide" : "bolt",
    muzzle,
    eject: k.eject.multiplyScalar(s),
    sockets,
    support,
    stockReach: d.cls === "pistol" ? 0 : Math.max(0, -geo[0].boundingBox!.min.z),
  };
  PLACEHOLDERS.set(id, p);
  return p;
}
let PH_MAT: THREE.Material | null = null;
const placeholderMat = () => (PH_MAT ??= gunMat(0.5, "none"));
// ================================================================================================ views
export const SLIDE = 0,
  SWING = 1,
  LIFT = 2;
export type Built = {
  root: THREE.Group;
  body: THREE.Group;
  muzzle: THREE.Object3D;
  eject: THREE.Object3D;
  mounts: Partial<Record<AttSlot, THREE.Object3D>>;
  /** the moving part and how it moves: SLIDE runs back `travel`; SWING turns `swing` rad about x; LIFT (a bolt
   *  handle) turns `lift` rad about z, runs back `travel`, then reverses */
  mover: THREE.Object3D | null;
  kind: number;
  travel: number;
  swing: number;
  lift: number;
  mag: THREE.Object3D | null;
  /** a loading point (cylinder, shells, tube): it bobs on reload, takes no mag attachment */ loadPoint: boolean;
  /** the magazine's fade uniforms (dither dissolve); none = it just hides */ fades: { value: number }[];
  /** hidden while a sight is fitted */ builtin: THREE.Object3D | null;
  support: THREE.Object3D | null;
  stockReach: number;
};
export function supportPoint(parent: THREE.Object3D, pos: THREE.Vector3) {
  const o = new THREE.Object3D();
  o.name = "support";
  o.position.copy(pos);
  parent.add(o);
  return o;
}
export function buildPlaceholder(id: string, mounts: boolean): Built {
  const P = placeholder(id),
    mat = placeholderMat();
  const root = new THREE.Group();
  root.name = id;
  const body = new THREE.Group();
  body.name = "body";
  root.add(body);
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, name: string) => {
    const o = new THREE.Mesh(g, m);
    o.name = name;
    o.castShadow = true;
    o.receiveShadow = true;
    body.add(o);
    return o;
  };
  mesh(P.geo[0], mat, `${id}_body`);
  const mover = P.geo[1] ? mesh(P.geo[1], mat, P.mover) : null;
  const fades: { value: number }[] = [];
  let magMat = mat;
  if (P.geo[2] && mounts) {
    magMat = gunMat(0.5, "uniform");
    fades.push(magMat.userData.uFade as { value: number });
  }
  const mag = P.geo[2] ? mesh(P.geo[2], magMat, "mag") : null;
  const muzzle = new THREE.Object3D();
  muzzle.name = "muzzle";
  muzzle.position.copy(P.muzzle);
  body.add(muzzle);
  const eject = new THREE.Object3D();
  eject.name = "eject";
  eject.position.copy(P.eject);
  body.add(eject);
  const m: Built["mounts"] = {};
  if (mounts)
    for (const s of P.sockets) {
      const g = new THREE.Group();
      g.name = SOCKET_OF[s.slot];
      g.position.copy(s.p);
      g.rotation.x = s.rx;
      (s.rides === MOVER && mover ? mover : s.rides === MAG && mag ? mag : body).add(g);
      m[s.slot] = g;
    }
  const support = P.support ? supportPoint(P.support.onMover && mover ? mover : body, P.support.pos) : null;
  return {
    root,
    body,
    mover,
    kind: SLIDE,
    travel: motionOf(GUNS[id]).travel,
    swing: 0,
    lift: 0,
    mag,
    loadPoint: false,
    muzzle,
    eject,
    mounts: m,
    fades,
    builtin: null,
    support,
    stockReach: P.stockReach,
  };
}
