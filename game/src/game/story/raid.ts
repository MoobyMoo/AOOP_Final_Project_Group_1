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
import { noteFeat } from "../core/raid-journal";
import {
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
  type QuestNotice,
} from "../core/quests";
import { STORY_SOCKETS, inDemo } from "../world/map/grove";
import { CLEARINGS } from "../world/layout";
import { itemType, own } from "../loot/instances";
import { mulberry32 } from "../loot/tables";
import { itemDef } from "../loot/items";
import { placeItem } from "../loot/crates";
import { createSearch } from "../loot/search";
import { block, zoneAt } from "../world/grid";
import { groundHeight, meshHeightMax } from "../world/terrain";
import { isBoss } from "../ai/boss";
import { supplyDropIn, supplyDropArea } from "../world/interact";
import { npcRig, RADIO_TOASTS } from "./npcs";
import { keeperCampModel, cellarModel, KEEPER_DECK_R } from "./props";
import { esc, logRadio, noteTagHtml, trackerHtml } from "./dialogue";
import { jobLogHtml, notesLogHtml } from "./joblog";
import { guide, questGuide } from "./guidance";
import { markOf, poseMark } from "./marks";
import { questArea } from "./quest-areas";
import { menuPages, refreshPage } from "../ui/menubar";
import { toggleMap } from "../ui/mapview";
import { registerPadClose } from "../ui/menunav";
import { tutorialRaidStart, tutorialRaidStep, tutorialRaidEnd } from "./tutorial";
import { spawned, wanted } from "./raid-items";
import { BOTTLE_NOTES } from "../loot/storyitems";
import { NOTES, CACHE_LABEL, READS_AS } from "../loot/storyitems";
import { extraMarks } from "../ui/mapdata";
import { crate as crateKit } from "../world/kit_build";
import { mergePieces } from "../world/kitutil";
import { localPlayer } from "../core/players";
import { storyRun } from "./raid-state";
import { TRADES, closePanel, openKeeper, raidCtx } from "./keeper";
import { clearSpot, readOrHeld, stepPlants } from "./raid-plants";
const koSeen = new Set<number>();

/** where this raid was deployed to (main.ts, from the departure request) */
export const setRaidDestination = (id: string) => {
  storyRun.dest = id;
};
export const storyPanelOpen = () => !!storyRun.panel;

// ---------------------------------------------------------------- raid start
export function storyRaidStart() {
  const me = localPlayer();
  koSeen.clear();
  spawned.clear();
  storyRun.lastArea = "";
  storyRun.trackT = 0;
  storyRun.dirty = false;
  storyRun.warned = false;
  closePanel();
  storyRun.markT = 0;
  storyRun.stock = Object.fromEntries(TRADES.map((t) => [t.item, t.n]));
  for (const e of G.enemies) if (e.down) koSeen.add(e.id);
  // loose notes
  for (const s of STORY_SOCKETS.items)
    if (s.x !== undefined && s.z !== undefined && inDemo(s.x, s.z) && wanted(s.item)) {
      spawned.add(s.item);
      placeItem(own(s.item), s.x, s.z);
    }
  // the Grove Keeper's camp
  storyRun.keeper?.camp.removeFromParent();
  storyRun.keeper?.rig.root.removeFromParent();
  storyRun.keeper = null;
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
    storyRun.keeper = { rig, camp, x: k.x, z: k.z, yaw: k.yaw };
    const mark = markOf("keeper");
    mark.visible = false;
    mark.userData.perRaid = true;
    G.stage.scene.add(mark);
  }
  // the root cellar (the Keeper's secret): a cache under the great mangrove, refilled each raid
  storyRun.cellar?.removeFromParent();
  storyRun.cellar = null;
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
    storyRun.cellar = obj;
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
  for (const id of wantedItems(G.save)) if (!me.lootCtx.orderNeeds.includes(id)) me.lootCtx.orderNeeds.push(id);
  // the Radio Operator: a hint for the tracked job a few seconds in
  storyRun.radioT = radioIn(G.save) && !G.bot ? 3.5 : -1;
  buildTracker();
  // the story bible's raid plants (bottles, the crate, the receipt, the voucher, the tape, the merc line)
  startPlants();
  tutorialRaidStart(); // Uncle Barney's tutorial: the launch counts; a gentler first raid (story/tutorial.ts)
}
const caches: THREE.Object3D[] = [];

// ---------------------------------------------------------------- per sim step
export function storyStep(dt: number) {
  const me = localPlayer();
  if (!me.alive) {
    closePanel();
    return;
  }
  // visits
  if (me.area && me.area !== storyRun.lastArea) {
    storyRun.lastArea = me.area;
    notify(questEvent(G.save, { t: "visit", area: me.area }));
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
  if (storyRun.keeper) keeperMark(dt);
  if (storyRun.keeper) {
    const d = flat(me.pp, storyRun.keeper);
    if (storyRun.panel && d > 3.4) closePanel();
    else if (!storyRun.panel && !G.bot && d < KEEPER_DECK_R + 1.0 && !me.zipping) {
      hud.prompt("E · Talk to the Grove Keeper");
      if (me.intent.interact) openKeeper();
    }
  }
  // the Radio Operator
  if (storyRun.radioT > 0 && (storyRun.radioT -= dt) <= 0) radioTip();
  const drop = supplyDropIn();
  if (radioIn(G.save) && !storyRun.warned && drop !== null && drop < 18 && drop > 0) {
    storyRun.warned = true;
    const area = CLEARINGS.find((c) => c.id === supplyDropArea())?.name ?? "the island";
    const line = `Bandit balloon's losing height over ${area}. Watch for red smoke.`;
    logRadio(line);
    hud.toast(`📻 <b>Dial:</b> ${esc(line)}`); // a hazard: at once
    sfx("notice");
  }
  if (storyRun.dirty) {
    storyRun.dirty = false;
    try {
      G.save = commitSave(G.save);
    } catch (e) {
      console.warn("story save", e);
    }
  }
  if ((storyRun.trackT -= dt) <= 0) {
    storyRun.trackT = 0.25;
    updateTracker();
  }
  tutorialRaidStep(dt);
  stepPlants();
}

function keeperMark(dt: number) {
  const me = localPlayer();
  if ((storyRun.markT -= dt) <= 0) {
    storyRun.markT = 0.5;
    storyRun.keeperWork = jobsOf(G.save, "keeper", me.pack).some((j) => j.st === "available" || j.st === "ready");
    storyRun.keeperPrimary = guide(G.save, raidCtx()).npc === "keeper";
  }
  poseMark(
    markOf("keeper"),
    storyRun.keeper!.rig.sockets.head,
    storyRun.keeperWork || storyRun.keeperPrimary,
    storyRun.keeperPrimary,
    G.time,
  );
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
function notify(list: QuestNotice[]) {
  if (!list.length) return;
  storyRun.dirty = true;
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
  storyRun.trackT = 0;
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
    storyRun.dirty = true;
    if (G.scene === "raid")
      hud.toast(`📍 Marked on your map: <b>${esc(CACHE_LABEL[reveals])}</b>. It'll be there next raid.`);
  }
  if (first) {
    storyRun.dirty = true;
    sfx("ui");
    if (!list.length && G.scene === "raid")
      hud.toast(`📜 Note read: <b>${esc(itemDef(type).name)}</b>. Kept in your job log.`, "note");
  }
  notify(list);
  if (G.scene !== "raid" && storyRun.dirty) {
    storyRun.dirty = false;
    try {
      G.save = commitSave(G.save);
    } catch {}
  }
}

// ---------------------------------------------------------------- the tracker line (HUD, under the minimap)
function buildTracker() {
  const layer = document.querySelector("#ui .ui-ref.h3");
  if (!layer) return;
  layer.querySelector(".q3-track")?.remove();
  const el = document.createElement("div");
  el.className = "q3-track raid v6-capsule";
  layer.appendChild(el);
  storyRun.shownTrack = "";
  updateTracker();
}

/** the tracker's key labels become caps from the live bindings (ui/glyphs.ts); redrawn only when the text or the
 *  bindings/device change */
function updateTracker() {
  const el = document.querySelector<HTMLElement>("#ui .q3-track.raid");
  if (!el) return;
  const html = trackerHtml(G.save, raidCtx());
  const key = `${glyphs.version}|${html}`;
  if (key === storyRun.shownTrack) return;
  storyRun.shownTrack = key;
  el.innerHTML = html.replace(/<kbd>([^<]+)<\/kbd>/g, (_m, k: string) => legacyCap(k));
  el.style.display = html ? "" : "none";
}
/** Wire the raid's story into the map, the loot screen, the menu bar and the keys. main.ts calls it once at boot, in
 *  its fixed order (these used to run when the module loaded, so the load order decided who registered first). */
export function initStoryRaid() {
  const me = localPlayer();
  // the tracked job's current area on the map and the minimap (the audit's G7: the selected task only, from authored
  // areas, never every job's; it goes when the task is done or another job is tracked), and the caches you know of
  extraMarks.push(() => {
    if (!G.save || G.scene !== "raid") return [];
    const g = guide(G.save, raidCtx());
    const area = g.purpose.startsWith("quest:") || g.purpose.startsWith("ready:") ? questArea(g.area) : null;
    if (!area || !inDemo(area.x, area.z)) return [];
    return [
      {
        id: `job-${g.purpose}`,
        kind: "job" as const,
        x: area.x,
        z: area.z,
        r: area.r,
        label: `${g.title}: ${g.action}`,
      },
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
  lootHooks.read = readNote;
  lootHooks.note = (type) => noteTagHtml(READS_AS[type] ?? type);
  lootHooks.readsAs = (type) => READS_AS[type] ?? null;
  // the menu bar's Jobs and Notes pages in a raid (ui/menubar.ts)
  menuPages.jobs = () => jobLogHtml(G.save, { items: me.pack, pack: me.pack, ctx: raidCtx() });
  menuPages.notes = () => notesLogHtml(G.save);
  // E or Esc closes the Keeper's panel (capture: the settings plate must not open on the same Esc)
  addEventListener(
    "keydown",
    (e) => {
      if (!storyRun.panel || e.repeat || (e.key !== "Escape" && e.key.toLowerCase() !== "e")) return;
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
    storyRun.dirty = true;
    storyRun.trackT = 0;
    sfx("ui");
    if (verb === "map")
      toggleMap(); // the map shows the tracked job's search area
    else refreshPage();
  });
  registerPadClose(".panel.npc.raid", () => closePanel());
}
/** the raid ended: credit an extraction to the jobs that want one (main.ts, with the settlement record) */
export function storyRaidEnd(record: { id: string; reason: string }) {
  closePanel(false);
  storyRun.keeper = null;
  if (["bonked", "quit", "reload"].includes(record.reason)) return [];
  const list = questEvent(G.save, { t: "extract", dest: storyRun.dest, raid: record.id });
  if (list.length)
    try {
      G.save = commitSave(G.save);
    } catch {}
  tutorialRaidEnd(list);
  return list;
}
void questStatus;
function startPlants() {
  storyRun.plantSeen = new Set();
  storyRun.voucherCard = null;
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
