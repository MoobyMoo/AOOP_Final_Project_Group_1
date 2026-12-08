import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { petAbilityStatus, petGrowthStage, petLevel } from "../core/pets";
import { petPortrait, petAbilityIcon } from "../home/pet-icons";
import { esc } from "../story/dialogue";
import { requestCompanionInteraction, companionInteractionResult, type CompanionAction } from "../core/pet-interactions";
import { isLargeCargo } from "../loot/large-cargo";
import { cargoStatusHtml, setCargoDown } from "../render/escape-cargo";
import { waterStatus } from "./water-warning";
import "./player-status.css";
import { explorationPressure } from "../ai/random-attacker-plan";
import { roamingPressureActive } from "../ai/random-attackers";

type Status = { id: string; icon: string; label: string; html: string; urgent?: boolean };
let bar: HTMLElement | null = null, selected = "", nextAt = 0;
export function updatePlayerStatus() {
  if (performance.now() < nextAt) return;
  nextAt = performance.now() + 250;
  const hero = localPlayer(), parent = document.querySelector(".ui-ref.h3");
  if (G.scene !== "raid" || !hero.alive || !parent) { bar?.remove(); selected = ""; return; }
  const states: Status[] = [];
  if (roamingPressureActive()) {
    const pressure = explorationPressure(G.raidT);
    const icon = `<svg width="26" height="26" viewBox="0 0 30 30" aria-hidden="true">${[0,1,2].map(i => `<rect x="${3+i*9}" y="${19-i*6}" width="6" height="${8+i*6}" rx="1" fill="${i < pressure.level ? "currentColor" : "none"}" stroke="currentColor"/>`).join("")}</svg>`;
    states.push({ id: "danger", icon, label: `Patrol pressure · ${pressure.label}`, urgent: pressure.level === 3,
      html: `<b>Patrol pressure · ${pressure.label}</b><p>Longer expeditions attract more frequent patrols${pressure.level === 3 ? " and one extra attacker per wave" : ""}.</p><small>${pressure.next === null ? "Maximum pressure reached" : `Pressure increases in ${Math.max(0, Math.ceil(pressure.next - G.raidT))}s`} · Active and total enemy limits still apply. Combat leaves a recovery window.</small>` });
  }
  const searchers = G.enemies.filter(e => e.active && !e.down && e.state === "search" && Math.hypot(e.p.x - hero.pp.x, e.p.z - hero.pp.z) < 24);
  if (searchers.length) states.push({ id: "pursuit", icon: "◉", label: "Enemies searching nearby", html: '<b>Enemies searching nearby</b><p>Stay behind solid cover and keep moving away from where you were last seen. Reappearing can restart the chase.</p>' });
  if (hero.hp < hero.maxHp) states.push({ id: "injury", icon: "♥", label: "Injured", urgent: hero.hp <= hero.maxHp * .25,
    html: `<b>Injured · ${Math.ceil(hero.hp)} / ${hero.maxHp} HP</b><p>Take cover before using medical supplies from your quickbar or backpack.</p>` });
  const water = waterStatus();
  if (water) states.push({ id: "water", icon: "◈", label: hero.swim.state === "swim" ? "Deep water" : "Deep water nearby",
    urgent: water.classList.contains("urgent"), html: water.outerHTML });
  if (hero.pack.some(isLargeCargo)) states.push({ id: "cargo", icon: "▣", label: "Heavy cargo", html: cargoStatusHtml() });
  const support = petAbilityStatus(G.save, hero.swim.state === "swim");
  if(support) {
    const pet=support.pet;
    states.push({id:"pet",icon:petAbilityIcon(pet.species),label:`Companion · ${support.mode}`,urgent:support.mode==="Weakened"||support.mode==="Resting",
      html:`${petPortrait(pet.species,false,petGrowthStage(pet).index)}<b>${esc(pet.name)} · ${support.mode}</b><p>Level ${petLevel(pet)} · ${pet.xp} XP · Hunger ${Math.round(pet.hunger)}/100</p><p>${esc(support.effect)}</p><small>${support.reason}</small><div class="pet-bond-actions"><button class="v6-btn" data-pet-action="pet">♥ Pet</button><button class="v6-btn" data-pet-action="call">♬ Call</button><button class="v6-btn" data-pet-action="rest">☾ Brief rest</button></div><p data-pet-interaction-result role="status">${esc(companionInteractionResult())}</p>`});
  }
  if (!states.length) { bar?.remove(); selected = ""; return; }
  if (!bar?.isConnected) {
    bar = document.createElement("aside"); bar.className = "player-status-bar";
    bar.setAttribute("aria-label", "Survival status"); parent.appendChild(bar);
    bar.onclick = event => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button");
      if (!button) return;
      if (button.hasAttribute("data-cargo-down")) { setCargoDown(button); return; }
      if(button.dataset.petAction){requestCompanionInteraction(button.dataset.petAction as CompanionAction);nextAt=0;updatePlayerStatus();return;}
      selected = button.dataset.status === selected ? "" : button.dataset.status ?? "";
      nextAt = 0; updatePlayerStatus();
    };
  }
  if (!states.some(s => s.id === selected)) selected = "";
  const detail = states.find(s => s.id === selected);
  const html = `<div class="player-status-icons">${states.map(s => `<button type="button" data-status="${s.id}" class="${s.urgent ? "urgent" : ""}" aria-label="${s.label}${s.urgent ? " · urgent" : ""}" title="${s.label}" aria-expanded="${s.id === selected}" aria-controls="player-status-detail"><span aria-hidden="true">${s.icon}</span>${s.urgent ? '<i aria-hidden="true">!</i>' : ""}</button>`).join("")}</div>` +
    (detail ? `<section id="player-status-detail" class="player-status-detail"><button type="button" data-status-close aria-label="Close status details">×</button>${detail.html}</section>` : "");
  if (bar.innerHTML !== html) {
    const focused = bar.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.status : undefined;
    // Preserve the cargo confirmation button while its six-second guard is active.
    const cargoButton = bar.querySelector<HTMLButtonElement>("[data-cargo-down]");
    bar.innerHTML = html;
    if (cargoButton && selected === "cargo") bar.querySelector("[data-cargo-down]")?.replaceWith(cargoButton);
    if (focused) bar.querySelector<HTMLButtonElement>(`[data-status="${focused}"]`)?.focus({ preventScroll: true });
  }
}
