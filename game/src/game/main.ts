// Bananaville G1 entry. Scene flow: creator (first launch) → bunker → raid → bunker (summary). Fixed-step sim (1/60),
// render per frame. ?bot=1 lets the pacing bot play; ?ts=N speeds time up; ?fresh=1 starts a new save; ?raid=1 skips
// home.
import { prepackForRaid } from "./home/prepack";
import { raidDifficulty } from "./core/difficulty";
import { completedRaidEvent } from "./world/random-event";
import { renderPetCompanion } from "./render/pet-companion";
import { renderEscapeCargo } from "./render/escape-cargo";
import { renderFinalMission } from "./ui/final-evacuation";
import { finalEndingHtml, finalRetryHtml } from "./ui/final-ending";
import { currentSaveSlot, saveSlotName } from "./core/save-slots";
import { raidPreparationAdvice } from "./core/raid-advice";
import { raidDamageSummary, lastDamageSource } from "./core/damage-log";
import { gunOf } from "./combat/guns";
import { activePet } from "./core/pets";
import { initSocialPresence } from "./net/social-api";
import { renderDayNight } from "./render/day-night";
import { initCamp, campOpen, renderCampUi } from "./ui/camp";
import { isSleeping } from "./core/shelter-state";
import { renderBedSleep } from "./world/shelters";
import { CLEARINGS } from "./world/layout";
import { placeAt } from "./world/grid";
import "./styles"; // first: it fixes the order of every stylesheet
import { preloadBuild } from "./world/kit-load";
import * as THREE from "three";
import { Stage } from "./render/stage";
import { Input, type Intent } from "./core/input";
import { glyphs } from "./core/bindings";
import { G } from "./core/state";
import { commitSave, load, profileKey } from "./core/save";
import { countItems } from "./loot/stacks";
import { unlockAudio, sfx, stepOn, gunShot, factoryHum, gunReload, sfxAt } from "./core/audio";
import { musicTick, setMusic, sting, musicState } from "./core/music";
import { interpSnap, interpApply, interpRestore } from "./core/interp";
import { startRaid, stepRaid, buildRaidWorld, raidScene, quitRaid, type RaidResult } from "./core/raid";
import { renderRaid } from "./core/raid-render";
import { settleDeploy, cancelDeploy, type DeployRequest } from "./core/deployment";
import { hideCurtain, warmDispatchCrops } from "./home/dispatch";
import { materialize } from "./actors/dissolve";
import { initSettings, pauseNav, settingsOpen } from "./ui/settings";
import { initBackOut, padBack } from "./ui/backout";
import { perf } from "./core/perf";
import { cullStats, checkFrozen } from "./render/cull";
import { gfx, gfxState, initGraphicsClass } from "./render/graphics";
import { autoDetect } from "./render/gfxdetect";
import { closeLoot, lootOpen, lootTarget, openLoot, initLootView } from "./ui/lootview";
import { bindHud } from "./ui/hudport";
import { canPauseWorld } from "./core/session";
import { readCommands, setCommandSource, localPlayer } from "./core/players";
import { installToolHandles, legacyG } from "./dev/legacy-g";
import { preloadNature } from "./world/kit_nature";
import { preloadHouse } from "./world/buildings";
import { preloadGroundItems } from "./loot/ground";
import { preloadFauna } from "./ai/fauna-model";
import { enterBunker, stepBunker, leaveBunker, homeApi, initBunkerKeys } from "./home/bunker";
import { renderBunker } from "./home/vault-walk";
import { bunkerScene } from "./home/bunker-state";
import { openCreator, renderCreator } from "./ui/creator";
import { buildMapShots, toggleMap, mapOpen, initMapView } from "./ui/mapview";
import { toggleMinimap } from "./ui/minimap";
import { menuPageOpen } from "./ui/menubar";
import { initRaidLoot } from "./loot/raidloot";
import { payoutSlip } from "./ui/payout";
import { initMenuKeys, padMenus } from "./ui/menunav";
import { createRig, preloadCharacters, RIG_TUNE } from "./actors/rig";
import { createKingpin } from "./combat/kingpin";
import { createGunFx } from "./combat/gunfx";
import { createGunView, gunPickupModel, preloadGunModels } from "./combat/gunmodels";
import { groundHooks } from "./loot/ground-models";
import { GUNS } from "./combat/guns";
import { EMPTY_GUN } from "./loot/attachments";
import { own } from "./loot/instances";
import { arsenalHooks } from "./combat/arsenal";
import { botTick, setBot } from "./core/botdrive";
import { createBot } from "./core/bot";
import { hud } from "./ui/hud";
import { setRaidDestination, storyRaidEnd, storyPanelOpen, initStoryRaid } from "./story/raid";
import { playIntro, initIntro } from "./story/intro";
import { homeItems, questOf, questStatus, taskProgress, qs, skipTutorial } from "./core/quests";
import { storySettlementHtml } from "./story/main-story-ui";
import { beginTutorial, initTutorial } from "./story/tutorial";
import { initTick } from "./story/tick"; // the tick (never explained)
import { initEconClicks } from "./home/econ-ui";
import { sellable } from "./home/econ-fence";
import { slipExtrasHtml } from "./home/econ-don";
import { receiptLine } from "./story/guidance";

import { initGunStats } from "./combat/gunstats";
import { initScale } from "./ui/scale";
import { initTypewriter } from "./story/typewriter";
import { initTalkStages } from "./story/talk-stage";
import { initJobLog } from "./story/joblog";
import { initPlayer } from "./actors/player";
import { initVaultStory } from "./story/vault";
import { initBaseBuild } from "./home/basebuild";
import { initBuildPad } from "./home/build-pad";
import { initCreatorPad } from "./ui/creator-pad";
import { initCoop, joinFromLink } from "./net/coop-ui";
import { followLaunch } from "./home/vault-launch";
import { installGameHandle } from "./dev/game-handle"; // last, so every module main.ts imports itself keeps its load slot

const QS = new URLSearchParams(location.search);

// ---- wiring, in one fixed order. No module registers a listener or fills another module's hooks when it loads: each
// does it in its init function, called here before anything else runs. So the order modules load in (which follows
// the import graph) can't change which listener runs first or which hook wins. This order is the one these ran in
// when they still ran at load (master d047cbb's module order), so behaviour is unchanged; keep it.
// The game's systems reach the HUD and the loot screen through ui/hudport.ts: plug them in before anything can call
bindHud(hud, { open: openLoot, close: closeLoot, isOpen: lootOpen, target: lootTarget });
initBackOut(); // first: Esc's one listener runs before every other key listener (ui/backout.ts)
installToolHandles(); // the test tools' handles, bound to the local player (dev/legacy-g.ts)
initGunStats(localPlayer());
initScale();
initLootView();
initTypewriter();
initTalkStages();
initJobLog();
initMapView();
initTutorial();
initIntro();
initStoryRaid();
initRaidLoot();
initPlayer();
initGraphicsClass();
initVaultStory();
initEconClicks();
initBaseBuild();
initBuildPad();
initCreatorPad();
initMenuKeys();
initBunkerKeys();
initTick();
initCoop(followLaunch); // Host and Join (net/coop-ui.ts)
G.stage = new Stage(document.getElementById("game") as HTMLCanvasElement);
// first launch only: a GPU-name check and a short fill test pick the graphics preset (render/gfxdetect.ts)
autoDetect(G.stage.renderer);
G.input = new Input(G.stage.renderer.domElement);
if (QS.has("fresh")) localStorage.removeItem(profileKey());
G.save = load();
G.bot = QS.has("bot");
localPlayer().intent = G.input.read(0, G.scene === "bunker");
// test only (tools/botrun.mjs sanity runs): a fresh bot save starts with this gun in gun 1 and 90 rounds of its
// caliber, the Kingpin in gun 2, so the bot fires, reloads and switches a new gun from its first raid. Home-side,
// before any raid
{
  const id = QS.get("botgun"),
    def = id ? GUNS[id] : undefined;
  if (G.bot && QS.has("fresh") && def && !def.bound) {
    G.save.guns = [{ inst: own(id!), atts: { ...EMPTY_GUN } }, G.save.guns[0]];
    G.save.ammo[def.caliber] += 90;
    G.save = commitSave(G.save);
  }
}
if (G.bot) {
  const bot = createBot({
    greed: Number(QS.get("greed") ?? 0.5),
    reactionLag: Number(QS.get("lag") ?? 0.25),
    seed: Number(QS.get("botseed") ?? QS.get("seed") ?? 1),
  });
  setBot(bot);
  (window as unknown as { __bot: unknown }).__bot = bot;
}
// the local player's commands: the bot's, or this machine's keyboard, mouse and pad
setCommandSource(localPlayer(), G.bot ? botTick : (dt) => G.input.read(dt, G.scene === "bunker"));
localPlayer().bot = G.bot;
if (QS.has("dev"))
  Object.assign(window as unknown as object, {
    __G: legacyG(), // the tools' view: the hero's fields read the local player (dev/legacy-g.ts)
    __RIG_TUNE: RIG_TUNE,
    __music: musicState,
    __sfx: { sfx, stepOn, gunShot, factoryHum, gunReload, sfxAt, sting },
  }); // captures and debugging only
for (const kind of ["pointerdown", "keydown"]) addEventListener(kind, unlockAudio);
// the pause screen (ui/settings.ts): Esc or Start with nothing open (ui/backout.ts), never while the pod is leaving;
// quitting a raid from it is a bonk-out (core/raid.ts quitRaid)
initSettings({ busy: () => G.scene === "bunker" && homeApi.launching(), quit: () => quitRaid() });

// world + rig up front (the map snapshot needs the raid scene built); the gun model is a GLB, loaded before anything
// asks for it
await preloadGunModels(); // the Kingpin's GLB, every gun's GLB that has landed, placeholders for the rest
Object.assign(arsenalHooks, { createView: createGunView, changed: () => hud.ammo() });
groundHooks.gunModel = gunPickupModel;
// structures kit (bunker room, raid structures)
await preloadBuild().catch((e) => console.warn("build kit missing, bunker uses the blockout", e));
await preloadCharacters(); // character GLBs (rig v2): createRig() is synchronous once this resolves
// nature + building kits (the structures kit is loaded above): the raid world builds from them
await Promise.all([preloadNature(), preloadHouse(), preloadGroundItems(), preloadFauna()]);
buildRaidWorld();
G.stage.setScene(raidScene);
buildMapShots(raidScene);
warmDispatchCrops();
// UI captures and tools/uitest.mjs
if (QS.has("dev")) (window as unknown as { __ui: unknown }).__ui = await import("./ui/devhooks");
if (QS.has("tune")) (await import("./ui/tunepanel")).openTunePanel();
if (QS.has("dev"))
  (window as unknown as { __story: unknown }).__story = {
    portrait: (await import("./story/portrait")).portrait,
    quests: await import("./core/quests"),
  }; // story captures and tests // live tuning panel (core/tune.ts)
// the glitch hunt (tools/glitchcheck.mjs)
if (QS.has("glitch")) (window as unknown as { __glitch: unknown }).__glitch = await import("./dev/glitch");
localPlayer().rig = createRig("monkey", G.save.look);
localPlayer().gun = createKingpin();
localPlayer().fx = createGunFx(raidScene);
localPlayer().rig.sockets.handR.add(localPlayer().gun.root);
localPlayer().rig.setGear?.(G.save.gear);

function goHome(summary?: string) {
  setMusic("bunker");
  enterBunker(goRaid, goMirror, summary);
}
function goMirror() {
  leaveBunker();
  openCreator(() => goHome(), bunkerScene);
}
/** the pod fired (home/bunker.ts): the curtain is up; build the raid behind it at the destination's entry group.
 *  If the raid fails to start, the fare is refunded and you're back in the vault (SYSTEMS_PORT R01: roll back). */
function goRaid(req: DeployRequest) {
  const outbound = structuredClone(G.save);
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      try {
        leaveBunker();
        setRaidDestination(req.destinationId);
        startRaid(onRaidEnd, { entryGroup: req.entryGroup, title: req.name, map: req.map });
        // the Banana Express sets you down: the reverse of its send (home/pod-send.ts), cosmetic, nothing waits on it
        materialize(localPlayer().rig.root, raidScene, () => sfx("pop"));
        setMusic("raid");
        settleDeploy();
      } catch (e) {
        console.error("deploy failed", e);
        G.save = outbound;
        try {
          cancelDeploy(structuredClone(outbound), (next) => {
            delete next.deployReceipt;
            G.save = commitSave(next);
          });
          goHome(`<header><h2>The pod jammed</h2></header><p>The fare and loadout are back. Try again.</p>`);
        } catch (error) {
          console.error("refund save failed", error);
          goHome(
            `<header><h2>Save unavailable</h2></header><p>Your fare refund is pending. Reload when storage is available.</p>`,
          );
        }
      }
      hideCurtain();
    }),
  );
}
/** the named place around a point (the area banner's names, ui/hud-frame.ts): where your lost gear lies */
const placeName = (x: number, z: number) => CLEARINGS.find((c) => c.id === placeAt(x, z))?.name;
function onRaidEnd(r: RaidResult) {
  const me = localPlayer();
  const sv = G.save,
    record = sv.settlements?.find((entry) => entry.id === r.raidId);
  if (!record || shownSettlements.has(record.id)) return;
  shownSettlements.add(record.id);
  const kills = Object.values(r.log.kills).reduce((x, y) => x + y, 0);
  record.report = { finishedAt: Date.now(), kills, crates: r.log.crates, difficulty: raidDifficulty.id, event: completedRaidEvent,
    damage: raidDamageSummary(), defeatCause: r.how === "bonked" ? r.cause ?? lastDamageSource() : undefined };
  record.report.advice = raidPreparationAdvice({ reason: r.how, cause: r.cause, carried: me.pack, lost: record.lost,
    calibers: [...new Set(sv.guns.flatMap(slot => slot && gunOf(slot.inst) ? [gunOf(slot.inst)!.caliber] : []))], loaded: me.loaded[0] + me.loaded[1] });
  if (record.finalMission?.outcome === "escaped") {
    const pet = activePet(sv);
    record.finalMission.souvenir = { character: saveSlotName(currentSaveSlot), raids: sv.raids, extracts: sv.stats.extracts,
      ...(pet ? { pet: { name: pet.name, species: pet.species } } : {}) };
  }
  G.save = commitSave(sv);
  sting(r.how === "bonked" ? "stingBonk" : "stingExtract");
  const jobs = storyRaidEnd(record); // an extraction a job wanted (story/raid.ts; credited once per settlement id)
  const savedRecord = G.save.settlements?.find(entry => entry.id === record.id);
  if (savedRecord?.report) {
    savedRecord.report.jobs = [
      ...jobs.map(({ title, text, ready }) => ({ title, text, ready })),
      ...qs(G.save).active.filter(id => !jobs.some(job => job.quest === id)).flatMap(id => {
        const q = questOf(id);
        return q ? [{ title: q.title, ready: questStatus(G.save, id) === "ready",
          text: q.tasks.map((task, i) => {
            const p = taskProgress(G.save, q, i, homeItems(G.save));
            return `${task.text}: ${p.have}/${p.need}`;
          }).join(" · ") }] : [];
      }),
    ];
    G.save = commitSave(G.save);
  }
  const kept = record.kept,
    value = record.value,
    bonus = record.bonus;
  // the payout slip (ui/payout.ts): B's appraisal receipt in A's palette
  const jobLines = jobs
    .map((n) => `<p class="q3-sum">◆ <b>${n.title}</b> · ${n.text}${n.ready ? ": ready to hand in" : ""}</p>`)
    .join("");
  const closing = receiptLine(G.save, sellable(G.save).length);
  const html = payoutSlip({
    raid: sv.raids,
    how: r.how,
    cause: r.cause,
    preparationTip: record.report.advice,
    damage: record.report.damage,
    defeatCause: record.report.defeatCause,
    raidT: r.raidT,
    kills,
    crates: r.log.crates,
    kept,
    lost: countItems(r.lost),
    lostItems: r.lost,
    lostAt: sv.satchel ? placeName(sv.satchel.x, sv.satchel.z) : undefined,
    // Barney, once: the first bonk-out (Duckov's death debrief, research/duckov-re/TUTORIAL_FINDINGS.md Heart7)
    debrief:
      r.how === "bonked" && sv.stats.bonkOuts === 1
        ? "Everything you carried is lying where you dropped. Go fetch it next trip. Get bonked again first and it's gone."
        : undefined,
    value,
    bonus,
    delivery: countItems(sv.delivery ?? []),
    extra: finalEndingHtml(G.save, record) + slipExtrasHtml(record.id),
    jobs: storySettlementHtml(G.save, kept, record.lost) + jobLines + finalRetryHtml(record),
    closing,
  });
  // the raid log for the tools (the bot matrix, tools/swimtest.mjs): the result, its cause and how it settled
  const raids = ((window as unknown as { __raids?: object[] }).__raids ??= []);
  const settlement = { id: record.id, reason: record.reason, kept: record.kept.length, lost: record.lost.length };
  raids.push({
    raid: sv.raids - 1,
    seed: G.seed,
    how: r.how,
    cause: r.cause,
    settlement,
    t: r.raidT,
    value,
    bonus,
    kept: r.kept.length,
    lost: r.lost.length,
    log: structuredClone(r.log),
    factions: structuredClone(G.factionLog),
    ammo: me.ammo + me.mag,
    hp: me.hp,
    maxHp: me.maxHp,
    usefulFound: me.lootCtx.usefulFound,
    upgrades: { ...sv.upgrades },
    inventory: r.inventory,
  });
  me.alive = true;
  goHome(html);
}
const shownSettlements = new Set<string>();

const NOLERP = QS.has("nolerp"); // A/B switch for core/interp.ts
const STEP = 1 / 60,
  TS = Number(QS.get("ts") ?? 1);
let acc = 0;
const clock = new THREE.Clock();
let pullInStop = false; // a fire press made during a hit-stop, delivered the step after it
let lastFrame = 0; // the previous frame's start, for core/perf.ts
const PROF = QS.has("prof"),
  prof: { t: number; sim: number; prep: number; draw: number; steps: number }[] = [];
(window as unknown as { __prof: unknown }).__prof = prof;
// tools/perfgate.mjs reads the cull stats, the frozen-matrix check and the graphics state
if (perf.on) {
  const hooks = { cull: { stats: cullStats, check: checkFrozen }, gfx, gfxState };
  Object.assign((window as unknown as { __perf: object }).__perf, hooks);
}
function frame() {
  const me = localPlayer();
  const real = Math.min(clock.getDelta(), 0.1) * TS;
  const p0 = performance.now();
  acc += real;
  let n = 0;
  while (acc >= STEP && n++ < 8 * TS) {
    readCommands(STEP); // each player's command for this step, from its source (the keyboard and pad, or the bot)
    // B and Start: one step back on the topmost screen, else Start pauses (ui/backout.ts). B also dodges in play: a
    // press spent backing out must not roll the hero as the screen closes
    if (!G.bot && !G.input.capture && padBack(G.input.nav)) Object.assign(me.intent, { roll: false });
    if (!G.bot) pauseNav(G.input.nav); // the pad moves the pause screen's focus (ui/settings.ts)
    if (settingsOpen() && canPauseWorld()) {
      acc -= STEP;
      continue;
    } // paused under the settings plate: input is read and dropped
    // a menu screen has the pad: its buttons are the menu's now (the d-pad is the quick slots, the map and Cancel in
    // play), so the game hears none of them this step; View and Start still close and pause (ui/menunav.ts)
    if (!G.bot && padMenus(G.input.nav) && glyphs.device === "pad") muteForMenu(me.intent);
    if (isSleeping()) { neutral(); muteForMenu(me.intent); me.intent.inv = false; }
    else if (campOpen()) {
      const { map, inv } = me.intent;
      neutral(); muteForMenu(me.intent);
      Object.assign(me.intent, { map, inv });
    }
    if (me.intent.map && G.scene === "raid") toggleMap();
    if (me.intent.inv && G.scene === "raid") hud.inventory();
    if (hud.invOpen() && G.scene === "raid")
      Object.assign(me.intent, {
        move: { x: 0, z: 0 }, // he stands while the pack or a container is open (the keyboard contract, rule 5)
        sprint: false,
        fire: false,
        firePressed: false,
        ads: false,
        melee: false,
        reload: false,
        roll: false,
      }); // the loot screen takes the mouse and R (sort)
    // E closes an open container; don't reopen it
    if (hud.swallowInteract() && G.scene === "raid") Object.assign(me.intent, { interact: false, interactHeld: false });
    if (me.intent.mini && G.scene === "raid") toggleMinimap();
    hud.actions(me.intent); // quick slots 3-8 and Cancel (ui/hud.ts)
    if (G.scene === "raid") {
      interpSnap();
      if (G.hitStop > 0) {
        G.hitStop -= STEP;
        // a click inside a hit-stop is kept for the step after it: a semi gun fires only on a fresh pull, so a dropped
        // press is a lost shot (combat/trigger.ts). Not the bot's: its taps are never buffered, so its runs replay
        pullInStop ||= me.intent.firePressed && !G.bot;
      } else {
        if (pullInStop && !hud.invOpen()) me.intent.firePressed = true; // the loot screen took the mouse since
        pullInStop = false;
        if (mapOpen() || menuPageOpen() || storyPanelOpen()) neutral();
        stepRaid(STEP);
      }
    } else if (G.scene === "bunker") stepBunker(STEP);
    acc -= STEP;
  }
  if (acc > STEP * 8) acc = 0;
  const p1 = performance.now();
  const lerped = G.scene === "raid" && !NOLERP;
  if (lerped) interpApply(acc / STEP); // draw between the last two sim steps (core/interp.ts)
  if (G.scene === "raid") renderRaid(real);
  else if (G.scene === "bunker") renderBunker(real);
  else if (G.scene === "creator") renderCreator(real);
  const p2 = performance.now();
  renderPetCompanion(real);
  renderDayNight();
  renderBedSleep();
  renderCampUi();
  renderEscapeCargo();
  renderFinalMission();
  G.stage.render(real, p2 - p0);
  const p3s = performance.now();
  musicTick(real);
  if (lerped) interpRestore();
  if (perf.on) perf.frame(p0 - lastFrame, p1 - p0, p2 - p1, p3s - p2, n);
  lastFrame = p0;
  if (PROF) {
    const p3 = performance.now();
    if (p3 - p0 > 20 || real > 0.033)
      prof.push({
        t: Math.round(G.raidT * 10) / 10,
        sim: +(p1 - p0).toFixed(1),
        prep: +(p2 - p1).toFixed(1),
        draw: +(p3 - p2).toFixed(1),
        steps: n,
      });
  }
  requestAnimationFrame(frame);
}
function muteForMenu(i: Intent) {
  Object.assign(i, {
    map: false,
    mini: false,
    quick: -1,
    cancel: false,
    wheel: 0,
    reload: false,
    melee: false,
    heal: false,
    interact: false,
    interactHeld: false,
    roll: false,
    fire: false,
    firePressed: false,
    ads: false,
    swap1: false,
    swap2: false,
    build: false, // Y closed build mode or skipped a line: it must not open build mode in the same step
  });
}
function neutral() {
  const me = localPlayer();
  const i = me.intent;
  i.move = { x: 0, z: 0 };
  i.fire = i.firePressed = i.melee = i.roll = i.interact = i.reload = i.heal = false;
}
installGameHandle();
initSocialPresence();
initCamp();

/** the arrival plays once per save: after the creator on a new save (story/intro.ts); ?intro replays it for captures */
/** a new player: the arrival, then Uncle Barney's tutorial starts in the vault (story/tutorial.ts). ?notutorial skips
 *  it */
const home = () => {
  if (!G.bot && !QS.has("notutorial")) beginTutorial();
  goHome();
};
/** ?notutorial skips Barney's chain on any save that hasn't finished it (Sal moves in, as when you skip it in the
 *  settings) */
if (QS.has("notutorial") && skipTutorial(G.save)) G.save = commitSave(G.save);
const arrive = () => ((!qs(G.save).intro && !G.bot) || QS.has("intro") ? playIntro(home) : home());
if (QS.has("raid")) {
  G.save.lookDone = true;
  setRaidDestination("beach");
  prepackForRaid(G.save); // straight into a raid (?raid): pack as the Express's launch would (home/prepack.ts)
  startRaid(onRaidEnd);
  setMusic("raid");
} else if (!G.save.lookDone) openCreator(() => arrive(), bunkerScene);
else if (QS.has("intro")) arrive();
else goHome();
requestAnimationFrame(frame);
joinFromLink(); // an invite link (?join=CODE) joins its crew now the game is up
void createRig;
