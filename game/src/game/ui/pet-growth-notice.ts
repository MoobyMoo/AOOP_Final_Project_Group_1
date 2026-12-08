import { G } from "../core/state";
import { createPetGrowthObserver } from "../core/pet-growth-events";
import { petGrowthPreview, petGrowthStage } from "../core/pets";
import { currentSaveSlot } from "../core/save-slots";
import { petPortrait } from "../home/pet-icons";
import { esc } from "../story/dialogue";
import "./pet-growth-notice.css";
const observe = createPetGrowthObserver();
let card: HTMLElement | null = null, until = 0, nextAt = 0, slot = -1;
let queue: ReturnType<typeof observe> = [];
export function updatePetGrowthNotice() {
  if (performance.now() < nextAt) return;
  nextAt = performance.now() + 200;
  if (slot !== currentSaveSlot) { card?.remove(); queue = []; slot = currentSaveSlot; }
  queue.push(...observe(G.save.pets?.companions ?? [], String(currentSaveSlot))); queue = queue.slice(-3);
  if (card?.isConnected && performance.now() < until) return;
  card?.remove();
  if (!["raid", "bunker"].includes(G.scene)) { queue = []; return; }
  const event = queue.shift(); if (!event) return;
  const before = petGrowthStage(event.before), after = petGrowthStage(event.after);
  card = document.createElement("aside"); card.className = "pet-growth-notice";
  card.setAttribute("role", "status"); card.setAttribute("aria-live", "polite");
  card.innerHTML = `<button type="button" aria-label="Dismiss growth notification">×</button><b>✦ ${esc(event.after.name)} grew up!</b><div>${petPortrait(event.before.species, false, before.index)}<span aria-hidden="true">→</span>${petPortrait(event.after.species, false, after.index)}</div><p>${before.current.name} → ${after.current.name}</p><small>${esc(petGrowthPreview(event.before).current)} → ${esc(petGrowthPreview(event.after).current)}<br>Ability preview at the recorded hunger.</small>`;
  card.querySelector("button")!.onclick = () => { card?.remove(); until = 0; };
  document.getElementById("ui")!.appendChild(card); until = performance.now() + 9000;
}
