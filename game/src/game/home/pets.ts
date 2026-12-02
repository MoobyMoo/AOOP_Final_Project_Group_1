import type { SaveV1 } from "../contracts";
import { PET_SPECIES, PET_FOOD, PET_EGGS, sanitizePets, petLevel, petStage, type PetSpecies } from "../core/pets";
import { itemDef } from "../loot/items";
import { head } from "./plate";
const esc = (text: string) => text.replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export function petsHtml(save: SaveV1) {
  const state = sanitizePets(save.pets);
  return `${head("Pet shop and nursery", `${state.companions.length} hatched · ${state.eggs.length} eggs`)}` +
    `<p>Buy an egg, then earn incubation XP through raids, enemy bonks, extractions or companion trials. Hatching depends on accumulated XP, not a waiting timer.</p>` +
    `<p>Feed hatched pets using food from your pack, stash or delivery. Hungry companions rest and never die.</p>` +
    `<p>Companion trials grant 120 XP once per day to eggs and a fed active companion. Companion rewards cost 20 hunger; eggs do not need food.</p>` +
    `<button class="v6-btn" data-pet-trial ${state.active || state.eggs.length ? "" : "disabled"}>Start companion trial</button>` +
    `<p data-pet-status role="status"></p>` + Object.entries(PET_SPECIES).map(([species, info]) => {
      const pet = state.companions.find((p) => p.species === species);
      if (!pet) {
        const egg = state.eggs.find((entry) => entry.species === species);
        const requirement = PET_EGGS[species as PetSpecies];
        if (egg) return `<article class="achievement-card"><div><h3>${info.name} egg</h3><p>Incubation XP: ${egg.xp} / ${requirement.xp}</p>` +
          `<progress value="${egg.xp}" max="${requirement.xp}" aria-label="${info.name} incubation"></progress><p>${info.ability}</p></div>` +
          `<button class="v6-btn" data-egg-hatch="${species}" ${egg.xp < requirement.xp ? "disabled" : ""}>${egg.xp >= requirement.xp ? "Hatch egg" : "Incubating"}</button></article>`;
        return `<article class="achievement-card"><div><h3>${info.name} egg</h3><p>${info.ability}</p><p>Requires ${requirement.xp} incubation XP to hatch.</p></div><button class="v6-btn" data-egg-buy="${species}" ${save.money < requirement.price ? "disabled" : ""}>Buy egg · ${requirement.price} bananas</button></article>`;
      }
      return `<article class="achievement-card"><div><label>Name<input maxlength="24" data-pet-name="${species}" value="${esc(pet.name)}"></label>` +
        `<h3>${info.name} · ${petStage(pet)} · Level ${petLevel(pet)}</h3><p>${info.ability}</p>` +
        `<p>Hunger ${Math.round(pet.hunger)}/100 · XP ${pet.xp} · ${state.active === species ? "Following you" : "Resting at home"}</p>` +
        `<progress value="${pet.hunger}" max="100" aria-label="${esc(pet.name)} hunger"></progress>` +
        `<div class="backup-form"><select data-pet-food="${species}" aria-label="Pet food">${Object.entries(PET_FOOD).map(([id, meal]) => `<option value="${id}">${itemDef(id).name} (+${meal.hunger} hunger, +${meal.xp} XP)</option>`).join("")}</select>` +
        `<button class="v6-btn" data-pet-feed="${species}" ${pet.hunger >= 100 ? "disabled" : ""}>Feed</button></div></div>` +
        `<button class="v6-btn" data-pet-follow="${species}">${state.active === species ? "Let rest" : "Take along"}</button></article>`;
    }).join("") + `<button class="v6-btn" data-close>Close</button>`;
}
