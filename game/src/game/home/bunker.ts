// The vault under Exile Beach (G1.5 rows 17 and 33; research/look/vault/PROGRESSION.md): a big walkable floor that
// starts empty but for the arrival corner: the Banana Express pod and its board, the blueprint desk, the lockers, and
// Uncle Barney in his armchair. People move in as you progress (story/vault.ts playArrival): the Fence's window, Sal's
// desk, Dial's radio desk, each in its alcove. Everything else you build (home/facilities.ts rules, home/basebuild.ts
// models and build mode) for bananas and raid materials: the workbench, shelves and safe-deposit walls, the first-aid
// kiosk, the generator and ammo press, the trophy wall, the market board, the mirror, the factory lines, decor.
// Walk up, press E. No modal menus for walking around (advisor 27); stations open the ui3 ledger plates.
import { suppliesHtml } from "./supplies";
import { recoverSurvival } from "../core/survival";
import { completeUse } from "../core/consumables";
import { FOODS } from "../core/survival-data";
import { updateSurvivalHud } from "../ui/survival-hud";
import { prefs } from "../core/prefs";
import { bindsTo } from "../core/bindings";
import { clearCapsules } from "../render/cutout";
import { heroSilhouette } from "../core/seethrough";
import { restoreSky } from "../world/buildings";
import { SUN, BOUNCE } from "../render/stage";
import * as THREE from "three";
import { G, V } from "../core/state";
import { sfx, factoryHum, stopFactoryHums } from "../core/audio";
import { type HumKind } from "../core/audio-mix";
import { createRig } from "../actors/rig";
import { createKingpin } from "../combat/kingpin";
import { createGunFx } from "../combat/gunfx";
import { save } from "../core/save";
import { floatText, burst, initFx, updateFx, popIn } from "../../fx";
import { U, CLOUD } from "../render/shading";
import { PLAYER } from "../combat/weapons";
import { iconHtml } from "../ui/itemicon";
import { itemDef } from "../loot/items";
import { lootOpen, lootSwallowsInteract } from "../ui/lootview";
import { AREA, STARTERS, SPAWN, cellsOf, centreOf, defOf, has, powered } from "./facilities";
import {
  animateFacilities,
  closeBuild,
  buildOpen,
  stepBuild,
  placeBuildCamera,
  choose,
  confirmAt,
  startMove,
  packSelected,
  buildState,
} from "./basebuild";
import { POD_DOOR_OPEN, POD_GAUGE_REST } from "./dispatch";
import { deploy, type DeployRequest } from "../core/deployment";
import { arrivalPending, markArrived, unlocked } from "../core/quests";
import {
  initVault,
  poseNpcs,
  stepNpcs,
  npcBlockers,
  openNpc,
  openQuestLog,
  setExtras,
  clearBarks,
  runStoryQueue,
  checkWagerWin,
  playArrival,
  stepArrival,
  finishArrival,
  arrivalPlaying,
} from "../story/vault";
import { trackerHtml } from "../story/dialogue";
import type { GuideCtx } from "../story/guidance";
import { initEconUi, wagerRowsHtml, sellable, maybeReview } from "./econ-ui";
import { isLine, lineState } from "./factory";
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
import { bindVault } from "./vault-port";
import { Station, alcoveObjs, bunkerScene, objects, pp, room, stations, vel } from "./bunker-state";
import {
  PRICES,
  STOCK,
  VAULT_FILL,
  VAULT_SUN,
  act,
  atFac,
  buildRoom,
  camShot,
  closePanel,
  drawHud,
  facObj,
  money,
  open,
  openBuildMode,
  showPanel,
  sync,
} from "./vault-room";
bunkerScene.background = new THREE.Color("#1d1a17");

export function enterBunker(deploy: (req: DeployRequest) => void, mirror: () => void, summary?: string) {
  const me = localPlayer();
  recoverSurvival(G.save.survival);
  me.useItem = null;
  save(G.save);
  room.onDeploy = deploy;
  room.onMirror = mirror;
  room.launching = false;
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
  bunkerScene.add(me.rig.root);
  me.rig.root.visible = true;
  me.gun.root.visible = false; // holstered at home (the raid shows it each frame)
  me.rig.root.scale.setScalar(1);
  pp.set(SPAWN.x, 0, SPAWN.z);
  vel.set(0, 0, 0);
  room.face = 0;
  me.rig.root.position.copy(pp);
  if (room.pod) {
    room.pod.door.rotation.y = POD_DOOR_OPEN;
    room.pod.gauge.rotation.z = POD_GAUGE_REST;
  }
  sync();
  drawHud();
  checkWagerWin(); // a won wager counts for Sal's "A Hedge Is Not a Betrayal" (story/vault.ts)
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
  me.rig?.root.scale.setScalar(1); // the raid shares the rig: undo the pod's stretch
  // back to the raid's own light (stage.ts SUN and BOUNCE): this used to restore 6 and 1.6, the pre-G1-council fill, so
  // every raid entered from the vault ran brighter-flatter than a raid opened straight from the URL
  const q = new URLSearchParams(location.search);
  U.uCloud.value = gfx.clouds ? CLOUD : 0; // the graphics preset may turn them off
  G.stage.hemi.intensity = Number(q.get("fill") ?? 0.9);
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
  const column = ui.querySelector<HTMLElement>(":scope > .home-right") ?? ui;
  let el = column.querySelector<HTMLElement>(":scope > .q3-track");
  const html = trackerHtml(G.save, homeCtx());
  if (!el) {
    el = document.createElement("div");
    el.className = "q3-track home";
    column.appendChild(el);
  }
  if (el.innerHTML !== html) el.innerHTML = html;
  el.style.display = html ? "" : "none";
}
/** Tab, or the pad's View (stepBunker): the job log opens, or closes if it is open. False when it can't now */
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
/** keep the player out of occupied cells and inside the vault floor (radius 0.35) */
function collide() {
  const R = 0.35;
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
  const me = localPlayer();
  updateSurvivalHud(
    document.querySelector(".home-supplies .survival-hud"),
    G.save.survival,
    prefs.survivalNumbers !== false,
  );
  stepSupplies(dt);
  const i = me.intent;
  G.time += dt;
  U.uTime.value = G.time;
  if (room.launching) return;
  if (buildOpen()) {
    stepBuild(dt);
    tutorialHome(dt, 0, { sprint: false, roll: false }, tutTargets(), true);
    return;
  }
  if (lootOpen() || lootSwallowsInteract()) return; // the locker (ui/lootview.ts) owns Esc and E while open
  if (document.querySelector("#ui > .ov3")) return; // a roll or a lockbox reveal owns the keys (home/econ-ui.ts)
  if (i.jobs) toggleJobLog();
  if (room.panel) {
    stepNpcs(dt, pp, true);
    tutorialHome(dt, 0, { sprint: false, roll: false }, tutTargets(), true);
    if (i.esc || (i.interact && !G.input.nav.confirm)) {
      closePanel();
      sfx("ui");
    }
    return;
  } // the pad's A presses the panel's buttons (ui/menunav.ts)
  tutorialCheck(); // pay a finished step first, so Barney's panel opens on the newest lines, not a stale step
  if (barneyPending().length) {
    const lines = barneyPending();
    clearBarneyPending();
    openNpc("barney", lines);
    return;
  } // Barney has something to say (story/tutorial.ts)
  if (arrivalPlaying()) return stepArrival(dt); // someone is moving in (story/vault.ts)
  const due = arrivalPending(G.save);
  if (due) return startArrival(due);
  if (panelPlaying()) return; // the panel behind the armchair is opening (story/plants.ts)
  if (runStoryQueue()) return; // a story beat waiting its turn (story/vault.ts: Dial's last headline)
  if (maybeReview()) return; // a promotion's Performance Review (home/econ-ui.ts) plays once, when no panel is open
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
    open(room.near);
  }
}
/** the E prompt by a station (a "look" plant is a hover label only) */
function promptHtml(s: Station) {
  if (s.id === "look") return `<span>${s.label}</span>`;
  const shop = unlocked(G.save, "flag:salMovedIn") ? "Smuggler Sal: jobs and his shop" : "Smuggler Sal: jobs";
  const panel = s.id === "barney" && panelReady() ? "Look at the wall panel behind the armchair" : s.label;
  return `<kbd>E</kbd> ${s.id === "sal" ? shop : panel}`;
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
function salShopHtml() {
  const sv = G.save;
  if (!sv.salMovedIn) return "";
  // UI v6 phase 2 (less text): each row's small line says only what the item does
  const food = (t: string) =>
    [FOODS[t].energy ? `Energy +${FOODS[t].energy}` : "", FOODS[t].water ? `water +${FOODS[t].water}` : ""]
      .filter(Boolean)
      .join(", ");
  return `<h4>Sal's shop</h4><div class="rows">
    ${["banana", "coconut"]
      .map(
        (type) =>
          `<div class="row"><b>${itemDef(type).name}</b>` +
          `<small>${food(type)}</small>` +
          `<button class="act" data-a="food:buy:${type}">🍌 ${FOODS[type].price}</button></div>`,
      )
      .join("")}
    <div class="row"><b>8 rounds of .45</b><small>You have ${sv.ammo.ammo45}</small><button class="act" data-a="buyAmmo">🍌 ${PRICES.ammo8}</button></div>
    <div class="row"><b>Banana-leaf bandage</b><small>Heals 15, quick</small><button class="act" data-a="buyBandage">🍌 ${PRICES.bandage}</button></div>
    <div class="row"><b>Banana smoothie</b><small>Heals 40, slow</small><button class="act" data-a="buySmoothie">🍌 ${PRICES.smoothie}</button></div>
    ${STOCK.map((r) => (unlocked(sv, r.key) ? `<div class="row"><b>${iconHtml(r.item, 26)} ${r.name}</b><small>${r.small}</small><button class="act" data-a="buyStock:${r.item}">🍌 ${r.price}</button></div>` : "")).join("")}</div>
    ${STOCK.some((r) => !unlocked(sv, r.key)) ? `<div class="dim" style="margin-top:8px">More stock after jobs</div>` : ""}`;
}
function stepSupplies(dt: number): void {
  const me = localPlayer();
  const use = me.useItem;
  if (!use) return;
  if (me.intent.roll || me.intent.esc) {
    me.useItem = null;
    return;
  }
  use.t += dt;
  const status = document.querySelector(".supply-use");
  if (status) status.textContent = `Using ${itemDef(use.id).name}: ${use.t.toFixed(1)}/${use.time}s`;
  if (use.t < use.time) return;
  const result = completeUse(G.save.reserved, use.id, G.save.survival, 100, 100, 1);
  me.useItem = null;
  if (result) {
    save(G.save);
    sfx("heal");
    money();
  }
  if (room.panel?.classList.contains("supplies")) showPanel(suppliesHtml(G.save, false), "supplies");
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
  bindVault({ act, open });
  // Job log (Tab by default; the raid's Tab screen shows the same log beside your pack). J used to open it too, but J
  // is also Shoot's alternate, so it now belongs to Shoot alone (UI v6 build)
  addEventListener("keydown", (e) => {
    if (!bindsTo(e.code, "jobs") || e.repeat) return;
    if (toggleJobLog()) e.preventDefault();
  });
  addEventListener("keydown", (e) => {
    if (!bindsTo(e.code, "build") || e.repeat || G.scene !== "bunker" || G.bot || room.launching) return;
    if (arrivalPlaying()) return; // someone is moving in: build mode waits for the scene (it would freeze it)
    if (buildOpen()) closeBuild();
    else if (!room.panel && !lootOpen()) openBuildMode();
  });
}
