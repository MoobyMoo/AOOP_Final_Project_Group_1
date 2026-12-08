// The raid scene: builds Banana Grove once, starts/steps/ends a raid. Fixed-step sim (advisor 31).
import { popLift } from "../render/shading";
import { resetCameraBeat } from "../render/camerabeat";
import * as THREE from "three";
import type { ExitKind } from "../world/extraction";
import { resetHeroSwim } from "../actors/swimhero";
import { resetStickAim } from "../actors/stickaim";
import { G, freshLog, type Player, type PlayerLog } from "./state";
import { groundHeight, standHeight } from "../world/terrain-height";
import { inPool } from "../world/swamp";
import { resetRaidColliders } from "../world/grid";
import { walkable } from "../world/grid-core";
import { START } from "../world/layout";
import { DEMO } from "../world/map/grove";
import { openExitIds, openExits, resetProps } from "../world/props-live";
import { EXIT_SITES } from "../world/map/exit-sites";
import { chooseRaidExits } from "../world/exit-pick";
import { resetHouses } from "../world/buildings-live";
import { buildWorld } from "../world/world";
import { mulberry32 } from "../loot/tables";
import { itemDef } from "../loot/items";
import { noRounds } from "../combat/calibers";
import { syncReserve } from "../loot/rounds";
import { startInteractions, updateInteractions, setOnExtract } from "../world/interact";
import { createRig } from "../actors/rig";
import { createKingpin } from "../combat/kingpin";
import { createGunFx } from "../combat/gunfx";
import { HEART_HP, PLAYER } from "../combat/weapons";
import { resetHandling } from "../combat/handling";
import { loadForRaid, mountActiveGun } from "../combat/arsenal";
import { updateEnemies } from "../ai/enemies";
import { spawnEnemies } from "../ai/enemy-spawn";
import { spawnFauna, updateFauna, setFaunaNoise } from "../ai/fauna";
import { updatePickups, packValue } from "../loot/raidloot";
import { updateLoot, sortPack } from "../loot/loot-search";
import { pouchFirst } from "../loot/pack-cells";
import { setupCrates, placeItem, placeStarterCase } from "../loot/crates";
import { updatePlayer } from "../actors/player";
import { resetWalls } from "../combat/combat";
import { updateBullets, clearBullets } from "../combat/bullets";
import { warmFeedback } from "../combat/feedback";
import { makeNoise } from "../combat/noise";
import { clearRangFx } from "../combat/rangfx";
import { clearDashFx } from "../actors/dash";
import type { KingpinFx } from "../combat/gunfx-state";
import { hud, closeLoot } from "../ui/hud";
import { initFx, warmFx } from "../../fx";
import { resetSeeThrough, seeThroughAll, heroSilhouette } from "./seethrough";
import { surfaceAt } from "../combat/surface";
import { bossWarmKit } from "../ai/bossfight";
import { resetTrail, recordTrail } from "../ui/mapview";
import { buildMinimap } from "../ui/minimap";
import { botTelemetry } from "./bot";
import { inventoryFill } from "../loot/inventory-metrics";
import { refreshEquipment, restoreBoundKit } from "../loot/equipment-actions";
import { pickEntry, type SpawnPick } from "./deployment";
import { commitSave } from "./save";
import { beginRaid, settleRaid } from "./settlement";
import { checkpointInventory } from "./raid-journal";
import { own, randomId } from "../loot/instances";
import { storyRaidStart, storyStep } from "../story/raid";
import { tutorialRaid } from "./quests";
import { startVisitors, updateVisitors } from "../ai/raid-events";
import { perf } from "./perf";
import { freezeStatics } from "../render/cull";
import { bindWorldGfx } from "../render/gfxworld";
import { setRaidMap, type MapId } from "../ai/encounters";
import { localPlayer } from "./players";
import { resetRaidCamera } from "./raid-render";
import { NAV_PROF, navProfReset, navProfStep } from "../world/nav-prof";
import { raidHooks } from "./session";
import { beginDifficulty, raidDifficulty } from "./difficulty";
import { clearDamageLog } from "./damage-log";
import { startRandomEvent, stepRandomEvent } from "../world/random-event";
import { startRandomAttackers, stepRandomAttackers } from "../ai/random-attackers";
import { beginPetRaid, stepPetNeeds, petPower, rewardPetRaid } from "./pets";
const petTravelPosition = new THREE.Vector3(NaN,0,NaN);
import { beginWorldClock, stepWorldClock } from "./world-clock";
import { startFieldShelters, stepBedSleep } from "../world/shelters";
import { isSleeping } from "./shelter-state";
import { claimFinalInteraction, startFinalMission, stepFinalMission } from "../world/final-evacuation";
import { storyRun } from "../story/raid-state";

const QS = new URLSearchParams(location.search);
/** ?seed= is the world seed: map scatter, crate sockets and patrol set all derive from it (the bot has ?botseed=) */
const WORLD_SEED = Number.isFinite(Number(QS.get("seed"))) && QS.has("seed") ? Number(QS.get("seed")) >>> 0 : 4242;
export const raidScene = new THREE.Scene();
let built = false;
export function buildRaidWorld() {
  if (built) return;
  built = true;
  const scn = G.stage.scene;
  popLift(true);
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
  how: ExitKind | "bonked";
  kept: string[];
  lost: string[];
  bonus: number;
  raidT: number;
  log: PlayerLog;
  /** what bonked you, when it was not a fight: "sea" (drowned, actors/swim.ts) */
  cause?: "sea" | "swamp";
};
let onEnd: (r: RaidResult) => void = () => {};
/** how this raid was entered (core/deployment.ts): the entry group picks the spawn, the title is the arrival banner */
export type RaidEntry = { entryGroup?: string; title?: string; map?: MapId };
/** the last spawn choice (tests, captures): which candidate, its enemy clearance, and any fallback taken */
export let lastSpawn: SpawnPick | null = null;
/** the patrol set this raid spawned (a co-op host sends it to its guest, core/net/host.ts) */
export let lastSpawnSet = 0;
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
  beginDifficulty(G.save.difficulty, !raidHooks.net);
  beginPetRaid(!raidHooks.net);
  petTravelPosition.set(NaN,0,NaN);
  clearDamageLog();
  me.alive = true;
  resetSeeThrough();
  const net = raidHooks.net,
    hostEntry = net?.entry() ?? null; // a co-op guest raids on the host's seed (core/net/guest.ts)
  G.seed = hostEntry ? hostEntry.seed : (Math.imul(WORLD_SEED, 2654435761) + G.save.raids * 7919 + 13) >>> 0;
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
  me.reserve = noRounds(); // the pack's rounds (loot/rounds.ts), counted once the pack is set below
  me.loaded = [0, 0];
  mountActiveGun(me);
  me.pullAt = -Infinity; // no trigger pull carries over from the last raid's clock (combat/trigger.ts)
  me.fireCd = 0;
  me.fireT = 1;
  me.aimedMuzzle.active = false;
  me.reloadT = -1;
  me.meleeT = -1;
  me.rollT = -1;
  me.rollCd = 0;
  me.skidT = 0;
  me.zipping = null;
  me.pouchSlots = 2;
  me.equipping = null;
  me.equipmentEvents = [];
  refreshEquipment(me);
  // the home pack goes out with you, in the cells you packed it in (loot/pack-cells.ts); what it holds was packed
  // where you could see it (home/prepack.ts at the Express's confirm step), so nothing is added here
  const outbound = structuredClone(G.save);
  me.pack = outbound.pack ?? [];
  outbound.pack = [];
  const raidId = randomId();
  G.save = beginRaid(outbound, raidId, me.pack, me.gear, {
    sessionId: raidId,
    profileId: me.profileId,
    participationId: raidId,
  });
  loadForRaid(me); // the guns load from the pack once the raid owns it: those rounds are recorded as consumed
  mountActiveGun(me);
  syncReserve(me);
  me.discovered = new Set();
  me.area = "";
  me.lockTarget = null;
  me.log = freshLog();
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
  } else {
    lastSpawnSet = hostEntry ? hostEntry.spawnSet : (G.save.raids + WORLD_SEED) % 2;
    spawnEnemies(lastSpawnSet);
  } // peace keeps the animals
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
  if (hostEntry?.at) {
    me.pp.set(hostEntry.at.x, 0, hostEntry.at.z);
    me.moveYaw = me.aimYaw = hostEntry.at.facing;
  }
  {
    const at = QS.get("at")?.split(",").map(Number);
    if (at && at.length === 2 && at.every(Number.isFinite) && walkable(at[0], at[1])) {
      me.pp.set(at[0], 0, at[1]);
      me.moveYaw = me.aimYaw = Math.PI;
    }
  }
  me.pp.y = standHeight(me.pp.x, me.pp.z);
  // this raid's ways out, drawn from where you landed and fixed until the raid ends (world/exit-pick.ts)
  openExits(chooseRaidExits({ host: hostEntry?.exits ?? null, tutorial: G.tutorialRaid, seed: G.seed, from: me.pp }));
  setupCrates();
  placeItem(own("oar"), START.x + 3, START.z + 3);
  starterCase(me.pp.x, me.pp.z, me.moveYaw);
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
  beginWorldClock(G.save.worldTime, !raidHooks.net && !G.tutorialRaid && !G.bot);
  startFieldShelters();
  startFinalMission(storyRun.dest);
  startRandomEvent();
  startRandomAttackers();
  (me.fx as KingpinFx).groundY = groundHeight; // casings land on the terrain
  // warm-up: every shader compiled and linked now, behind the curtain (render/stage.ts warm), with the see-through
  // variant of every actor, the fight's first-use effects and the bullets' surface lookup made up front too
  seeThroughAll();
  heroSilhouette(true);
  surfaceAt(me.pp.x, me.pp.z);
  warmFeedback();
  warmFx();
  const kit = bossWarmKit();
  raidScene.add(...kit);
  G.stage.warm(raidScene);
  raidScene.remove(...kit);
  setOnExtract((id, bonus) => finish(id, bonus));
  G.stage.focus.copy(me.pp);
  resetRaidCamera(me.pp);
  // the arrival names this raid's ways out (they change every raid: world/exit-pick.ts); the first raid keeps its
  // lesson line (Barney's tutorial raid opens the hatch only)
  hud.banner(
    entry.title ?? (DEMO ? "Exile Beach" : "Banana Grove"),
    G.save.raids === 0 ? "find loot, bonk bandits, get home with it" : `Ways out: ${openExitNames().join(" · ")}`,
  );
  if (NAV_PROF) navProfReset();
  checkpointInventory(true);
  net?.started();
}
/** the starter case (loot/crates.ts STARTER_CASE) beside where you arrive: placed at the raid's START point (the
 *  arrival, which readable-raid's random exits may move away from the hatch), the first open spot a couple of steps
 *  ahead and to the side, so it is the first thing you see and never on top of you */
function starterCase(x: number, z: number, yaw: number) {
  for (const [ahead, side] of [
    [2.4, 1.4],
    [2.4, -1.4],
    [1.2, 2.4],
    [1.2, -2.4],
    [3.4, 0],
  ]) {
    const cx = x + Math.sin(yaw) * ahead + Math.cos(yaw) * side,
      cz = z + Math.cos(yaw) * ahead - Math.sin(yaw) * side;
    if (walkable(cx, cz)) return placeStarterCase(cx, cz, yaw + Math.PI);
  }
}

/** this raid's open exit sites by name (world/map/exit-sites.ts) */
const openExitNames = () => openExitIds().map((id) => EXIT_SITES.find((s) => s.id === id)?.name ?? id);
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
  // a bonk-out keeps what sits in the cheek pouch cells (the lock icons); the test bot sorts first, as the pack used
  // to sort itself on every pickup
  if (G.bot) sortPack(hero);
  const pouch = pouchFirst(hero);
  rewardPetRaid(G.save, !["bonked", "quit", "reload"].includes(reason));
  hero.pack = pouch.pack;
  checkpointInventory(true);
  const next = settleRaid(G.save, reason, pouch.kept, bonus + raidDifficulty.bonus);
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
  // drowned: out at sea, or in a mangrove pool (world/swamp.ts)
  const cause = how === "bonked" && hero.swim.lost ? (inPool(hero.pp.x, hero.pp.z) ? "swamp" : "sea") : undefined;
  return { raidId: record.id, inventory, how, kept, lost, bonus, raidT: G.raidT, log: hero.log, cause };
}
/** the raid is over on this machine: back to the vault with the local player's result (a co-op host who held its end
 *  while a guest played on calls this when the guest leaves, core/net/host.ts) */
export function finishRaid(result: RaidResult | null) {
  if (result) onEnd(result);
}
/** the local player leaves (solo: the raid ends with them) */
function finish(how: RaidResult["how"], bonus: number, reason: string = how) {
  const result = finishParticipant(localPlayer(), how, bonus, reason);
  if (raidHooks.net?.holdEnd(result)) return;
  finishRaid(result);
}
/** the settings menu's "Quit to bunker": leaving mid-raid counts as a bonk-out (loose pack and worn gear stay behind,
 *  the pouch comes home), so quitting can never be a free extract */
export function quitRaid() {
  if (G.scene === "raid") finish("bonked", 0, "quit");
}
/** one sim step of the raid: every player acts on its own command, then the shared world moves */
export function stepRaid(dt: number) {
  const me = localPlayer(); // this machine's player: its screen and its bonk-out
  const net = raidHooks.net; // a co-op raid (core/net); null solo
  G.raidT += dt;
  stepWorldClock(G.save, dt);
  stepBedSleep();
  const travelled=Math.hypot(me.pp.x-petTravelPosition.x,me.pp.z-petTravelPosition.z);
  petTravelPosition.copy(me.pp);
  stepPetNeeds(G.save, dt, Object.values(me.log.kills).reduce((total, n) => total + n, 0), me.alive&&!me.zipping&&me.swim.state!=="swim"&&Number.isFinite(travelled)?travelled:0);
  if (me.swim.state !== "swim") me.stamina = Math.min(PLAYER.stamina.max, me.stamina + petPower(G.save, "fox") * 2 * dt);
  stepRandomEvent();
  stepRandomAttackers();
  G.time += dt;
  if (!net?.guest) updateVisitors(dt);
  // a player another machine controls (co-op) is stepped by the network: the host moves a guest's body from its
  // commands, a guest draws the host where the host says it is
  for (const hero of G.players) {
    if (hero.local) updatePlayer(hero, dt);
    else net?.stepRemote(hero, dt);
  }
  updateBullets(me, dt);
  perf.aiBegin();
  if (net?.guest) net.world(dt);
  else if (!isSleeping()) {
    updateEnemies(dt);
    updateFauna(dt);
  }
  perf.aiEnd();
  updatePickups(dt);
  const finalUse = claimFinalInteraction();
  // each player loots and extracts on its own machine (co-op loot is personal: research/coop/PROTO.md)
  for (const hero of G.players) if (hero.local) updateLoot(hero, dt);
  for (const hero of G.players) if (hero.local) updateInteractions(hero, dt);
  storyStep(dt);
  if (finalUse) me.intent.interact = true;
  stepFinalMission(dt, () => finish("evacuation", 0));
  if (finalUse) me.intent.interact = false;
  if (G.scene !== "raid") return;
  recordTrail();
  checkpointInventory();
  if (NAV_PROF) navProfStep(G.raidT);
  net?.afterStep(dt);
  if (!me.alive && me.hp <= 0) {
    me.bonkT += dt;
    if (me.bonkT > 1.8 && me.bonkT - dt <= 1.8) finish("bonked", 0);
  }
}
