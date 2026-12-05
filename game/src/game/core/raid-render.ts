// Per-frame raid rendering, hero/gun pose, and camera follow (split from core/raid.ts, code-health D).
import { KICK_BY_CLASS } from "../actors/rig-tune";
import { drawing } from "../combat/arsenal";
import { selectedQuick } from "../ui/held-items";
import { renderHeldItem } from "../render/held-item";
import * as THREE from "three";
import type { SwimStroke } from "../contracts";
import { beatAim, beatAiming, beatFov } from "../render/camerabeat";
import { G } from "./state";
import { isUnder } from "../world/grid-path";
import { updateProps } from "../world/props-live";
import { updateHouses } from "../world/buildings-live";
import { updateLightPool } from "../world/lights";
import { updateLaser } from "../combat/laser";
import { tuneObject } from "./tune";
import { renderLoot } from "../loot/raidloot";
import { renderBullets } from "../combat/bullets";
import { updateFeedback } from "../combat/feedback";
import { updateRangFx } from "../combat/rangfx";
import { updateDashFx } from "../actors/dash";
import { hud } from "../ui/hud";
import { updateFx } from "../../fx";
import { GRASS_LOOK, U } from "../render/shading";
import { GRASS_FALLOFF_ON, grassFalloff } from "../render/gfxworld";
import { updateCutout, updateFoci } from "../render/cutout";
import { updateCapsules } from "../render/capsules";
import { GAME_CAMERA } from "../render/camera-data";
import { updateGhosts } from "../world/plant-ghosts";
import { seeThroughCapsules, seeThroughFoci, updateHeroSilhouette } from "./seethrough";
import { updateCampfires } from "../render/campfire";
import { updateMinimap } from "../ui/minimap";
import { localPlayer } from "./players";
import { raidHooks } from "./session";
import type { Player } from "./state";

const QS = new URLSearchParams(location.search);
/** the raid camera (?tune "camera"): angles in degrees, distance in u, FOV landscape / portrait. Follow: the focus
 *  eases toward hero + lead at `follow` /s (`followFiring` while the trigger was pulled in the last 0.2 s, Duckov's
 *  1.5-vs-12 slow-down when shooting), lead = `lead` x the hero-to-aim distance (capped at leadMax u) scaled by the
 *  gun's ADS lead factor (Duckov GameCamera: aimOffsetDistanceFactor and maxAimOffset both x ADSAimDistanceFactor). */
const CAMERA = tuneObject(
  "camera",
  {
    pitch: Number(QS.get("pitch") ?? GAME_CAMERA.pitch),
    yaw: Number(QS.get("yaw") ?? GAME_CAMERA.yaw),
    dist: Number(QS.get("dist") ?? GAME_CAMERA.dist),
    fov: GAME_CAMERA.fov as number,
    fovPortrait: GAME_CAMERA.fovPortrait as number,
    lead: 0.22,
    leadMax: 10,
    follow: 12,
    followFiring: 1.5,
    heightFollow: 2.2, // follow rates = Duckov (research/duckov-re/BALANCE_RANGES.md top 10)
  },
  {
    pitch: { min: 20, max: 89, step: 0.5, label: "pitch (deg)" },
    yaw: { min: -180, max: 180, step: 1, label: "yaw (deg)" },
    dist: { min: 10, max: 90, step: 0.5, label: "distance (height)" },
    fov: { min: 10, max: 60, step: 0.5, label: "FOV" },
    fovPortrait: { min: 10, max: 80, step: 0.5, label: "FOV portrait" },
    lead: { min: 0, max: 0.7, step: 0.01, label: "aim lead factor" },
    leadMax: { min: 0, max: 30, step: 0.5, label: "aim lead cap (u)" },
    follow: { min: 0.5, max: 30, step: 0.5, label: "follow /s" },
    followFiring: { min: 0.5, max: 30, step: 0.5, label: "follow while firing /s" },
    heightFollow: { min: 0.2, max: 20, step: 0.1, label: "ground height follow /s" },
  },
  { note: "raid camera (core/raid.ts)" },
);

/** last frame's camera lead and focus (capture tools measure the ADS push from these) */
const camLead = new THREE.Vector3(),
  camFocus = new THREE.Vector3();
/** Moo 2026-11-15: guns were way too big; Duckov-like proportions put a pistol at ~1/4 of the character's height */
const GUN_SCALE = 0.65;
/** the long-gun hold handed to the rig (actors/rig.ts LONG_HOLD), filled from the gun view each frame */
const HOLD = { support: new THREE.Vector3(), reach: 0, bore: 0.3, scale: GUN_SCALE };
const leadV = new THREE.Vector3(); // renderRaid scratch: no allocation per frame
const goalV = new THREE.Vector3();
const focus = new THREE.Vector3(),
  chest = new THREE.Vector3(),
  sockQ = new THREE.Quaternion(),
  yawQ = new THREE.Quaternion(),
  UPV = new THREE.Vector3(0, 1, 0);

export function resetRaidCamera(p: THREE.Vector3) {
  focus.copy(p);
}

/** the hero's swim loop: flailing once out of breath, else by pace (a paddle moves at 2.3 u/s, a sprint-paddle 3.6) */
const STROKE_MOVING = 0.6;
function strokeFor(me: Player, speed: number): SwimStroke {
  if (me.swim.drowning) return "drown";
  if (speed < STROKE_MOVING) return "idle";
  return me.sprinting ? "sprint" : "swim";
}

/** per render frame (not per sim step): pose, camera, FX */
export function renderRaid(dt: number) {
  const me = localPlayer();
  poseHero(me, dt);
  // a co-op partner's body (core/net): posed the same way from what the network says it is doing
  for (const p of G.players) if (!p.local && p.rig?.root.parent) poseHero(p, dt);
  renderBullets();
  updateRangFx(dt);
  updateFeedback(dt);
  updateFx(dt);
  hud.update(dt);
  updateMinimap();
  updateHouses(dt, isUnder(me.pp.x));
  updateProps(dt);
  renderLoot(me, dt);
  updateLightPool(dt, me.pp);
  U.uTime.value = G.time;
  U.uPlayer.value.copy(me.pp);
  if (GRASS_LOOK.pushOn) grassPushers(me);
  if (GRASS_FALLOFF_ON) grassFalloff(G.stage.focus.x, G.stage.focus.z);
  placeCamera(me, raidHooks.net?.viewTarget() ?? me, dt);
}
/** look v2: the grass bends away from the enemies too (Duckov's grass takes a character influence) and lies down
 *  round loot, so the carpet buries neither. The nearest standing enemies, landed pickups and unopened containers
 *  within GRASS_PUSH_RANGE go to the grass shader (x, y, z, reach); unused slots park far away */
const GRASS_PUSH_RANGE = 26;
const near = (me: Player, x: number, z: number) =>
  Math.abs(x - me.pp.x) < GRASS_PUSH_RANGE && Math.abs(z - me.pp.z) < GRASS_PUSH_RANGE;
function grassPushers(me: Player) {
  const slots = GRASS_LOOK.pushers.value;
  let used = 0;
  for (const e of G.enemies) {
    if (used >= 4) break;
    if (!e.down && near(me, e.p.x, e.p.z)) slots[used++].set(e.p.x, 0, e.p.z, 1.5);
  }
  for (const p of G.pickups) {
    if (used >= 7) break;
    if (p.landed && near(me, p.p.x, p.p.z)) slots[used++].set(p.p.x, 0, p.p.z, 0.9);
  }
  for (const c of G.crates) {
    if (used >= slots.length) break;
    if (!c.opened && near(me, c.x, c.z)) slots[used++].set(c.x, 0, c.z, (c.r ?? 0.6) + 0.7);
  }
  for (; used < slots.length; used++) slots[used].set(1e6, 0, 1e6, 1);
}
/** one player's rig, gun and gun effects for this frame */
function poseHero(me: Player, dt: number) {
  const action =
    !me.alive && me.hp <= 0
      ? "defeat"
      : me.rollT >= 0
        ? "roll"
        : me.meleeT >= 0
          ? "melee"
          : me.reloadT >= 0
            ? "reload"
            : me.hurtT >= 0
              ? "hurt"
              : me.fireT < 1
                ? "fire"
                : me.vel.lengthSq() > 0.3
                  ? "run"
                  : "idle";
  const at =
    action === "defeat"
      ? Math.min(1, me.bonkT / 0.9)
      : action === "roll"
        ? me.rollT
        : action === "melee"
          ? me.meleeT
          : action === "reload"
            ? me.reloadT
            : action === "hurt"
              ? me.hurtT
              : action === "fire"
                ? me.fireT
                : 0;
  me.rig.root.rotation.y = me.moveYaw;
  // SMG, rifle, shotgun, sniper, LMG: shouldered, two hands
  const holdingItem = selectedQuick(me) !== null;
  const long = !holdingItem && me.gun.hold === "two" && !!me.gun.support && me.hand.stats.armed;
  // in gun space, read through the gun's last world pose (the support can ride a pump's fore-end)
  if (long) {
    me.gun.root.updateMatrixWorld(true);
    me.gun.root.worldToLocal(me.gun.support!.getWorldPosition(HOLD.support));
    HOLD.reach = me.gun.stockReach ?? 0;
    HOLD.bore = me.gun.root.worldToLocal(me.gun.muzzle.getWorldPosition(chest)).y;
  }
  const swimming = me.swim.state === "swim" && me.alive; // deep water: the gun is put away and the rig paddles
  const armed = swimming ? "none" : me.meleeT >= 0 ? "briefcase" : long ? "long" : "pistol";
  const faceYaw = action === "roll" || swimming ? me.moveYaw : me.aimYaw;
  const flash = me.iframes > 0.25 ? 1 : 0;
  const hold = long && !swimming ? HOLD : null;
  // the gun is carried, not aimed, whenever it cannot fire for more than a moment (Duckov drops the hand's aim sync
  // while running and refuses the trigger: CharacterModel.SyncRightHandRotation, CharacterMainControl.Trigger)
  const busy = me.sprinting || !!me.searching || !!me.useItem || !!me.equipping || drawing(me);
  const speed = me.vel.length();
  me.rig.pose({
    time: G.time,
    speed,
    moveYaw: me.moveYaw,
    faceYaw,
    action,
    actionT: at,
    armed,
    flash,
    hold,
    stance: busy ? "carry" : "ready",
    kick: KICK_BY_CLASS[me.hand.arm.cls],
    swim: swimming ? 1 : 0,
    stroke: swimming ? strokeFor(me, speed) : undefined,
  });
  // level the gun in the hand and point it along the aim, or wherever the hold has it (the carry, a reload's cant);
  // the socket's own rotation follows the arm pose
  me.rig.root.updateMatrixWorld(true);
  me.rig.sockets.handR.getWorldQuaternion(sockQ);
  const turn = me.rig.aimGun ? me.rig.aimGun(yawQ, me.aimYaw) : yawQ.setFromAxisAngle(UPV, me.aimYaw);
  me.gun.root.quaternion.copy(sockQ.invert()).multiply(turn);
  updateAimedMuzzle(me);
  me.gun.root.visible = !holdingItem && me.meleeT < 0 && me.alive && me.hand.stats.armed && !swimming;
  if (me.local) renderHeldItem(me, me.meleeT < 0 && me.alive && !swimming);
  me.gun.root.scale.setScalar(GUN_SCALE);
  me.gun.pose({ fireT: Math.min(1, me.fireT), reloadT: me.reloadT });
  updateDashFx(me, dt); // after the pose: the afterimages copy it
  if (me.local) updateLaser(); // the laser attachment's beam and dot follow the posed gun
  me.fx.update(dt);
}
const muzzleAt = new THREE.Vector3();
/** Where this player's muzzle would be with the gun level on the aim, while the hold has it somewhere else. */
function updateAimedMuzzle(me: Player) {
  const { offAim, readyGrip } = me.rig;
  const muzzle = me.aimedMuzzle;
  muzzle.active = !!offAim && !!readyGrip;
  if (!offAim || !readyGrip) return;
  me.gun.root.updateMatrixWorld(true);
  const local = me.gun.root.worldToLocal(me.gun.muzzle.getWorldPosition(muzzleAt)).multiplyScalar(GUN_SCALE);
  muzzle.position.copy(local).applyAxisAngle(UPV, me.aimYaw).add(readyGrip);
}
/** the camera follows `view` (the local player, or the co-op partner it watches); me: whose gun sets the ADS push */
function placeCamera(me: Player, view: Player, dt: number) {
  // camera: damped follow + a lead toward the aim point (CODE_FINDINGS 8.1: aim lookahead, kept modest, rule 19). ADS
  // pushes it: lead factor and cap x the gun's ADS lead factor, FOV x its ADS scale, both by the aim amount
  // (POLISH_FINDINGS 16, Duckov GameCamera.LateUpdate / UpdateFov)
  // the lead factor and the FOV scale are the gun's with its sight fitted (the player's hand.stats, combat/gunstats.ts)
  const C = CAMERA,
    push = 1 + (me.hand.stats.adsDist - 1) * me.handling.ads;
  G.stage.cam.pitch = THREE.MathUtils.degToRad(C.pitch);
  G.stage.cam.yaw = THREE.MathUtils.degToRad(C.yaw);
  G.stage.cam.dist = C.dist;
  const adsFov = 1 + (me.hand.stats.adsFov - 1) * me.handling.ads;
  G.stage.setFov(C.fov, C.fovPortrait, adsFov * beatFov(dt)); // beatFov: a camera-only punch-in (the boss KO)
  const lead = leadV.copy(view.aimPoint).sub(view.pp).setY(0);
  const L = Math.min(lead.length(), C.leadMax * push);
  lead.setLength(L * C.lead * push);
  {
    const y = focus.y;
    const follow = view.fireCd > -0.2 && !beatAiming() ? C.followFiring : C.follow;
    focus.lerp(beatAim(goalV.copy(view.pp).add(lead)), Math.min(1, dt * follow)); // beatAim: the KO frames the foreman
    focus.y = y + (view.pp.y - y) * Math.min(1, dt * C.heightFollow);
  } // ground bumps reach the camera slowly: no step-by-step bob (Moo: dizzy)
  camLead.copy(lead);
  camFocus.copy(focus);
  G.stage.place(focus, dt, G.time);
  updateCutout(G.stage.camera, chest.copy(view.pp).setY(view.pp.y + 1.1), G.stage.renderer, view.aimPoint, view.pp.y);
  updateCapsules(G.stage.camera, G.stage.renderer, seeThroughCapsules(dt)); // the hero and his attackers stay visible
  updateFoci(seeThroughFoci(dt)); // the boss and whoever is telegraphing get the hero's kind of clearing
  updateGhosts(G.stage.camera.position); // the plants all of those are fading draw their blended layer this frame
  updateHeroSilhouette();
  updateCampfires(G.time, G.stage.scene, G.stage.renderer);
}
(globalThis as unknown as { __cam: object }).__cam = { lead: camLead, focus: camFocus, CAMERA, GAME_CAMERA };
