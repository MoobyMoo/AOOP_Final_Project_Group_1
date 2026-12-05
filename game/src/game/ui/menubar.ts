// The menu tab bar in UI v6 (mockup scenes Pack, Loot and Jobs; HANDOFF "Tabs"; the Duckov frames: a row of white glyph
// icons centred across the top of every full-screen menu, about 90 apart, the open one in a 60 px accent circle with a
// dark glyph, a 1 px hairline under the row). Tab is "your menu" in a raid and in the vault (BUILD_PLAN, accepted
// 2026-11-20; it opens on the Pack in both since 2026-11-28): Pack, Jobs, Map and Notes in a raid; Pack, Jobs and Notes
// in the vault. Every menu screen reports itself here when it opens or closes; opening one closes the others, so the
// bar switches screens in place. LB and RB step through the tabs (menuStep). The weight lives on the Pack panel's bar
// only (the owner's "no duplicated information"; the mockup also printed it under the tab). The raid's Jobs and Notes
// pages live here too (their HTML comes from story/raid.ts).
import { G } from "../core/state";
import { sfx } from "../core/audio";
import { padButton } from "./glyphs";
import "./menu6.css";

export type MenuTab = "pack" | "jobs" | "map" | "notes";
type Screen = { open: () => void; close: () => void; isOpen: () => boolean };
const screens: Partial<Record<MenuTab, Screen>> = {};
type MenuOverlay = "camp";
const overlays: Partial<Record<MenuOverlay, Pick<Screen, "close" | "isOpen">>> = {};
export function registerMenuOverlay(name: MenuOverlay, screen: Pick<Screen, "close" | "isOpen">) {
  overlays[name] = screen;
}
/** A full-screen overlay replaces menu tabs rather than covering their controls. */
export function menuOverlayOpened(name: MenuOverlay) {
  for (const screen of Object.values(screens)) if (screen.isOpen()) screen.close();
  closePage();
  for (const [other, screen] of Object.entries(overlays)) if (other !== name && screen.isOpen()) screen.close();
  active = null;
  bar?.remove();
  bar = null;
}
/** the pages' HTML (story/raid.ts in a raid; the vault registers its own Jobs and Notes screens) */
export const menuPages: Partial<Record<"jobs" | "notes", () => string>> = {};
/** where the Jobs and Notes tabs go (story/vault.ts: the raid's pages, or the vault's job log) */
export const menuHooks = { page: null as null | ((t: "jobs" | "notes") => void) };

const I = (d: string) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" fill="currentColor" d="${d}"/></svg>`;
const TABS: Record<MenuTab, { name: string; icon: string }> = {
  // a shopping-bag satchel (the mockup's Pack glyph)
  pack: {
    name: "Pack",
    icon: I(
      "M8 7V6a4 4 0 0 1 8 0v1h2.2a1 1 0 0 1 1 .9l1.2 12a1 1 0 0 1-1 1.1H4.6a1 1 0 0 1-1-1.1l1.2-12a1 1 0 0 1 1-.9zm2 0h4V6a2 2 0 0 0-4 0zM8 9.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2zm8 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2z",
    ),
  },
  // a bookmark
  jobs: {
    name: "Jobs",
    icon: I(
      "M6.5 2.5h11A1.5 1.5 0 0 1 19 4v17.2a.8.8 0 0 1-1.3.6L12 17.3l-5.7 4.5a.8.8 0 0 1-1.3-.6V4a1.5 1.5 0 0 1 1.5-1.5z",
    ),
  },
  // a folded map
  map: { name: "Map", icon: I("M2.5 5.2 8.6 3l6.8 2.3 6.1-2.2v15.7l-6.1 2.2-6.8-2.3-6.1 2.2zm7.2.2v12.4l4.6 1.6V7z") },
  // a page with lines
  notes: {
    name: "Notes",
    icon: I(
      "M6 2.6h9.4L20 7.2v12.4a1.8 1.8 0 0 1-1.8 1.8H6a1.8 1.8 0 0 1-1.8-1.8V4.4A1.8 1.8 0 0 1 6 2.6zm8.6 1.8v3.6h3.6zM7.4 11h9.2v1.6H7.4zm0 3.4h9.2V16H7.4zm0 3.4h6v1.6h-6z",
    ),
  },
};

let bar: HTMLDivElement | null = null,
  active: MenuTab | null = null;
const tabsHere = (): MenuTab[] => (G.scene === "raid" ? ["pack", "jobs", "map", "notes"] : ["pack", "jobs", "notes"]);

export function registerMenu(tab: MenuTab, s: Screen) {
  screens[tab] = s;
}
/** a menu screen opened: close the others, show the bar with it lit */
export function menuOpened(tab: MenuTab) {
  for (const screen of Object.values(overlays)) if (screen.isOpen()) screen.close();
  active = tab;
  for (const [t, s] of Object.entries(screens) as [MenuTab, Screen][]) if (t !== tab && s.isOpen()) s.close();
  if (tab !== "jobs" && tab !== "notes") closePage();
  draw();
}
/** a menu screen closed: the bar goes with it (unless another screen took over first) */
export function menuClosed(tab: MenuTab) {
  if (active !== tab) return;
  active = null;
  bar?.remove();
  bar = null;
}
export const menuBarOpen = () => !!bar;
/** LB / RB: the tab before or after the open one */
export function menuStep(dir: 1 | -1) {
  if (!active) return;
  const tabs = tabsHere(),
    i = tabs.indexOf(active);
  go(tabs[(i + dir + tabs.length) % tabs.length]);
}
function draw() {
  if (!active) return;
  if (!bar) {
    bar = document.createElement("div");
    bar.className = "mb3 v6";
    document.body.appendChild(bar);
    bar.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-tab]");
      if (b) go(b.dataset.tab as MenuTab);
    });
  }
  const btn = (t: MenuTab) =>
    `<button role="tab" data-tab="${t}" class="${t === active ? "on" : ""}" ` +
    `aria-selected="${t === active}" aria-label="${TABS[t].name}" title="${TABS[t].name}">${TABS[t].icon}</button>`;
  bar.innerHTML =
    `<div class="ui-ref"><div class="mb3-row" role="tablist" aria-label="Menu">${padButton(4)}` +
    `${tabsHere().map(btn).join("")}${padButton(5)}</div></div>`;
}
/** switch to a tab from the bar */
function go(tab: MenuTab) {
  if (tab === active) return;
  sfx("ui");
  const s = screens[tab];
  if (s) {
    s.open();
    return;
  }
  if (tab === "jobs" || tab === "notes") (menuHooks.page ?? openPage)(tab);
}

// ---------------------------------------------------------------- the raid's Jobs and Notes pages
let page: HTMLDivElement | null = null;
export const menuPageOpen = () => !!page;
export function openPage(tab: "jobs" | "notes") {
  const html = menuPages[tab]?.();
  if (html === undefined) return;
  if (!page) {
    page = document.createElement("div");
    page.className = "mb3-page v6";
    page.setAttribute("role", "dialog");
    document.body.appendChild(page);
  }
  page.setAttribute("aria-label", TABS[tab].name);
  page.innerHTML = `<div class="scrim"></div><div class="ui-ref">${html}</div>`;
  page.dataset.tab = tab;
  menuOpened(tab);
}
export function refreshPage() {
  if (page) openPage(page.dataset.tab as "jobs" | "notes");
}
export function closePage() {
  if (!page) return;
  const t = page.dataset.tab as MenuTab;
  page.remove();
  page = null;
  menuClosed(t);
}
