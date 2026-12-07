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
import { G, flat, type Crate, type Enemy } from "../core/state";
import { glyphs } from "../core/bindings";
import { legacyCap } from "../ui/glyphs";
import { hud } from "../ui/hud";
import { lootHooks } from "../ui/lootview";
import { commitSave } from "../core/save";
import { sfx } from "../core/audio";
import { noteFeat } from "../core/raid-journal";
import { qs, questEvent, questOf, questStatus, radioIn, track, trackedQuest, unlocked, wantedItems } from "../core/quests";
import type { KoEvent } from "../core/quests";
import { GUNS } from "../combat/guns";
import { STORY_SOCKETS, inDemo } from "../world/map/grove";
import { CLEARINGS } from "../world/layout";
import { own } from "../loot/instances";
import { mulberry32 } from "../loot/tables";
import { placeItem } from "../loot/crates";
import { createSearch } from "../loot/search";
import { placeAt, zoneAt } from "../world/grid";
import { block } from "../world/grid-block";
import { groundHeight, meshHeightMax } from "../world/terrain-height";
import { isBoss } from "../ai/boss";
import { supplyDropIn, supplyDropArea } from "../world/interact";
import { updateStorySupplyNotices } from "./supply-notices";
import { npcRig, RADIO_TOASTS } from "./npcs";
import { keeperCampModel, cellarModel, KEEPER_DECK_R } from "./props";
import { esc, logRadio, noteTagHtml, trackerHtml } from "./dialogue";
import { addJobLogRefresh, jobLogHtml, notesLogHtml } from "./joblog";
import { markOf } from "./marks";
import { jobMarks } from "./job-marks";
import { menuPages, refreshPage } from "../ui/menubar";
import { focusMapArea, focusNearestExtraction } from "../ui/mapview";
import { questGuide } from "./guidance";
import { questArea } from "./quest-areas";
import { registerPadRoot } from "../ui/menunav";
import { registerBack } from "../ui/backout";
import { tutorialRaidStart, tutorialRaidStep, tutorialRaidEnd } from "./tutorial";
import { spawned, wanted } from "./raid-items";
import { BOTTLE_NOTES, CACHE_LABEL, READS_AS } from "../loot/storyitems";
import { extraMarks } from "../ui/mapdata";
import { fieldShelters, shelterBedStatus } from "../world/shelters";
import { crate as crateKit } from "../world/kit_build";
import { mergePieces } from "../world/kitutil";
import { localPlayer } from "../core/players";
import { storyRun } from "./raid-state";
import { TRADES, closePanel, openKeeper, raidCtx } from "./keeper";
import { clearSpot, readOrHeld, stepPlants } from "./raid-plants";
import { keeperMark, notify, readNote } from "./raid-notes";
/** knockouts already counted: by the scan (any KO), and as yours (koMine: the local player landed it) */
const koSeen = new Set<number>(),
  koMine = new Set<number>();

/** where this raid was deployed to (main.ts, from the departure request) */
export const setRaidDestination = (id: string) => {
  storyRun.dest = id;
};
export const storyPanelOpen = () => !!storyRun.panel;

// ---------------------------------------------------------------- raid start
export function storyRaidStart() {
  const me = localPlayer();
  koSeen.clear();
  koMine.clear();
  spawned.clear();
  storyRun.lastArea = "";
  storyRun.trackT = 0;
  storyRun.dirty = false;
  storyRun.warned = false;
  closePanel();
  storyRun.markT = 0;
  storyRun.stock = Object.fromEntries(TRADES.map((t) => [t.item, t.n]));
  for (const e of G.enemies)
    if (e.down) {
      koSeen.add(e.id);
      koMine.add(e.id);
    }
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
  updateStorySupplyNotices(true);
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
    const seen = qs(G.save).seen, key = `explored:${me.area}`;
    if (!seen.includes(key)) { seen.push(key); storyRun.dirty = true; }
    notify(questEvent(G.save, { t: "visit", area: me.area }));
  }
  // knockouts, each counted at most twice: by the scan (any KO, whoever landed it), and once more when it was yours
  // (e.ko: the weapon and the headshot, for jobs that name them). core/quests.ts keeps the two sets of jobs apart, so
  // no job counts one KO twice. A co-op guest's own KO record arrives in the host's hit message (net/guest.ts)
  for (const e of G.enemies) {
    if (e.down && !koSeen.has(e.id)) {
      koSeen.add(e.id);
      if (isBoss(e)) noteFeat("ko:boss");
      notify(questEvent(G.save, koEvent(e)));
    }
    if (e.ko?.by.local && !koMine.has(e.id)) {
      koMine.add(e.id);
      notify(questEvent(G.save, koEvent(e, e.ko)));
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
    updateStorySupplyNotices();
    updateTracker();
  }
  tutorialRaidStep(dt);
  stepPlants();
}
/** a knockout as a job event: who it was, where it went down (the nearest named place, so a body that slid or
 *  chased just past a zone's edge still counts there), and, when it was yours, with what */
function koEvent(e: Enemy, ko?: Enemy["ko"]): KoEvent {
  return {
    t: "ko",
    kind: e.kind,
    boss: isBoss(e),
    fauna: e.fauna,
    faction: e.armed?.faction,
    area: placeAt(e.p.x, e.p.z),
    by: ko && { weapon: ko.weapon, cls: GUNS[ko.weapon]?.cls, head: ko.head },
  };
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
  // every accepted job's current area on the map and the minimap, the tracked one bright (story/job-marks.ts), and
  // the caches you know of
  extraMarks.push(() => (G.save && G.scene === "raid" ? jobMarks(G.save, raidCtx(), inDemo) : []));
  extraMarks.push(() => G.scene !== "raid" ? [] : fieldShelters.map(shelter => ({
    id: `shelter-${shelter.id}`, kind: "shelter" as const, x: shelter.x, z: shelter.z,
    label: `${shelter.temporary ? "Temporary shelter" : "Built house"} · ${Math.round(Math.hypot(shelter.x - localPlayer().pp.x, shelter.z - localPlayer().pp.z))} m · ${shelterBedStatus()}`, name: "Shelter",
  })));
  // your lost gear from the last bonk-out, until you have taken it all (DESIGN "Getting bonked out"; Duckov's tomb)
  extraMarks.push(() =>
    G.crates
      .filter((c) => c.fixed === "satchel" && !(c.session ? c.session.slots.every((q) => q.taken) : !c.items?.length))
      .map((c) => ({ id: `body-${c.id}`, kind: "body" as const, x: c.x, z: c.z, label: "Your lost gear" })),
  );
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
  addJobLogRefresh(() => {
    if (G.scene === "raid") refreshPage();
  });
  // the Keeper's panel is a conversation: E turns its pages (story/typewriter.ts), Esc and B close it (ui/backout.ts)
  // the job log's Track and Show on map buttons on the raid's Jobs page; a pick redraws the page
  document.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(
      ".mb3-page [data-a^='q:track:'], .mb3-page [data-a^='q:map:'], .q3-track [data-a^='q:track:'], .q3-track.raid [data-a^='q:map:'], .q3-track.raid [data-a^='q:exit:']",
    );
    if (!b) return;
    const [, verb, id] = b.dataset.a!.split(":");
    const quest = questOf(id);
    if (!quest) return;
    track(G.save, id);
    storyRun.dirty = true;
    storyRun.trackT = 0;
    sfx("ui");
    if (verb === "exit") {
      if (!focusNearestExtraction()) hud.toast("No usable extraction on this floor. Check your map for a route to another floor.");
    } else if (verb === "map") {
      const area = questArea(questGuide(G.save, quest, raidCtx()).area)
        ?? (id === "final_escape" ? jobMarks(G.save, raidCtx(), inDemo).find(mark => mark.id === "final-objective") : null);
      focusMapArea(area);
    }
    else refreshPage();
  });
  registerPadRoot(".panel.npc.raid");
  registerBack("keeper", storyPanelOpen, () => closePanel());
}
/** the raid ended: credit an extraction to the jobs that want one (main.ts, with the settlement record) */
export function storyRaidEnd(record: { id: string; reason: string }) {
  closePanel(false);
  storyRun.keeper = null;
  if (["bonked", "quit", "reload"].includes(record.reason)) return [];
  // the settlement's reason is the way out (world/extraction.ts ExitId): jobs that name one check it
  const list = questEvent(G.save, { t: "extract", dest: storyRun.dest, raid: record.id, via: record.reason });
  if (list.length)
    try {
      G.save = commitSave(G.save);
    } catch {
      // the write failed (storage full or blocked): the progress stays in memory, and the next save writes it
    }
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
