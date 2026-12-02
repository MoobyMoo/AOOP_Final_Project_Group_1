import type { SaveV1 } from "../contracts";
import { PET_SPECIES, PET_FOOD, sanitizePets, petLevel, petStage } from "../core/pets";
import { itemDef } from "../loot/items";
import { head } from "./plate";
const esc = (text: string) => text.replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export function petsHtml(save: SaveV1) {
  const state = sanitizePets(save.pets);
  return `${head("Companions", `${state.companions.length} / 3 adopted`)}` +
    `<p>Your first companion is free; additional species cost 150 bananas. Feeding uses one item from your pack, stash or delivery. Companions rest when hungry and never die.</p>` +
    `<p>Complete a Companion trial to earn 120 XP once per day. Your active companion needs at least 20 hunger.</p>` +
    `<button class="v6-btn" data-pet-trial ${state.active ? "" : "disabled"}>Start companion trial</button>` +
    `<p data-pet-status role="status"></p>` + Object.entries(PET_SPECIES).map(([species, info]) => {
      const pet = state.companions.find((p) => p.species === species);
      if (!pet) return `<article class="achievement-card"><div><h3>${info.name}</h3><p>${info.ability}</p></div><button class="v6-btn" data-pet-adopt="${species}">Adopt · ${state.companions.length ? "150 bananas" : "Free"}</button></article>`;
      return `<article class="achievement-card"><div><label>Name<input maxlength="24" data-pet-name="${species}" value="${esc(pet.name)}"></label>` +
        `<h3>${info.name} · ${petStage(pet)} · Level ${petLevel(pet)}</h3><p>${info.ability}</p>` +
        `<p>Hunger ${Math.round(pet.hunger)}/100 · XP ${pet.xp} · ${state.active === species ? "Following you" : "Resting at home"}</p>` +
        `<progress value="${pet.hunger}" max="100" aria-label="${esc(pet.name)} hunger"></progress>` +
        `<div class="backup-form"><select data-pet-food="${species}" aria-label="Pet food">${Object.entries(PET_FOOD).map(([id, meal]) => `<option value="${id}">${itemDef(id).name} (+${meal.hunger} hunger, +${meal.xp} XP)</option>`).join("")}</select>` +
        `<button class="v6-btn" data-pet-feed="${species}" ${pet.hunger >= 100 ? "disabled" : ""}>Feed</button></div></div>` +
        `<button class="v6-btn" data-pet-follow="${species}">${state.active === species ? "Let rest" : "Take along"}</button></article>`;
    }).join("") + `<button class="v6-btn" data-close>Close</button>`;
}
