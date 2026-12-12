// The pause screen (UI v6, mockup scene "Pause: Controls"): Esc or the controller's Start opens it in a raid or the
// vault when nothing else is open (ui/backout.ts: the topmost screen takes Esc first). The raid pauses while it's
// open.
// Left, the menu: Resume, Settings, Controls, and in a raid Leave the raid, which says in one line what leaving costs
// and counts as a bonk-out after a second press (quitting must never be a free extract: the pouch and your own kit come
// home, the rest stays; core/settlement.ts). The vault has no Quit: the game has no title screen yet (the demo
// wrapper's needs are in research/ux/never-lost/NOTES.md). Right, Settings in tabs: Controls
// (ui/controls-panel.ts), Graphics (ui/settings_gfx.ts), Audio (the four buses, core/audio.ts) and Interface.
// The controller drives it too: up/down (dpad or stick) move the focus, A presses, B backs out, the bumpers switch
// tabs.
// There is no mouse sensitivity setting: the cursor is the OS pointer itself (no virtual cursor to scale).
import { G } from "../core/state";
import { VOLUME, setVolume, toggleMasterMute, resetAudioVolume, sfx } from "../core/audio";
import { qs, skipTutorial } from "../core/quests";
import { save } from "../core/save";
import { prefs, savePrefs, applyHudPreferences, resetInterfacePrefs } from "../core/prefs";
import type { PadNav } from "../core/input";
import { gfxSectionHtml, wireGfxSection } from "./settings_gfx";
import { cancelListening, controlsListening, mountControls, unmountControls } from "./controls-panel";
import "./pause.css";
import { localPlayer } from "../core/players";
import { registerBack, registerPauseOpener } from "./backout";
import { pauseObjectiveHtml } from "./pause-objective";
import { menuHooks } from "./menubar";
import { focusFirst } from "./menunav";

type Tab = "controls" | "graphics" | "audio" | "interface";
const TABS: [Tab, string][] = [
  ["controls", "Controls"],
  ["graphics", "Graphics"],
  ["audio", "Audio"],
  ["interface", "Interface"],
];
const BUSES: [keyof typeof VOLUME, string][] = [
  ["master", "Master"],
  ["sfx", "Effects"],
  ["ui", "Interface"],
  ["music", "Music"],
];

let el: HTMLDivElement | null = null,
  previousFocus: HTMLElement | null = null,
  quitArmed = false,
  tab: Tab = "controls";
let hooks: { busy: () => boolean; quit: () => void } = { busy: () => false, quit: () => {} };
export const settingsOpen = () => !!el;

/** may the pause screen open right now */
const canOpen = () => {
  const me = localPlayer();
  return (G.scene === "raid" || G.scene === "bunker") && !hooks.busy() && !(G.scene === "raid" && !me.alive) && !G.bot;
};

/** main.ts wires this once: `busy` = a scene change is under way (the pod leaving); `quit` = leave the raid */
export function initSettings(h: typeof hooks) {
  hooks = h;
  registerPauseOpener(canOpen, openSettings);
  // one step back: a rebind that is listening is cancelled, else the pause screen closes. The pad's B while
  // listening is the new binding: main.ts skips the pad's back step while core/input.ts is capturing
  registerBack("pause", settingsOpen, () => {
    if (!cancelListening()) closeSettings();
  });
}

function audioHtml() {
  const row = ([k, name]: (typeof BUSES)[number]) => {
    const v = Math.round(VOLUME[k] * 100);
    return (
      `<label class="srow"><b>${name}</b><input type="range" min="0" max="100" step="1" value="${v}" ` +
      `data-bus="${k}" aria-label="${name} volume"><span class="num" data-v="${k}">${v}%</span></label>`
    );
  };
  return `<div class="rows">${BUSES.map(row).join("")}<button type="button" class="tgl" data-a="masterMute" aria-pressed="${VOLUME.master===0}">${VOLUME.master===0?"Unmute audio":"Mute audio"}</button><button type="button" class="tgl" data-a="audioReset">Reset audio levels</button></div>`;
}
function interfaceHtml() {
  const on = prefs.survivalNumbers;
  const tut =
    qs(G.save).tutorial === "on"
      ? `<div class="srow"><b>Uncle Barney's tutorial</b>` +
        `<button type="button" class="tgl" data-a="skiptut">Skip</button></div>`
      : "";
  return (
    `<div class="rows"><div class="srow"><b>Hunger and thirst numbers</b><button type="button" class="tgl" ` +
    `data-a="survivalNumbers" aria-label="Hunger and thirst numbers" aria-pressed="${on}">${on ? "On" : "Off"}</button></div>` +
    `<div class="srow"><b>Objective cards and notifications</b><div>${[[.85, "Small"], [1, "Normal"], [1.15, "Large"]].map(([scale, name]) => `<button class="tgl" data-a="hudScale:${scale}" aria-pressed="${prefs.hudCardScale === scale}">${name}</button>`).join("")}</div></div>` +
    `<div class="srow"><b>Menu and objective text size</b><div>${[[1,"Normal"],[1.15,"Large"],[1.3,"Extra large"]].map(([scale,name])=>`<button class="tgl" data-a="textScale:${scale}" aria-pressed="${prefs.textScale===scale}">${name}</button>`).join("")}</div></div>` +
    `<div class="srow"><b>Reduce interface animation</b><button class="tgl" data-a="reduceMotion" aria-pressed="${prefs.reduceMotion}">${prefs.reduceMotion ? "On" : "Follow system"}</button></div>` +
    ([['hudClock', 'HUD clock'], ['hudWishlist', 'Supply wishlist']] as const).map(([key, label]) => `<div class="srow"><b>${label}</b><button class="tgl" data-a="${key}" aria-pressed="${prefs[key]}">${prefs[key] ? "On" : "Off"}</button></div>`).join("") + `${tut}<div class="srow"><b>Restore interface defaults</b><button class="tgl" data-a="interfaceReset">Reset interface</button></div></div>`
  );
}
function tabHtml(t: Tab) {
  if (t === "graphics") return gfxSectionHtml();
  if (t === "audio") return audioHtml();
  if (t === "interface") return interfaceHtml();
  return "";
}
/** the menu's pages: Settings opens on Graphics, Controls on its own tab */
const MENU_TABS: [string, Tab][] = [
  ["Settings", "graphics"],
  ["Controls", "controls"],
];
/** what leaving a raid costs, in one line (core/settlement.ts settleRaid: a quit is a bonk-out) */
const LEAVE_COST = "Keeps your pouch and own kit. Loses the rest.";
function menuHtml(raid: boolean) {
  const quit = raid
    ? `<button type="button" data-a="quit">Leave the raid</button><p class="quitnote">${LEAVE_COST}</p>`
    : "";
  const pages = MENU_TABS.map(([name, t]) => `<button type="button" data-a="page:${t}">${name}</button>`).join("");
  return (
    `<nav class="pmenu"><h5>${raid ? "Paused" : "Menu"}</h5>` +
    `<button type="button" data-a="resume">Resume</button><button type="button" data-a="objectives">View objectives</button>${pages}${quit}` +
    `${pauseObjectiveHtml(G.save, { scene: raid ? "raid" : "home", pack: raid ? localPlayer().pack : [], sellable: 0 })}</nav>`
  );
}
function panelHtml() {
  const tabs = TABS.map(
    ([k, n]) =>
      `<button type="button" role="tab" data-tab="${k}" aria-selected="${k === tab}" ` +
      `class="${k === tab ? "on" : ""}">${n}</button>`,
  ).join("");
  return (
    `<section class="v6-panel setp"><div class="v6-strip">Settings</div>` +
    `<div class="stabs" role="tablist">${tabs}</div>` +
    `<div class="tabbody" data-body="${tab}">${tabHtml(tab)}</div></section>`
  );
}

function openSettings() {
  if (el) return;
  previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const raid = G.scene === "raid";
  quitArmed = false;
  el = document.createElement("div");
  el.className = "pause6 set3 v6";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "Settings");
  el.setAttribute("aria-modal", "true");
  el.innerHTML = `<div class="scrim"></div><div class="ui-ref">${menuHtml(raid)}${panelHtml()}</div>`;
  (document.getElementById("ui") ?? document.body).appendChild(el);
  const menu = el.querySelectorAll<HTMLButtonElement>(".pmenu button[data-a]");
  for (const b of menu) b.onclick = () => act(b.dataset.a!, b);
  showTab(tab);
  addEventListener("keydown", trapFocus, true);
  el.querySelector<HTMLButtonElement>('button[data-a="resume"]')!.focus({ preventScroll: true });
  sfx("ui");
}
function showTab(t: Tab, focusTab = false) {
  if (!el) return;
  if (tab === "controls" && t !== "controls") unmountControls();
  tab = t;
  el.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach((b) => {
    const on = b.dataset.tab === t;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", String(on));
    b.onclick = () => {
      if (tab !== b.dataset.tab) {
        showTab(b.dataset.tab as Tab, true);
        sfx("ui");
      }
    };
  });
  // the menu's Settings or Controls lights with its tab (Audio and Interface count as Settings)
  const page = t === "controls" ? "controls" : "graphics";
  el.querySelectorAll<HTMLButtonElement>(".pmenu [data-a^='page:']").forEach((b) => {
    const on = b.dataset.a === `page:${page}`;
    b.classList.toggle("on", on);
    if (on) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  const body = el.querySelector<HTMLElement>(".tabbody")!;
  body.dataset.body = t;
  body.innerHTML = tabHtml(t);
  body.querySelectorAll<HTMLButtonElement>("button[data-a]").forEach((b) => (b.onclick = () => act(b.dataset.a!, b)));
  if (t === "controls") mountControls(body);
  if (t === "graphics") wireGfxSection(el); // after the plate's own buttons: the section owns its Detect
  if (t === "audio") wireAudio(body);
  if (focusTab) el.querySelector<HTMLElement>(`[data-tab="${t}"]`)?.focus({ preventScroll: true });
}
function wireAudio(body: HTMLElement) {
  body.querySelectorAll<HTMLInputElement>("input[data-bus]").forEach((r) => {
    r.oninput = () => {
      const k = r.dataset.bus as keyof typeof VOLUME;
      setVolume(k, Number(r.value) / 100);
      body.querySelector(`[data-v="${k}"]`)!.textContent = `${r.value}%`;
      const mute=body.querySelector<HTMLButtonElement>("[data-a=masterMute]");if(mute){mute.textContent=VOLUME.master===0?"Unmute audio":"Mute audio";mute.setAttribute("aria-pressed",String(VOLUME.master===0));}
    };
    r.onchange = () => sfx(r.dataset.bus === "sfx" ? "shell" : "ui"); // a blip on the bus you just set
  });
}
function act(a: string, b: HTMLButtonElement) {
  if(a==="audioReset"){resetAudioVolume();showTab("audio");return;}
  if(a==="masterMute"){toggleMasterMute();showTab("audio");return;}
  if(a === "reduceMotion") { prefs.reduceMotion = !prefs.reduceMotion;savePrefs();applyHudPreferences();showTab("interface");return; }
  if(a === "interfaceReset") { resetInterfacePrefs();showTab("interface");return; }
  if(a.startsWith("textScale:")) {
    const scale=Number(a.split(":")[1]);if([1,1.15,1.3].includes(scale)){prefs.textScale=scale;savePrefs();applyHudPreferences();showTab("interface");}return;
  }
  if (a.startsWith("hudScale:") || a === "hudClock" || a === "hudWishlist") {
    if (a.startsWith("hudScale:")) {
      const scale = Number(a.split(":")[1]);
      if ([.85, 1, 1.15].includes(scale)) prefs.hudCardScale = scale;
    } else if (a === "hudClock") prefs.hudClock = !prefs.hudClock;
    else prefs.hudWishlist = !prefs.hudWishlist;
    savePrefs(); applyHudPreferences(); showTab("interface"); return;
  }
  if (a === "survivalNumbers") {
    prefs.survivalNumbers = !prefs.survivalNumbers;
    savePrefs();
    b.setAttribute("aria-pressed", String(prefs.survivalNumbers));
    b.textContent = prefs.survivalNumbers ? "On" : "Off";
    sfx("ui");
  } else if (a === "resume") closeSettings();
  else if (a === "objectives") {
    closeSettings();
    menuHooks.page?.("jobs");
    const root = document.querySelector<HTMLElement>(".mb3-page, .panel.qlog");
    if (root) focusFirst(root);
  }
  else if (a.startsWith("page:")) {
    showTab(a.slice(5) as Tab);
    sfx("ui");
  } else if (a === "skiptut") {
    if (skipTutorial(G.save)) {
      save(G.save);
      dispatchEvent(new Event("bv:tutorial"));
    }
    b.textContent = "Skipped";
    b.disabled = true;
    sfx("ui");
  } else if (a === "quit") {
    if (!quitArmed) {
      quitArmed = true;
      b.textContent = "Sure? Leave";
      b.classList.add("armed");
      sfx("nope");
      return;
    }
    closeSettings();
    hooks.quit();
  }
}
function closeSettings() {
  if (!el) return;
  unmountControls();
  el.remove();
  el = null;
  removeEventListener("keydown", trapFocus, true);
  quitArmed = false;
  if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
  previousFocus = null;
  sfx("ui");
}

/** focusable controls in screen order (the menu, the tabs, then the tab's body) */
function focusables() {
  return [...el!.querySelectorAll<HTMLElement>("button,input,select,summary,[tabindex='0']")].filter(
    (x) =>
      x.offsetParent !== null &&
      !x.matches(":disabled") &&
      !x.closest("[hidden],[inert],details:not([open]) > :not(summary)"),
  );
}
/** Native Tab stays inside the modal; a closed Custom settings disclosure contributes only its summary. */
function trapFocus(e: KeyboardEvent) {
  if (!el || e.key !== "Tab") return;
  const list = focusables();
  const at = list.indexOf(document.activeElement as HTMLElement);
  e.preventDefault();
  const next = e.shiftKey ? (at <= 0 ? list.length - 1 : at - 1) : (at + 1) % list.length;
  list[next]?.focus({ preventScroll: true });
}
/** the controller in the pause screen (main.ts, each sim step; B and Start are ui/backout.ts's) */
export function pauseNav(n: PadNav) {
  if (!el || controlsListening()) return; // listening: the next button is the new binding
  if (n.prevTab || n.nextTab) {
    const i = TABS.findIndex(([k]) => k === tab),
      j = (i + (n.nextTab ? 1 : TABS.length - 1)) % TABS.length;
    showTab(TABS[j][0], true);
    sfx("ui");
    return;
  }
  const list = focusables(),
    at = list.indexOf(document.activeElement as HTMLElement);
  const active = document.activeElement as HTMLElement | null;
  if ((n.left || n.right) && active instanceof HTMLInputElement && active.type === "range") {
    if (n.right) active.stepUp();
    else active.stepDown();
    active.dispatchEvent(new Event("input"));
    active.dispatchEvent(new Event("change"));
    return;
  }
  const step = n.down || n.right ? 1 : n.up || n.left ? -1 : 0;
  if (step) {
    const next = list[(Math.max(0, at) + step + list.length) % list.length];
    next?.focus();
    next?.scrollIntoView({ block: "nearest" });
  }
  if (n.confirm && active && list.includes(active)) active.click();
}
