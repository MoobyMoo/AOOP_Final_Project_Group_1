// The vault under Exile Beach (G1.5 rows 17 and 33; research/look/vault/PROGRESSION.md): a big walkable floor that
// starts empty but for the arrival corner: the Banana Express pod and its board, the blueprint desk, the lockers, and
// Uncle Barney in his armchair. People move in as you progress (story/vault.ts playArrival): the Fence's window, Sal's
// desk, Dial's radio desk, each in its alcove. Everything else you build (home/facilities.ts rules, home/basebuild.ts
// models and build mode) for bananas and raid materials: the workbench, shelves and safe-deposit walls, the first-aid
// kiosk, the generator and ammo press, the trophy wall, the market board, the mirror, the factory lines, decor.
// Walk up, press E. No modal menus for walking around (advisor 27); stations open the ui3 ledger plates.
import { suppliesHtml, buyFood } from "./supplies";
import { recoverSurvival } from "../core/survival";
import { completeUse, usefulConsumable } from "../core/consumables";
import { FOODS } from "../core/survival-data";
import { survivalHtml, updateSurvivalHud } from "../ui/survival-hud";
import { prefs } from "../core/prefs";
import { bindsTo } from "../core/bindings";
import { clearCapsules } from "../render/cutout";
import { heroSilhouette } from "../core/seethrough";
import { mountScrollCues } from "../ui/scrollcue";
import { restoreSky } from "../world/buildings";
import { SUN, BOUNCE } from "../render/stage";
import { blob, dynamicDecals, setDecalSurface } from "../world/decals";
import { attachmentDef } from "../loot/attachments";
import { refreshGun } from "../combat/gunstats";
import { AMMO_BUNDLE } from "../combat/calibers";
import { itemType } from "../loot/instances";
import { countItems, extractUnits, unitKeys } from "../loot/stacks";
import * as THREE from "three";
import { G, V } from "../core/state";
import { own, randomId } from "../loot/instances";
import { sfx, factoryHum, stopFactoryHums, type HumKind } from "../core/audio";
import { createRig } from "../actors/rig";
import { createKingpin, createGunFx } from "../combat/kingpin";
import { commitSave, save } from "../core/save";
import { floatText, burst, initFx, updateFx, popIn, squash, tween, easeInOut } from "../../fx";
import { U, CLOUD } from "../render/shading";
import { PLAYER } from "../combat/weapons";
import { iconHtml } from "../ui/itemicon";
import { itemDef, PRICES as LOOT_PRICES } from "../loot/tables";
import { equipDef } from "../loot/equipment";
import { sellEquip, repairAll } from "../loot/equipment-actions";
import { repairBill } from "../ui/equipui";
import { openLoot, closeLoot, lootOpen, lootSwallowsInteract } from "../ui/lootview";
import {
  AREA,
  STARTERS,
  SPAWN,
  RECIPES,
  ALCOVES,
  canCraft,
  cellsOf,
  centreOf,
  craft,
  defOf,
  has,
  walkBlocked,
  openAlcoves,
  powered,
  rotFoot,
  stashCapacity,
  stashUsed,
  levelOf,
  levelUp,
  recipesAt,
  repairFactor,
  togglePin,
  type StationId,
  type FacilityId,
} from "./facilities";
import { keptLineHtml, levelRowHtml, marketPanelHtml, shelfPanelHtml } from "./vaultpanels";
import {
  buildVault,
  facilityModel,
  animateFacilities,
  LAMPS,
  openBuild,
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
import {
  makePod,
  makeBoard,
  destinationsHtml,
  confirmHtml,
  showCurtain,
  POD_DOOR_OPEN,
  POD_GAUGE_REST,
  type Pod,
  type Board,
} from "./dispatch";
import { deploy, destOf, type DeployRequest } from "../core/deployment";
import { arrived, arrivalPending, grantArrivals, markArrived, unlocked, wantedItems, type NpcId } from "../core/quests";
import { menuClosed } from "../ui/menubar";
import {
  initVault,
  syncNpcs,
  poseNpcs,
  stepNpcs,
  npcBlockers,
  openNpc,
  openQuestLog,
  questAct,
  setExtras,
  clearBarks,
  queueStory,
  runStoryQueue,
  showHeadline,
  afterSale,
  checkWagerWin,
  playArrival,
  stepArrival,
  finishArrival,
  arrivalPlaying,
  stationWaiting,
} from "../story/vault";
import { dialogueHtml } from "../story/dialogue";
import { trackerHtml } from "../story/dialogue";
import { mountDialogue } from "../story/typewriter";
import type { GuideCtx } from "../story/guidance";
import { credit, debit } from "../core/wallet";
import { marketPrice } from "../loot/market";
import {
  initEconUi,
  titleChipHtml,
  marketBoardHtml,
  linePanelHtml,
  wagerRowsHtml,
  lockboxRowsHtml,
  fenceCell,
  sellable,
  maybeReview,
} from "./econ-ui";
import { isLine, lineOf, lineState, trayBatches } from "./factory";
import { showTray } from "./factory-models";
import {
  tutorialHome,
  tutorialAct,
  tutorialCheck,
  tutorialLeaveVault,
  barneyPending,
  clearBarneyPending,
  type VaultTargets,
} from "../story/tutorial";
import { isLockerItem } from "../core/settlement";
import { syncPlants, panelReady, playPanel, panelPlaying } from "../story/plants";
import { gfx } from "../render/graphics";
import { localPlayer } from "../core/players";

export const bunkerScene = new THREE.Scene();
bunkerScene.background = new THREE.Color("#1d1a17");
// prices from Sol's economy sim (loot/tables.ts PRICES; gate: a median first raid buys one upgrade, all three take 4
// raids)
export const PRICES = {
  mag: LOOT_PRICES.upgrades.mag,
  pack: LOOT_PRICES.upgrades.pack,
  heart: LOOT_PRICES.upgrades.heart,
  ammo8: LOOT_PRICES.ammo8,
  bandage: LOOT_PRICES.bandage,
  smoothie: LOOT_PRICES.smoothie,
};
/** a place you can press E at: a starter fixture or a built facility. rect = its footprint in world space */
export type Station = {
  id: StationId;
  x: number;
  z: number;
  label: string;
  rect: { x0: number; x1: number; z0: number; z1: number };
  uid?: number;
  npc?: NpcId;
};
export const stations: Station[] = [];

// ---------------------------------------------------------------- the room and what stands in it
let built = false,
  pod: Pod | null = null,
  board: Board | null = null;
const objects = new Map<number, THREE.Object3D>(),
  trophies = new THREE.Group();
/** the stations of who has moved in, by alcove id (PROGRESSION.md section 2) */
const alcoveObjs = new Map<string, THREE.Object3D>();
let blocked = new Set<string>();
const rectOf = (def: { w: number; d: number }, x: number, z: number, r: number) => {
  const c = centreOf(def, x, z, r),
    f = rotFoot(def.w, def.d, r);
  return { x0: c.x - f.w / 2, x1: c.x + f.w / 2, z0: c.z - f.d / 2, z1: c.z + f.d / 2 };
};
function placeObj(o: THREE.Object3D, def: { w: number; d: number }, x: number, z: number, r: number) {
  const c = centreOf(def, x, z, r);
  o.position.set(c.x, 0, c.z);
  o.rotation.y = (r * Math.PI) / 2;
}
export function buildRoom() {
  if (built) return;
  built = true;
  buildVault(bunkerScene);
  bunkerScene.add(trophies);
  for (const s of STARTERS) {
    let o: THREE.Object3D;
    if (s.id === "pod") {
      pod = makePod();
      o = pod.root;
    } else if (s.id === "board") {
      board = makeBoard();
      o = board.root;
    } else o = facilityModel(s.id);
    placeObj(o, s, s.x, s.z, s.r);
    o.userData.starter = true;
    bunkerScene.add(o);
  }
}
/** the alcoves' stations: there for who has moved in, hidden until its owner walks up to it */
function syncAlcoves(open: readonly (typeof ALCOVES)[number][]) {
  for (const a of ALCOVES) {
    let o = alcoveObjs.get(a.id);
    if (!open.includes(a)) {
      o?.removeFromParent();
      continue;
    }
    if (!o) {
      o = facilityModel(a.id);
      o.userData.alcove = a.id;
      alcoveObjs.set(a.id, o);
    }
    if (!o.parent) bunkerScene.add(o);
    placeObj(o, a, a.x, a.z, a.r);
    o.visible = !stationWaiting(a.id);
  }
}
/** rebuild the facility objects, the alcoves of who has moved in, stations, collision cells and fixtures */
function sync() {
  if (grantArrivals(G.save).length) save(G.save); // someone is due to move in (core/quests.ts): their scene plays next
  const open = openAlcoves(G.save);
  syncAlcoves(open);
  const items = G.save.base.items,
    live = new Set(items.map((i) => i.uid));
  for (const [uid, o] of objects)
    if (!live.has(uid)) {
      o.removeFromParent();
      objects.delete(uid);
    }
  for (const it of items) {
    const def = defOf(it.def)!;
    let o = objects.get(it.uid);
    if (!o || o.userData.def !== it.def) {
      o?.removeFromParent();
      o = facilityModel(it.def);
      o.userData.def = it.def;
      objects.set(it.uid, o);
      bunkerScene.add(o);
    }
    placeObj(o, def, it.x, it.z, it.r);
  }
  stations.length = 0;
  for (const s of STARTERS) {
    const c = centreOf(s, s.x, s.z, s.r);
    stations.push({ id: s.station, x: c.x, z: c.z, label: s.label, rect: rectOf(s, s.x, s.z, s.r) });
  }
  for (const a of open) {
    if (stationWaiting(a.id)) continue;
    const c = centreOf(a, a.x, a.z, a.r);
    stations.push({ id: a.station, x: c.x, z: c.z, label: a.label, rect: rectOf(a, a.x, a.z, a.r), npc: a.npc });
  }
  for (const it of items) {
    const d = defOf(it.def)!;
    if (!d.station) continue;
    const c = centreOf(d, it.x, it.z, it.r);
    stations.push({ id: d.station, x: c.x, z: c.z, label: d.label!, rect: rectOf(d, it.x, it.z, it.r), uid: it.uid });
  }
  blocked = walkBlocked(G.save);
  refreshFixtures();
  board?.refresh(G.save);
  // the cast (story/vault.ts): at their facilities, or free-standing with a talk station
  syncNpcs(bunkerScene, facObj, stations);
  // the story bible's vault plants (story/plants.ts): the panel, hooks, paper, rack
  syncPlants(bunkerScene, facObj, stations);
  contactShades();
}
// Contact shade under every station and starter (G1.5 council fix round, track C: the judges found the bench, the
// generator and the desk feet weakly seated on the pale tiles, v03b/v03c). One soft decal per footprint, the same
// tint-blend decals as the raid's (world/decals.ts): about 20% darker at the contact line, fading out 0.25 u past the
// footprint. One mesh, rebuilt when the layout changes.
let shades: THREE.Mesh | null = null;
/** the vault's key and fill (G1.5 council track C: "a modest directional-to-fill contrast"; was 2.2 and 1.2-1.35, which
 *  lit the room evenly so stations sat flat on the tiles). ?vsun= and ?vfill= override */
const VQ = new URLSearchParams(location.search),
  VAULT_SUN = Number(VQ.get("vsun") ?? 2.8),
  VAULT_FILL = Number(VQ.get("vfill") ?? 1.0);
const box = new THREE.Box3();
function contactShades() {
  shades?.removeFromParent();
  shades?.geometry.dispose();
  const list: THREE.Object3D[] = [...objects.values(), ...[...alcoveObjs.values()].filter((o) => o.parent)];
  for (const o of bunkerScene.children) if (o.userData.starter) list.push(o);
  setDecalSurface(() => 0);
  shades = dynamicDecals(() => {
    for (const o of list) {
      if (!o.visible) continue;
      box.setFromObject(o);
      if (box.isEmpty() || box.max.y < 0.15) continue;
      const hx = (box.max.x - box.min.x) / 2,
        hz = (box.max.z - box.min.z) / 2;
      if (hx > 6 || hz > 6) continue;
      const cx = (box.max.x + box.min.x) / 2,
        cz = (box.max.z + box.min.z) / 2,
        m = 0.25;
      blob(cx, cz, {
        rx: hx + m,
        rz: hz + m,
        pow: 4,
        k: 0.24,
        core: Math.min(0.9, Math.min(hx / (hx + m), hz / (hz + m))),
      });
    }
  });
  if (shades) {
    shades.name = "contactShades";
    bunkerScene.add(shades);
  }
}
/** a station's scene object: an alcove's (someone moved in) or a built facility's */
function facObj(id: string) {
  const al = alcoveObjs.get(id);
  if (al?.parent) return al;
  const it = G.save.base.items.find((i) => i.def === id);
  return it ? (objects.get(it.uid) ?? null) : null;
}
function refreshFixtures() {
  const s = G.save,
    bench = facObj("bench"),
    sal = facObj("sal");
  const show = (o: THREE.Object3D | null, name: string, on: boolean) => {
    const f = o?.getObjectByName(name);
    if (f) f.visible = on;
  };
  show(bench, "fx_mag", s.upgrades.mag > 0);
  show(bench, "fx_pack", s.upgrades.pack > 0);
  show(bench, "fx_heart", s.upgrades.heart > 0);
  show(sal, "neon", s.salMovedIn);
  // the radio desk's lamp glows once the Radio Operator is in (story/vault.ts places him)
  const radio = facObj("radio")?.getObjectByName("radio_lamp");
  if (radio) radio.visible = true;
  // trophies on the wall's shelf slots
  trophies.clear();
  const wall = facObj("trophy");
  if (wall) {
    wall.updateMatrixWorld(true);
    const slots: THREE.Vector3[] = [];
    wall.traverse((o) => {
      if (/^slot\d$/.test(o.name)) slots.push(o.getWorldPosition(new THREE.Vector3()));
    });
    // a hair in front of the shelf back
    const fwd = new THREE.Vector3(Math.sin(wall.rotation.y), 0, Math.cos(wall.rotation.y)).multiplyScalar(0.12);
    s.trophies.forEach((t, i) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: iconTex(itemDef(t).icon) }));
      sp.scale.setScalar(0.55);
      const at = slots[i % Math.max(1, slots.length)] ?? wall.position.clone().setY(1.2);
      sp.position
        .copy(at)
        .add(fwd)
        .setY(at.y + 0.3);
      trophies.add(sp);
    });
  }
  // factory lines: the output tray fills with what's waiting (home/factory-models.ts tray_slot0..5)
  for (const it of s.base.items)
    if (isLine(it.def)) {
      const o = objects.get(it.uid),
        def = lineOf(it.def)!;
      if (o) showTray(o, trayBatches(def, lineState(s, it.def)));
    }
  // the generator switches on the second bank of ceiling lamps
  const on = powered(s);
  for (const l of LAMPS) {
    const live = l.userData.bank === 0 || on;
    l.visible = live;
    (l.userData.bulb as THREE.Mesh).visible = live;
  }
  G.stage.hemi.intensity = on ? VAULT_FILL * 1.12 : VAULT_FILL;
}
function iconTex(icon: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 96;
  const x = c.getContext("2d")!;
  x.font = "72px serif";
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(icon, 48, 52);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------------------------------------------------------------- the home visit
let panel: HTMLDivElement | null = null,
  onDeploy: (req: DeployRequest) => void = () => {},
  onMirror: () => void = () => {};
const pp = new THREE.Vector3(),
  vel = new THREE.Vector3();
let face = 0,
  launching = false,
  lift = 0,
  squish = 1;
export function enterBunker(deploy: (req: DeployRequest) => void, mirror: () => void, summary?: string) {
  const me = localPlayer();
  recoverSurvival(G.save.survival);
  me.useItem = null;
  save(G.save);
  onDeploy = deploy;
  onMirror = mirror;
  launching = false;
  lift = 0;
  squish = 1;
  buildRoom();
  initVault({ show: showPanel, close: closePanel, refresh: () => sync(), money });
  setExtras({ sal: () => wagerRowsHtml() + salShopHtml() });
  trackT = 0;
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
  face = 0;
  me.rig.root.position.copy(pp);
  if (pod) {
    pod.door.rotation.y = POD_DOOR_OPEN;
    pod.gauge.rotation.z = POD_GAUGE_REST;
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
  squish = 1;
  lift = 0;
  me.rig?.root.scale.setScalar(1); // the raid shares the rig: undo the pod's stretch
  // back to the raid's own light (stage.ts SUN and BOUNCE): this used to restore 6 and 1.6, the pre-G1-council fill, so
  // every raid entered from the vault ran brighter-flatter than a raid opened straight from the URL
  const q = new URLSearchParams(location.search);
  U.uCloud.value = gfx.clouds ? CLOUD : 0; // the graphics preset may turn them off
  G.stage.hemi.intensity = Number(q.get("fill") ?? 0.9);
  G.stage.sun.intensity = Number(q.get("sun") ?? SUN);
  G.stage.bounce.intensity = Number(q.get("bounce") ?? BOUNCE);
}
function drawHud() {
  const me = localPlayer();
  const ui = document.getElementById("ui")!;
  ui.innerHTML = `<div class="home-top"><div class="place"><b>The Vault</b><span>Under Exile Beach</span></div><span class="home-chips">${titleChipHtml()}<span class="home-stash num" title="Stash slots used">Stash <b>${stashUsed(G.save)}</b>/${stashCapacity(G.save)}</span><span class="home-money">🍌 <b>${G.save.money}</b></span></span></div><div class="hud-prompt" id="hp"></div>
    ${marketBoardHtml()}
    <div class="home-right"><div class="home-supplies"><div class="survival-hud">${survivalHtml()}</div>
    <button data-supplies>Prepare supplies</button></div></div>
    <div class="home-hint"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> walk &nbsp;<kbd>E</kbd> use &nbsp;<kbd>B</kbd> build</div>`;
  ui.querySelector("[data-supplies]")?.addEventListener("click", () => {
    showPanel(suppliesHtml(G.save, !!me.useItem), "supplies");
  });
  updateSurvivalHud(ui.querySelector(".survival-hud"), G.save.survival, prefs.survivalNumbers !== false);
}
function money() {
  const el = document.querySelector(".home-money b");
  if (el) el.textContent = String(G.save.money);
  const tc = document.querySelector(".home-title");
  if (tc) tc.outerHTML = titleChipHtml();
  const st = document.querySelector(".home-stash");
  if (st) st.innerHTML = `Stash <b>${stashUsed(G.save)}</b>/${stashCapacity(G.save)}`;
}
const BRK = `<i class="brk tl"></i><i class="brk tr"></i><i class="brk bl"></i><i class="brk br"></i>`;
// UI v3: every station is the same pinstripe plate as the raid screens (brass brackets, tie stripe under the title)
function showPanel(html: string, cls = "") {
  closePanel();
  panel = document.createElement("div");
  panel.className = "panel " + cls;
  // UI v6 screens (dialogue, job log, payout slip) bring their own layer and need no frame or "Esc to close" line;
  // the station plates keep the ui3 frame until phase 3
  const v6 = /\bv6\b/.test(cls);
  const body = v6 ? html : BRK + html.replace("</header>", `</header><div class="tie"></div>`);
  panel.innerHTML = body + (v6 ? "" : `<div class="foot"><kbd>E</kbd> or <kbd>Esc</kbd> to close</div>`);
  document.getElementById("ui")!.appendChild(panel);
  panel.style.pointerEvents = "auto";
  panel.querySelectorAll<HTMLButtonElement>("button[data-a]").forEach((b) => (b.onclick = () => act(b.dataset.a!)));
  panel.querySelectorAll<HTMLButtonElement>("button[data-close]").forEach(
    (b) =>
      (b.onclick = () => {
        closePanel();
        sfx("ui");
      }),
  );
  mountDialogue(panel); // the giver's lines, a page at a time (story/typewriter.ts)
  mountScrollCues(panel); // a side panel taller than the screen says it scrolls (ui/scrollcue.ts)
}
function closePanel() {
  const part = panel?.classList.contains("qlog")
    ? ((panel.dataset.part as "jobs" | "notes" | undefined) ?? "jobs")
    : null;
  panel?.remove();
  panel = null;
  closeLoot();
  if (part) menuClosed(part);
}
function openBuildMode() {
  closePanel();
  vel.set(0, 0, 0);
  openBuild({
    scene: bunkerScene,
    objects,
    sync: () => {
      sync();
      money();
    },
    money,
    exit: () => {
      drawHud();
    },
  });
  document.querySelector(".home-tip")?.remove();
}
/** the job tracker line under the money chip (story/dialogue.ts trackerHtml), refreshed a few times a second */
let trackT = 0;
function trackerTick(dt: number) {
  if ((trackT -= dt) > 0) return;
  trackT = 0.25;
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
  if (G.scene !== "bunker" || G.bot || launching || buildOpen() || lootOpen()) return false;
  if (arrivalPlaying()) return false; // the job log waits for a move-in scene
  if (panel?.classList.contains("qlog")) {
    closePanel();
    sfx("ui");
  } else if (!panel) {
    openQuestLog();
    sfx("ui");
  }
  return true;
}
let near: Station | null = null;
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
        if (!blocked.has(`${cx},${cz}`)) continue;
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
let dashCd = 0;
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
  if (launching) return;
  if (buildOpen()) {
    stepBuild(dt);
    tutorialHome(dt, 0, { sprint: false, roll: false }, tutTargets(), true);
    return;
  }
  if (lootOpen() || lootSwallowsInteract()) return; // the locker (ui/lootview.ts) owns Esc and E while open
  if (document.querySelector("#ui > .ov3")) return; // a roll or a lockbox reveal owns the keys (home/econ-ui.ts)
  if (i.jobs) toggleJobLog();
  if (panel) {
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
  dashCd -= dt;
  if (i.roll && dashCd <= 0) {
    dashCd = 0.6;
    const d = moving ? mv.clone().normalize() : new THREE.Vector3(Math.sin(face), 0, Math.cos(face));
    vel.addScaledVector(d, PLAYER.speed * 1.8);
    sfx("dash");
  }
  pp.addScaledVector(vel, dt);
  collide();
  tutorialHome(dt, Math.hypot(pp.x - was.x, pp.z - was.z), { sprint: i.sprint, roll: i.roll }, tutTargets(), false);
  if (vel.lengthSq() > 0.1) face = Math.atan2(vel.x, vel.z);
  near = stations.reduce<Station | null>(
    (b, s) => (rectDist(s.rect, pp) < 1.15 && (!b || rectDist(s.rect, pp) < rectDist(b.rect, pp)) ? s : b),
    null,
  );
  const hp = document.getElementById("hp");
  if (hp) {
    hp.innerHTML = near ? promptHtml(near) : "";
    hp.classList.toggle("on", !!near);
  }
  if (near && i.interact) {
    sfx("ui");
    open(near);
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
/** the camera's close shot: a focus, a distance and a pitch (degrees), blended in by w 0..1 (home/econ-ui.ts) */
// yaw (radians) null = keep the vault's
const camShot = { w: 0, focus: new THREE.Vector3(), dist: 3, pitch: 45, yaw: null as number | null };
export function renderBunker(dt: number) {
  const me = localPlayer();
  me.rig.root.position.copy(pp);
  me.rig.root.position.y += lift;
  me.rig.root.rotation.y = face;
  me.rig.root.scale.set(1 / Math.sqrt(squish), squish, 1 / Math.sqrt(squish));
  me.rig.pose({
    time: G.time,
    speed: launching ? 0 : vel.length(),
    moveYaw: face,
    faceYaw: face,
    action: !launching && vel.lengthSq() > 0.1 ? "run" : "idle",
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
  const f = (launching ? new THREE.Vector3(0, 0, -9.5) : pp.clone()).setY(0.5).add(V(0, -1.2)),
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
const head = (title: string, sub = "") => `<header><h2>${title}</h2>${sub ? `<small>${sub}</small>` : ""}</header>`;
const cell = (i: string) =>
  `<div class="cell" style="--rar:var(--rar-${itemDef(i).rarity})" title="${itemDef(i).name}">${iconHtml(i, 54)}<span class="v">${itemDef(i).value}</span></div>`;
function open(s: Station) {
  const sv = G.save;
  if (s.id === "deploy") return showPanel(destinationsHtml(sv), "dest");
  if (s.id === "blueprints") return openBuildMode();
  if (s.id === "locker") return openLocker();
  if (s.id === "trophies")
    return showPanel(`${head("Trophy wall", `${sv.raids} raids`)}${sv.trophies.length ? `<div class="grid">${sv.trophies.map(cell).join("")}</div>` : `<p class="dim">Nothing yet. Bring home something legendary.</p>`}
    <div class="stats" style="margin-top:12px"><div class="stat"><b>${sv.stats.extracts}</b><span>made it home</span></div><div class="stat"><b>${sv.stats.bonkOuts}</b><span>bonked</span></div><div class="stat"><b>🍌 ${sv.stats.best}</b><span>best haul</span></div></div>`);
  if (s.id === "talk" && s.npc) return openNpc(s.npc); // a free-standing NPC (story/vault.ts)
  if (s.id === "radio") return openNpc("radio");
  if (s.id === "barney" && panelReady()) {
    closePanel();
    playPanel(camShot, (lines) => {
      sync();
      money();
      drawHud();
      openNpc("barney", lines);
      queueStory(() => showHeadline());
    });
    return;
  } // Follow the Crate's last step
  if (s.id === "barney") return openNpc("barney"); // Uncle Barney's armchair corner
  if (s.id === "look") return; // a hover label (story/plants.ts)
  if (s.id === "sell") {
    tutorialAct("fence"); // Barney's "Open a Window": say hello
    return showPanel(sellHtml(sv));
  }
  if (s.id === "bench") return showPanel(benchHtml());
  if (s.id === "mirror") return act("look");
  if (s.id === "market") return showPanel(marketPanelHtml());
  if (s.id === "shelf") return showPanel(shelfPanelHtml(sv));
  if (s.id === "line") {
    const def = sv.base.items.find((it) => it.uid === s.uid)?.def;
    if (def && isLine(def)) return showPanel(linePanelHtml(def), "line");
    return;
  }
  if (s.id === "sal") return openNpc("sal"); // Sal's jobs, then his shop (salShopHtml, below the jobs)
  if (s.id === "med" || s.id === "press") return showPanel(craftHtml(s.id));
  if (s.id === "stash")
    return showPanel(`${head("Safe-deposit wall", `${stashUsed(sv)} of ${stashCapacity(sv)} slots used`)}<p class="quote">"Every box has a key. Most of them are yours."</p>
    <div class="stats"><div class="stat"><b>${sv.reserved.length}</b><span>loot waiting</span></div><div class="stat"><b>${sv.locker.length}</b><span>gear in the locker</span></div><div class="stat"><b>${stashCapacity(sv)}</b><span>slots</span></div></div>
    <p class="dim">Crafting and Sal's shop stop when the stash is full. Each safe-deposit wall adds 12 slots, the
    supply shelves 8 a level. ${sv.delivery?.length ?? 0} owned items wait safely in delivery and arrive automatically
    when space opens.</p>`);
  if (s.id === "generator")
    return showPanel(
      `${head("Vault generator", "running")}<p class="quote">"Don't touch the red one."</p><p>It powers the ammo press and the second bank of ceiling lamps.${has(sv, "press") ? " The press is running." : " Build the Coin-Op Ammo Press to use the power."}</p>`,
    );
}
/** the Fence's counter: what you can sell at today's prices, what a job or your pinned plan kept back (the pain
 *  research: no silent sale of needed materials, DUCKOV_PLAYER_PAIN.md F1), lockboxes and spare gear */
function sellHtml(sv: typeof G.save) {
  const items = sellable(sv),
    v = items.reduce((a, i) => a + marketPrice(sv, i), 0);
  const total = `<div class="total"><span>Stash value at today's prices</span><b>🍌 ${v}</b></div>`;
  const sell = `<div class="actions"><button data-a="sellAll">Sell spare loot for 🍌 ${v}</button></div>`;
  const none = `<p class="dim">Nothing to sell. Go get some loot.</p>`;
  const grid = items.length ? `<div class="grid">${items.map(fenceCell).join("")}</div>${total}${sell}` : none;
  const extras = keptLineHtml(sv) + lockboxRowsHtml() + gearSaleHtml();
  return `${fenceHead(`${countItems(items)} items in your stash`)}${grid}${extras}`;
}
/** the Fence's window: his dialogue head (portrait, name, a line keyed to your progress) over the sell counter */
const fenceHead = (sub: string) =>
  dialogueHtml("fence", G.save, { lines: undefined }).replace(
    /<header>[\s\S]*?<\/header>/,
    `<header><h2>The Fence</h2><small>${sub}</small></header>`,
  );
/** Sal's shop rows (under his jobs once he's moved in). Stock grows with his and the Radio Operator's jobs
 *  (SYSTEMS_PORT E01: quest-unlocked stock): first-aid kits, then hard hats */
const STOCK = [
  {
    key: "stock:firstaid",
    item: "firstaid",
    price: 60,
    name: "Jungle first-aid kit",
    small: "Heals a lot. Dial told me to stock it",
  },
  {
    key: "stock:hardhat",
    item: "hardhat",
    price: 90,
    name: "Hard hat",
    small: "Head armor 1.5. Lifted off the foreman's payroll",
  },
  // G1.5 row 51: parts and guns earned through jobs (priced above what the Fence pays: no buy-and-flip)
  {
    key: "stock:att_sight_holo",
    item: "att_sight_holo",
    price: shopPrice("att_sight_holo"),
    name: "Banana Dot Sight",
    small: "A red-dot sight. The Rum Runners trade them for flares",
  },
  {
    key: "stock:att_muzzle_comp",
    item: "att_muzzle_comp",
    price: shopPrice("att_muzzle_comp"),
    name: "Peel Compensator",
    small: "Less kick. Off Knucklebark's armoury",
  },
  {
    key: "stock:peel_sprayer",
    item: "peel_sprayer",
    price: shopPrice("peel_sprayer"),
    name: "Peel Sprayer",
    small: "The Peel Gang's SMG. Dial heard where they keep the spares",
  },
  {
    key: "stock:hostile_takeover",
    item: "hostile_takeover",
    price: shopPrice("hostile_takeover"),
    name: "Hostile Takeover (blueprint)",
    small: "Sal's gunsmith makes one to order. Heavy, loud, on-brand",
  },
];
function shopPrice(id: string) {
  return Math.max(40, Math.round((itemDef(id).value * 1.5) / 10) * 10 + 20);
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
function craftHtml(at: "med" | "press") {
  const sv = G.save,
    recipes = recipesAt(sv, at); // a levelled-up recipe replaces the one it improves
  const rows = recipes
    .map((r) => {
      const can = canCraft(sv, r);
      const need = Object.entries(r.inputs)
        .map(([id, n]) => `${n} ${itemDef(id).name} (${countItems(sv.reserved, id)} in stash)`)
        .join(", ");
      const wanted = Object.keys(r.inputs).some((id) => wantedItems(sv).includes(id)) ? ". A job needs this too" : "";
      return `<div class="row"><b>${r.out === "ammo" ? "🔸" : iconHtml(r.out, 26)} ${r.name}</b><small>From ${need}${wanted}${can.ok ? "" : `. ${can.reason}`}</small><button class="act" data-a="craft:${r.id}" ${can.ok ? "" : "disabled"}>Make</button></div>`;
    })
    .join("");
  const lv = `Level ${levelOf(sv, at)}`,
    list = `<div class="rows">${rows}${levelRowHtml(sv, at)}</div>`;
  if (at === "med") {
    const quote = `<p class="quote">"Wrap it tight. Drink it slow."</p>`;
    const foot = `<p class="dim" style="margin-top:10px">Heals you make wait in the stash; up to three come along on
      the next raid.</p>`;
    return `${head("First-aid kiosk", `${lv} · ${stashUsed(sv)}/${stashCapacity(sv)} stash`)}${quote}${list}${foot}`;
  }
  const quote = `<p class="quote">"Insert spring. Pull lever. Count to eight."</p>`;
  const carry = `You carry ${sv.ammo.ammo45} rounds of .45 into the next raid.`;
  const foot = `<p class="dim" style="margin-top:10px">${carry}</p>`;
  return `${head("Coin-op ammo press", `${lv} · ${powered(sv) ? "powered" : "no power"}`)}${quote}${list}${foot}`;
}
/** the locker (G1-23): the shared loot screen (ui/lootview.ts) with the locker as the target: what you wear on the
 *  left, stored gear on the right, the leather tag in the middle. Double-click or drag to swap. */
function openLocker() {
  closePanel();
  // your look changes at the Dressing Mirror, a build (PROGRESSION.md section 3)
  const look = {
    label: "Change your look",
    run: () => {
      closeLoot();
      act("look");
    },
  };
  const actions = has(G.save, "mirror") ? [look] : [];
  const sub = "Found gear comes home here";
  openLoot({ name: "Locker", items: G.save.locker, search: null, kind: "locker", sub, actions });
}
function gearSaleHtml() {
  const rows = G.save.locker
    .map((inst, i) => ({ inst, i, d: equipDef(inst), a: attachmentDef(inst) }))
    .filter((r) => (r.d && !r.d.bound) || r.a);
  if (!rows.length) return "";
  return `<h4 style="margin:16px 0 8px">Spare gear from your locker</h4><div class="rows">${rows
    .map(({ inst, i }) => {
      const d = itemDef(inst);
      return `<div class="row"><b>${iconHtml(inst, 26)} ${d.name}</b><small>${detailsLine(inst)}</small><button class="act" data-a="sellGear:${i}">🍌 ${d.value}</button></div>`;
    })
    .join("")}</div>`;
}
const detailsLine = (inst: string) => {
  const c = /#(\d+)/.exec(inst);
  return c ? `Condition ${c[1]}%: worth less when worn` : "Like new";
};
function repairRow() {
  const bill = Math.ceil(repairBill(G.save.gear, G.save.locker) * repairFactor(G.save));
  return `<div class="row"><b>Patch up your gear</b><small>${bill ? "Repairs every worn and stored piece to full condition" : "All your gear is in top shape"}</small>${bill ? `<button class="act" data-a="repairAll" ${G.save.money < bill ? "disabled" : ""}>🍌 ${bill}</button>` : `<em class="act">Done</em>`}</div>`;
}
/** one upgrade row at the workbench: what it does and its price, or Done */
function upgradeRow(k: "mag" | "pack" | "heart", name: string, desc: string) {
  const c = PRICES[k][G.save.upgrades[k]];
  const pay =
    c === undefined
      ? `<em class="act">Done</em>`
      : `<button class="act" data-a="up:${k}" ${G.save.money < c ? "disabled" : ""}>🍌 ${c}</button>`;
  return `<div class="row"><b>${name}</b><small>${desc}</small>${pay}</div>`;
}
const hasExtMag = () =>
  G.save.guns.some((g) => g?.atts.mag && itemType(g.atts.mag) === "att_mag_ext") ||
  G.save.locker.some((i) => itemType(i) === "att_mag_ext");
function benchHtml() {
  const magNote = "A magazine attachment: half as many rounds again (the Kingpin holds 12 instead of 8)";
  const mag = upgradeRow("mag", "Extended Mag", magNote + (hasExtMag() ? ". You already have one" : ""));
  const pack = upgradeRow("pack", "Bigger Pack", "2 more pack slots");
  const heart = upgradeRow("heart", "Banana Breakfast", "25 more max HP");
  const rows = `<div class="rows">${mag}${pack}${heart}${repairRow()}${levelRowHtml(G.save, "bench")}</div>`;
  const lock = `<p class="dim" style="margin-top:10px">🔒 Contraband Carbine arrives with the Smuggler Caves.</p>`;
  return `${head("Workbench", benchSub())}${rows}${lock}`;
}
const benchSub = () => `Level ${levelOf(G.save, "bench")} · 🍌 ${G.save.money} to spend`;
/** where floating text rises for a facility (its object, or the spawn if it isn't built) */
const atFac = (id: string, up = 2.4) => {
  const o = facObj(id);
  return o ? o.position.clone().setY(up) : V(SPAWN.x, SPAWN.z, up);
};

// ---------------------------------------------------------------- leaving: the Banana Express
/** Launch: pay once (core/deployment.ts refuses a second call while one is pending), wait 0.5 s (Duckov's
 *  MapSelectionView delay), then the pod: step in, the door swings shut, the gauge climbs, squash, whoosh up the pipe,
 *  and the curtain. onDeploy (main.ts) builds the raid behind the curtain. */
function launch(id: string, instant = false) {
  const me = localPlayer();
  if (launching) return;
  if (me.useItem) {
    sfx("nope");
    return;
  }
  if (G.save.deployReceipt) {
    sfx("nope");
    floatText("Reload to finish the pending fare refund.", V(0, -9, 2.6), "#ffb648", 22);
    return;
  }
  const outbound = structuredClone(G.save);
  let r: ReturnType<typeof deploy>;
  try {
    r = deploy(id, outbound, (next) => {
      next.deployReceipt = { id: randomId(), paid: destOf(id)!.cost };
      G.save = commitSave(next);
    });
  } catch {
    sfx("nope");
    floatText("Could not save. Fare not paid.", V(0, -9, 2.6), "#ffb648", 22);
    return;
  }
  if (!r.ok) {
    sfx("nope");
    floatText(r.reason, V(0, -9, 2.6), "#ffb648", 22);
    return;
  }
  launching = true;
  panel?.querySelectorAll("button").forEach((b) => (b.disabled = true));
  closePanel();
  money();
  board?.refresh(G.save);
  if (r.req.paid) floatText(`Fare −🍌 ${r.req.paid}`, V(0, -9, 3), "#fff3c4", 24);
  if (instant) {
    onDeploy(r.req);
    return;
  }
  setTimeout(() => podSequence(r.req), 500);
}
function podSequence(req: DeployRequest) {
  const from = pp.clone(),
    into = new THREE.Vector3(0, 0, -11),
    p = pod!;
  sfx("step");
  tween(
    0.45,
    (k) => {
      pp.lerpVectors(from, into, easeInOut(k));
      lift = Math.sin(k * Math.PI) * 0.25 + k * 0.4;
      face = 0;
    },
    () => {
      sfx("door");
      tween(0.25, (k) => {
        p.door.rotation.y = POD_DOOR_OPEN * (1 - k);
        p.gauge.rotation.z = POD_GAUGE_REST - k * 1.2;
      });
      tween(
        0.35,
        (k) => {
          squish = 1 - 0.28 * Math.sin(k * Math.PI * 0.5);
          p.gauge.rotation.z = 0.7 - k * 2.2;
        },
        () => {
          sfx("thunk");
          sfx("dash");
          squash(p.root, 0.08, 0.3);
          G.stage.trauma = 0.3;
          burst(new THREE.Vector3(0, 0.6, -11), 26, "#f3ead6", 1.2);
          tween(
            0.4,
            (k) => {
              squish = 0.72 + k * 0.8;
              lift = 0.4 + k * k * 11;
            },
            () => {
              showCurtain(req.name, destOf(req.destinationId)?.region ?? "");
              setTimeout(() => onDeploy(req), 120);
            },
          );
        },
        0.25,
      );
    },
  );
}
function act(a: string) {
  const me = localPlayer();
  const sv = G.save;
  if (a.startsWith("food:")) return foodAction(a);
  if (a === "deploy") return launch("beach", true); // the pacing bot and old callers: straight to the beach
  if (a.startsWith("deploy:")) return launch(a.slice(7), true);
  if (a === "dests") return showPanel(destinationsHtml(sv), "dest");
  if (a.startsWith("dest:")) {
    sfx("ui");
    return showPanel(confirmHtml(a.slice(5), sv), "dest confirm");
  }
  if (a.startsWith("launch:")) return launch(a.slice(7));
  if (a === "look") {
    closePanel();
    onMirror();
    return;
  }
  if (a.startsWith("craft:")) {
    const ok = craft(sv, a.slice(6));
    if (ok) {
      save(sv);
      sfx("buy");
      money();
      const r = RECIPES.find((q) => q.id === a.slice(6))!;
      const o = facObj(r.at);
      if (o) squash(o, 0.12, 0.25);
      floatText(`+ ${r.name}`, atFac(r.at), "#fff3c4", 24);
    } else sfx("nope");
    open(stations.find((q) => q.id === RECIPES.find((r) => r.id === a.slice(6))?.at)!);
    return;
  }
  if (a.startsWith("sellGear:")) {
    const got = sellEquip(+a.slice(9));
    if (got > 0) {
      sfx("cash");
      money();
      floatText(`+🍌 ${got}`, atFac("fence"), "#ffd84a", 26);
    } else sfx("nope");
    const st = stations.find((q) => q.id === "sell");
    if (st) open(st);
    return;
  }
  if (a === "repairAll") {
    const paid = repairAll(me, repairFactor(sv)); // the workbench's level makes repairs cheaper
    if (paid > 0) {
      sfx("buy");
      money();
      floatText(`Gear repaired: 🍌 ${paid}`, atFac("bench"), "#fff3c4", 24);
    } else sfx("nope");
    const st = stations.find((q) => q.id === "bench");
    if (st) open(st);
    return;
  }
  if (a.startsWith("facup:")) return payLevel(a.slice(6) as FacilityId);
  if (a.startsWith("pin:")) {
    togglePin(sv, a.slice(4));
    save(sv);
    sfx("ui");
    if (near) open(near);
    return;
  }
  if (a === "sellAll") {
    if (!arrived(sv, "fence")) return sfx("nope"); // nobody to sell to until the Fence moves in (first extraction)
    const items = sellable(sv);
    const v = items.reduce((x, i) => x + marketPrice(sv, i), 0);
    extractUnits(sv.reserved, new Set(unitKeys(items)));
    let shown = 0;
    const start = sv.money;
    credit(sv, "sale", v, { in: items });
    save(sv);
    if (items.length) tutorialAct("sell");
    afterSale(v); // Barney's "Cash Is King"; the Fence and the tick (story/vault.ts)
    const tick = () => {
      shown = Math.min(v, shown + Math.max(1, Math.ceil(v / 30)));
      const el = document.querySelector(".home-money b");
      if (el) el.textContent = String(start + shown);
      sfx("cash");
      if (shown < v) setTimeout(tick, 33);
      else money();
    };
    tick();
    closePanel();
    burst(atFac("fence", 1.4), 20, "#ffd84a", 1);
    floatText(`+🍌 ${v}`, atFac("fence"), "#ffd84a", 30);
    return;
  }
  if (a.startsWith("up:")) {
    const k = a.slice(3) as "mag" | "pack" | "heart",
      c = PRICES[k][sv.upgrades[k]];
    // the workbench makes them: no bench, no upgrades (PROGRESSION.md: it is the first build)
    const paid = c !== undefined && has(sv, "bench") && debit(sv, "upgrade", c, { note: k });
    if (!paid) return sfx("nope");
    sv.upgrades[k]++;
    if (k === "mag") {
      const kp = sv.guns.find((g) => g && g.inst === sv.boundWeapons?.kingpin);
      if (kp && !kp.atts.mag) kp.atts.mag = own("att_mag_ext");
      else sv.locker.push(own("att_mag_ext"));
      refreshGun(me);
    } // the bench builds the magazine attachment: fitted on the Kingpin, or into the locker if a mag is on
    save(sv);
    sfx("buy");
    money();
    refreshFixtures();
    closePanel();
    const f = facObj("bench")?.getObjectByName(`fx_${k}`);
    if (f) {
      popIn(f, 0, 0.42, f.scale.x || 1);
      burst(f.getWorldPosition(new THREE.Vector3()), 24, "#ffd84a", 1);
    }
    G.stage.trauma = 0.2;
    floatText(
      { mag: "Extended Mag!", pack: "Bigger Pack!", heart: "Banana Breakfast!" }[k],
      atFac("bench", 3),
      "#fff3c4",
      30,
    );
    return;
  }
  if (questAct(a)) return; // jobs and dialogue (story/vault.ts)
  const buy = (cost: number, grow: number, f: () => void) => {
    if (sv.money < cost) {
      sfx("nope");
      return;
    }
    if (grow && stashUsed(sv) + grow > stashCapacity(sv)) {
      sfx("nope");
      floatText("Stash full", atFac("sal"), "#ffb648", 24);
      return;
    }
    if (!debit(sv, "shop", cost)) {
      sfx("nope");
      return;
    }
    f();
    save(sv);
    sfx("buy");
    money();
    const st = stations.find((s) => s.id === "sal");
    if (st) open(st);
  };
  if (a === "buyAmmo")
    buy(PRICES.ammo8, 0, () => {
      sv.ammo[AMMO_BUNDLE.caliber] += AMMO_BUNDLE.rounds;
    });
  if (a === "buyBandage")
    buy(PRICES.bandage, 1, () => {
      sv.reserved.push("bandage");
    });
  if (a === "buySmoothie")
    buy(PRICES.smoothie, 1, () => {
      sv.reserved.push("smoothie");
    });
  if (a.startsWith("buyStock:")) {
    const r = STOCK.find((q) => q.item === a.slice(9));
    if (r && unlocked(sv, r.key))
      buy(r.price, 1, () => {
        if (isLockerItem(r.item)) sv.locker.push(own(r.item));
        else sv.reserved.push(own(r.item));
      });
  }
}
/** pay a station's next level at its plate: bananas and materials at once */
function payLevel(id: FacilityId) {
  const sv = G.save,
    uidOf = (q: Station) => sv.base.items.find((i) => i.uid === q.uid)?.def;
  const st = stations.find((q) => q.uid !== undefined && uidOf(q) === id);
  if (!levelUp(sv, id)) sfx("nope");
  else {
    save(sv);
    sfx("buy");
    money();
    const o = facObj(id);
    if (o) {
      squash(o, 0.16, 0.3);
      burst(o.position.clone().setY(1), 22, "#ffd84a", 1);
    }
    G.stage.trauma = 0.15;
    floatText(`${defOf(id)!.name}: level ${levelOf(sv, id)}!`, atFac(id, 3), "#fff3c4", 28);
  }
  if (st) open(st);
}
function foodAction(action: string): void {
  const me = localPlayer();
  const type = action.split(":")[2];
  if (action === "food:cancel") me.useItem = null;
  else if (action.startsWith("food:buy:")) {
    if (!buyFood(G.save, type)) {
      sfx("nope");
      return;
    }
    save(G.save);
    money();
    sfx("buy");
  } else if (action.startsWith("food:use:")) {
    if (me.useItem || !FOODS[type] || !usefulConsumable(type, G.save.survival, 100, 100)) return;
    const inst = G.save.reserved.find((item) => itemType(item) === type);
    if (!inst) return;
    me.useItem = { id: inst, t: 0, time: FOODS[type].time };
    sfx("ui");
  }
  showPanel(suppliesHtml(G.save, !!me.useItem), "supplies");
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
  if (panel?.classList.contains("supplies")) showPanel(suppliesHtml(G.save, false), "supplies");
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
  panelOpen: () => !!panel || lootOpen() || buildOpen() || launching || arrivalPlaying(),
  pos: pp,
  /** someone is moving in right now (story/vault.ts playArrival): tests wait for it */
  arriving: () => arrivalPlaying(),
  refresh: () => {
    sync();
    money();
  },
  stations: () => stations.map(({ id, x, z, uid }) => ({ id, x, z, uid })),
  launching: () => launching,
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
  // Job log (Tab by default; the raid's Tab screen shows the same log beside your pack). J used to open it too, but J
  // is also Shoot's alternate, so it now belongs to Shoot alone (UI v6 build)
  addEventListener("keydown", (e) => {
    if (!bindsTo(e.code, "jobs") || e.repeat) return;
    if (toggleJobLog()) e.preventDefault();
  });
  addEventListener("keydown", (e) => {
    if (!bindsTo(e.code, "build") || e.repeat || G.scene !== "bunker" || G.bot || launching) return;
    if (arrivalPlaying()) return; // someone is moving in: build mode waits for the scene (it would freeze it)
    if (buildOpen()) closeBuild();
    else if (!panel && !lootOpen()) openBuildMode();
  });
}
