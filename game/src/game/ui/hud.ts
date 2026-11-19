// Raid HUD, UI v6 variant A "Duckov-close" (.lavish/ui-v6/HANDOFF.md, mockup scenes Raid, Fight and Barney's tip;
// styles in ui/hud6.css on the tokens in ui/v6.css). Placement is Duckov's (POLISH_FINDINGS 9 table, 1920x1080
// reference px, scaled by ui/scale.ts): the clock capsule top-left at an 11 px inset, the extract countdown top-centre,
// the bottom bar (ui/hudbar.ts: health, thirst and hunger rings, guns, melee, quick slots 3-8, the ammo pill), the
// waypoint readout bottom-right, the minimap and the job tracker top-right, prompt and stamina following the character.
// No key list: keys show only as contextual keycaps (under the slots, on the ammo pill, beside a prompt), drawn from
// the live bindings for the last device used (ui/glyphs.ts). The DOM is touched only when a value changes (every write
// is behind a key compare), so the HUD costs no layout per frame beyond the follow-the-character transforms.
// Tab and looting live in ui/lootview.ts (openLoot); hud.inventory() is the Tab toggle.
import { survivalHtml, updateSurvivalHud } from "./survival-hud";
import "@fontsource/nunito/900.css";
import "@fontsource/barlow-condensed/500.css";
import "@fontsource/barlow-condensed/600.css";
import "@fontsource/barlow-condensed/700.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/ibm-plex-mono/700.css";
import "./ui3.css";
import "./v6.css";
import "./hud6.css";
import * as THREE from "three";
import { G, flat, type Crate, type Enemy } from "../core/state";
import { itemDef } from "../loot/raidloot";
import { CLEARINGS } from "../world/layout";
import { placeAt } from "../world/grid";
import { drainEquipmentEvents, heardEnemies } from "../loot/equipment-actions";
import { gunOf } from "../combat/guns";
import { DRAW_TIME } from "../combat/arsenal";
import { cancelReload } from "../combat/reload";
import { interruptEquip } from "../loot/equipment-actions";
import { sfx } from "../core/audio";
import { menuTick } from "./menubar";
import { waypoint } from "./mapview";
import { toRef } from "./scale";
import { HS, currentScatter, restScatter } from "../combat/handling";
import { tuneObject } from "../core/tune";
import { prefs } from "../core/prefs";
import { glyphs } from "../core/bindings";
import type { Intent, PadNav } from "../core/input";
import { itemType } from "../loot/instances";
import { cap, legacyCap, refreshCaps } from "./glyphs";
import { buildBar, drawAmmo, drawHealth, drawLoad, drawQuick, drawWeapons, quickItem, type BarEls } from "./hudbar";
import {
  closeLoot, lootHooks, lootOpen, lootSwallowsInteract, openLoot, toggleInventory, updateLoot, useHeal, type LootTarget,
} from "./lootview";

export { openLoot, closeLoot, lootOpen, type LootTarget };
const root = () => document.getElementById("ui")!;
let E: Record<string, HTMLElement> = {};
let bar: BarEls | null = null;
/** the bindings/device the keycaps were last drawn for (core/bindings.ts glyphs.version) */
let shownGlyphs = -1;
const proj = new THREE.Vector3();
function toScreen(p: THREE.Vector3) { proj.copy(p).project(G.stage.camera); return { x: (proj.x * 0.5 + 0.5) * innerWidth, y: (-proj.y * 0.5 + 0.5) * innerHeight, on: Math.abs(proj.x) < 1 && Math.abs(proj.y) < 1 && proj.z < 1 }; }
export type BossBar = {
  name: string;
  title: string;
  hp: number;
  max: number;
  phase: number;
  stagger: number;
  stunned: boolean;
  down: boolean;
  marks: readonly number[];
  guarded?: boolean;
  guardWhy?: "hired" | "rage";
};
/** the boss bar's markup: name and title, three phase pips, HP with a lag ghost and two phase marks, the stagger
 *  meter and the KO stamp */
const BOSS_BAR_HTML =
  `<div class="hd"><b class="nm"></b><span class="tt"></span>` +
  `<span class="pips"><i></i><i></i><i></i></span></div>` +
  `<div class="bar"><i class="lag"></i><i class="fill"></i><u class="mk"></u><u class="mk"></u></div>` +
  `<div class="stg"><i></i><span></span></div><em class="stamp">Bonked</em>`;
/** what the stagger line says: the counter to his current state */
const BOSS_STATUS = {
  stagger: "Stagger",
  stunned: "Stunned · plates off",
  hired: "Guarded · deal with his Hired Guns",
  rage: "Raging · bait a charge into something solid",
};
/** how long a bark bubble stays up (s) */
const BARK_SECONDS = 2.4;
/** what the bar last showed (compared field by field, so an unchanged frame allocates nothing) */
const shownBoss = {
  on: false,
  name: "",
  hp: -1,
  max: 0,
  phase: 0,
  stagger: -1,
  stunned: false,
  down: false,
  guard: "",
};
let barkT = 0, barkAt: (() => THREE.Vector3) | null = null;
let lastHeard = "", lastEhp = "", lastArrows = "", lastClock = "", lastHp = -1, lastPrompt = "", lastStam = "", lastRl = "", lastSearch = "";
let toastT = 0, bannerT = 0, promptT = 0, shownScatter = 0, shownRest = 0, lastCross = "";
let actA = 0, actK = 0, actLabel = "", wpT = 0, lastWp = "";
// ---- the notification scheduler (council fix round, track B: v15b stacked a banner, a note toast, the next-step card,
// the tracker and a prompt during damage). One transient message on screen at a time, the rest queued (3 at most);
// a note read just after or before a completion merges into it; completions in a live fight are a compact notice in
// the toast slot (44 px), never the big banner; radio chatter waits for a lull (dropped after 10 s). The tutorial's next-step card is
// the one standing instruction (story.css hides the duplicate tracker while it shows).
export type NoteKind = "info" | "note" | "radio" | "done";
type Note = { html: string; kind: NoteKind; t0: number; merged?: string };
let held: Note | null = null, cur: Note | null = null, queue: Note[] = [], lastHurtAt = -1e9, bannerAt = -1e9, bannerDone = false, bannerForced = false;
/** the AI states that mean a monkey is coming for you (ai/enemies.ts); patrols, sleepers and the stunned don't count */
const HOSTILE = new Set(["notice", "chase", "aim", "windup", "charge", "kite", "swipe", "slam", "snatch", "throwing", "roar", "thunk", "skrrt", "recover"]);
/** a screen owns the player's attention: a panel, the loot or Tab screen, the map, a menu page, the tutorial card.
 *  Radio chatter waits for it (the audit's attention rule: no unrelated transient over a dialogue or a map) */
const screenUp = () => !!document.querySelector("#ui .panel, .lv, .mv3, .mb3-page, .tut3.on");
/** how long held radio waits for a lull before it is dropped from the screen (ms; the radio log keeps it) */
const RADIO_HOLD = 30000;
/** a fight is on: hurt in the last 3.5 s, a reload or heal running, or a monkey engaging close by */
function combatLive() {
  if (performance.now() - lastHurtAt < 3500 || G.reloadT >= 0 || G.useItem) return true;
  return G.enemies.some((e) => !e.down && e.active && !e.fauna && HOSTILE.has(e.state) && flat(e.p, G.pp) < 18);
}
function show(n: Note) {
  cur = { ...n, t0: performance.now() }; toastT = n.kind === "done" ? 3.2 : 4.5;
  E.toast.className = `h3-toast${n.kind === "done" ? " compact" : ""}`;
  E.toast.innerHTML = n.html + (n.merged ? `<small class="n">${n.merged}</small>` : "");
  void E.toast.offsetWidth; E.toast.classList.add("on");
}
function notify(n: { html: string; kind: NoteKind }, first = false) {
  const now = performance.now();
  if (n.kind === "radio" && (combatLive() || screenUp())) { held = { ...n, t0: now }; return; } // chatter waits for a lull
  if (n.kind === "note") {
    // merge into a completion that has just shown: the banner, or the compact notice
    if (now - bannerAt < 2500 && bannerDone && E.banner.classList.contains("on")) { E.banner.querySelector(".bn")?.insertAdjacentHTML("beforeend", `<small class="n">${n.html}</small>`); return; }
    if (cur?.kind === "done" && now - cur.t0 < 2500 && !cur.merged) { cur.merged = n.html; E.toast.insertAdjacentHTML("beforeend", `<small class="n">${n.html}</small>`); return; }
  }
  if (n.kind === "done" && cur?.kind === "note" && now - cur.t0 < 2500) { show({ ...n, t0: now, merged: cur.html }); return; } // the note rides along
  if (!cur && n.kind !== "info" && E.banner.classList.contains("on") && bannerT > 0) { queue.push({ ...n, t0: now }); if (queue.length > 3) queue.shift(); return; }
  if (!cur) { show({ ...n, t0: now }); return; }
  // feedback on something you just did (E on a plate, "your pack is full") answers at once; only a completion that has
  // just appeared keeps its moment first
  if (n.kind === "info" && !(cur.kind === "done" && now - cur.t0 < 1400)) { show({ ...n, t0: now }); return; }
  if (cur.html === n.html || queue.some((q) => q.html === n.html)) return;
  if (first) queue.unshift({ ...n, t0: now }); else queue.push({ ...n, t0: now });
  if (queue.length > 3) queue.splice(first ? 3 : 0, queue.length - 3);
}
/** the timed action in progress, for the ring and the bar: a reload, a heal, putting gear on, the 0.15 s draw */
function currentAction(): { k: number; label: string; cancel: boolean; ringOnly?: boolean } | null {
  if (G.reloadT >= 0) { const d = gunOf(G.save.guns[G.slot]?.inst); return { k: G.reloadT, label: `Reloading${d ? ` · ${d.name}` : ""}`, cancel: true }; }
  if (G.useItem) return { k: G.useItem.t / G.useItem.time, label: itemDef(G.useItem.id).name, cancel: true };
  if (G.equipping) return { k: G.equipping.t / G.equipping.time, label: `Putting on the ${itemDef(G.equipping.inst).name}`, cancel: true };
  if (G.drawT < DRAW_TIME) return { k: G.drawT / DRAW_TIME, label: "", cancel: false, ringOnly: true };
  return null;
}
/** X: cancel the timed action (Duckov's "[X] Cancel" under the action bar). X is free in a raid (input.ts) */
function cancelAction() {
  if (G.reloadT >= 0) { cancelReload(); return true; }
  if (G.useItem) { G.useItem = null; return true; }
  if (G.equipping) { interruptEquip(); return true; }
  return false;
}
/** the crosshair reads the gun (POLISH_FINDINGS 16, Duckov AimMarker): each tick sits base + perDeg x scatter px from
 *  the centre (1440-tall reference, scaled to the window), the shown scatter chasing the live cone at `chase` deg/s.
 *  ADS fades in a brass ring at the same radius and a second, inner ring at the resting cone, so you see the bloom
 *  above rest shrink back. The whole cross sits on the kicked aim point, so recoil moves it. */
export const CROSS = tuneObject("crosshair", { base: 20, perDeg: 5, chase: 500 }, {
  base: { min: 0, max: 80, step: 0.5, label: "gap at zero scatter (px @1440)" }, perDeg: { min: 0, max: 20, step: 0.1, label: "px per degree of scatter (@1440)" },
  chase: { min: 5, max: 2000, step: 5, label: "shown scatter chase (deg/s)" },
}, { note: "crosshair (ui/hud.ts)" });
const noiseRings: { m: THREE.Mesh; t: number }[] = [];
const heroAt = new THREE.Vector3(); // update() scratch: no allocation per frame
/** "E · Search" -> the Interact cap and the word (prompts name their key by its default label; the cap follows the
 *  live binding and the device) */
const keyed = (t: string) => {
  const m = /^([A-Za-z0-9/]+) · (.*)$/.exec(t);
  return m ? `${legacyCap(m[1])}<span>${m[2]}</span>` : `<span>${t}</span>`;
};
const set = (el: HTMLElement | undefined, html: string) => { if (el && el.innerHTML !== html) el.innerHTML = html; };
/** a quick slot pressed (0-5 = slots 3-8): use that heal, or say why not */
function quickUse(k: number) {
  const id = quickItem(k);
  if (!id || useHeal(id) || lootOpen()) return;
  if (!G.pack.some((inst) => itemType(inst) === id)) hud.toast(`No ${itemDef(id).name} left`);
  else if (G.hp >= G.maxHp) hud.toast("You're already at full health");
}
const mmss = (t: number) => `${String(Math.floor(t / 60)).padStart(2, "0")}:${(t % 60).toFixed(3).padStart(6, "0")}`;
const pad2 = (n: number) => String(n).padStart(2, "0");
/** the clock's word for the hour (Duckov shows the time of day under its clock) */
const timeOfDay = (h: number) => (h >= 5 && h < 10 ? "Morning" : h < 17 ? "Day" : h < 20 ? "Evening" : "Night");
const WP_ICON = `<svg viewBox="0 0 40 40" aria-hidden="true">` +
  `<circle cx="20" cy="20" r="17" fill="none" stroke="#b6f2a8" ` +
  `stroke-width="3"/><path d="M20 28V13M13.5 19.5L20 13l6.5 6.5" fill="none" stroke="#b6f2a8" stroke-width="3.2" ` +
  `stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function bossGuardText(b: BossBar) {
  if (b.stunned) return BOSS_STATUS.stunned;
  if (!b.guarded) return BOSS_STATUS.stagger;
  return b.guardWhy === "rage" ? BOSS_STATUS.rage : BOSS_STATUS.hired;
}
function bossBarChanged(b: BossBar | null) {
  const s = shownBoss;
  const guard = b ? bossGuardText(b) : "";
  const same = b
    ? s.on && s.name === b.name && s.hp === Math.ceil(b.hp) && s.max === b.max && s.phase === b.phase &&
      Math.abs(s.stagger - b.stagger) < 0.005 && s.stunned === b.stunned && s.down === b.down && s.guard === guard
    : !s.on;
  if (same) return false;
  s.on = !!b;
  if (!b) return true;
  s.name = b.name;
  s.hp = Math.ceil(b.hp);
  s.max = b.max;
  s.phase = b.phase;
  s.stagger = b.stagger;
  s.stunned = b.stunned;
  s.down = b.down;
  s.guard = guard;
  return true;
}
function drawBossBar(el: HTMLElement, b: BossBar) {
  set(el.querySelector(".nm") as HTMLElement, b.name);
  set(el.querySelector(".tt") as HTMLElement, b.title);
  el.classList.remove("p1", "p2", "p3");
  el.classList.add(`p${b.phase}`);
  el.classList.toggle("stun", b.stunned);
  el.classList.toggle("down", b.down);
  el.classList.toggle("guard", !!b.guarded);
  const width = `${(Math.max(0, Math.min(1, b.hp / b.max)) * 100).toFixed(2)}%`;
  (el.querySelector(".fill") as HTMLElement).style.width = width;
  (el.querySelector(".lag") as HTMLElement).style.width = width;
  el.querySelectorAll<HTMLElement>(".mk").forEach((m, i) => {
    m.style.left = `${(b.marks[i] * 100).toFixed(1)}%`;
    m.classList.toggle("past", b.phase > i + 1);
  });
  el.querySelectorAll<HTMLElement>(".pips i").forEach((p, i) => {
    p.classList.toggle("on", i < b.phase);
    p.classList.toggle("now", i === b.phase - 1);
  });
  (el.querySelector(".stg i") as HTMLElement).style.width = `${(Math.min(1, b.stagger) * 100).toFixed(1)}%`;
  set(el.querySelector(".stg span") as HTMLElement, bossGuardText(b));
}
/** the bark bubble rides over the speaker's head until it times out or he leaves the screen */
function followBark(bark: HTMLElement, dt: number) {
  barkT -= dt;
  const p = barkAt ? toScreen(barkAt()) : null;
  if (barkT <= 0 || !p?.on) {
    bark.classList.remove("on");
    return;
  }
  bark.style.transform = `translate(${toRef(p.x).toFixed(1)}px,${toRef(p.y).toFixed(1)}px) translate(-50%,-100%)`;
}
export const hud = {
  build() {
    closeLoot();
    root().innerHTML = ""; E = {}; lastArrows = lastClock = lastPrompt = lastHeard = lastEhp = lastStam = lastRl = lastSearch = ""; lastHp = -1;
    lootHooks.changed = () => { hud.health(); hud.pack(); hud.ammo(); };
    const scr = document.createElement("div"); scr.className = "h3-screen"; scr.style.cssText = "position:absolute;inset:0;pointer-events:none"; root().appendChild(scr);
    const ref = document.createElement("div"); ref.className = "ui-ref h3 v6"; root().appendChild(ref);
    const el = (cls: string, html = "", parent: HTMLElement = ref) => { const d = document.createElement("div"); d.className = cls; d.innerHTML = html; parent.appendChild(d); return d; };
    E.hurt = el("h3-hurt", "", scr); E.heard = el("h3-heard", "", scr); E.ehp = el("h3-ehp", "", scr); E.arrows = el("h3-arrows", "", scr);
    E.cross = el("h3-cross", `<u class="ring"></u><u class="rest"></u><i></i><i></i><i></i><i></i><b></b>`, scr); shownScatter = shownRest = 0; lastCross = "";
    // the action ring at the cursor (Duckov's ActionProgressHUD, frames/reload: a ring nested inside the crosshair ticks)
    E.rl = el("h3-rl", `<svg viewBox="0 0 60 60"><circle class="tr" cx="30" cy="30" r="24"/><circle class="fg fgb" cx="30" cy="30" r="24" pathLength="100"/><circle class="fg" cx="30" cy="30" r="24" pathLength="100"/></svg>`, scr); actA = 0; actK = 0;
    E.clock = el("h3-clock v6-capsule", `<div class="top"><span class="digits">` +
      `<span class="ghost" aria-hidden="true">88:88</span><b></b></span>` +
      `<span class="tod"><span></span><b></b></span></div><div class="timer">Raid time <b class="num"></b></div>`);
    bar = buildBar((cls, html) => el(cls, html));
    E.survival = el("survival-hud", survivalHtml());
    // the waypoint readout, bottom-right (Duckov's distance readout): your newest map marker, else the nearest extract
    E.wp = el("h3-wp v6-capsule", `<span class="ic"></span><span class="t"><small></small><b class="num"></b></span>`);
    wpT = 0;
    lastWp = "";
    // ... and the action bar above the hotbar's middle with the cancel key under it (frames/reload)
    E.act = el("h3-act", `<span class="l"></span><div class="bar"><i></i></div>` +
      `<div class="x">${cap("cancel")}Cancel</div>`);
    E.extract = el("h3-extract", "");
    E.toast = el("h3-toast", ""); E.banner = el("h3-banner", ""); cur = held = null; queue = []; lastHurtAt = bannerAt = -1e9;
    // the boss bar, top centre above the extract countdown (ai/bossfight.ts feeds it), and his speech bubble, which
    // follows his head
    E.boss = el("h3-boss", BOSS_BAR_HTML);
    E.bark = el("h3-bark", "");
    shownBoss.on = false;
    shownBoss.name = "";
    barkT = 0;
    barkAt = null;
    E.stam = el("h3-stam");
    E.prompt = el("h3-prompt", "");
    E.search = el("h3-search", `<svg viewBox="0 0 40 40"><circle class="bg" cx="20" cy="20" r="19"/><circle class="tr" cx="20" cy="20" r="16"/><circle class="fg" cx="20" cy="20" r="16"/></svg><span class="glass"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"><circle cx="10" cy="10" r="6"/><path d="M15 15l5 5"/></svg></span>`);
    shownGlyphs = glyphs.version;
    hud.health(); hud.ammo(); hud.pack();
  },
  /** the gun slots and the ammo block over the gun in hand (ui/hudbar.ts) */
  weapons() {
    if (bar && drawWeapons(bar)) lastRl = ""; // the reload strip lives in the slot just redrawn
  },
  health() {
    if (!bar) return;
    drawHealth(bar, G.hp, G.maxHp);
    if (lastHp >= 0 && G.hp < lastHp) { // a hit shakes the capsule (restart the animation)
      bar.hp.classList.remove("shake");
      void bar.hp.offsetWidth;
      bar.hp.classList.add("shake");
    }
    lastHp = G.hp;
  },
  /** heals report here from actors/player.ts; the action ring and bar read G.useItem, G.equipping and the reload directly
   *  each frame (hud.update), so this only keeps the old call sites working */
  use(_u: { id: string; t: number; time: number } | null) {},
  money() {},
  ammo() {
    if (!bar) return;
    hud.weapons();
    drawAmmo(bar);
  },
  pack() { hud.bar(); },
  /** quick slots 3-8 and the weight chip */
  bar() {
    if (!bar) return;
    drawQuick(bar);
    drawLoad(bar);
  },
  load() { if (bar) drawLoad(bar); },
  /** the controller in the loot screen until its focus navigation lands (UI v6 phase 2): B closes it, Y takes
   *  everything searched */
  padLoot(n: PadNav) {
    if (!lootOpen()) return;
    if (n.back) closeLoot();
    else if (n.alt) document.querySelector<HTMLButtonElement>('.lv-them [data-act="takeall"]')?.click();
  },
  /** the raid's actions that the HUD owns: a quick slot, and cancelling the timed action (main.ts, each sim step) */
  actions(i: Intent) {
    if (G.scene !== "raid") return;
    if (i.quick >= 0) quickUse(i.quick);
    if (i.cancel && !lootOpen() && cancelAction()) sfx("ui");
  },
  /** Tab: the shared loot screen with no target (ui/lootview.ts) */
  inventory(open?: boolean) { toggleInventory(open); },
  invOpen: () => lootOpen(),
  /** the loot screen owns E (and the E that closed it) */
  swallowInteract: () => lootSwallowsInteract(),
  prompt(t: string) {
    if (!E.prompt) return;
    if (t !== lastPrompt) { E.prompt.innerHTML = keyed(t); lastPrompt = t; }
    E.prompt.classList.add("on");
    promptT = 0.15;
  },
  /** the boss bar (null hides it) */
  boss(b: BossBar | null) {
    if (!E.boss || !bossBarChanged(b)) return;
    E.boss.classList.toggle("on", !!b);
    if (b) drawBossBar(E.boss, b);
  },
  /** a short line in a speech bubble over a speaker (the foreman's barks); at() gives the anchor each frame */
  bark(t: string, at: () => THREE.Vector3) {
    if (!E.bark) return;
    E.bark.textContent = t;
    E.bark.classList.remove("on");
    void E.bark.offsetWidth; // restart the pop-in
    E.bark.classList.add("on");
    barkT = BARK_SECONDS;
    barkAt = at;
  },
  /** a transient message (the scheduler below: one at a time, queued; "note" merges into a fresh completion;
   *  "radio" chatter is dropped in a fight) */
  toast(t: string, kind: NoteKind = "info") { if (!E.toast) return; notify({ html: t, kind }); },
  /** a big banner (area names, step and job completions). In a live fight it becomes the compact notice instead
   *  (council fix round B: no banners in combat); force = always the banner (Bonked!) */
  banner(t: string, sub = "", o: { force?: boolean } = {}) {
    if (!E.banner) return;
    if (!o.force && combatLive()) { notify({ html: `<b class="ck">✓</b><b>${t}</b>${sub ? `<small>${sub}</small>` : ""}`, kind: "done" }, true); return; }
    // a note read just now rides along under the banner instead of a second plate: on screen, or still waiting its turn
    const now = performance.now(); let merged = "";
    if (cur && cur.kind === "note" && now - cur.t0 < 2500) { merged = cur.html; cur = null; toastT = 0; E.toast.classList.remove("on"); }
    else { const k = queue.findIndex((q) => q.kind === "note" && now - q.t0 < 2500); if (k >= 0) { merged = queue[k].html; queue.splice(k, 1); } }
    // the banner is the one message now: whatever else was showing waits for it, first in line
    if (cur) { queue.unshift({ ...cur }); cur = null; toastT = 0; E.toast.classList.remove("on"); if (queue.length > 3) queue.length = 3; }
    E.banner.innerHTML = `<div class="bn"><b>${t}</b>${sub ? `<small>${sub}</small>` : ""}${merged ? `<small class="n">${merged}</small>` : ""}</div>`;
    E.banner.classList.remove("on"); void E.banner.offsetWidth; E.banner.classList.add("on"); bannerT = 2.8; bannerAt = performance.now();
    bannerDone = /^(Step done|Job ready)/.test(t); bannerForced = !!o.force;
  },
  search(c: Crate | null, k: number) {
    if (!E.search) return;
    if (!c) { if (lastSearch) { E.search.style.display = "none"; lastSearch = ""; } return; }
    const s = toScreen(new THREE.Vector3(c.x, 1.6, c.z)); lastSearch = "on"; E.search.style.display = "block";
    E.search.style.transform = `translate(${toRef(s.x).toFixed(1)}px,${toRef(s.y).toFixed(1)}px)`;
    (E.search.querySelector(".fg") as SVGCircleElement).style.strokeDashoffset = String(100.5 * (1 - Math.min(1, k)));
  },
  hitMarker(kill: boolean) { void kill; /* combat/feedback.ts draws the four markers */ },
  hurt(_src: string) { lastHurtAt = performance.now(); if (!E.hurt) return; E.hurt.classList.remove("on"); void E.hurt.offsetWidth; E.hurt.classList.add("on"); },
  enemyDown(_e: Enemy) {},
  bonkOut() { hud.banner("Bonked!", "The crew is carrying you home", { force: true }); },
  /** noise stays a mechanic (enemies hear it) but has no on-screen ring (Moo 2026-11-15: "I don't think having that ripple circle is good") */
  noiseRing(at: THREE.Vector3, r: number) { if (at && r > 0) return;
    const m = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 64), new THREE.MeshBasicMaterial({ color: "#fff6d6", transparent: true, opacity: 0.5, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(at.x, at.y + 0.08, at.z); m.scale.setScalar(r * 0.3); m.renderOrder = 4; G.stage.scene.add(m); noiseRings.push({ m, t: 0 });
    (m.userData as { r: number }).r = r;
  },
  /** top-centre extract countdown (Duckov EvacuationCountdownUI: minutes, seconds and a 3-digit millisecond field) */
  extract(label: string, k: number, secs: number | null = null) {
    if (!E.extract) return;
    if (k <= 0) { if (E.extract.classList.contains("on")) E.extract.classList.remove("on"); return; }
    const name = label.replace(/^\p{Extended_Pictographic}️?\s*/u, "");
    if (!E.extract.classList.contains("on")) E.extract.classList.add("on");
    E.extract.innerHTML = `<div class="l">${name}${secs === null ? "" : " in"}</div>${secs === null ? `<div class="t wait">Stand still</div>` : `<div class="t num">${mmss(secs)}</div>`}<div class="bar"><i style="width:${Math.min(100, k * 100).toFixed(1)}%"></i></div>`;
  },
  update(dt: number) {
    if (!E.cross) return;
    updateSurvivalHud(E.survival, G.save.survival, prefs.survivalNumbers !== false);
    updateLoot(dt); menuTick();
    // follow-character pieces: projected each frame, written in reference px
    const me = toScreen(heroAt.copy(G.pp).setY(G.pp.y + 1.2)), mx = toRef(me.x), my = toRef(me.y);
    if (glyphs.version !== shownGlyphs) { // a rebind or a device switch: redraw every keycap once
      shownGlyphs = glyphs.version;
      refreshCaps(root());
      lastPrompt = "";
    }
    { // stamina ring beside the character, hidden when full (Duckov: stamina under FollowCharacterHUD, offset left)
      const k = G.stamina / 100, v = k >= 0.999 ? "full" : `${k.toFixed(2)}|${G.stamina < 20}`;
      if (v !== lastStam) { lastStam = v; E.stam.style.opacity = v === "full" ? "0" : "1"; E.stam.style.setProperty("--k", k.toFixed(3)); E.stam.classList.toggle("low", G.stamina < 20); }
      if (v !== "full") E.stam.style.transform = `translate(${(mx - 54).toFixed(1)}px,${(my - 18).toFixed(1)}px)`;
    }
    if (promptT > 0) E.prompt.style.transform = `translate(${(mx + 46).toFixed(1)}px,${(my - 4).toFixed(1)}px)`;
    hud.ammo(); hud.load();
    { const rl = G.reloadT >= 0 ? G.reloadT.toFixed(2) : "", dr = G.drawT < DRAW_TIME ? (G.drawT / DRAW_TIME).toFixed(2) : "";
      if (bar && rl + dr !== lastRl) { lastRl = rl + dr; const c = bar.weapons.querySelector(`[data-k="${G.slot}"]`) as HTMLElement | null;
        for (const q of bar.weapons.querySelectorAll<HTMLElement>(".rl")) q.style.setProperty("--rl", "0");
        c?.querySelector<HTMLElement>(".rl")?.style.setProperty("--rl", rl || "0"); c?.querySelector<HTMLElement>(".draw")?.style.setProperty("--dr", dr || "1"); } }
    if ((wpT -= dt) <= 0) { wpT = 0.25; const w = waypoint(), k = w ? `${w.svg}|${w.label}|${Math.round(w.d)}` : "";
      if (k !== lastWp) { lastWp = k; E.wp.style.display = w ? "" : "none"; if (w) { (E.wp.querySelector(".ic") as HTMLElement).innerHTML = w.kind === "exit" ? WP_ICON : w.svg; E.wp.classList.toggle("pin", w.kind === "pin"); set(E.wp.querySelector("small") as HTMLElement, w.label); set(E.wp.querySelector("b") as HTMLElement, `${String(Math.round(w.d)).padStart(2, "0")} m`); } } }
    toastT -= dt; bannerT -= dt; promptT -= dt;
    if (barkT > 0 && E.bark) followBark(E.bark, dt);
    if (held && performance.now() - held.t0 > RADIO_HOLD) held = null; // still in the Notes tab's radio log
    else if (held && !combatLive() && !screenUp()) { const h = held; held = null; notify(h); }
    const bannerUp = E.banner.classList.contains("on") && bannerT > 0;
    if (cur && queue.length && performance.now() - cur.t0 > 1400) show(queue.shift()!); // the next one waits its turn
    else if (toastT <= 0 && cur) { cur = null; E.toast.classList.remove("on"); if (queue.length && !bannerUp) show(queue.shift()!); }
    else if (!cur && queue.length && !bannerUp) show(queue.shift()!); // after a banner, the queue resumes
    if (bannerT <= 0 && E.banner.classList.contains("on")) E.banner.classList.remove("on");
    else if (E.banner.classList.contains("on") && !bannerForced && combatLive()) { E.banner.classList.remove("on"); bannerT = 0; } // a fight started: the big banner steps aside
    if (promptT <= 0 && E.prompt.classList.contains("on")) E.prompt.classList.remove("on");
    const a = toScreen(G.aimPoint); E.cross.style.transform = `translate(${a.x.toFixed(1)}px,${a.y.toFixed(1)}px)`;
    { // the action ring and bar (POLISH_FINDINGS 12: progress = current / total, alpha approaching shown or hidden at 8
      // per second; frames/reload: the ring at the cursor and the bar over the hotbar together, X cancels)
      const act = currentAction(), want = act ? 1 : 0;
      actA = want > actA ? Math.min(want, actA + 8 * dt) : Math.max(want, actA - 8 * dt);
      if (act) { actK = act.k; if (act.label !== actLabel) { actLabel = act.label; (E.act.querySelector(".l") as HTMLElement).textContent = act.label; } E.act.classList.toggle("nocancel", !act.cancel); E.act.classList.toggle("ringonly", !!act.ringOnly); }
      const on = actA > 0.001, k = Math.max(0, Math.min(1, actK));
      if (on) {
        E.rl.style.display = "block"; E.rl.style.opacity = actA.toFixed(3); E.rl.style.transform = `translate(${a.x.toFixed(1)}px,${a.y.toFixed(1)}px)`;
        for (const c of E.rl.querySelectorAll<SVGCircleElement>(".fg")) c.style.strokeDashoffset = String(100 * (1 - k));
        E.act.style.display = "block"; E.act.style.opacity = actA.toFixed(3); (E.act.querySelector(".bar i") as HTMLElement).style.width = `${(k * 100).toFixed(1)}%`;
      } else if (E.rl.style.display !== "none") { E.rl.style.display = "none"; E.act.style.display = "none"; }
      E.cross.classList.toggle("act", on && actA > 0.2); // the ticks step out so the ring sits inside them
    }
    { // scatter gap, ADS ring (CROSS above)
      const step = CROSS.chase * dt, cs = currentScatter(), rs = restScatter() * HS.move;
      shownScatter = Math.abs(cs - shownScatter) <= step ? cs : shownScatter + Math.sign(cs - shownScatter) * step;
      shownRest = Math.abs(rs - shownRest) <= step ? rs : shownRest + Math.sign(rs - shownRest) * step;
      const k = innerHeight / 1440, gap = (CROSS.base + CROSS.perDeg * shownScatter) * k, rest = (CROSS.base + CROSS.perDeg * shownRest) * k;
      const key = `${gap.toFixed(1)}|${rest.toFixed(1)}|${HS.ads.toFixed(2)}`;
      if (key !== lastCross) {
        lastCross = key; const st = E.cross.style;
        st.setProperty("--spread", gap.toFixed(1) + "px"); st.setProperty("--rest", rest.toFixed(1) + "px"); st.setProperty("--ads", HS.ads.toFixed(2));
        E.cross.classList.toggle("ads", HS.ads > 0.5);
      }
    }
    const lock = !G.intent.aimNdc; if (E.cross.classList.contains("lock") !== lock) E.cross.classList.toggle("lock", lock);
    for (let i = noiseRings.length - 1; i >= 0; i--) { const n = noiseRings[i]; n.t += dt / 0.6; const r = (n.m.userData as { r: number }).r; n.m.scale.setScalar(r * (0.3 + 0.7 * Math.min(1, n.t))); (n.m.material as THREE.MeshBasicMaterial).opacity = 0.5 * (1 - n.t); if (n.t >= 1) { n.m.removeFromParent(); (n.m.material as THREE.Material).dispose(); n.m.geometry.dispose(); noiseRings.splice(i, 1); } }
    for (const ev of drainEquipmentEvents()) {
      if (ev.type === "broken") hud.toast(ev.message ?? "Armor broken!");
      else if (ev.type === "interrupted") hud.toast("Interrupted!");
      else if (ev.type === "equipped" && ev.inst) hud.toast(`Wearing the ${itemDef(ev.inst).name}`);
      if (ev.type !== "hit") { hud.health(); hud.pack(); }
    }
    { // headphones: footsteps you can hear show as small rings where the enemy is (Duckov SoundVisable)
      let f = ""; for (const e of heardEnemies()) { const s = toScreen(new THREE.Vector3(e.x, 0.2, e.z)); if (s.on) f += `<i style="left:${Math.round(s.x)}px;top:${Math.round(s.y)}px"></i>`; }
      if (f !== lastHeard) { E.heard.innerHTML = f; lastHeard = f; }
    }
    { // enemy health over anyone fighting you or hit in the last 4 s
      let b = "";
      for (const e of G.enemies) {
        const recent = e.hitAt !== undefined && G.raidT - e.hitAt < 4, engaged = !["patrol", "sleep", "return"].includes(e.state) && flat(e.p, G.pp) < 24;
        if (e.down || !e.active || !(recent || engaged)) continue;
        const s = toScreen(e.p.clone().setY(e.rig.bounds.height + 0.35)); if (!s.on) continue;
        b += `<i style="left:${Math.round(s.x)}px;top:${Math.round(s.y)}px"><b style="width:${Math.max(0, Math.round((e.hp / e.max) * 100))}%"></b></i>`;
      }
      if (b !== lastEhp) { E.ehp.innerHTML = b; lastEhp = b; }
    }
    let h = "";
    for (const e of G.enemies) {
      if (e.down || !e.active || ["patrol", "sleep", "return"].includes(e.state) || flat(e.p, G.pp) > 24) continue;
      const s = toScreen(e.p.clone().setY(1)); if (s.on) continue;
      const cx = innerWidth / 2, cy = innerHeight / 2, ang = Math.atan2(s.y - cy, s.x - cx), rx = innerWidth / 2 - 40, ry = innerHeight / 2 - 40;
      const k = Math.min(rx / Math.abs(Math.cos(ang) || 1e-3), ry / Math.abs(Math.sin(ang) || 1e-3));
      h += `<div class="arrow ${e.state === "windup" || e.state === "aim" ? "hot" : ""}" style="left:${Math.round(cx + Math.cos(ang) * k)}px;top:${Math.round(cy + Math.sin(ang) * k)}px;transform:translate(-50%,-50%) rotate(${ang.toFixed(2)}rad)"></div>`;
    }
    if (h !== lastArrows) { E.arrows.innerHTML = h; lastArrows = h; }
    // clock: the island's time of day (raid time runs it forward from 10:00), its word, the area and the raid time
    const m = Math.floor(G.raidT / 60), s = Math.floor(G.raidT % 60), day = 10 * 60 + Math.floor(G.raidT * 2), hh = Math.floor(day / 60) % 24, mm = day % 60;
    const area = CLEARINGS.find((c) => c.id === (G.area || placeAt(G.pp.x, G.pp.z)))?.name ?? "Exile Beach", key = `${hh}:${mm}|${area}|${m}:${s}`;
    if (key !== lastClock) {
      lastClock = key;
      E.clock.querySelector(".digits b")!.textContent = `${pad2(hh)}:${pad2(mm)}`;
      E.clock.querySelector(".tod span")!.textContent = timeOfDay(hh);
      E.clock.querySelector(".tod b")!.textContent = area;
      E.clock.querySelector(".timer b")!.textContent = `${pad2(m)}:${pad2(s)}`;
    }
  },
};
