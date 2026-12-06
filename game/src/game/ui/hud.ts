// Raid HUD, UI v6 variant A "Duckov-close" (.lavish/ui-v6/HANDOFF.md, mockup scenes Raid, Fight and Barney's tip;
// styles in ui/hud6.css on the tokens in ui/v6.css). Placement is Duckov's (POLISH_FINDINGS 9 table, 1920x1080
// reference px, scaled by ui/scale.ts): the clock capsule top-left at an 11 px inset, the extract countdown top-centre,
// the bottom bar (ui/hudbar.ts: health, thirst and hunger rings, guns, melee, quick slots 3-8, the ammo pill), the
// waypoint readout bottom-right, the minimap and the job tracker top-right, prompt and stamina following the character.
// No key list: keys show only as contextual keycaps (under the slots, on the ammo pill, beside a prompt), drawn from
// the live bindings for the last device used (ui/glyphs.ts). The DOM is touched only when a value changes (every write
// is behind a key compare), so the HUD costs no layout per frame beyond the follow-the-character transforms.
// Tab and looting live in ui/lootview.ts (openLoot); hudInventory() is the Tab toggle.
import { survivalHtml } from "./survival-hud";
import "@fontsource/nunito/900.css";
import "@fontsource/barlow-condensed/500.css";
import "@fontsource/barlow-condensed/600.css";
import "@fontsource/barlow-condensed/700.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/ibm-plex-mono/700.css";
import "./rarity.css";
import "./ui3.css";
import "./v6.css";
import "./hud6.css";
import * as THREE from "three";
import { G, type Crate, type Enemy } from "../core/state";
import { itemDef } from "../loot/items";
import { interruptEquip } from "../loot/equipment-actions";
import { cancelReload } from "../combat/reload";
import { sfx } from "../core/audio";
import { toRef } from "./scale";
import { bossHud, type BossBar } from "./hudboss";
import { glyphs } from "../core/bindings";
import type { Intent } from "../core/input";
import { itemType } from "../loot/instances";
import { cap, legacyCap } from "./glyphs";
import { buildBar, quickItem } from "./hudbar";
import { quickStack } from "./quickslots";
import { cycleHeldItem, selectedQuick, selectHandSlot } from "./held-items";
import { closeLoot, lootHooks, lootOpen, lootSwallowsInteract, toggleInventory, useHeal } from "./lootview";

export { closeLoot };

// ---- the notification scheduler (council fix round, track B: v15b stacked a banner, a note toast, the next-step card,
// the tracker and a prompt during damage). One transient message on screen at a time, the rest queued (3 at most); a
// note read just after or before a completion merges into it; completions in a live fight are a compact notice in the
// toast slot (44 px), never the big banner; radio chatter waits for a lull (dropped after 10 s). The tutorial's
// next-step card is the one standing instruction (story.css hides the duplicate tracker while it shows).
import { localPlayer } from "../core/players";
import { hs, restartAnim, root, toScreen } from "./hud-state";
import { hudBanner, hudToast } from "./hud-notes";
import { menuChipHtml } from "./backout";
import { hudUpdate, noiseRings, resetHudFrame } from "./hud-frame";
import { hudAmmo, hudBar, hudHealth, hudLoad, hudPack, hudWeapons } from "./hud-vitals";
/** X: cancel the timed action (Duckov's "[X] Cancel" under the action bar). X is free in a raid (input.ts) */
function cancelAction() {
  const me = localPlayer();
  if (me.reloadT >= 0) {
    cancelReload(me);
    return true;
  }
  if (me.useItem) {
    me.useItem = null;
    return true;
  }
  if (me.equipping) {
    interruptEquip(me);
    return true;
  }
  return false;
} // update() scratch: no allocation per frame
/** "E · Search" -> the Interact cap and the word (prompts name their key by its default label; the cap follows the
 *  live binding and the device) */
const keyed = (t: string) => {
  const m = /^([A-Za-z0-9/]+) · (.*)$/.exec(t);
  return m ? `${legacyCap(m[1])}<span>${m[2]}</span>` : `<span>${t}</span>`;
};
/** a quick slot pressed (0-5 = slots 3-8): use that heal, or say why not */
function quickUse(k: number) {
  const me = localPlayer();
  const id = quickItem(k);
  if (!id) { hudToast("This quick slot is empty. Scroll to another item."); return; }
  if (useHeal(quickStack(k) ?? id) || lootOpen()) return;
  if (!me.pack.some((inst) => itemType(inst) === id)) hudToast(`No ${itemDef(id).name} left`);
  else if (me.hp >= me.maxHp) hudToast("You're already at full health");
}
const mmss = (t: number) => `${String(Math.floor(t / 60)).padStart(2, "0")}:${(t % 60).toFixed(3).padStart(6, "0")}`;
const searchAt = new THREE.Vector3();

function hudBuild() {
  closeLoot();
  resetHudFrame();
  root().innerHTML = "";
  hs.E = {};
  hs.lastClock = hs.lastPrompt = hs.lastStam = hs.lastRl = hs.lastSearch = hs.lastCrossPos = "";
  hs.lastHp = -1;
  lootHooks.changed = () => {
    hudHealth();
    hudPack();
    hudAmmo();
  };
  const scr = document.createElement("div");
  scr.className = "h3-screen";
  scr.style.cssText = "position:absolute;inset:0;pointer-events:none";
  root().appendChild(scr);
  const ref = document.createElement("div");
  ref.className = "ui-ref h3 v6";
  root().appendChild(ref);
  const el = (cls: string, html = "", parent: HTMLElement = ref) => {
    const d = document.createElement("div");
    d.className = cls;
    d.innerHTML = html;
    parent.appendChild(d);
    return d;
  };
  hs.E.hurt = el("h3-hurt", "", scr);
  hs.E.heard = el("h3-heard", "", scr);
  hs.E.ehp = el("h3-ehp", "", scr);
  hs.E.arrows = el("h3-arrows", "", scr);
  hs.E.cross = el("h3-cross", `<u class="ring"></u><u class="rest"></u><i></i><i></i><i></i><i></i><b></b>`, scr);
  hs.shownScatter = hs.shownRest = 0;
  hs.lastCross = "";
  // the action ring at the cursor (Duckov's ActionProgressHUD, frames/reload: a ring nested inside the crosshair
  // ticks)
  hs.E.rl = el(
    "h3-rl",
    `<svg viewBox="0 0 60 60"><circle class="tr" cx="30" cy="30" r="24"/><circle class="fg fgb" cx="30" cy="30" r="24" pathLength="100"/><circle class="fg" cx="30" cy="30" r="24" pathLength="100"/></svg>`,
    scr,
  );
  hs.actA = 0;
  hs.actK = 0;
  hs.E.clock = el(
    "h3-clock v6-capsule",
    `<div class="top"><span class="digits">` +
      `<span class="ghost" aria-hidden="true">88:88</span><b></b></span>` +
      `<span class="tod"><span></span><b></b></span></div><div class="timer">Raid time <b class="num"></b></div>`,
  );
  hs.bar = buildBar((cls, html) => el(cls, html));
  hs.E.survival = el("survival-hud", survivalHtml());
  // the waypoint readout, bottom-right (Duckov's distance readout): your newest map marker, else the nearest extract
  hs.E.wp = el("h3-wp v6-capsule", `<span class="ic"></span><span class="t"><small></small><b class="num"></b></span>`);
  hs.wpT = 0;
  hs.lastWp = "";
  // ... and the action bar above the hotbar's middle with "[X] Cancel" under it, the key and the word, as Duckov
  // prints it (frames/reload). Moo never found the cancel key when it was a bare keycap (2026-11-28)
  hs.E.act = el(
    "h3-act",
    `<span class="l"></span><div class="row"><div class="bar"><i></i></div></div>` +
      `<div class="h3-cancel">${cap("cancel", "x")}<span>Cancel</span></div>`,
  );
  hs.E.extract = el("h3-extract", "");
  hs.E.menu = el("h3-menu", menuChipHtml()); // top right: where the menu is (ui/backout.ts)
  hs.E.toast = el("h3-toast", "");
  hs.E.banner = el("h3-banner", "");
  hs.cur = hs.held = null;
  hs.queue = [];
  hs.lastHurtAt = hs.bannerAt = -1e9;
  // the boss bar, top centre above the extract countdown (ai/bossfight.ts feeds it), and his speech bubble, which
  // follows his head
  bossHud.build((cls, html = "") => el(cls, html), G.stage.camera);
  hs.E.stam = el("h3-stam");
  hs.E.prompt = el("h3-prompt", "");
  hs.E.search = el(
    "h3-search",
    `<svg viewBox="0 0 40 40"><circle class="bg" cx="20" cy="20" r="19"/><circle class="tr" cx="20" cy="20" r="16"/><circle class="fg" cx="20" cy="20" r="16"/></svg><span class="glass"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"><circle cx="10" cy="10" r="6"/><path d="M15 15l5 5"/></svg></span>`,
  );
  hs.shownGlyphs = glyphs.version;
  hudHealth();
  hudAmmo();
  hudPack();
}

/** heals report here from actors/player.ts; the action ring and bar read the player's useItem, equipping and the
 *  reload directly each frame (hud.update), so this only keeps the old call sites working */
function hudUse(_u: { id: string; t: number; time: number } | null) {}

function hudMoney() {}

/** the controller in the loot screen until its focus navigation lands (UI v6 phase 2): B closes it, Y takes
 *  everything searched */
/** the raid's actions that the HUD owns: a quick slot, and cancelling the timed action (main.ts, each sim step) */
function hudActions(i: Intent) {
  if (G.scene !== "raid") return;
  const me = localPlayer();
  const menu = !!document.querySelector(".lv,.mv3,.mb3-page,.camp-panel,.pause6,.panel.npc.raid");
  if (!G.bot) {
    const before = `${me.slot}|${selectedQuick(me)}`;
    if (i.swap1 && !menu) selectHandSlot(me, 0);
    else if (i.swap2 && !menu) selectHandSlot(me, 1);
    else if (i.wheel && !menu) cycleHeldItem(me, i.wheel > 0 ? 1 : -1);
    i.wheel = 0;
    if (before !== `${me.slot}|${selectedQuick(me)}`) { hudAmmo(); hudPack(); }
    const quick = selectedQuick(me);
    if (quick !== null) {
      if (i.firePressed && !menu && !me.useItem) quickUse(quick);
      i.fire = i.firePressed = i.ads = i.reload = false;
    }
  }
  if (i.quick >= 0) quickUse(i.quick);
  if (i.cancel && !lootOpen() && cancelAction()) sfx("ui");
}

/** Tab: the shared loot screen with no target (ui/lootview.ts) */
function hudInventory(open?: boolean) {
  toggleInventory(open);
}

function hudPrompt(t: string) {
  if (!hs.E.prompt) return;
  if (t !== hs.lastPrompt) {
    hs.E.prompt.innerHTML = keyed(t);
    hs.lastPrompt = t;
  }
  hs.E.prompt.classList.add("on");
  hs.promptT = 0.15;
}

/** the boss bar (null hides it) */
function hudBoss(b: BossBar | null) {
  bossHud.feed(b);
}

/** a short line in a speech bubble over a speaker (the foreman's barks); at() gives the anchor each frame */
function hudBark(t: string, at: () => THREE.Vector3) {
  bossHud.bark(t, at);
}

function hudSearch(c: Crate | null, k: number) {
  if (!hs.E.search) return;
  if (!c) {
    if (hs.lastSearch) {
      hs.E.search.style.display = "none";
      hs.lastSearch = "";
    }
    return;
  }
  const s = toScreen(searchAt.set(c.x, 1.6, c.z));
  hs.lastSearch = "on";
  hs.E.search.style.display = "block";
  hs.E.search.style.transform = `translate(${toRef(s.x).toFixed(1)}px,${toRef(s.y).toFixed(1)}px)`;
  (hs.E.search.querySelector(".fg") as SVGCircleElement).style.strokeDashoffset = String(100.5 * (1 - Math.min(1, k)));
}

function hudHitMarker(kill: boolean) {
  void kill; /* combat/feedback.ts draws the four markers */
}

function hudHurt(_src: string) {
  hs.lastHurtAt = performance.now();
  if (!hs.E.hurt) return;
  restartAnim(hs.E.hurt, "on");
}

function hudEnemyDown(_e: Enemy) {}

function hudBonkOut() {
  hudBanner("Bonked!", "The crew is carrying you home", { force: true });
}

/** noise stays a mechanic (enemies hear it) but has no on-screen ring (Moo 2026-11-15: "I don't think having that
 *  ripple circle is good") */
function hudNoiseRing(at: THREE.Vector3, r: number) {
  if (at && r > 0) return;
  const m = new THREE.Mesh(
    new THREE.RingGeometry(0.94, 1, 64),
    new THREE.MeshBasicMaterial({ color: "#fff6d6", transparent: true, opacity: 0.5, depthWrite: false }),
  );
  m.rotation.x = -Math.PI / 2;
  m.position.set(at.x, at.y + 0.08, at.z);
  m.scale.setScalar(r * 0.3);
  m.renderOrder = 4;
  G.stage.scene.add(m);
  noiseRings.push({ m, t: 0 });
  (m.userData as { r: number }).r = r;
}

/** top-centre extract countdown (Duckov EvacuationCountdownUI: minutes, seconds and a 3-digit millisecond field) */
function hudExtract(label: string, k: number, secs: number | null = null) {
  if (!hs.E.extract) return;
  if (k <= 0) {
    if (hs.E.extract.classList.contains("on")) hs.E.extract.classList.remove("on");
    return;
  }
  const name = label.replace(/^\p{Extended_Pictographic}️?\s*/u, "");
  if (!hs.E.extract.classList.contains("on")) hs.E.extract.classList.add("on");
  hs.E.extract.innerHTML =
    `<svg class="extract-dial" viewBox="0 0 48 48" role="img" aria-label="Extraction ${Math.round(k * 100)} percent"><circle cx="24" cy="24" r="19" fill="none" stroke="#ffffff25" stroke-width="4"/><circle cx="24" cy="24" r="19" fill="none" stroke="#a9e7b4" stroke-width="4" pathLength="100" stroke-dasharray="${Math.min(100, k * 100)} 100" transform="rotate(-90 24 24)"/><path d="M24 31V16m-6 6 6-6 6 6" fill="none" stroke="#a9e7b4" stroke-width="3"/></svg>` +
    `<div class="l">${name}${secs === null ? "" : " in"}</div>${secs === null ? `<div class="t wait">Stand still</div>` : `<div class="t num">${mmss(secs)}</div>`}<div class="bar"><i style="width:${Math.min(100, k * 100).toFixed(1)}%"></i></div>` +
    // how to call it off, as every timed action says (Duckov's CountDownArea: leaving the area cancels it)
    `<div class="c">Step out to cancel</div>`;
}

export const hud = {
  build: hudBuild,
  weapons: hudWeapons,
  health: hudHealth,
  use: hudUse,
  money: hudMoney,
  ammo: hudAmmo,
  pack: hudPack,
  bar: hudBar,
  load: hudLoad,
  actions: hudActions,
  inventory: hudInventory,
  invOpen: () => lootOpen(),
  /** the loot screen owns E (and the E that closed it) */
  swallowInteract: () => lootSwallowsInteract(),
  prompt: hudPrompt,
  boss: hudBoss,
  bark: hudBark,
  toast: hudToast,
  banner: hudBanner,
  search: hudSearch,
  hitMarker: hudHitMarker,
  hurt: hudHurt,
  enemyDown: hudEnemyDown,
  bonkOut: hudBonkOut,
  noiseRing: hudNoiseRing,
  extract: hudExtract,
  update: hudUpdate,
};
