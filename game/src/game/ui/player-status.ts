import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { activePet, petGrowthPreview } from "../core/pets";
import { isLargeCargo } from "../loot/large-cargo";
import { cargoStatusHtml, setCargoDown } from "../render/escape-cargo";
import { waterStatus } from "./water-warning";
import "./player-status.css";

type Status = { id: string; icon: string; label: string; html: string; urgent?: boolean };
let bar: HTMLElement | null = null, selected = "", nextAt = 0;
export function updatePlayerStatus() {
  if (performance.now() < nextAt) return;
  nextAt = performance.now() + 250;
  const hero = localPlayer(), parent = document.querySelector(".ui-ref.h3");
  if (G.scene !== "raid" || !hero.alive || !parent) { bar?.remove(); selected = ""; return; }
  const states: Status[] = [];
  if (hero.hp < hero.maxHp) states.push({ id: "injury", icon: "♥", label: "Injured", urgent: hero.hp <= hero.maxHp * .25,
    html: `<b>Injured · ${Math.ceil(hero.hp)} / ${hero.maxHp} HP</b><p>Take cover before using medical supplies from your quickbar or backpack.</p>` });
  const water = waterStatus();
  if (water) states.push({ id: "water", icon: "◈", label: hero.swim.state === "swim" ? "Deep water" : "Deep water nearby",
    urgent: water.classList.contains("urgent"), html: water.outerHTML });
  if (hero.pack.some(isLargeCargo)) states.push({ id: "cargo", icon: "▣", label: "Heavy cargo", html: cargoStatusHtml() });
  const pet = activePet(G.save);
  if (pet && pet.hunger < 40) states.push({ id: "pet", icon: "🐾", label: "Hungry companion", urgent: pet.hunger < 20,
    html: `<b>Companion hunger · ${Math.round(pet.hunger)}/100</b><p>${pet.hunger < 20 ? "Ability strength reduced." : "Ability strength will decrease below 20 hunger."}</p><p>${petGrowthPreview(pet).current}</p><small>Feed dedicated pet food in the vault, or let your companion rest before departing.</small>` });
  if (!states.length) { bar?.remove(); selected = ""; return; }
  if (!bar?.isConnected) {
    bar = document.createElement("aside"); bar.className = "player-status-bar";
    bar.setAttribute("aria-label", "Survival status"); parent.appendChild(bar);
    bar.onclick = event => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button");
      if (!button) return;
      if (button.hasAttribute("data-cargo-down")) { setCargoDown(button); return; }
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
