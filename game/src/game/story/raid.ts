// The story in a raid (G1.5 row 40): job events, the lore notes and job items in their containers, the Grove Keeper's
// camp in the mangrove, the Keepers' root cellar once you know the secret, the Radio Operator on the radio, and the
// tracker line on the HUD. core/raid.ts calls storyRaidStart() after the crates are set up and storyStep() every sim
// step; loot/raidloot.ts asks storyForced() and storyExtras() when it fills containers; ui/lootview.ts calls back
// through lootHooks when a note is read and for the job log beside your pack.
//
// Events credit jobs (core/quests.ts questEvent): entering an area (visit), a knocked-out enemy (by its id, once per
// raid; the foreman counts as the boss), a note read in the loot or Tab screen. Extraction is credited at home from
// the settlement record (main.ts storyRaidEnd), so a reload can never credit it twice.
import * as THREE from "three";
import { G, flat, type Crate } from "../core/state";
import { glyphs } from "../core/bindings";
import { legacyCap } from "../ui/glyphs";
import { hud } from "../ui/hud";
import { lootHooks } from "../ui/lootview";
import { commitSave } from "../core/save";
import { sfx } from "../core/audio";
import { checkpointInventory, noteFeat } from "../core/raid-journal";
import { debit } from "../core/wallet";
import {
  accept,
  homeItems,
  jobsOf,
  qs,
  questEvent,
  questOf,
  questStatus,
  radioIn,
  track,
  trackedQuest,
  unlocked,
  wantedItems,
  wantsNote,
  type QuestNotice,
} from "../core/quests";
import { payQuest } from "../core/settlement";
import { FIRST_ROUTE, ROUTE_UNTIL } from "../home/route";
import { has as built } from "../home/facilities";
import { STORY_SOCKETS, inDemo } from "../world/map/grove";
import { CLEARINGS } from "../world/layout";
import { isNote } from "../loot/storyitems";
import { itemType, own } from "../loot/instances";
import { itemDef, mulberry32 } from "../loot/tables";
import { placeItem, giveItem, sortPack } from "../loot/raidloot";
import { createSearch } from "../loot/search";
import { block, zoneAt } from "../world/grid";
import { groundHeight, meshHeightMax } from "../world/terrain";
import { isBoss } from "../ai/boss";
import { HIRED_LINES } from "../ai/bossdata";
import { asset as kitAsset } from "../world/kit_build";
import { kitMaterial } from "../world/kitutil";
import { labelMat, setLabel } from "./labels";
import { supplyDropIn, supplyDropArea } from "../world/interact";
import { floatText, burst } from "../../fx";
import { npcRig, RADIO_TOASTS } from "./npcs";
import { keeperCampModel, cellarModel, KEEPER_DECK_R } from "./props";
import { dialogueHtml, esc, logRadio, noteTagHtml, trackerHtml } from "./dialogue";
import { jobLogHtml, joblogHooks, notesLogHtml } from "./joblog";
import { guide, questGuide, type GuideCtx } from "./guidance";
import { markOf, poseMark } from "./marks";
import { questArea } from "./quest-areas";
import { mountDialogue } from "./typewriter";
import { mountScrollCues } from "../ui/scrollcue";
import { menuPages, refreshPage } from "../ui/menubar";
import { toggleMap } from "../ui/mapview";
import { registerPadClose } from "../ui/menunav";
import { tutorialRaidStart, tutorialRaidStep, tutorialRaidEnd } from "./tutorial";
import { VISITOR_SOCKETS } from "../ai/raid-events";
import { BOTTLE_NOTES } from "../loot/storyitems";
import { BOSS_ENCOUNTER } from "../world/map/boss-encounter";
import { walkable } from "../world/grid";
import { NOTES, CACHE_LABEL, READS_AS } from "../loot/storyitems";
import { extraMarks } from "../ui/mapdata";
import { crate as crateKit } from "../world/kit_build";
import { mergePieces } from "../world/kitutil";

let dest = "beach",
  lastArea = "",
  trackT = 0,
  dirty = false,
  radioT = -1,
  warned = false;
const koSeen = new Set<number>(),
  spawned = new Set<string>();
let keeper: { rig: ReturnType<typeof npcRig>; camp: THREE.Object3D; x: number; z: number; yaw: number } | null = null;
let cellar: THREE.Object3D | null = null;
let panel: HTMLDivElement | null = null;
/** the Keeper's trades this raid (bananas from your wallet; what you buy goes into your pack) */
const TRADES = [
  {
    item: "bandage",
    price: 10,
    n: 3,
    name: "Leaf wraps",
    small: "Bandages, wrapped by Keeper hands. Heals a little, fast",
  },
  { item: "smoothie", price: 30, n: 2, name: "Seed-pod tonic", small: "Thick and sweet. Heals a lot, slowly" },
  {
    item: "keeper_carving",
    price: 90,
    n: 1,
    name: "Keeper seed carving",
    small: "A tiny carved lantern. Epic: it goes on your trophy wall",
  },
  {
    item: "honey_pot",
    price: 34,
    n: 2,
    name: "Mangrove honey",
    small: "For your own lanterns. Or smoothies. The Keeper doesn't judge",
    unlock: "keeper:honey",
  },
] as { item: string; price: number; n: number; name: string; small: string; unlock?: string }[];
let stock: Record<string, number> = {};

/** where this raid was deployed to (main.ts, from the departure request) */
export const setRaidDestination = (id: string) => {
  dest = id;
};
export const storyPanelOpen = () => !!panel;

// ---------------------------------------------------------------- what turns up where
const ownedAnywhere = (type: string) =>
  [...homeItems(G.save), ...(G.save.satchel?.items ?? []), ...G.pack].some((inst) => itemType(inst) === type);
/** a job item turns up while its job is on and you don't already have one; a note until you've read it */
function wanted(type: string) {
  if (isNote(type)) return !qs(G.save).notes.includes(type) && !ownedAnywhere(type);
  return wantedItems(G.save).includes(type) && !ownedAnywhere(type);
}
/** the first-station route is on while a plank build it feeds isn't up (home/route.ts) */
const routeOn = () => ROUTE_UNTIL.some((id) => !built(G.save, id));
/** containers a job or the first-station route needs present this raid (loot/sockets.ts selectContainers) */
export function storyForced(): Set<string> {
  const out = new Set<string>();
  for (const s of STORY_SOCKETS.items)
    if (s.container && wanted(s.item) && (!isNote(s.item) || wantsNote(G.save, s.item))) out.add(s.container);
  if (routeOn()) for (const stop of FIRST_ROUTE) out.add(stop.container);
  return out;
}
/** the story items hidden in a container (once per raid each), and the route's guaranteed material */
export function storyExtras(socket: string): string[] {
  const out: string[] = [];
  for (const s of STORY_SOCKETS.items)
    if (s.container === socket && !spawned.has(s.item) && wanted(s.item)) {
      spawned.add(s.item);
      out.push(own(s.item));
    }
  const stop = FIRST_ROUTE.find((r) => r.container === socket);
  if (stop && routeOn() && !spawned.has(`route:${socket}`)) {
    spawned.add(`route:${socket}`);
    for (let k = 0; k < stop.n; k++) out.push(own(stop.item));
  }
  return out;
}

// ---------------------------------------------------------------- raid start
export function storyRaidStart() {
  koSeen.clear();
  spawned.clear();
  lastArea = "";
  trackT = 0;
  dirty = false;
  warned = false;
  closePanel();
  markT = 0;
  stock = Object.fromEntries(TRADES.map((t) => [t.item, t.n]));
  for (const e of G.enemies) if (e.down) koSeen.add(e.id);
  // loose notes
  for (const s of STORY_SOCKETS.items)
    if (s.x !== undefined && s.z !== undefined && inDemo(s.x, s.z) && wanted(s.item)) {
      spawned.add(s.item);
      placeItem(own(s.item), s.x, s.z);
    }
  // the Grove Keeper's camp
  keeper?.camp.removeFromParent();
  keeper?.rig.root.removeFromParent();
  keeper = null;
  const k = STORY_SOCKETS.keeperCamp;
  if (inDemo(k.x, k.z)) {
    // the deck stands on stilts in the swamp: its top clears the water line and every bit of drawn ground under it (it
    // sat 0.5 u under the water, G1.5 council packet). The deck is low cover you talk across, not walk onto
    let top = (zoneAt(k.x, k.z)?.water ?? -1e9) + 0.08;
    for (let r = 0; r <= KEEPER_DECK_R + 0.4; r += 0.4)
      for (let a = 0; a < 6.28; a += 0.5)
        // the 0.1 u deck slab clears it by 0.05
        top = Math.max(top, meshHeightMax(k.x + Math.cos(a) * r, k.z + Math.sin(a) * r, 0.4) + 0.15);
    const camp = keeperCampModel(),
      gy = top;
    camp.position.set(k.x, gy, k.z);
    camp.rotation.y = k.yaw;
    camp.userData.perRaid = true;
    G.stage.scene.add(camp);
    block(k.x, k.z, KEEPER_DECK_R + 0.05, false); // the deck (and the table, basket and poles on it)
    const rig = npcRig("keeper");
    rig.root.position.set(k.x, gy, k.z);
    rig.root.rotation.y = k.yaw;
    rig.root.userData.perRaid = true;
    G.stage.scene.add(rig.root);
    block(k.x, k.z, 0.5, true); // the Keeper stands their ground: you walk round, not through
    keeper = { rig, camp, x: k.x, z: k.z, yaw: k.yaw };
    const mark = markOf("keeper");
    mark.visible = false;
    mark.userData.perRaid = true;
    G.stage.scene.add(mark);
  }
  // the root cellar (the Keeper's secret): a cache under the great mangrove, refilled each raid
  cellar?.removeFromParent();
  cellar = null;
  const c = STORY_SOCKETS.rootCellar;
  if (unlocked(G.save, "secret:root-cellar") && inDemo(c.x, c.z)) {
    const rng = mulberry32((G.seed ^ 0xce11a5) >>> 0),
      items: string[] = [];
    if (rng() < 0.4) items.push("golden_banana");
    if (rng() < 0.6) items.push("sunset_mango");
    items.push(rng() < 0.5 ? "honey_pot" : "brass_compass");
    if (rng() < 0.15) items.push("keeper_carving");
    const obj = cellarModel();
    obj.position.set(c.x, groundHeight(c.x, c.z), c.z);
    obj.rotation.y = c.yaw;
    obj.userData.perRaid = true;
    G.stage.scene.add(obj);
    cellar = obj;
    const owned = items.map(own),
      crate: Crate = {
        id: 88000 + G.save.raids,
        x: c.x,
        z: c.z,
        tier: "gold",
        fixed: "story",
        obj,
        opened: false,
        search: 0,
        items: owned,
        kind: "crate",
        label: "The Keepers' root cellar",
        note: "Under the great mangrove",
        r: 0.7,
      };
    crate.session = createSearch(owned, { openSeconds: 1.2 });
    G.crates.push(crate);
  }
  // secret caches a note revealed (Saltbeard's chest, the gang's stash): there every raid once you've read the note
  for (const m of caches) m.removeFromParent();
  caches.length = 0;
  for (const q of STORY_SOCKETS.caches) {
    if (!unlocked(G.save, `cache:${q.id}`) || !inDemo(q.x, q.z)) continue;
    const rng = mulberry32((G.seed ^ (q.id === "gang" ? 0x9a46 : 0x5a17)) >>> 0),
      items = [
        q.id === "gang" ? "banana_notes" : "brass_compass",
        rng() < 0.5 ? "golden_banana" : "sunset_mango",
        ...(rng() < 0.4 ? ["honey_pot"] : []),
      ];
    const b = crateKit("gold", { variant: 7 }),
      obj = mergePieces(b.pieces);
    obj.add(b.parts.root);
    obj.userData.lid = b.parts.lid;
    obj.userData.perRaid = true;
    obj.position.set(q.x, groundHeight(q.x, q.z), q.z);
    obj.rotation.y = q.yaw;
    G.stage.scene.add(obj);
    caches.push(obj);
    block(q.x, q.z, 0.6, true);
    const owned = items.map(own),
      crate: Crate = {
        id: 89000 + G.save.raids * 4 + caches.length,
        x: q.x,
        z: q.z,
        tier: "gold",
        fixed: "story",
        obj,
        opened: false,
        search: 0,
        items: owned,
        kind: "crate",
        label: CACHE_LABEL[q.id],
        note: "A note told you where to dig",
        r: 0.6,
      };
    crate.session = createSearch(owned, { openSeconds: 1.0 });
    G.crates.push(crate);
  }
  // loot weighting: what your jobs want (the same order-needs nudge Sal's old order used)
  for (const id of wantedItems(G.save)) if (!G.lootCtx.orderNeeds.includes(id)) G.lootCtx.orderNeeds.push(id);
  // the Radio Operator: a hint for the tracked job a few seconds in
  radioT = radioIn(G.save) && !G.bot ? 3.5 : -1;
  buildTracker();
  // the story bible's raid plants (bottles, the crate, the receipt, the voucher, the tape, the merc line)
  startPlants();
  tutorialRaidStart(); // Uncle Barney's tutorial: the launch counts; a gentler first raid (story/tutorial.ts)
}
const caches: THREE.Object3D[] = [];
/** the caches you know of, on the map (ui/mapdata.ts marks) */
/** the tracked job's current area on the map and the minimap (the audit's G7: the selected task only, from authored
 *  areas, never every job's; it goes when the task is done or another job is tracked) */
extraMarks.push(() => {
  if (!G.save || G.scene !== "raid") return [];
  const g = guide(G.save, raidCtx());
  const area = g.purpose.startsWith("quest:") || g.purpose.startsWith("ready:") ? questArea(g.area) : null;
  if (!area || !inDemo(area.x, area.z)) return [];
  return [
    { id: `job-${g.purpose}`, kind: "job" as const, x: area.x, z: area.z, r: area.r, label: `${g.title}: ${g.action}` },
  ];
});
extraMarks.push(() =>
  STORY_SOCKETS.caches
    .filter((q) => G.save && unlocked(G.save, `cache:${q.id}`))
    .map((q) => ({
      id: `cache-${q.id}`,
      kind: "pin" as const,
      x: q.x,
      z: q.z,
      label: CACHE_LABEL[q.id],
      icon: 0,
      color: "#ffcf3a",
    })),
);
export function raidEventBark(event: "pirate-warning" | "pirate-landing") {
  // a hazard: it shows at once, even mid-fight (the audit's G12: safety wins), and stays in the radio log
  const message =
    event === "pirate-warning"
      ? "Rum Runners' longboat, ashore at Exile Beach in twelve seconds."
      : "Rum Runners ashore at Exile Beach. Their chest is still in the boat.";
  logRadio(message);
  hud.toast(`📻 <b>Dial:</b> ${message}`);
  sfx("notice");
  // the Rum Runners' parrot, Interest, as they land (the story bible's raid bark)
  if (event === "pirate-landing")
    setTimeout(() => {
      if (G.scene !== "raid") return;
      const b = VISITOR_SOCKETS.boat;
      floatText(
        "Awk! Decorative! One unit! Awk!",
        new THREE.Vector3(b.x, groundHeight(b.x, b.z) + 3.2, b.z),
        "#9be04a",
        22,
      );
      sfx("squawk");
    }, 2200);
  window.dispatchEvent(new CustomEvent("bananaville:raid-event", { detail: { type: event, raidT: G.raidT } }));
}

// ---------------------------------------------------------------- per sim step
export function storyStep(dt: number) {
  if (!G.alive) {
    closePanel();
    return;
  }
  // visits
  if (G.area && G.area !== lastArea) {
    lastArea = G.area;
    notify(questEvent(G.save, { t: "visit", area: G.area }));
  }
  // knockouts (fauna don't count: no job asks for them)
  for (const e of G.enemies)
    if (e.down && !koSeen.has(e.id)) {
      koSeen.add(e.id);
      if (!e.fauna) {
        if (isBoss(e)) noteFeat("ko:boss");
        notify(questEvent(G.save, { t: "ko", kind: e.kind, boss: isBoss(e) }));
      }
    }
  // the Keeper
  if (keeper) keeperMark(dt);
  if (keeper) {
    const d = flat(G.pp, keeper);
    if (panel && d > 3.4) closePanel();
    else if (!panel && !G.bot && d < KEEPER_DECK_R + 1.0 && !G.zipping) {
      hud.prompt("E · Talk to the Grove Keeper");
      if (G.intent.interact) openKeeper();
    }
  }
  // the Radio Operator
  if (radioT > 0 && (radioT -= dt) <= 0) radioTip();
  const drop = supplyDropIn();
  if (radioIn(G.save) && !warned && drop !== null && drop < 18 && drop > 0) {
    warned = true;
    const area = CLEARINGS.find((c) => c.id === supplyDropArea())?.name ?? "the island";
    const line = `Bandit balloon's losing height over ${area}. Watch for red smoke.`;
    logRadio(line);
    hud.toast(`📻 <b>Dial:</b> ${esc(line)}`); // a hazard: at once
    sfx("notice");
  }
  if (dirty) {
    dirty = false;
    try {
      G.save = commitSave(G.save);
    } catch (e) {
      console.warn("story save", e);
    }
  }
  if ((trackT -= dt) <= 0) {
    trackT = 0.25;
    updateTracker();
  }
  tutorialRaidStep(dt);
  stepPlants();
}
/** the Keeper's "!" (story/marks.ts): a job on offer or ready to hand over, full size when it's the cue's purpose.
 *  Rechecked every half second, like the vault's marks */
let markT = 0;
let keeperWork = false;
let keeperPrimary = false;
function keeperMark(dt: number) {
  if ((markT -= dt) <= 0) {
    markT = 0.5;
    keeperWork = jobsOf(G.save, "keeper", G.pack).some((j) => j.st === "available" || j.st === "ready");
    keeperPrimary = guide(G.save, raidCtx()).npc === "keeper";
  }
  poseMark(markOf("keeper"), keeper!.rig.sockets.head, keeperWork || keeperPrimary, keeperPrimary, G.time);
}
/** Dial's tip for the tracked job a few seconds in, or a short bit of chatter: flavour and task recap, so it waits
 *  for a lull and for any open screen (ui/hud.ts "radio"), and it is kept in the Notes tab's radio log */
function radioTip() {
  const q = trackedQuest(G.save);
  const line = q?.hint ?? RADIO_TOASTS[G.save.raids % RADIO_TOASTS.length];
  logRadio(line);
  hud.toast(`📻 <b>Dial:</b> ${esc(line)}`, "radio");
  sfx("notice");
}
const raidCtx = (): GuideCtx => ({ scene: "raid", pack: G.pack, sellable: 0 });
function notify(list: QuestNotice[]) {
  if (!list.length) return;
  dirty = true;
  for (const n of list) {
    if (n.ready) {
      // the banner says what finishing it takes from here: extract and hand it in, or hand it over at the camp
      const q = questOf(n.quest)!;
      hud.banner(`Job ready: ${n.title}`, esc(questGuide(G.save, q, raidCtx()).action));
      sfx("rare");
    } else
      hud.toast(
        `◆ <b>${esc(n.title)}</b> · ${esc(n.text)}${n.need > 1 ? ` <b class="num">${n.have}/${n.need}</b>` : " ✔"}`,
      );
  }
  trackT = 0;
}
/** a note was clicked in the loot or Tab screen (lootHooks.read) */
function readNote(inst: string) {
  const type = READS_AS[itemType(inst)] ?? itemType(inst),
    first = !qs(G.save).notes.includes(type);
  const list = questEvent(G.save, { t: "note", note: type });
  // a note that gives away a hiding place marks it on your map (and the cache is there from the next raid)
  const reveals = NOTES.find((n) => n.id === type)?.reveals;
  if (reveals && !unlocked(G.save, `cache:${reveals}`)) {
    qs(G.save).unlocks.push(`cache:${reveals}`);
    dirty = true;
    if (G.scene === "raid")
      hud.toast(`📍 Marked on your map: <b>${esc(CACHE_LABEL[reveals])}</b>. It'll be there next raid.`);
  }
  if (first) {
    dirty = true;
    sfx("ui");
    if (!list.length && G.scene === "raid")
      hud.toast(`📜 Note read: <b>${esc(itemDef(type).name)}</b>. Kept in your job log.`, "note");
  }
  notify(list);
  if (G.scene !== "raid" && dirty) {
    dirty = false;
    try {
      G.save = commitSave(G.save);
    } catch {}
  }
}
lootHooks.read = readNote;
lootHooks.note = (type) => noteTagHtml(READS_AS[type] ?? type);
lootHooks.readsAs = (type) => READS_AS[type] ?? null;
// the menu bar's Jobs and Notes pages in a raid (ui/menubar.ts)
menuPages.jobs = () => jobLogHtml(G.save, { items: G.pack, pack: G.pack, ctx: raidCtx() });
menuPages.notes = () => notesLogHtml(G.save);

// ---------------------------------------------------------------- the tracker line (HUD, under the minimap)
function buildTracker() {
  const layer = document.querySelector("#ui .ui-ref.h3");
  if (!layer) return;
  layer.querySelector(".q3-track")?.remove();
  const el = document.createElement("div");
  el.className = "q3-track raid v6-capsule";
  layer.appendChild(el);
  shownTrack = "";
  updateTracker();
}
let shownTrack = "";
/** the tracker's key labels become caps from the live bindings (ui/glyphs.ts); redrawn only when the text or the
 *  bindings/device change */
function updateTracker() {
  const el = document.querySelector<HTMLElement>("#ui .q3-track.raid");
  if (!el) return;
  const html = trackerHtml(G.save, raidCtx());
  const key = `${glyphs.version}|${html}`;
  if (key === shownTrack) return;
  shownTrack = key;
  el.innerHTML = html.replace(/<kbd>([^<]+)<\/kbd>/g, (_m, k: string) => legacyCap(k));
  el.style.display = html ? "" : "none";
}

// ---------------------------------------------------------------- the Keeper's panel (raid: the world keeps moving)
function keeperExtra() {
  return `<h4>Trades <span class="q3-dim">🍌 ${G.save.money}</span></h4><div class="rows">${TRADES.filter(
    (t) => !t.unlock || unlocked(G.save, t.unlock),
  )
    .map((t) => {
      const left = stock[t.item] ?? 0;
      return `<div class="row"><b>${esc(t.name)}</b><small>${esc(t.small)}${left ? ` · ${left} left` : " · gone for now"}</small><button class="act" data-a="trade:${t.item}" ${left && G.save.money >= t.price ? "" : "disabled"}>🍌 ${t.price}</button></div>`;
    })
    .join("")}</div>`;
}
function openKeeper(lines?: string[]) {
  closePanel(false);
  panel = document.createElement("div");
  panel.className = "panel npc raid v6";
  panel.innerHTML = dialogueHtml("keeper", G.save, {
    lines,
    items: G.pack,
    pack: G.pack,
    extra: keeperExtra(),
    ctx: raidCtx(),
  });
  panel.style.pointerEvents = "auto";
  document.getElementById("ui")!.appendChild(panel);
  panel
    .querySelectorAll<HTMLButtonElement>("button[data-a]")
    .forEach((b) => (b.onclick = () => keeperAct(b.dataset.a!)));
  mountDialogue(panel);
  mountScrollCues(panel);
  if (!lines) sfx("ui");
}
function closePanel(sound = true) {
  if (!panel) return;
  panel.remove();
  panel = null;
  if (sound) sfx("ui");
}
function keeperAct(a: string) {
  const [k, verb, id] = a.split(":");
  if (k === "trade") {
    const t = TRADES.find((q) => q.item === verb && (!q.unlock || unlocked(G.save, q.unlock)));
    if (!t || !(stock[t.item] > 0) || G.save.money < t.price) {
      sfx("nope");
      return;
    }
    if (!giveItem(own(t.item))) {
      sfx("nope");
      hud.toast("Your pack is full");
      return;
    }
    if (!debit(G.save, "trade", t.price, { note: t.item })) {
      sfx("nope");
      return;
    }
    stock[t.item]--;
    checkpointInventory(true);
    G.save = commitSave(G.save);
    sfx("cash");
    floatText(`−🍌 ${t.price}`, G.pp.clone().setY(2.6), "#fff3c4", 22);
    openKeeper(["A fair trade. The island approves."]);
    return;
  }
  if (k !== "q") return;
  if (verb === "accept") {
    if (accept(G.save, id)) {
      dirty = true;
      sfx("buy");
      hud.toast(`◆ Job taken: <b>${esc(questOf(id)!.title)}</b>`);
    }
    openKeeper();
    return;
  }
  if (verb === "track") {
    track(G.save, id);
    dirty = true;
    openKeeper();
    return;
  }
  if (verb === "turnin") {
    let paid: ReturnType<typeof payQuest> = null;
    try {
      paid = payQuest(G.save, id, { pack: G.pack, slots: G.packSlots });
    } catch (e) {
      console.error("job payout refused", e);
    }
    if (!paid || !paid.pack) {
      sfx("nope");
      openKeeper();
      return;
    }
    G.save = commitSave(paid.save);
    G.pack.length = 0;
    G.pack.push(...paid.pack);
    sortPack();
    for (const inst of paid.drop) placeItem(inst, G.pp.x + 0.8, G.pp.z + 0.8);
    checkpointInventory(true);
    hud.pack();
    sfx("rare");
    burst(new THREE.Vector3(keeper!.x, groundHeight(keeper!.x, keeper!.z) + 1.6, keeper!.z), 24, "#9dffb0", 1);
    if (cellarHint())
      hud.banner(
        "A secret: the Keepers' root cellar",
        "Under the great mangrove at the end of the Rootwalk. It fills again each raid",
      );
    openKeeper(questOf(id)!.done);
    return;
  }
}
const cellarHint = () => unlocked(G.save, "secret:root-cellar");
// E or Esc closes the Keeper's panel (capture: the settings plate must not open on the same Esc)
addEventListener(
  "keydown",
  (e) => {
    if (!panel || e.repeat || (e.key !== "Escape" && e.key.toLowerCase() !== "e")) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    closePanel();
  },
  true,
);
// the job log's Track and Show on map buttons on the raid's Jobs page; a pick redraws the page
document.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(
    ".mb3-page [data-a^='q:track:'], .mb3-page [data-a^='q:map:']",
  );
  if (!b) return;
  const [, verb, id] = b.dataset.a!.split(":");
  track(G.save, id);
  dirty = true;
  trackT = 0;
  sfx("ui");
  if (verb === "map")
    toggleMap(); // the map shows the tracked job's search area
  else refreshPage();
});
joblogHooks.refresh = () => {
  if (G.scene === "raid") refreshPage();
};
registerPadClose(".panel.npc.raid", () => closePanel());
/** the raid ended: credit an extraction to the jobs that want one (main.ts, with the settlement record) */
export function storyRaidEnd(record: { id: string; reason: string }) {
  closePanel(false);
  keeper = null;
  if (["bonked", "quit", "reload"].includes(record.reason)) return [];
  const list = questEvent(G.save, { t: "extract", dest, raid: record.id });
  if (list.length)
    try {
      G.save = commitSave(G.save);
    } catch {}
  tutorialRaidEnd(list);
  return list;
}
void questStatus;

// ---------------------------------------------------------------- the story bible's raid plants (section 8)
let plantSeen = new Set<string>();
const has = (type: string) =>
  [...homeItems(G.save), ...G.pack, ...(G.save.satchel?.items ?? []), ...G.pickups.map((p) => p.item)].some(
    (inst) => itemType(inst) === type,
  );
const readOrHeld = (note: string) => qs(G.save).notes.includes(note) || has(note);
const clearSpot = (x: number, z: number) => {
  for (const r of [0, 0.8, 1.6, 2.4, 3.2, 4])
    for (let k = 0; k < 12; k++) {
      const px = x + Math.sin(k * 0.52) * r,
        pz = z + Math.cos(k * 0.52) * r;
      if (walkable(px, pz)) return { x: px, z: pz };
    }
  return null;
};
/** add an item to a lootable's search after it was rolled (a search not yet begun gets it at the end) */
function slip(c: Crate, item: string) {
  const inst = own(item);
  const ss = c.session as unknown as
    | { duration: number; slots: { item: string; revealAt: number; revealed: boolean; taken: boolean }[] }
    | null
    | undefined;
  if (ss) {
    ss.duration += 1;
    ss.slots.push({ item: inst, revealAt: ss.duration, revealed: false, taken: false });
  }
  c.items?.push(inst);
}
function startPlants() {
  plantSeen = new Set();
  voucherCard = null;
  // Barney's bottles: after "Bottle Post", one washes up per raid on the tide line (in order, until all three are read)
  if (unlocked(G.save, "bottles:washing")) {
    const next = BOTTLE_NOTES.find((n) => !readOrHeld(n));
    if (next) {
      const rng = mulberry32((G.seed ^ 0xb0771e) >>> 0);
      for (let k = 0; k < 8; k++) {
        const at = clearSpot(-60 + rng() * 100, 108);
        if (at && inDemo(at.x, at.z)) {
          placeItem(own(next), at.x, at.z);
          break;
        }
      }
    }
  }
}
function stepPlants() {
  const s = qs(G.save);
  for (const e of G.enemies) {
    // the receipt: with the payroll, the first time Knucklebark goes down (until you've read it)
    if (isBoss(e) && e.down && !plantSeen.has("receipt") && !readOrHeld("note_sal_receipt")) {
      const body = G.crates.find((c) => c.kind === "body" && c.enemy === e);
      if (body) {
        plantSeen.add("receipt");
        slip(body, "note_sal_receipt");
      }
    }
    // the Warden's crate: on the loading dock once the foreman is down, while Dial wants it
    if (isBoss(e) && e.down && !plantSeen.has("crate") && s.active.includes("dial_crate") && !has("warden_crate")) {
      plantSeen.add("crate");
      const at = clearSpot(BOSS_ENCOUNTER.x + 3, BOSS_ENCOUNTER.z - 2);
      if (at) {
        placeItem(own("warden_crate"), at.x, at.z);
        const line = "That's her crate on the dock. Lift with your knees.";
        logRadio(line);
        hud.toast(`📻 <b>Dial:</b> ${line}`, "radio"); // story and a task recap: it waits out the fight
      }
    }
    // a Hired Gun, the first time one sees you
    if (
      e.armed?.faction === "hired" &&
      !e.down &&
      !plantSeen.has("merc") &&
      !["patrol", "sleep", "return"].includes(e.state)
    ) {
      plantSeen.add("merc");
      floatText(HIRED_LINES.firstSight, e.p.clone().setY(e.p.y + 2.6), "#f3ead6", 20);
    }
  }
  for (const c of G.crates) {
    // the saucer's sealed pod holds a laminated voucher (until you've read it): the card lies in the pod while it's
    // there
    if (c.socket === "alien-pod" && !plantSeen.has("voucher") && !c.started && !readOrHeld("note_alien_voucher")) {
      plantSeen.add("voucher");
      slip(c, "note_alien_voucher");
      voucherCard = hang(c.obj, "voucher_slot", "prop_voucher");
      if (voucherCard) voucherCard.rotation.y = 0.35;
    }
    if (c.socket === "alien-pod" && voucherCard && !holds(c, "note_alien_voucher")) {
      voucherCard.removeFromParent();
      voucherCard = null;
    }
    // R-1's panel prints a strip of tape before the parts drop: it hangs out of the slot on its chest, and reads on the
    // HUD
    if (c.socket === "robot-panel" && c.started && !plantSeen.has("tape")) {
      plantSeen.add("tape");
      tape("ASSET LOCATED. 1 SUIT. 1 BRIEFCASE. 1 BOWLER. VALUE: PENDING. OWNER: PENDING. COUNTING.");
      const strip = hang(c.obj, "tape_slot", "prop_tape_strip");
      if (strip)
        setLabel(
          strip,
          "tape_label",
          labelMat(64, 448, "#f6f1e2", (x, w, h) => {
            // printed down the strip, a line to a row
            x.fillStyle = "#1f1d1a";
            x.font = '700 15px "IBM Plex Mono", monospace';
            [
              "ASSET",
              "LOCATED",
              "",
              "1 SUIT",
              "1 CASE",
              "1 BOWLER",
              "",
              "VALUE:",
              "PENDING",
              "OWNER:",
              "PENDING",
              "",
              "COUNT",
              "ING...",
            ].forEach((line, i) => x.fillText(line, w / 2, 26 + i * 30, w - 6));
            void h;
          }),
        );
    }
  }
}
let voucherCard: THREE.Object3D | null = null;
/** is this item still in the lootable (not yet taken out of its search)? */
const holds = (c: Crate, type: string) => {
  const ss = c.session as unknown as { slots: { item: string; taken: boolean }[] } | null | undefined;
  return ss
    ? ss.slots.some((q) => !q.taken && itemType(q.item) === type)
    : !!c.items?.some((i) => itemType(i) === type);
};
/** a small kit prop on a raid prop's named point (R-1's tape_slot, the pod's voucher_slot:
 *  tools/blender/build/g_factions.py). It is a child of that prop, so it goes when the prop is cleared at the next raid
 *  (ai/raid-events.ts disposeProp) */
function hang(on: THREE.Object3D | undefined, slot: string, name: string): THREE.Object3D | null {
  const at = (on?.userData.parts as Record<string, THREE.Object3D> | undefined)?.[slot];
  if (!on || !at) return null;
  try {
    const b = kitAsset(name),
      root = b.parts.root;
    for (const p of b.pieces) {
      const m = new THREE.Mesh(p.geo, kitMaterial(p.mat));
      m.castShadow = m.receiveShadow = true;
      m.userData.ownedGeometry = true;
      root.add(m);
    }
    root.position.copy(at.position);
    on.add(root);
    return root;
  } catch (e) {
    console.warn(`story plant ${name}: kit missing`, e);
    return null;
  }
}
function tape(text: string) {
  const layer = document.querySelector("#ui .ui-ref.h3");
  if (!layer) return;
  const el = document.createElement("div");
  el.className = "tape3";
  el.textContent = text;
  layer.appendChild(el);
  sfx("tick");
  requestAnimationFrame(() => el.classList.add("on"));
  setTimeout(() => {
    el.classList.remove("on");
    setTimeout(() => el.remove(), 500);
  }, 6000);
}
