import type { Pet } from "../core/pets";
import { beginPetMeal } from "../core/pet-presentation";
import { iconHtml } from "../ui/itemicon";
import "./pet-feeding.css";
export function showPetFeeding(before: Pet, after: Pet, food: string) {
  beginPetMeal(after.species);
  const card = document.querySelector(`[data-pet-feed="${after.species}"]`)?.closest(".pet-companion-card");
  if (!card) return;
  card.classList.add("pet-eating");
  card.querySelector(".pet-feeding-result")?.remove();
  const result = document.createElement("p"); result.className = "pet-feeding-result";
  result.setAttribute("role", "status");
  result.innerHTML = `${iconHtml(food,32)}<span>♥ Hunger +${(after.hunger-before.hunger).toFixed(1)} · ✦ XP +${after.xp-before.xp}<small>${Math.round(before.hunger)} → ${Math.round(after.hunger)}/100 · ${before.xp} → ${after.xp} XP</small></span>`;
  card.querySelector(".pet-companion-heading")?.after(result);
  setTimeout(()=>card.classList.remove("pet-eating"),2600);
}
