// The pause screen (UI v6, mockup scene "Pause: Controls"): Esc or the controller's Start opens it in a raid or the
// vault when nothing else owns Esc (the loot screen, the map and the station panels close first: this listener runs in
// the capture phase before theirs and stands aside while any of them is open). The raid pauses while it is open.
// Left, the menu: Resume, Settings, and in a raid Give up the raid, which counts as a bonk-out after a second click
// (quitting must never be a free extract: the pouch comes home, the rest stays). Right, Settings in tabs: Controls
// (ui/controls-panel.ts), Graphics (ui/settings_gfx.ts), Audio (the four buses, core/audio.ts) and Interface.
// The controller drives it too: up/down (dpad or stick) move the focus, A presses, B backs out, the bumpers switch
// tabs.
// There is no mouse sensitivity setting: the cursor is the OS pointer itself (no virtual cursor to scale).
import { G } from "../core/state";
import { VOLUME, setVolume, sfx } from "../core/audio";
import { qs, skipTutorial } from "../core/quests";
import { save } from "../core/save";
import { prefs, savePrefs } from "../core/prefs";
import type { PadNav } from "../core/input";
import { gfxSectionHtml, wireGfxSection } from "./settings_gfx";
import { cancelListening, controlsListening, mountControls, unmountControls } from "./controls-panel";
import "./pause.css";
import { localPlayer } from "../core/players";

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
  quitArmed = false,
  tab: Tab = "controls";
let hooks: { blocked: () => boolean; quit: () => void } = { blocked: () => false, quit: () => {} };
export const settingsOpen = () => !!el;

/** may the pause screen open right now */
const canOpen = () => {
  const me = localPlayer();
  return (
    (G.scene === "raid" || G.scene === "bunker") && !hooks.blocked() && !(G.scene === "raid" && !me.alive) && !G.bot
  );
};

/** main.ts wires this once: `blocked` = something else owns Esc right now; `quit` = leave the raid */
export function initSettings(h: typeof hooks) {
  hooks = h;
  addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Escape" || e.repeat) return;
      if (el) {
        e.preventDefault();
        if (!cancelListening()) closeSettings();
        return;
      }
      if (!canOpen()) return;
      e.preventDefault();
      openSettings();
    },
    true,
  );
}

function audioHtml() {
  const row = ([k, name]: (typeof BUSES)[number]) => {
    const v = Math.round(VOLUME[k] * 100);
    return (
      `<label class="srow"><b>${name}</b><input type="range" min="0" max="100" step="1" value="${v}" ` +
      `data-bus="${k}" aria-label="${name} volume"><span class="num" data-v="${k}">${v}%</span></label>`
    );
  };
  return `<div class="rows">${BUSES.map(row).join("")}</div>`;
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
    `data-a="survivalNumbers" aria-pressed="${on}">${on ? "On" : "Off"}</button></div>${tut}</div>`
  );
}
function tabHtml(t: Tab) {
  if (t === "graphics") return gfxSectionHtml();
  if (t === "audio") return audioHtml();
  if (t === "interface") return interfaceHtml();
  return "";
}
function menuHtml(raid: boolean) {
  const quit = raid
    ? `<button type="button" data-a="quit">Give up the raid</button>` +
      `<p class="quitnote" hidden>Only your pouch comes home.</p>`
    : "";
  return (
    `<nav class="pmenu"><h5>${raid ? "Paused" : "Menu"}</h5>` +
    `<button type="button" data-a="resume">Resume</button>` +
    `<button type="button" class="on" aria-current="page">Settings</button>${quit}</nav>`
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
  const raid = G.scene === "raid";
  quitArmed = false;
  el = document.createElement("div");
  el.className = "pause6 set3 v6";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "Settings");
  el.innerHTML = `<div class="scrim"></div><div class="ui-ref">${menuHtml(raid)}${panelHtml()}</div>`;
  (document.getElementById("ui") ?? document.body).appendChild(el);
  const menu = el.querySelectorAll<HTMLButtonElement>(".pmenu button[data-a]");
  for (const b of menu) b.onclick = () => act(b.dataset.a!, b);
  showTab(tab);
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
    };
    r.onchange = () => sfx(r.dataset.bus === "sfx" ? "shell" : "ui"); // a blip on the bus you just set
  });
}
function act(a: string, b: HTMLButtonElement) {
  if (a === "survivalNumbers") {
    prefs.survivalNumbers = !prefs.survivalNumbers;
    savePrefs();
    b.setAttribute("aria-pressed", String(prefs.survivalNumbers));
    b.textContent = prefs.survivalNumbers ? "On" : "Off";
    sfx("ui");
  } else if (a === "resume") closeSettings();
  else if (a === "skiptut") {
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
      b.textContent = "Give up? Press again";
      b.classList.add("armed");
      el?.querySelector<HTMLElement>(".quitnote")?.removeAttribute("hidden");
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
  quitArmed = false;
  sfx("ui");
}

/** focusable controls in screen order (the menu, the tabs, then the tab's body) */
function focusables() {
  return [...el!.querySelectorAll<HTMLElement>("button:not([disabled]),input,summary,[tabindex='0']")].filter(
    (x) => x.offsetParent !== null && !x.closest("[hidden]"),
  );
}
/** the controller in the pause screen (main.ts, each sim step) and Start to open it */
export function pauseNav(n: PadNav) {
  if (!el) {
    if (n.menu && canOpen()) openSettings();
    return;
  }
  if (controlsListening()) return; // the next button is the new binding
  if (n.menu || (n.back && !cancelListening())) {
    closeSettings();
    return;
  }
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
