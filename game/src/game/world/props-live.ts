// The raid's props as they change (code-health D, split from world/props.ts): the vine door and the cracked wall
// breaking, the lever and the well, the zipline, flames and flags, the crates' contact shadows, and putting it all back
// for the next raid.
import * as THREE from "three";
import { G } from "../core/state";
import { POI, DEMO } from "./map/grove";
import { groundHeight } from "./terrain-height";
import { setGate, gate } from "./grid";
import { contactShade } from "./dress";
import { dynamicDecals } from "./decals";
import { breakDoorVisual } from "./buildings-live";
import * as K from "./kit_build";
import { burst } from "../../fx";
import { type ExitDef, type ExitKind } from "./extraction";
import { stepTube, type Tube } from "./exit-tubes";
import { localPlayer } from "../core/players";
import { cosmeticRandom } from "../core/rngs";

export type Chunk = {
  o: THREE.Object3D;
  p0: THREE.Vector3;
  q0: THREE.Quaternion;
  v: THREE.Vector3;
  w: THREE.Vector3;
  rest: boolean;
};
type BreakWall = { id: string; parts: Record<string, THREE.Object3D>; chunks: Chunk[]; t: number; mid: THREE.Vector3 };
export const walls = new Map<string, BreakWall>();
export type Exit = {
  /** the site: unique on the map (the hatch, "tube-gull", the boat...) */
  id: string;
  kind: ExitKind;
  x: number;
  z: number;
  ring: THREE.Mesh;
  fill: THREE.Mesh;
  bonus: number;
  open: boolean;
  armed?: boolean;
    activated?: boolean;
  definition?: ExitDef;
  /** a return tube's mouth and smoke (world/exit-tubes.ts), shown while it is open */
  tube?: Tube;
  /** a drawn site's light column (world/exit-tubes.ts buildBeacon), shown while it is open */
  beacon?: THREE.Mesh;
  condition?: { open: boolean; reason: string };
};
export const exits: Exit[] = [];
/** The raid props that move, found when the props are built: the vine door's leaf, the zipline's handle and ends,
the scope glint, the hatch lid, the lever and the well bucket, the lever's timer, and the crates' shadow decal. */
export const live = {
  vineLeaf: null as THREE.Object3D | null,
  vineK: 0,
  zipHandle: null as THREE.Object3D | null,
  zipA: new THREE.Vector3(),
  zipB: new THREE.Vector3(),
  scope: null as THREE.Object3D | null,
  hatchLid: null as THREE.Object3D | null,
  lever: null as THREE.Object3D | null,
  bucket: null as THREE.Object3D | null,
  leverT: -1,
  // contact shades under the loot crates: they spawn per raid, so they get one small decal mesh of their own, rebuilt
  // when the crate list changes (one draw call for all of them)
  crateShade: null as THREE.Mesh | null,
  crateKey: "",
};
export const flames: THREE.Object3D[] = [],
  flags: THREE.Object3D[] = [];
export function pullLever() {
  live.leverT = 0;
  if (!G.save.keys.includes("vine_key")) return "PULL TO OPEN. Something clunks behind the wall. Nothing opens.";
  const open = !gate("vine")?.open;
  setGate("vine", open);
  return open
    ? "Wired backwards: you pushed it back, and the vine door opens."
    : "PULL TO OPEN. The vine door slams shut. Someone wired this backwards.";
}
/** start of a raid: walls back up (unless the save keeps them open), doors per the keyring, exits disarmed */
export function resetProps() {
  for (const w of walls.values()) {
    const open = !!gate(w.id)?.persist && G.save.fixtures.includes("open:" + w.id);
    w.t = -1;
    w.parts.intact.visible = !open;
    w.parts.debris.visible = false;
    w.parts.remains.visible = open;
    for (const c of w.chunks) {
      c.o.position.copy(c.p0);
      c.o.quaternion.copy(c.q0);
      c.o.visible = true;
      c.rest = true;
    }
    setGate(w.id, open);
  }
  const vine = G.save.keys.includes("vine_key");
  setGate("vine", vine);
  live.vineK = vine ? 1 : 0;
  if (live.vineLeaf) live.vineLeaf.rotation.y = vine ? K.DOOR_OPEN : 0;
  // the demo's tunnel is caved in whatever the save says
  const tunnel = !DEMO && G.save.fixtures.includes("open:grotto-rubble");
  for (const e of exits) {
    e.armed = false;
    e.fill.scale.setScalar(0.01);
    if (e.id === "tunnel") {
      e.open = tunnel;
      e.ring.visible = e.fill.visible = tunnel;
    }
  }
  if (live.hatchLid) live.hatchLid.rotation.x = 0;
  live.leverT = -1;
  if (live.lever) live.lever.rotation.x = 0;
}
/** this raid's ways out (world/exit-pick.ts chooseRaidExits, core/raid.ts): the drawn sites open and show, every other
 *  site is shut and hidden, as if it were not there. The boat, the raft and the tunnel keep their own rules */
export function openExits(ids: readonly string[]) {
  for (const e of exits) {
    if (e.kind !== "hatch" && e.kind !== "tube") continue;
    e.open = ids.includes(e.id);
    e.ring.visible = e.fill.visible = e.open;
    if (e.tube) e.tube.marker.visible = e.tube.smoke.visible = e.open;
    if (e.beacon) e.beacon.visible = e.open;
  }
}
/** the sites open this raid (the co-op host sends them to its guest, net/host.ts) */
export const openExitIds = () =>
  exits.filter((e) => (e.kind === "hatch" || e.kind === "tube") && e.open).map((e) => e.id);
/** a breakable wall (or a boarded door) just gave way */
export function breakWallVisual(id: string) {
  const me = localPlayer();
  const w = walls.get(id);
  if (!w) {
    breakDoorVisual(id);
    return;
  }
  burst(w.mid, 26, "#b08a5a", 1.4);
  burst(w.mid, 10, "#e8dcc0", 1.0);
  w.parts.intact.visible = false;
  w.parts.debris.visible = true;
  w.parts.remains.visible = true;
  w.t = 0;
  const hit = w.parts.root.worldToLocal(me.pp.clone().setY(w.mid.y));
  for (const c of w.chunks) {
    const dir = c.p0.clone().sub(hit);
    dir.y = 0;
    const l = dir.length() || 1;
    dir.multiplyScalar(1 / l);
    c.v
      .copy(dir)
      .multiplyScalar(2.2 + cosmeticRandom() * 3.2)
      .setY(2.5 + cosmeticRandom() * 3.5);
    c.w.set((cosmeticRandom() - 0.5) * 9, (cosmeticRandom() - 0.5) * 9, (cosmeticRandom() - 0.5) * 9);
    c.rest = false;
  }
  if (id === "grotto-rubble") {
    const e = exits.find((q) => q.id === "tunnel");
    if (e) {
      e.open = true;
      e.ring.visible = e.fill.visible = true;
    }
  }
}
const dq = new THREE.Quaternion(),
  ev = new THREE.Euler();
function shadeCrates() {
  const list = G.crates.filter((c) => c.kind !== "body"),
    key = list.length ? `${list.length}:${list[0].id}:${list[list.length - 1].id}` : "";
  if (key === live.crateKey) return;
  live.crateKey = key;
  if (live.crateShade) {
    live.crateShade.removeFromParent();
    live.crateShade.geometry.dispose();
    live.crateShade = null;
  }
  live.crateShade = dynamicDecals(() => {
    for (const c of list) {
      if (c.fixed === "satchel" || c.obj.position.y > groundHeight(c.x, c.z) + 0.2) continue;
      contactShade(
        c.x,
        c.z,
        c.kind === "container" ? (c.r ?? 0.6) * 1.3 : c.tier === "green" ? 0.85 : 0.68,
        c.kind === "container" ? (c.r ?? 0.6) * 0.95 : 0.5,
        c.obj.rotation.y,
        4,
        0.82,
      );
    }
  });
  if (live.crateShade) G.stage.scene.add(live.crateShade);
}
/** per render frame */
export function updateProps(dt: number) {
  const me = localPlayer();
  const t = G.time;
  shadeCrates();
  for (const w of walls.values()) {
    if (w.t < 0) continue;
    w.t += dt;
    for (const c of w.chunks) {
      if (c.rest) continue;
      c.v.y -= 16 * dt;
      c.o.position.addScaledVector(c.v, dt);
      c.o.quaternion.multiply(dq.setFromEuler(ev.set(c.w.x * dt, c.w.y * dt, c.w.z * dt)));
      if (c.o.position.y < 0.12) {
        c.o.position.y = 0.12;
        if (Math.abs(c.v.y) < 1.4) c.rest = true;
        c.v.y *= -0.3;
        c.v.x *= 0.5;
        c.v.z *= 0.5;
        c.w.multiplyScalar(0.4);
      }
    }
    if (w.t > 9) {
      w.parts.debris.visible = false;
      w.t = -1;
    } // the stumps stay; the loose chunks are cleared away
  }
  const open = gate("vine")?.open ? 1 : 0;
  if (live.vineLeaf && live.vineK !== open) {
    live.vineK += Math.sign(open - live.vineK) * Math.min(Math.abs(open - live.vineK), dt * 1.8);
    live.vineLeaf.rotation.y = K.DOOR_OPEN * live.vineK * live.vineK * (3 - 2 * live.vineK);
  }
  for (let i = 0; i < flames.length; i++) {
    const f = flames[i],
      k = 1 + Math.sin(t * 11 + i * 2.1) * 0.08 + Math.sin(t * 23 + i) * 0.05;
    f.scale.set(1 + (k - 1) * 0.5, k, 1 + (k - 1) * 0.5);
  }
  for (let i = 0; i < flags.length; i++) flags[i].rotation.y = Math.sin(t * 1.7 + i * 1.3) * 0.25;
  for (const e of exits) if (e.tube && e.open) stepTube(e.tube, t);
  if (live.scope) live.scope.rotation.y = Math.atan2(me.pp.x - POI.hatch.x, me.pp.z - POI.hatch.z);
  if (live.hatchLid) {
    const want = me.extract.id === "hatch" && me.extract.t > 0.1 ? -1.9 : 0;
    live.hatchLid.rotation.x += (want - live.hatchLid.rotation.x) * Math.min(1, dt * 5);
  }
  if (live.bucket) live.bucket.position.y += Math.sin(t * 1.3) * 0.0006;
  if (live.lever && live.leverT >= 0) {
    live.leverT += dt;
    live.lever.rotation.x =
      1.1 * Math.min(1, live.leverT * 6) * (live.leverT > 1.2 ? Math.max(0, 1 - (live.leverT - 1.2) * 3) : 1);
    if (live.leverT > 1.6) live.leverT = -1;
  }
}
