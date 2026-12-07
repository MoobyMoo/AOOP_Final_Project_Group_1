// The vault under Exile Beach (G1.5 rows 17 and 33; research/look/vault/PROGRESSION.md): a big walkable floor that
// starts empty but for the arrival corner: the Banana Express pod and its board, the blueprint desk, the lockers, and
// Uncle Barney in his armchair. People move in as you progress (story/vault.ts playArrival): the Fence's window, Sal's
// desk, Dial's radio desk, each in its alcove. Everything else you build (home/facilities.ts rules, home/basebuild.ts
// models and build mode) for bananas and raid materials: the workbench, shelves and safe-deposit walls, the first-aid
// kiosk, the generator and ammo press, the trophy wall, the market board, the mirror, the factory lines, decor.
// Walk up, press E. No modal menus for walking around (advisor 27); stations open the ui3 ledger plates.
import { recoverSurvival } from "../core/survival";
import { syncMainStory } from "../core/main-story";
import { mainStoryCardHtml, mainStorySummaryHtml } from "../story/main-story-ui";
import { updateSurvivalHud } from "../ui/survival-hud";
import { prefs } from "../core/prefs";
import { bindsTo } from "../core/bindings";
import { cap, watchCaps } from "../ui/glyphs";
import { clearCapsules } from "../render/capsules";
import { heroSilhouette } from "../core/seethrough";
import { restoreSky } from "../world/buildings-live";
import { SUN, BOUNCE, FILL } from "../render/stage";
import * as THREE from "three";
import { G } from "../core/state";
import { sfx, stopFactoryHums } from "../core/audio";
import { createRig } from "../actors/rig";
import { createKingpin } from "../combat/kingpin";
import { createGunFx } from "../combat/gunfx";
import { save } from "../core/save";
import { floatText, burst, initFx, popIn } from "../../fx";
import { U, CLOUD, popLift } from "../render/shading";
import { PLAYER } from "../combat/weapons";
import { closeLoot, lootHooks, lootOpen, lootSwallowsInteract } from "../ui/lootview";
import { registerBack } from "../ui/backout";
import { STARTERS, SPAWN, centreOf } from "./facilities";
import { cellsOf, defOf } from "./facilities-place";
import { closeBuild, buildOpen, stepBuild, confirmAt, buildState } from "./basebuild";
import { choose, startMove, packSelected } from "./build-hud";
import { type DeployRequest } from "../core/deployment";
import { arrivalPending, markArrived, unlocked } from "../core/quests";
import {
  initVault,
  stepNpcs,
  openNpc,
  openQuestLog,
  setExtras,
  runStoryQueue,
  checkWagerWin,
  queueStory,
} from "../story/vault";
import { playArrival, stepArrival, finishArrival, arrivalPlaying } from "../story/vault-arrival";
import { clearBarks } from "../story/vault-barks";
import { trackerHtml } from "../story/dialogue";
import type { GuideCtx } from "../story/guidance";
import { wagerRowsHtml, maybeReview } from "./econ-ui";
import { sellable } from "./econ-fence";
import { initEconUi } from "./econ-host";
import {
  tutorialHome,
  tutorialCheck,
  tutorialLeaveVault,
  barneyPending,
  clearBarneyPending,
  type VaultTargets,
} from "../story/tutorial";
import { panelReady, panelPlaying } from "../story/plants";
import { gfx } from "../render/graphics";
import { localPlayer } from "../core/players";
import { bindVault, type VaultKey } from "./vault-port";
import { talkShot } from "./talk-shot";
import { Station, alcoveObjs, bunkerScene, objects, pp, room, stations, vel, camShot } from "./bunker-state";
import { act, open } from "./vault-stations";
import { closePanel, drawHud, money, openBuildMode, openStash, showPanel } from "./vault-panel";
import { VAULT_FILL, VAULT_SUN, atFac, buildRoom, facObj, sync } from "./vault-room";
import { salShopHtml, stepSupplies } from "./station-shop";
import { collide, talkStance } from "./vault-walk";
import { podReset } from "./pod-send";
import { takeStorageNotice } from "./storage-notice";
bunkerScene.background = new THREE.Color("#1d1a17");

export function enterBunker(deploy: (req: DeployRequest) => void, mirror: () => void, summary?: string) {
  const me = localPlayer();
  recoverSurvival(G.save.survival);
  syncMainStory(G.save);
  me.useItem = null;
  save(G.save);
  room.onDeploy = deploy;
  room.onMirror = mirror;
  room.launching = false;
  room.prepacked = false;
  room.lift = 0;
  room.squish = 1;
  buildRoom();
  initVault({ show: showPanel, close: closePanel, refresh: () => sync(), money });
  setExtras({ sal: () => wagerRowsHtml() + salShopHtml() });
  room.trackT = 0;
  initEconUi({
    reopen: (id, uid) => {
      const st = stations.find((q) => q.id === id && (uid === undefined || q.uid === uid));
      if (st) open(st);
      else closePanel();
    },
    money,
    refresh: () => sync(),
    closePanel,
    showPanel,
    float: (text, fac, color) => floatText(text, atFac(fac), color ?? "#fff3c4", 24),
    fence: () => facObj("fence"),
    cam: camShot,
  });
  G.scene = "bunker";
  clearCapsules();
  heroSilhouette(false);
  restoreSky();
  U.uCloud.value = 0;
  /* no clouds over a vault */ G.stage.setScene(bunkerScene, false);
  bunkerScene.fog = null;
  initFx(bunkerScene, G.stage.camera);
  popLift(false);
  G.stage.hemi.intensity = VAULT_FILL;
  G.stage.sun.intensity = VAULT_SUN;
  G.stage.bounce.intensity = 0.5;
  if (!me.rig) {
    me.rig = createRig("monkey", G.save.look);
    me.gun = createKingpin();
    me.fx = createGunFx(bunkerScene);
    me.rig.sockets.handR.add(me.gun.root);
  }
  me.rig.setLook?.(G.save.look);
  me.gear = { ...G.save.gear };
  me.rig.setGear?.(G.save.gear);
  me.pack = [];
  me.loaded = [0, 0]; // guns come home unloaded: their rounds are stash stacks now (loot/rounds-home.ts)
  bunkerScene.add(me.rig.root);
  me.rig.root.visible = true;
  me.gun.root.visible = false; // holstered at home (the raid shows it each frame)
  me.rig.root.scale.setScalar(1);
  pp.set(SPAWN.x, 0, SPAWN.z);
  vel.set(0, 0, 0);
  room.face = 0;
  me.rig.root.position.copy(pp);
  podReset(room.pod); // whole again, door open (a jammed pod's refund comes back here mid-send)
  sync();
  drawHud();
  checkWagerWin(); // a won wager counts for Sal's "A Hedge Is Not a Betrayal" (story/vault.ts)
  // builds this load put back in storage (home/storage-notice.ts): told once, when nothing else is showing
  const moved = takeStorageNotice(G.save);
  if (moved) {
    save(G.save);
    queueStory(() => showPanel(moved, "moved"));
  }
  if (summary) showPanel(summary, "result v6");
}
export function leaveBunker() {
  const me = localPlayer();
  finishArrival(); // a scene still playing is marked seen
  stopFactoryHums();
  closeBuild();
  closePanel();
  clearBarks();
  tutorialLeaveVault();
  room.squish = 1;
  room.lift = 0;
  podReset(room.pod); // the raid shares the rig: whole again before its arrival builds it (actors/dissolve.ts)
  me.rig?.root.scale.setScalar(1); // the raid shares the rig: undo the pod's stretch
  // back to the raid's own light (stage.ts SUN and BOUNCE): this used to restore 6 and 1.6, the pre-G1-council fill, so
  // every raid entered from the vault ran brighter-flatter than a raid opened straight from the URL
  const q = new URLSearchParams(location.search);
  U.uCloud.value = gfx.clouds ? CLOUD : 0; // the graphics preset may turn them off
  popLift(true);
  G.stage.hemi.intensity = Number(q.get("fill") ?? FILL);
  G.stage.sun.intensity = Number(q.get("sun") ?? SUN);
  G.stage.bounce.intensity = Number(q.get("bounce") ?? BOUNCE);
}

function trackerTick(dt: number) {
  if ((room.trackT -= dt) > 0) return;
  room.trackT = 0.25;
  const ui = document.getElementById("ui");
  if (!ui) return;
  // the tracker stacks under the supplies in the vault's right column, so the two can never overlap (UI v6 phase 2:
  // the owner's vault capture had "Seed Lanterns 0/2" drawn over the rings and "Prepare supplies")
  const column = ui.querySelector<HTMLElement>(".home-right") ?? ui;
  const story = column.querySelector<HTMLElement>(".main-story-card");
  const storyHtml = mainStoryCardHtml(G.save);
  if (story && story.innerHTML !== storyHtml) story.innerHTML = storyHtml;
  const summary = column.querySelector<HTMLElement>("[data-story-summary]");
  const summaryHtml = mainStorySummaryHtml(G.save);
  if (summary && summary.innerHTML !== summaryHtml) summary.innerHTML = summaryHtml;
  let el = column.querySelector<HTMLElement>(":scope > .q3-track");
  const html = trackerHtml(G.save, homeCtx());
  if (!el) {
    el = document.createElement("div");
    el.className = "q3-track home v6-capsule";
    column.appendChild(el);
  }
  if (el.innerHTML !== html) el.innerHTML = html;
  el.style.display = html ? "" : "none";
}
/** J (initBunkerKeys): the job log opens, or closes if it is open. False when it can't now */
/** Tab in the vault: the storage screen (your pack beside the stash) opens, or closes; a job log open gives way */
function togglePack() {
  if (G.bot || room.launching || buildOpen()) return;
  if (lootOpen()) return closeLoot();
  openStash(); // a plate or the job log open gives way (openStash closes it), as Tab opens the pack from anywhere
}
function toggleJobLog() {
  if (G.scene !== "bunker" || G.bot || room.launching || buildOpen() || lootOpen()) return false;
  if (arrivalPlaying()) return false; // the job log waits for a move-in scene
  if (room.panel?.classList.contains("qlog")) {
    closePanel();
    sfx("ui");
  } else if (!room.panel) {
    openQuestLog();
    sfx("ui");
  }
  return true;
}

const rectDist = (r: Station["rect"], p: { x: number; z: number }) =>
  Math.hypot(Math.max(r.x0 - p.x, 0, p.x - r.x1), Math.max(r.z0 - p.z, 0, p.z - r.z1));
/** where Barney's arrow points in the vault: the pod, the blueprint desk, the Fence's window (once built) */
const starterAt = (id: string) => {
  const st = STARTERS.find((q) => q.id === id)!,
    c = centreOf(st, st.x, st.z, st.r);
  return new THREE.Vector3(c.x, 0, c.z);
};
const tutTargets = (): VaultTargets => {
  const f = stations.find((q) => q.id === "sell");
  const fence = f ? new THREE.Vector3(f.x, 0, f.z) : null;
  return { pod: starterAt("pod"), desk: starterAt("blueprints"), fence, sellable: sellable(G.save).length };
};
/** the vault's guidance context (story/guidance.ts): no pack at home, and what the Fence would buy */
const homeCtx = (): GuideCtx => ({ scene: "home", pack: [], sellable: sellable(G.save).length });
/** someone moves in: their station drops into its alcove as they reach it (PROGRESSION.md section 2). A bot skips the
 *  scene (it is marked seen, the station is simply there) */
function startArrival(id: "fence" | "sal" | "radio") {
  if (G.bot) {
    markArrived(G.save, id);
    save(G.save);
    sync();
    return;
  }
  closePanel();
  vel.set(0, 0, 0);
  const done = () => {
    // not drawHud(): it would wipe the line they just said
    sync();
    money();
  };
  if (playArrival(id, camShot, () => landStation(id), done)) sync();
}
/** the station drops into its alcove: a pop, a puff of dust, a thump */
function landStation(id: string) {
  sync();
  const o = alcoveObjs.get(id);
  if (o) {
    o.visible = true;
    popIn(o);
    burst(o.position.clone().setY(0.4), 26, "#e9dcc0", 1.2);
  }
  sfx("thunk");
  G.stage.trauma = 0.18;
}

export function stepBunker(dt: number) {
  // the hero walks only on the walking path below; anything else that takes the step (a panel, build mode, the
  // locker, a story beat, the pod) leaves him standing. Kept, his last stride speed made him run in place under every
  // dialogue opened mid-walk (Moo, 2026-11-28: "stuck in a running in place animation")
  if (!stepVault(dt)) vel.set(0, 0, 0);
}
/** one vault step; true only when the hero walked (his velocity is live) */
function stepVault(dt: number): boolean {
  const me = localPlayer();
  watchCaps(document.getElementById("ui")!); // keycaps or pad glyphs, for the device in use
  updateSurvivalHud(
    document.querySelector(".home-supplies .survival-hud"),
    G.save.survival,
    prefs.survivalNumbers !== false,
  );
  stepSupplies(dt);
  const i = me.intent;
  G.time += dt;
  U.uTime.value = G.time;
  if (room.launching) return false;
  if (buildOpen()) {
    stepBuild(dt);
    tutorialHome(dt, 0, { sprint: false, roll: false }, tutTargets(), true);
    return false;
  }
  if (i.inv && !arrivalPlaying()) togglePack(); // Tab: the pack and the stash, as Tab opens the pack in a raid
  if (lootOpen() || lootSwallowsInteract()) return false; // the storage screen (ui/lootview.ts) owns E while open
  if (document.querySelector("#ui > .ov3")) return false; // a roll or a lockbox reveal owns the keys (home/econ-ui.ts)
  if (i.jobs) toggleJobLog();
  if (room.panel) {
    stepNpcs(dt, pp, true);
    tutorialHome(dt, 0, { sprint: false, roll: false }, tutTargets(), true);
    // E shuts a station's plate (its own key); a conversation it never closes, only turns its pages
    // (story/typewriter.ts): Esc closes it (the affordance audit, row 3)
    if (i.interact && !G.input.nav.confirm && !room.panel.querySelector(".talk-sub")) {
      closePanel();
      sfx("ui");
    }
    return false;
  } // the pad's A presses the panel's buttons (ui/menunav.ts)
  tutorialCheck(); // pay a finished step first, so Barney's panel opens on the newest lines, not a stale step
  if (barneyPending().length) {
    const lines = barneyPending();
    clearBarneyPending();
    talkShot("barney");
    talkStance("barney");
    openNpc("barney", lines);
    return false;
  } // Barney has something to say (story/tutorial.ts)
  if (arrivalPlaying()) {
    stepArrival(dt);
    return false;
  } // someone is moving in (story/vault.ts)
  if (i.build && !G.bot) {
    openBuildMode();
    return false;
  } // the pad's Build (the keyboard's B: initBunkerKeys)
  const due = arrivalPending(G.save);
  if (due) {
    startArrival(due);
    return false;
  }
  if (panelPlaying()) return false; // the panel behind the armchair is opening (story/plants.ts)
  if (runStoryQueue()) return false; // a story beat waiting its turn (story/vault.ts: Dial's last headline)
  // a promotion's Performance Review (home/econ-ui.ts) plays once, when no panel is open
  if (maybeReview()) return false;
  stepNpcs(dt, pp, false);
  trackerTick(dt);
  const mv = new THREE.Vector3(i.move.x, 0, i.move.z).applyAxisAngle(new THREE.Vector3(0, 1, 0), G.stage.cam.yaw);
  // Shift runs and Space dashes at home too (Barney's first lesson; the raid's real stamina rules stay in the raid)
  const moving = mv.lengthSq() > 0.01,
    was = pp.clone();
  vel.lerp(mv.multiplyScalar(PLAYER.speed * (i.sprint && moving ? 1.55 : 1)), Math.min(1, dt * 12));
  room.dashCd -= dt;
  if (i.roll && room.dashCd <= 0) {
    room.dashCd = 0.6;
    const d = moving ? mv.clone().normalize() : new THREE.Vector3(Math.sin(room.face), 0, Math.cos(room.face));
    vel.addScaledVector(d, PLAYER.speed * 1.8);
    sfx("dash");
  }
  pp.addScaledVector(vel, dt);
  collide();
  tutorialHome(dt, Math.hypot(pp.x - was.x, pp.z - was.z), { sprint: i.sprint, roll: i.roll }, tutTargets(), false);
  if (vel.lengthSq() > 0.1) room.face = Math.atan2(vel.x, vel.z);
  room.near = stations.reduce<Station | null>(
    (b, s) => (rectDist(s.rect, pp) < 1.15 && (!b || rectDist(s.rect, pp) < rectDist(b.rect, pp)) ? s : b),
    null,
  );
  const hp = document.getElementById("hp");
  if (hp) {
    hp.innerHTML = room.near ? promptHtml(room.near) : "";
    hp.classList.toggle("on", !!room.near);
  }
  if (room.near && i.interact) {
    sfx("ui");
    // he turns to what he opened (the lead, 2026-11-28: "idle, facing the NPC"), as the rig shows him standing
    room.face = Math.atan2(room.near.x - pp.x, room.near.z - pp.z);
    open(room.near);
    return false; // talking or at a station from this step on: he stops where he is
  }
  return true;
}
/** the E prompt by a station (a "look" plant is a hover label only) */
function promptHtml(s: Station) {
  if (s.id === "look") return `<span>${s.label}</span>`;
  const shop = unlocked(G.save, "flag:salMovedIn") ? "Smuggler Sal: jobs and his shop" : "Smuggler Sal: jobs";
  const panel = s.id === "barney" && panelReady() ? "Look at the wall panel behind the armchair" : s.label;
  return `${cap("use")}<span>${s.id === "sal" ? shop : panel}</span>`;
}
/** a cell's screen position in CSS px (tests drive the build UI with the real mouse) */
function cellToScreen(x: number, z: number) {
  G.stage.camera.updateMatrixWorld();
  const v = new THREE.Vector3(x, 0, z).project(G.stage.camera);
  return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
}
export const homeApi = {
  act,
  open: (id: string) => {
    const s = stations.find((q) => q.id === id);
    if (s) open(s);
  },
  panelOpen: () => !!room.panel || lootOpen() || buildOpen() || room.launching || arrivalPlaying(),
  pos: pp,
  /** someone is moving in right now (story/vault.ts playArrival): tests wait for it */
  arriving: () => arrivalPlaying(),
  refresh: () => {
    sync();
    money();
  },
  stations: () => stations.map(({ id, x, z, uid }) => ({ id, x, z, uid })),
  launching: () => room.launching,
  /** the station whose E prompt shows (tools/talkpose.mjs: he must face what he opened) */
  near: () => room.near?.id ?? null,
  /** a built facility's scene object (dev checks: tools/factorycheck.mjs reads its named nodes) */
  model: (uid: number) => objects.get(uid) ?? null,
  /** a station's scene object by id: an alcove's once its owner has moved in (the Fence's counter), or a build's */
  station: (id: string) => facObj(id),
  /** the vault's close-shot rig (dev captures: tools/plantcheck.mjs frames the story plants with it) */
  cam: camShot,
  build: {
    open: () => openBuildMode(),
    close: closeBuild,
    choose,
    confirmAt,
    startMove,
    packSelected,
    state: buildState,
    cellToScreen,
    cells: (uid: number) => {
      const it = G.save.base.items.find((i) => i.uid === uid);
      const d = it && defOf(it.def);
      return d && it ? cellsOf(d, it.x, it.z, it.r) : [];
    },
  },
};

/** The vault's own keys: the job log and build mode (B). Called once by main.ts at boot, in its fixed order (it used
 *  to run when this module loaded) */
export function initBunkerKeys() {
  bindVault({ act, open, key: vaultKey });
  registerBack(
    "panel",
    () => G.scene === "bunker" && !!room.panel,
    () => {
      closePanel();
      sfx("ui");
    },
  );
  lootHooks.homePack = openStash;
  // Job log (J in the vault, core/bindings-data.ts: Tab is the pack everywhere, as in Duckov; Shoot's J is a raid key)
  addEventListener("keydown", (e) => {
    if (!bindsTo(e.code, "jobs") || e.repeat) return;
    if (toggleJobLog()) e.preventDefault();
  });
  addEventListener("keydown", (e) => {
    if (bindsTo(e.code, "build") && !e.repeat) toggleBuild();
  });
}
/** a click on one of the HUD's chips does what its key does (home/vault-port.ts) */
function vaultKey(id: VaultKey) {
  if (id === "pack") togglePack();
  else if (id === "jobs") toggleJobLog();
  else toggleBuild();
}
/** B, or a click on the HUD's Build chip: build mode opens, or closes if it is open */
function toggleBuild() {
  if (G.scene !== "bunker" || G.bot || room.launching) return;
  if (arrivalPlaying()) return; // someone is moving in: build mode waits for the scene (it would freeze it)
  if (buildOpen()) closeBuild();
  else if (!room.panel && !lootOpen()) openBuildMode();
}
