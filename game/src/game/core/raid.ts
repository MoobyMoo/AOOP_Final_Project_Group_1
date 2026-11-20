// The raid scene: builds Banana Grove once, starts/steps/ends a raid. Fixed-step sim (advisor 31).
import { beatAim, beatAiming, beatFov, resetCameraBeat } from "../render/camerabeat";
import * as THREE from "three";
import type { SwimStroke } from "../contracts";
import type { ExitId } from "../world/extraction";
import { resetHeroSwim } from "../actors/swimhero";
import { resetStickAim } from "../actors/stickaim";
import { G, V, type Player, type PlayerLog } from "./state";
import { groundHeight, standHeight } from "../world/terrain-height";
import { resetRaidColliders } from "../world/grid";
import { isUnder } from "../world/grid-path";
import { walkable } from "../world/grid-core";
import { START } from "../world/layout";
import { DEMO } from "../world/map/grove";
import { resetProps, updateProps } from "../world/props-live";
import { resetHouses, updateHouses } from "../world/buildings-live";
import { updateLightPool } from "../world/lights";
import { buildWorld } from "../world/world";
import { mulberry32 } from "../loot/tables";
import { itemDef } from "../loot/items";
import { countItems, takeUnits, insertStack } from "../loot/stacks";
import { startInteractions, updateInteractions, setOnExtract } from "../world/interact";
import { createRig } from "../actors/rig";
import { createKingpin } from "../combat/kingpin";
import { createGunFx } from "../combat/gunfx";
import { HEART_HP, MED_HEALS, PLAYER } from "../combat/weapons";
import { resetHandling } from "../combat/handling";
import { loadForRaid, mountActiveGun } from "../combat/arsenal";
import { updateLaser } from "../combat/laser";
import { tuneObject } from "./tune";
import { updateEnemies } from "../ai/enemies";
import { spawnEnemies } from "../ai/enemy-spawn";
import { spawnFauna, updateFauna, setFaunaNoise } from "../ai/fauna";
import { updatePickups, renderLoot, packValue } from "../loot/raidloot";
import { updateLoot, sortPack } from "../loot/loot-search";
import { setupCrates, placeItem } from "../loot/crates";
import { updatePlayer } from "../actors/player";
import { resetWalls } from "../combat/combat";
import { updateBullets, renderBullets, clearBullets } from "../combat/bullets";
import { makeNoise } from "../combat/noise";
import { updateFeedback } from "../combat/feedback";
import { updateRangFx, clearRangFx } from "../combat/rangfx";
import { updateDashFx, clearDashFx } from "../actors/dash";
import type { KingpinFx } from "../combat/gunfx-state";
import { hud, closeLoot } from "../ui/hud";
import { initFx, updateFx } from "../../fx";
import { U } from "../render/shading";
import { updateCutout, updateCapsules } from "../render/cutout";
import { seeThroughCapsules, resetSeeThrough, seeThroughAll, heroSilhouette, updateHeroSilhouette } from "./seethrough";
import { surfaceAt } from "../combat/surface";
import { bossWarmKit } from "../ai/bossfight";
import { updateCampfires } from "../render/campfire";
import { resetTrail, recordTrail } from "../ui/mapview";
import { buildMinimap, updateMinimap } from "../ui/minimap";
import { botTelemetry } from "./bot";
import { inventoryFill } from "../loot/inventory-metrics";
import { refreshEquipment, restoreBoundKit } from "../loot/equipment-actions";
import { pickEntry, type SpawnPick } from "./deployment";
import { commitSave } from "./save";
import { beginRaid, settleRaid } from "./settlement";
import { checkpointInventory } from "./raid-journal";
import { itemType, own, randomId } from "../loot/instances";
import { storyRaidStart, storyStep } from "../story/raid";
import { tutorialRaid } from "./quests";
import { startVisitors, updateVisitors } from "../ai/raid-events";
import { perf } from "./perf";
import { freezeStatics } from "../render/cull";
import { bindWorldGfx } from "../render/gfxworld";
import { setRaidMap, type MapId } from "../ai/encounters";
import { localPlayer } from "./players";

const QS = new URLSearchParams(location.search);
/** ?seed= is the world seed: map scatter, crate sockets and patrol set all derive from it (the bot has ?botseed=) */
const WORLD_SEED = Number.isFinite(Number(QS.get("seed"))) && QS.has("seed") ? Number(QS.get("seed")) >>> 0 : 4242;
export const raidScene = new THREE.Scene();
/** the raid camera (?tune "camera"): angles in degrees, distance in u, FOV landscape / portrait. Follow: the focus
 *  eases toward hero + lead at `follow` /s (`followFiring` while the trigger was pulled in the last 0.2 s, Duckov's
 *  1.5-vs-12 slow-down when shooting), lead = `lead` x the hero-to-aim distance (capped at leadMax u) scaled by the
 *  gun's ADS lead factor (Duckov GameCamera: aimOffsetDistanceFactor and maxAimOffset both x ADSAimDistanceFactor). */
const CAMERA = tuneObject(
  "camera",
  {
    pitch: Number(QS.get("pitch") ?? 55),
    yaw: Number(QS.get("yaw") ?? -30),
    dist: Number(QS.get("dist") ?? 40),
    fov: 24,
    fovPortrait: 34,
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
let built = false;
export function buildRaidWorld() {
  if (built) return;
  built = true;
  const scn = G.stage.scene;
  G.stage.setScene(raidScene);
  const st = buildWorld(raidScene, WORLD_SEED, { wind: QS.get("wind") !== "0" });
  // render/cull.ts: the merged chunks, grass, terrain, decals and water never move; render/gfxworld.ts: presets
  freezeStatics(raidScene);
  bindWorldGfx(raidScene);
  if (st.lint.errors.length) console.error("map lint:", st.lint.errors);
  if (st.lint.warnings.length) console.warn("map lint warnings:", st.lint.warnings);
  G.stage.setScene(scn);
}
export type RaidResult = {
  raidId: string;
  inventory: ReturnType<typeof inventoryFill>;
  how: ExitId | "bonked";
  kept: string[];
  lost: string[];
  bonus: number;
  raidT: number;
  log: PlayerLog;
  /** what bonked you, when it was not a fight: "sea" (drowned, actors/swim.ts) */
  cause?: "sea";
};
let onEnd: (r: RaidResult) => void = () => {};
/** how this raid was entered (core/deployment.ts): the entry group picks the spawn, the title is the arrival banner */
export type RaidEntry = { entryGroup?: string; title?: string; map?: MapId };
/** the last spawn choice (tests, captures): which candidate, its enemy clearance, and any fallback taken */
export let lastSpawn: SpawnPick | null = null;
export function startRaid(end: (r: RaidResult) => void, entry: RaidEntry = {}) {
  const me = localPlayer();
  if (G.bot) {
    botTelemetry.raidId = G.save.raids;
    botTelemetry.outcome = undefined;
    botTelemetry.combatEvents = [];
  }
  setRaidMap(entry.map); // the region's roster (ai/encounters.ts): every demo destination is Ground Zero
  onEnd = end;
  buildRaidWorld();
  G.stage.setScene(raidScene);
  initFx(raidScene, G.stage.camera);
  G.scene = "raid";
  G.raidT = 0;
  me.alive = true;
  resetSeeThrough();
  G.seed = (Math.imul(WORLD_SEED, 2654435761) + G.save.raids * 7919 + 13) >>> 0;
  G.rng = mulberry32(G.seed);
  // props are rebuilt each raid because doors/walls depend on the save (cheap: a few dozen meshes)
  for (const o of raidScene.children.filter((c) => c.userData.perRaid)) o.removeFromParent();
  const before = new Set(raidScene.children);
  resetRaidColliders();
  resetWalls();
  resetHouses();
  resetProps();
  // player
  if (!me.rig) {
    me.rig = createRig("monkey", G.save.look);
    me.gun = createKingpin();
    me.fx = createGunFx(raidScene);
    me.rig.sockets.handR.add(me.gun.root);
  }
  me.fx.update(0);
  me.rig.setLook?.(G.save.look);
  me.gear = { ...G.save.gear };
  restoreBoundKit(me);
  me.rig.setGear?.(me.gear);
  raidScene.add(me.rig.root);
  me.rig.root.visible = true; // whatever hid him last (an intro shot, a cutscene), the raid shows him
  me.pp = me.rig.root.position;
  me.pp.set(START.x, 0, START.z); // just outside the hatch ring (placed for real below, once the enemies stand)
  me.pp.y = standHeight(me.pp.x, me.pp.z);
  me.vel.set(0, 0, 0);
  me.moveYaw = Math.PI;
  me.aimYaw = Math.PI;
  me.maxHp = PLAYER.hp + HEART_HP * G.save.upgrades.heart;
  me.hp = me.maxHp;
  me.stamina = PLAYER.stamina.max;
  me.staminaDelay = 0;
  me.sprinting = false;
  me.painT = 0;
  me.useItem = null;
  me.iframes = 0;
  // both guns load from their caliber's loose rounds; the gun in hand gets its model, mag size and attachments
  me.reserve = { ...G.save.ammo };
  loadForRaid(me);
  mountActiveGun(me);
  me.pullAt = -Infinity; // no trigger pull carries over from the last raid's clock (combat/trigger.ts)
  me.fireCd = 0;
  me.fireT = 1;
  me.reloadT = -1;
  me.meleeT = -1;
  me.rollT = -1;
  me.rollCd = 0;
  me.skidT = 0;
  me.zipping = null;
  me.pouchSlots = 2;
  me.pack = [];
  me.equipping = null;
  me.equipmentEvents = [];
  refreshEquipment(me);
  // heals bought at home come along (up to 3)
  const outbound = structuredClone(G.save);
  for (const h of MED_HEALS) {
    while (countItems(me.pack) < 3 && outbound.reserved.some((inst) => itemType(inst) === h))
      insertStack(me.pack, takeUnits(outbound.reserved, h, 1)[0]);
  }
  const raidId = randomId();
  G.save = beginRaid(outbound, raidId, me.pack, me.gear, {
    sessionId: raidId,
    profileId: me.profileId,
    participationId: raidId,
  });
  me.discovered = new Set();
  me.area = "";
  me.lockTarget = null;
  me.log = {
    crates: 0,
    kills: {},
    killsBy: { pistol: 0, briefcase: 0 },
    shots: 0,
    hits: 0,
    hurt: 0,
    rolls: 0,
    swaps: 0,
    missed: 0,
    firstShot: -1,
    firstCrate: -1,
    firstRoll: -1,
    breaks: [],
    value: 0,
  };
  G.factionLog = { shots: { wild: 0, hired: 0, pirate: 0 }, alerts: 0, landings: 0, damage: {}, deathCause: null };
  me.lootCtx = {
    raid: G.save.raids,
    cratesOpened: 0,
    usefulFound: 0,
    emptyStreak: 0,
    ammoFound: 0,
    orderNeeds: G.save.order && !G.save.order.done ? Object.keys(G.save.order.progress) : [],
  };
  // a flushed parrot's squawk is a noise event at your position
  setFaunaNoise((at, r, kind) => makeNoise(me, at, r, kind));
  // Barney's tutorial raid: a flag the AI can read (story/tutorial.ts thins the spawn)
  G.tutorialRaid = tutorialRaid(G.save);
  if (QS.has("peace")) {
    for (const e of G.enemies) e.rig.dispose();
    G.enemies = [];
    if (!QS.has("nofauna")) {
      let n = 90000;
      spawnFauna(() => n++);
    }
  } else spawnEnemies((G.save.raids + WORLD_SEED) % 2); // peace keeps the animals
  // the spawn (SYSTEMS_PORT R02): an explicit ?at=x,z wins (captures, tests), else a safe candidate of the entry group
  lastSpawn = pickEntry(
    entry.entryGroup ?? "beach",
    G.enemies.filter((e) => !e.down).map((e) => e.p),
    walkable,
    G.seed,
  );
  if (lastSpawn.fallback)
    console.warn(
      `spawn: no safe ${entry.entryGroup ?? "beach"} candidate, fallback "${lastSpawn.fallback}" at ${lastSpawn.entry.id} (nearest enemy ${lastSpawn.clearance.toFixed(1)} u)`,
    );
  me.pp.set(lastSpawn.entry.x, 0, lastSpawn.entry.z);
  me.moveYaw = me.aimYaw = lastSpawn.entry.facing;
  {
    const at = QS.get("at")?.split(",").map(Number);
    if (at && at.length === 2 && at.every(Number.isFinite) && walkable(at[0], at[1])) {
      me.pp.set(at[0], 0, at[1]);
      me.moveYaw = me.aimYaw = Math.PI;
    }
  }
  me.pp.y = standHeight(me.pp.x, me.pp.z);
  setupCrates();
  placeItem(own("oar"), START.x + 3, START.z + 3);
  for (const c of raidScene.children) if (!before.has(c)) c.userData.perRaid = true;
  resetHandling(me);
  resetHeroSwim(me);
  resetStickAim();
  hud.build();
  buildMinimap();
  resetTrail();
  clearBullets();
  clearRangFx();
  clearDashFx(me);
  startInteractions(me);
  me.bonkT = 0;
  resetCameraBeat();
  storyRaidStart(); // the Keeper camp, loose notes, the root cellar, the job tracker, the radio (story/raid.ts)
  startVisitors();
  (me.fx as KingpinFx).groundY = groundHeight; // casings land on the terrain
  // warm-up: every shader compiled and linked now, behind the curtain (render/stage.ts warm), with the see-through
  // variant of every actor, the fight's first-use effects and the bullets' surface lookup made up front too
  seeThroughAll();
  heroSilhouette(true);
  surfaceAt(me.pp.x, me.pp.z);
  const kit = bossWarmKit();
  raidScene.add(...kit);
  G.stage.warm(raidScene);
  raidScene.remove(...kit);
  setOnExtract((id, bonus) => finish(id, bonus));
  G.stage.focus.copy(me.pp);
  focus.copy(me.pp);
  hud.banner(
    entry.title ?? (DEMO ? "Exile Beach" : "Banana Grove"),
    G.save.raids === 0 ? "find loot, bonk bandits, get home with it" : `raid ${G.save.raids + 1}`,
  );
  checkpointInventory(true);
}
/** One participant leaves the raid (extracted or bonked): their pack and gear settle into their profile's save, they
 *  stop playing, and their result comes back. Co-op prep: one player finishing does not end the raid for the others;
 *  finishRaid does that. Solo calls both, in the order they always ran */
function finishParticipant(
  hero: Player,
  how: RaidResult["how"],
  bonus: number,
  reason: string = how,
): RaidResult | null {
  if (!G.save.activeRaid) return null;
  sortPack(hero);
  checkpointInventory(true);
  const next = settleRaid(G.save, reason, hero.pouchSlots, bonus);
  const record = next.settlements!.at(-1)!;
  G.save = commitSave(next, hero.profileId);
  hero.alive = false;
  hero.equipping = null;
  hero.useItem = null;
  closeLoot();
  hero.gear = { ...next.gear };
  const { kept, lost } = record;
  hero.log.value = packValue(hero);
  if (G.bot)
    botTelemetry.outcome =
      how === "bonked"
        ? { type: "bonk-out", raidT: G.raidT }
        : {
            type: "extract",
            exit: how,
            value: kept.reduce((value, id) => value + itemDef(id).value, 0),
            raidT: G.raidT,
          };
  const inventory = inventoryFill(hero.pack, hero.packSlots, next);
  hero.pack = [];
  const cause = how === "bonked" && hero.swim.lost ? "sea" : undefined;
  return { raidId: record.id, inventory, how, kept, lost, bonus, raidT: G.raidT, log: hero.log, cause };
}
/** the raid is over on this machine: back to the vault with the local player's result */
function finishRaid(result: RaidResult | null) {
  if (result) onEnd(result);
}
/** the local player leaves (solo: the raid ends with them) */
function finish(how: RaidResult["how"], bonus: number, reason: string = how) {
  finishRaid(finishParticipant(localPlayer(), how, bonus, reason));
}
/** the settings menu's "Quit to bunker": leaving mid-raid counts as a bonk-out (loose pack and worn gear stay behind,
 *  the pouch comes home), so quitting can never be a free extract */
export function quitRaid() {
  if (G.scene === "raid") finish("bonked", 0, "quit");
}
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
/** one sim step of the raid: every player acts on its own command, then the shared world moves */
export function stepRaid(dt: number) {
  const me = localPlayer(); // this machine's player: its screen and its bonk-out
  G.raidT += dt;
  G.time += dt;
  updateVisitors(dt);
  for (const hero of G.players) updatePlayer(hero, dt);
  updateBullets(me, dt);
  perf.aiBegin();
  updateEnemies(dt);
  updateFauna(dt);
  perf.aiEnd();
  updatePickups(dt);
  for (const hero of G.players) updateLoot(hero, dt);
  for (const hero of G.players) updateInteractions(hero, dt);
  storyStep(dt);
  recordTrail();
  checkpointInventory();
  if (!me.alive && me.hp <= 0) {
    me.bonkT += dt;
    if (me.bonkT > 1.8 && me.bonkT - dt <= 1.8) finish("bonked", 0);
  }
}
/** the hero's swim loop: flailing once out of breath, else by pace (a paddle moves at 2.3 u/s, a sprint-paddle 3.6) */
const STROKE_MOVING = 0.6;
function strokeFor(speed: number): SwimStroke {
  const me = localPlayer();
  if (me.swim.drowning) return "drown";
  if (speed < STROKE_MOVING) return "idle";
  return me.sprinting ? "sprint" : "swim";
}
/** per render frame (not per sim step): pose, camera, FX */
export function renderRaid(dt: number) {
  const me = localPlayer();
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
  const long = me.gun.hold === "two" && !!me.gun.support && me.hand.stats.armed;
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
    swim: swimming ? 1 : 0,
    stroke: swimming ? strokeFor(speed) : undefined,
  });
  // level the gun in the hand and point it along the aim (the socket's own rotation follows the arm pose)
  me.rig.root.updateMatrixWorld(true);
  me.rig.sockets.handR.getWorldQuaternion(sockQ);
  me.gun.root.quaternion.copy(sockQ.invert()).multiply(yawQ.setFromAxisAngle(UPV, me.aimYaw));
  me.gun.root.visible = me.meleeT < 0 && me.alive && me.hand.stats.armed && !swimming;
  me.gun.root.scale.setScalar(GUN_SCALE);
  me.gun.pose({ fireT: Math.min(1, me.fireT), reloadT: me.reloadT });
  updateDashFx(me, dt); // after the pose: the afterimages copy it
  updateLaser(); // the laser attachment's beam and dot follow the posed gun
  me.fx.update(dt);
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
  const lead = leadV.copy(me.aimPoint).sub(me.pp).setY(0);
  const L = Math.min(lead.length(), C.leadMax * push);
  lead.setLength(L * C.lead * push);
  {
    const y = focus.y;
    const follow = me.fireCd > -0.2 && !beatAiming() ? C.followFiring : C.follow;
    focus.lerp(beatAim(goalV.copy(me.pp).add(lead)), Math.min(1, dt * follow)); // beatAim: the KO frames the foreman
    focus.y = y + (me.pp.y - y) * Math.min(1, dt * C.heightFollow);
  } // ground bumps reach the camera slowly: no step-by-step bob (Moo: dizzy)
  camLead.copy(lead);
  camFocus.copy(focus);
  G.stage.place(focus, dt, G.time);
  updateCutout(G.stage.camera, chest.copy(me.pp).setY(me.pp.y + 1.1), G.stage.renderer, me.aimPoint, me.pp.y);
  updateCapsules(G.stage.camera, G.stage.renderer, seeThroughCapsules(dt)); // the hero and his attackers stay visible
  updateHeroSilhouette();
  updateCampfires(G.time, G.stage.scene, G.stage.renderer);
  void V;
  void itemDef;
}
(globalThis as unknown as { __cam: object }).__cam = { lead: camLead, focus: camFocus, CAMERA };
