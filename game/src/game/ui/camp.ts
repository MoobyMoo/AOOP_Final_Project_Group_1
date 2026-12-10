import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { worldClock, isWorldNight, worldClockLabel } from "../core/world-clock";
import { nextWorldTransition } from "../core/world-clock";
import { isSleeping, sleepState } from "../core/shelter-state";
import { nearestShelter, fieldShelters, shelterBedStatus, buildFieldShelter, beginBedSleep, wakeFromBed, restWithCargo, SHELTER_COST } from "../world/shelters";
import { compassDirection } from "../core/directions";
import { focusMapArea } from "./mapview";
import { isLargeCargo } from "../loot/large-cargo";
import { countItems } from "../loot/stacks";
import { itemDef } from "../loot/items";
import { iconHtml } from "./itemicon";
import { shelterBuildBlockReason } from "../world/shelters";
import { bindsTo } from "../core/bindings";
import { registerBack } from "./backout";
import { cap } from "./glyphs";
import { focusFirst, registerPadRoot, restoreMenuFocus } from "./menunav";
import { menuOverlayOpened, registerMenuOverlay } from "./menubar";
import "./camp.css";
let panel: HTMLElement | null = null;
let button: HTMLButtonElement | null = null;
let sleepingLabel: HTMLElement | null = null;
let returnFocus: HTMLElement | null = null;
export const campOpen = () => !!panel;
const transitionText = () => { const t=nextWorldTransition(); return worldClock.enabled ? `◷ ${t.next} in ${Math.floor(t.seconds/60)}m ${t.seconds%60}s · ${t.next === "Nightfall" ? "Prepare shelter before the damage increase" : "Night danger ends at dawn"}` : "Day and night progression is disabled for this expedition."; };
export const campShelterOptions = (shelters: readonly {x:number;z:number;temporary:boolean}[], from:{x:number;z:number}) => shelters.map((s,index)=>({...s,index,distance:Math.hypot(s.x-from.x,s.z-from.z)})).sort((a,b)=>a.distance-b.distance || a.index-b.index);
export function campRecipeHtml(pack: string[]) {
  return '<div class="camp-recipe" aria-label="House construction materials">'+Object.entries(SHELTER_COST).map(([item,n])=>{
    const have = countItems(pack,item), missing = Math.max(0,n-have);
    return `<article>${iconHtml(item,36)}<b>${itemDef(item).name}</b><span>${have}/${n} · ${missing ? `◇ Missing ${missing}` : "✓ Ready"}</span><progress max="${n}" value="${Math.min(have,n)}" aria-label="${itemDef(item).name}"></progress></article>`;
  }).join("")+'</div>';
}
export function closeCamp(restore = true) {
  if (!panel) return;
  panel.remove(); panel = null;
  if (restore) restoreMenuFocus(returnFocus, button);
}
function openCamp(message = "") {
  if (G.scene !== "raid" || document.querySelector(".pause6,.panel.npc.raid")) return;
  if (isSleeping()) { wakeFromBed(); return; }
  const previous = panel ? returnFocus : document.activeElement instanceof HTMLElement ? document.activeElement : null;
  closeCamp(false);
  menuOverlayOpened("camp");
  returnFocus = previous;
  const hero = localPlayer(), shelter = nearestShelter();
  const buildReason = shelterBuildBlockReason();
  const distance = shelter ? Math.round(Math.hypot(shelter.x - hero.pp.x, shelter.z - hero.pp.z)) : null;
  const direction = shelter ? compassDirection(shelter.x - hero.pp.x, shelter.z - hero.pp.z) : "";
  const nearBed = shelter && Math.hypot(shelter.x - hero.pp.x, shelter.z - .45 - hero.pp.z) <= 2;
  panel = document.createElement("div"); panel.className = "panel v6 camp-panel";
  panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", "Camp and shelter");
  panel.innerHTML = `<div class="scrim"></div><div class="ui-ref"><section class="v6-panel st6"><h2>Camp and shelter</h2>` +
    `<p>${worldClockLabel()}</p><p>Night enemies deal 25% more combat damage. Enter a shelter through its south doorway and approach the bed to sleep safely.</p>` +
    `<p data-camp-transition>${transitionText()}</p>` +
    `<p>${shelter ? `Nearest ${shelter.temporary ? "temporary shelter" : "built house"}: ${distance} m ${direction}.` : "No nearby shelter has been found."}</p>` +
    `<div class="camp-shelter-list" aria-label="Shelters nearest first">${campShelterOptions(fieldShelters,hero.pp).map((s,i) => `<button class="v6-btn" data-camp-map="${s.index}">⌂ ${s.temporary ? "Temporary shelter" : "Built house"} · ${Math.round(s.distance)} m ${compassDirection(s.x - hero.pp.x, s.z - hero.pp.z)}<small>${i === 0 ? "Nearest · " : ""}${shelterBedStatus()} · Show on map</small></button>`).join("") || '<p>No shelter locations available in this region.</p>'}</div>` +
    `<p>Build a house with a bed using materials carried in your pack. Houses are saved per region, up to three per region. Solo raids only.</p>` +
    `<p>Shelters are marked on your map. When hauling an engine, rest beside a bed to recover stamina during the day or night. Clear nearby threats first.</p>` +
    campRecipeHtml(hero.pack) +
    `<p class="camp-build-readiness">${buildReason ? `◇ ${buildReason}` : "✓ Materials ready. A clear, flat building site is checked when you build."}</p><p data-camp-status role="status"></p><div class="camp-actions"><button class="v6-btn" data-camp-build ${buildReason ? "disabled" : ""}>Build house and bed</button>` +
    `<button class="v6-btn" data-camp-sleep ${worldClock.enabled && isWorldNight() && nearBed ? "" : "disabled"}>Lie on bed and sleep until morning</button>` +
    `<button class="v6-btn" data-camp-cargo-rest ${worldClock.enabled && nearBed && hero.pack.some(isLargeCargo) ? "" : "disabled"}>Rest with engine cargo</button>` +
    `<button class="v6-btn" data-camp-close>Close</button></div>` +
    `<p class="dim">${!worldClock.enabled ? "Day/night camps are available in solo raids after the introductory raid." : !isWorldNight() ? "Sleep becomes available at night." : !nearBed ? "Stand beside a shelter bed to sleep." : "Sleep fast-forwards the night at 40× speed. You cannot be hurt while asleep; Esc wakes you early."}</p></section></div>`;
  document.getElementById("ui")!.appendChild(panel);
  panel.style.pointerEvents = "auto";
  panel.querySelectorAll<HTMLButtonElement>("[data-camp-map]").forEach(button => {
    button.onclick = () => { const target = fieldShelters[Number(button.dataset.campMap)]; if (target) { closeCamp(false); focusMapArea({ ...target, r: 10 }); } };
  });
  panel.querySelector("[data-camp-status]")!.textContent = message;
  panel.querySelector("[data-camp-build]")?.addEventListener("click", () => openCamp(buildFieldShelter()));
  panel.querySelector("[data-camp-cargo-rest]")?.addEventListener("click", () => openCamp(restWithCargo()));
  panel.querySelector("[data-camp-sleep]")?.addEventListener("click", () => {
    const reason = beginBedSleep();
    if (reason) openCamp(reason); else closeCamp();
  });
  panel.querySelector("[data-camp-close]")?.addEventListener("click", () => closeCamp());
  focusFirst(panel);
}
export function initCamp() {
  registerMenuOverlay("camp", { isOpen: campOpen, close: () => closeCamp(false) });
  registerPadRoot(".camp-panel");
  registerBack("camp", () => !!panel || isSleeping(), () => { if (isSleeping()) wakeFromBed(); else closeCamp(); });
  window.addEventListener("keydown", (event) => {
    if (G.scene !== "raid" || !bindsTo(event.code, "camp") || event.repeat || (event.target as Element)?.closest?.("input,textarea,select")) return;
    event.preventDefault();
    if (panel) closeCamp(); else openCamp();
  });
}
export function renderCampUi() {
  const transition = panel?.querySelector("[data-camp-transition]"), text=transitionText();
  if(transition && transition.textContent!==text) transition.textContent=text;
  const parent = document.querySelector<HTMLElement>(".ui-ref.h3");
  if (G.scene !== "raid" || !parent) { closeCamp(false); button?.remove(); sleepingLabel?.remove(); return; }
  if (!button?.isConnected) {
    button = document.createElement("button"); button.className = "v6-btn camp-chip";
    button.onclick = () => { if (isSleeping()) wakeFromBed(); else openCamp(); };
    parent.appendChild(button);
  }
  const label = isSleeping() ? "Wake up" : `Camp ${cap("camp")}`;
  if (button.innerHTML !== label) button.innerHTML = label;
  if (isSleeping()) {
    if (!sleepingLabel?.isConnected) { sleepingLabel = document.createElement("aside"); sleepingLabel.className = "sleeping-label"; parent.appendChild(sleepingLabel); }
    sleepingLabel.textContent = `Sleeping safely in bed · Night 40×\n${Math.max(0, Math.ceil((sleepState.morning - worldClock.elapsed) / 40))} seconds until morning · Esc to wake`;
  } else sleepingLabel?.remove();
}
