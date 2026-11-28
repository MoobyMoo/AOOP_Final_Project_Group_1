// Walking about the vault (code-health D, split from home/bunker.ts): keeping the player out of occupied cells and
// inside the floor, each factory line's hum by distance, and the frame (the hero's pose, the close shot's camera).
import * as THREE from "three";
import { G, V } from "../core/state";
import { factoryHum } from "../core/audio";
import { type HumKind } from "../core/audio-mix";
import { updateFx } from "../../fx";
import { AREA, powered } from "./facilities";
import { defOf } from "./facilities-place";
import { buildOpen, placeBuildCamera } from "./basebuild";
import { animateFacilities } from "./vault-models";
import { poseNpcs, npcBlockers } from "../story/vault";
import { isLine, lineState } from "./factory";
import { localPlayer } from "../core/players";
import { objects, pp, room, vel, camShot } from "./bunker-state";

/** the hero's body in the vault: how close walking lets it come to a blocked cell, and the circle the placement check
 *  (dev/placement.ts) keeps every body in the vault clear by */
export const VAULT_BODY_R = 0.35;
/** talking to someone who stands free (Barney): centre to centre, the hero steps back to this when he is closer
 *  (Moo, 2026-11-28: the hero stood inside Barney through the dialogue) */
export const TALK_GAP = 1.0;
/** keep the player out of occupied cells and inside the vault floor */
export function collide() {
  const R = VAULT_BODY_R;
  for (const b of npcBlockers) {
    const dx = pp.x - b.x,
      dz = pp.z - b.z,
      d = Math.hypot(dx, dz),
      m = b.r + R;
    if (d < m && d > 1e-5) {
      pp.x = b.x + (dx / d) * m;
      pp.z = b.z + (dz / d) * m;
    }
  } // free-standing NPCs
  pp.x = THREE.MathUtils.clamp(pp.x, AREA.minX - 0.5 + R, AREA.maxX + 0.5 - R);
  pp.z = THREE.MathUtils.clamp(pp.z, AREA.minZ - 0.5 + R, AREA.maxZ + 0.5 - R);
  for (let pass = 0; pass < 2; pass++)
    for (let cx = Math.round(pp.x) - 1; cx <= Math.round(pp.x) + 1; cx++)
      for (let cz = Math.round(pp.z) - 1; cz <= Math.round(pp.z) + 1; cz++) {
        if (!room.blocked.has(`${cx},${cz}`)) continue;
        const qx = THREE.MathUtils.clamp(pp.x, cx - 0.5, cx + 0.5),
          qz = THREE.MathUtils.clamp(pp.z, cz - 0.5, cz + 0.5),
          dx = pp.x - qx,
          dz = pp.z - qz,
          d = Math.hypot(dx, dz);
        if (d >= R) continue;
        if (d > 1e-5) {
          pp.x = qx + (dx / d) * R;
          pp.z = qz + (dz / d) * R;
        } else {
          const ox = pp.x - cx,
            oz = pp.z - cz;
          if (Math.abs(ox) > Math.abs(oz)) pp.x = cx + Math.sign(ox || 1) * (0.5 + R);
          else pp.z = cz + Math.sign(oz || 1) * (0.5 + R);
        }
      }
}
/** each placed factory line hums while it runs (not paused, and powered when it needs the generator), loudest within
 *  1.5 u of it and silent past 7.5 u; the four loops are core/audio.ts factoryHum */
const HUM: Record<string, HumKind> = {
  ripen: "facRipen",
  bottler: "facBottler",
  scrappress: "facScrappress",
  coupon: "facCoupon",
};
function humFactories() {
  const s = G.save,
    level: Partial<Record<HumKind, number>> = {};
  for (const it of s.base.items) {
    const kind = HUM[it.def],
      o = objects.get(it.uid);
    if (!kind || !o || !isLine(it.def)) continue;
    const runs = !lineState(s, it.def).paused && (!defOf(it.def)?.requires.includes("generator") || powered(s));
    const d = Math.hypot(o.position.x - pp.x, o.position.z - pp.z);
    level[kind] = Math.max(level[kind] ?? 0, runs ? Math.min(1, Math.max(0, 1 - (d - 1.5) / 6)) : 0);
  }
  for (const kind of Object.values(HUM)) factoryHum(kind, level[kind] ?? 0);
}
export function renderBunker(dt: number) {
  const me = localPlayer();
  me.rig.root.position.copy(pp);
  me.rig.root.position.y += room.lift;
  me.rig.root.rotation.y = room.face;
  me.rig.root.scale.set(1 / Math.sqrt(room.squish), room.squish, 1 / Math.sqrt(room.squish));
  me.rig.pose({
    time: G.time,
    speed: room.launching ? 0 : vel.length(),
    moveYaw: room.face,
    faceYaw: room.face,
    action: !room.launching && vel.lengthSq() > 0.1 ? "run" : "idle",
    actionT: 0,
    armed: "none",
    flash: 0,
  });
  // the whole rig's world matrices, as the raid does each frame (core/raid-render.ts): without it the body kept the
  // matrices it had at the vault's spawn and stayed drawn by the pod while you walked (UI v6 phase 3's pad loop)
  me.rig.root.updateMatrixWorld(true);
  poseNpcs(G.time, pp);
  updateFx(dt);
  animateFacilities(objects.values(), dt, G.time, powered(G.save));
  humFactories();
  if (buildOpen()) {
    placeBuildCamera(dt);
    return;
  }
  const f = (room.launching ? new THREE.Vector3(0, 0, -9.5) : pp.clone()).setY(0.5).add(V(0, -1.2)),
    d = G.stage.cam.dist,
    pitch = G.stage.cam.pitch,
    yaw0 = G.stage.cam.yaw;
  G.stage.cam.dist = 32;
  // a close shot (home/econ-ui.ts: Double or Nothing at the Fence's counter), blended in by camShot.w
  if (camShot.w > 0) {
    const w = camShot.w;
    f.lerp(camShot.focus, w);
    G.stage.cam.dist = 32 + (camShot.dist - 32) * w;
    G.stage.cam.pitch = pitch + (THREE.MathUtils.degToRad(camShot.pitch) - pitch) * w;
    if (camShot.yaw !== null)
      G.stage.cam.yaw = yaw0 + Math.atan2(Math.sin(camShot.yaw - yaw0), Math.cos(camShot.yaw - yaw0)) * w;
  }
  G.stage.setFov();
  G.stage.place(f, dt, G.time);
  G.stage.cam.dist = d;
  G.stage.cam.pitch = pitch;
  G.stage.cam.yaw = yaw0;
}
