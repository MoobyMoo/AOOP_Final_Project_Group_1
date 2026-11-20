// The vault's room (code-health D, split from home/bunker.ts): the starters, the alcoves of who has moved in, the built
// facilities, the stations and the walk-blocked cells (sync), their contact shadows, and the fixtures that show
// progress (the bench's upgrades, Sal's neon, the trophies, the factory trays, the generator's lamps).
import { suppliesHtml, buyFood } from "./supplies";
import { usefulConsumable } from "../core/consumables";
import { FOODS } from "../core/survival-data";
import { survivalHtml, updateSurvivalHud } from "../ui/survival-hud";
import { prefs } from "../core/prefs";
import { mountScrollCues } from "../ui/scrollcue";
import { blob, dynamicDecals, setDecalSurface } from "../world/decals";
import { attachmentDef } from "../loot/attachments";
import { refreshGun } from "../combat/gunstats";
import { AMMO_BUNDLE } from "../combat/calibers";
import { itemType, own, randomId } from "../loot/instances";
import { countItems, extractUnits, unitKeys } from "../loot/stacks";
import * as THREE from "three";
import { G, V } from "../core/state";
import { sfx } from "../core/audio";
import { commitSave, save } from "../core/save";
import { floatText, burst, popIn, squash, tween, easeInOut } from "../../fx";
import { iconHtml } from "../ui/itemicon";
import { PRICES as LOOT_PRICES } from "../loot/tables";
import { itemDef } from "../loot/items";
import { equipDef } from "../loot/equipment";
import { sellEquip, repairAll } from "../loot/equipment-actions";
import { repairBill } from "../ui/equipui";
import { openLoot, closeLoot } from "../ui/lootview";
import {
  STARTERS,
  SPAWN,
  RECIPES,
  ALCOVES,
  canCraft,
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
  type FacilityId,
} from "./facilities";
import { head, keptLineHtml, levelRowHtml, marketPanelHtml, shelfPanelHtml } from "./vaultpanels";
import { buildVault, facilityModel, LAMPS, openBuild } from "./basebuild";
import {
  makePod,
  makeBoard,
  destinationsHtml,
  confirmHtml,
  showCurtain,
  POD_DOOR_OPEN,
  POD_GAUGE_REST,
} from "./dispatch";
import { deploy, destOf, type DeployRequest } from "../core/deployment";
import { arrived, grantArrivals, unlocked, wantedItems } from "../core/quests";
import { menuClosed } from "../ui/menubar";
import { syncNpcs, openNpc, questAct, queueStory, showHeadline, afterSale, stationWaiting } from "../story/vault";
import { dialogueHtml } from "../story/dialogue";
import { mountDialogue } from "../story/typewriter";
import { credit, debit } from "../core/wallet";
import { marketPrice } from "../loot/market";
import { titleChipHtml, marketBoardHtml, linePanelHtml, lockboxRowsHtml, fenceCell, sellable } from "./econ-ui";
import { isLine, lineOf, lineState, trayBatches } from "./factory";
import { showTray } from "./factory-models";
import { tutorialAct } from "../story/tutorial";
import { isLockerItem } from "../core/settlement";
import { syncPlants, panelReady, playPanel } from "../story/plants";
import { localPlayer } from "../core/players";
import { vault } from "./vault-port";
import { Station, alcoveObjs, bunkerScene, objects, pp, room, stations, trophies, vel } from "./bunker-state";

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
  if (room.built) return;
  room.built = true;
  buildVault(bunkerScene);
  bunkerScene.add(trophies);
  for (const s of STARTERS) {
    let o: THREE.Object3D;
    if (s.id === "pod") {
      room.pod = makePod();
      o = room.pod.root;
    } else if (s.id === "board") {
      room.board = makeBoard();
      o = room.board.root;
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
export function sync() {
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
  room.blocked = walkBlocked(G.save);
  refreshFixtures();
  room.board?.refresh(G.save);
  // the cast (story/vault.ts): at their facilities, or free-standing with a talk station
  syncNpcs(bunkerScene, facObj, stations);
  // the story bible's vault plants (story/plants.ts): the panel, hooks, paper, rack
  syncPlants(bunkerScene, facObj, stations);
  contactShades();
}
/** the vault's key and fill (G1.5 council track C: "a modest directional-to-fill contrast"; was 2.2 and 1.2-1.35, which
 *  lit the room evenly so stations sat flat on the tiles). ?vsun= and ?vfill= override */
export const VQ = new URLSearchParams(location.search),
  VAULT_SUN = Number(VQ.get("vsun") ?? 2.8),
  VAULT_FILL = Number(VQ.get("vfill") ?? 1.0);
const box = new THREE.Box3();
function contactShades() {
  room.shades?.removeFromParent();
  room.shades?.geometry.dispose();
  const list: THREE.Object3D[] = [...objects.values(), ...[...alcoveObjs.values()].filter((o) => o.parent)];
  for (const o of bunkerScene.children) if (o.userData.starter) list.push(o);
  setDecalSurface(() => 0);
  room.shades = dynamicDecals(() => {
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
  if (room.shades) {
    room.shades.name = "contactShades";
    bunkerScene.add(room.shades);
  }
}
/** a station's scene object: an alcove's (someone moved in) or a built facility's */
export function facObj(id: string) {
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
export function drawHud() {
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
export function money() {
  const el = document.querySelector(".home-money b");
  if (el) el.textContent = String(G.save.money);
  const tc = document.querySelector(".home-title");
  if (tc) tc.outerHTML = titleChipHtml();
  const st = document.querySelector(".home-stash");
  if (st) st.innerHTML = `Stash <b>${stashUsed(G.save)}</b>/${stashCapacity(G.save)}`;
}
const BRK = `<i class="brk tl"></i><i class="brk tr"></i><i class="brk bl"></i><i class="brk br"></i>`;
// UI v3: every station is the same pinstripe plate as the raid screens (brass brackets, tie stripe under the title)
export function showPanel(html: string, cls = "") {
  closePanel();
  room.panel = document.createElement("div");
  room.panel.className = "panel " + cls;
  // UI v6 screens (dialogue, job log, payout slip) bring their own layer and need no frame or "Esc to close" line;
  // the station plates keep the ui3 frame until phase 3
  const v6 = /\bv6\b/.test(cls);
  const body = v6 ? html : BRK + html.replace("</header>", `</header><div class="tie"></div>`);
  room.panel.innerHTML = body + (v6 ? "" : `<div class="foot"><kbd>E</kbd> or <kbd>Esc</kbd> to close</div>`);
  document.getElementById("ui")!.appendChild(room.panel);
  room.panel.style.pointerEvents = "auto";
  room.panel
    .querySelectorAll<HTMLButtonElement>("button[data-a]")
    .forEach((b) => (b.onclick = () => vault.act(b.dataset.a!)));
  room.panel.querySelectorAll<HTMLButtonElement>("button[data-close]").forEach(
    (b) =>
      (b.onclick = () => {
        closePanel();
        sfx("ui");
      }),
  );
  mountDialogue(room.panel); // the giver's lines, a page at a time (story/typewriter.ts)
  mountScrollCues(room.panel); // a side panel taller than the screen says it scrolls (ui/scrollcue.ts)
}
export function closePanel() {
  const part = room.panel?.classList.contains("qlog")
    ? ((room.panel.dataset.part as "jobs" | "notes" | undefined) ?? "jobs")
    : null;
  room.panel?.remove();
  room.panel = null;
  closeLoot();
  if (part) menuClosed(part);
}
export function openBuildMode() {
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
/** the camera's close shot: a focus, a distance and a pitch (degrees), blended in by w 0..1 (home/econ-ui.ts) */
// yaw (radians) null = keep the vault's
export const camShot = { w: 0, focus: new THREE.Vector3(), dist: 3, pitch: 45, yaw: null as number | null };
const cell = (i: string) =>
  `<div class="cell" style="--rar:var(--rar-${itemDef(i).rarity})" title="${itemDef(i).name}">${iconHtml(i, 54)}<span class="v">${itemDef(i).value}</span></div>`;
export function open(s: Station) {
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
export const STOCK = [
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
      vault.act("look");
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
export const atFac = (id: string, up = 2.4) => {
  const o = facObj(id);
  return o ? o.position.clone().setY(up) : V(SPAWN.x, SPAWN.z, up);
};
// ---------------------------------------------------------------- leaving: the Banana Express
/** Launch: pay once (core/deployment.ts refuses a second call while one is pending), wait 0.5 s (Duckov's
 *  MapSelectionView delay), then the pod: step in, the door swings shut, the gauge climbs, squash, whoosh up the pipe,
 *  and the curtain. onDeploy (main.ts) builds the raid behind the curtain. */
function launch(id: string, instant = false) {
  const me = localPlayer();
  if (room.launching) return;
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
  room.launching = true;
  room.panel?.querySelectorAll("button").forEach((b) => (b.disabled = true));
  closePanel();
  money();
  room.board?.refresh(G.save);
  if (r.req.paid) floatText(`Fare −🍌 ${r.req.paid}`, V(0, -9, 3), "#fff3c4", 24);
  if (instant) {
    room.onDeploy(r.req);
    return;
  }
  setTimeout(() => podSequence(r.req), 500);
}
function podSequence(req: DeployRequest) {
  const from = pp.clone(),
    into = new THREE.Vector3(0, 0, -11),
    p = room.pod!;
  sfx("step");
  tween(
    0.45,
    (k) => {
      pp.lerpVectors(from, into, easeInOut(k));
      room.lift = Math.sin(k * Math.PI) * 0.25 + k * 0.4;
      room.face = 0;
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
          room.squish = 1 - 0.28 * Math.sin(k * Math.PI * 0.5);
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
              room.squish = 0.72 + k * 0.8;
              room.lift = 0.4 + k * k * 11;
            },
            () => {
              showCurtain(req.name, destOf(req.destinationId)?.region ?? "");
              setTimeout(() => room.onDeploy(req), 120);
            },
          );
        },
        0.25,
      );
    },
  );
}
/** a panel button's action (data-a): each station's handler takes its own; the rest are jobs and dialogue */
export function act(a: string) {
  if (a.startsWith("food:")) return foodAction(a);
  if (launchAct(a)) return;
  if (a === "look") {
    closePanel();
    room.onMirror();
    return;
  }
  if (craftAct(a) || fenceAct(a) || benchAct(a)) return;
  if (a.startsWith("facup:")) return payLevel(a.slice(6) as FacilityId);
  if (pinAct(a)) return;
  if (questAct(a)) return; // jobs and dialogue (story/vault.ts)
  shopAct(a);
}
/** the first-aid kiosk and the ammo press: make a recipe */
function craftAct(a: string): boolean {
  const sv = G.save;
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
    vault.open(stations.find((q) => q.id === RECIPES.find((r) => r.id === a.slice(6))?.at)!);
    return true;
  }
  return false;
}
/** pin a plan: its materials are kept back from the sell counter */
function pinAct(a: string): boolean {
  const sv = G.save;
  if (a.startsWith("pin:")) {
    togglePin(sv, a.slice(4));
    save(sv);
    sfx("ui");
    if (room.near) vault.open(room.near);
    return true;
  }
  return false;
}
/** the Fence's counter: sell all spare loot, or one piece of spare gear */
function fenceAct(a: string): boolean {
  const sv = G.save;
  if (a === "sellAll") {
    if (!arrived(sv, "fence")) {
      sfx("nope");
      return true;
    } // nobody to sell to until the Fence moves in (first extraction)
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
    return true;
  }
  if (a.startsWith("sellGear:")) {
    const got = sellEquip(+a.slice(9));
    if (got > 0) {
      sfx("cash");
      money();
      floatText(`+🍌 ${got}`, atFac("fence"), "#ffd84a", 26);
    } else sfx("nope");
    const st = stations.find((q) => q.id === "sell");
    if (st) vault.open(st);
    return true;
  }
  return false;
}
/** the workbench: an upgrade, or patch up all your gear */
function benchAct(a: string): boolean {
  const me = localPlayer();
  const sv = G.save;
  if (a.startsWith("up:")) {
    const k = a.slice(3) as "mag" | "pack" | "heart",
      c = PRICES[k][sv.upgrades[k]];
    // the workbench makes them: no bench, no upgrades (PROGRESSION.md: it is the first build)
    const paid = c !== undefined && has(sv, "bench") && debit(sv, "upgrade", c, { note: k });
    if (!paid) {
      sfx("nope");
      return true;
    }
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
    return true;
  }
  if (a === "repairAll") {
    const paid = repairAll(me, repairFactor(sv)); // the workbench's level makes repairs cheaper
    if (paid > 0) {
      sfx("buy");
      money();
      floatText(`Gear repaired: 🍌 ${paid}`, atFac("bench"), "#fff3c4", 24);
    } else sfx("nope");
    const st = stations.find((q) => q.id === "bench");
    if (st) vault.open(st);
    return true;
  }
  return false;
}
/** Sal's shop: ammo, heals and his stock (a full stash refuses what takes a slot) */
function shopAct(a: string): boolean {
  const sv = G.save;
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
    if (st) vault.open(st);
  };
  if (a === "buyAmmo") {
    buy(PRICES.ammo8, 0, () => {
      sv.ammo[AMMO_BUNDLE.caliber] += AMMO_BUNDLE.rounds;
    });
    return true;
  }
  if (a === "buyBandage") {
    buy(PRICES.bandage, 1, () => {
      sv.reserved.push("bandage");
    });
    return true;
  }
  if (a === "buySmoothie") {
    buy(PRICES.smoothie, 1, () => {
      sv.reserved.push("smoothie");
    });
    return true;
  }
  if (a.startsWith("buyStock:")) {
    const r = STOCK.find((q) => q.item === a.slice(9));
    if (r && unlocked(sv, r.key))
      buy(r.price, 1, () => {
        if (isLockerItem(r.item)) sv.locker.push(own(r.item));
        else sv.reserved.push(own(r.item));
      });
    return true;
  }
  return false;
}
/** the launch pad and the destination board: straight to the beach (the pacing bot and old callers), a destination,
 *  its confirm, the launch */
function launchAct(a: string): boolean {
  const sv = G.save;
  if (a === "deploy") {
    launch("beach", true);
    return true;
  }
  if (a.startsWith("deploy:")) {
    launch(a.slice(7), true);
    return true;
  }
  if (a === "dests") {
    showPanel(destinationsHtml(sv), "dest");
    return true;
  }
  if (a.startsWith("dest:")) {
    sfx("ui");
    showPanel(confirmHtml(a.slice(5), sv), "dest confirm");
    return true;
  }
  if (a.startsWith("launch:")) {
    launch(a.slice(7));
    return true;
  }
  return false;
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
  if (st) vault.open(st);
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
