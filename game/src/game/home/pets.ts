import type { SaveV1 } from "../contracts";
import { recommendedPetFood, petSupportForecast, PET_EXTRACTION_XP, petTrialEligibility } from "../core/pets";
import { PET_SPECIES, PET_FOOD, PET_EGGS, PET_GROWTH_STAGES, sanitizePets, petLevel, petStage, petGrowthStage, petGrowthPreview, petFeedingPreview, type PetSpecies } from "../core/pets";
import { itemDef } from "../loot/items";
import { countItems } from "../loot/stacks";
import { iconHtml } from "../ui/itemicon";
import { petPortrait, petAbilityIcon, petEggStateIcon, type PetEggStatus } from "./pet-icons";
import { head } from "./plate";
import { petFoodOffer } from "../core/pet-shop";
import "./pets.css";
import "./illustrated-panels.css";
const esc = (text: string) => text.replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export type PetShopSection = "eggs" | "food" | "companions";
let availableFoodOnly = false;
export function mountPetShopFilters(root: HTMLElement) {
  const toggle = root.querySelector<HTMLInputElement>("[data-pet-available]"); if (!toggle) return;
  toggle.checked = availableFoodOnly;
  const apply = () => {
    availableFoodOnly = toggle.checked; let shown = 0;
    root.querySelectorAll<HTMLElement>("[data-pet-buyable]").forEach(row => { row.hidden = availableFoodOnly && row.dataset.petBuyable !== "true"; if(!row.hidden) shown++; });
    const empty = root.querySelector<HTMLElement>("[data-pet-shop-empty]"); if(empty) empty.hidden = shown > 0;
  };
  toggle.onchange = apply; apply();
}
export function petsHtml(save: SaveV1, section: PetShopSection = "eggs") {
  const trial = petTrialEligibility(save);
  const state = sanitizePets(save.pets), supplies = [...(save.pack ?? []), ...save.reserved, ...(save.delivery ?? [])];
  const food = Object.entries(PET_FOOD).map(([id, meal]) => ({ id, meal, count: countItems(supplies, id) }));
  const firstFood = food.find(entry => entry.count > 0)?.id;
  const foodShop = food.map(entry => {
    const offer = petFoodOffer(save, entry.id);
    return '<article class="pet-food-product" data-pet-buyable="' + offer.ok + '">' + iconHtml(entry.id, 72) + '<h3>' + esc(itemDef(entry.id).name) + '</h3>' +
      '<p>Hunger +' + entry.meal.hunger + ' · ✦ XP +' + entry.meal.xp + '</p><small>Owned ' + entry.count + '</small>' +
      '<div class="pet-price">' + iconHtml('banana', 20) + '<b>' + offer.price + '</b><span>bananas</span></div>' +
      '<button class="v6-btn" data-pet-food-buy="' + entry.id + '" ' + (offer.ok ? '' : 'disabled') + '>Buy 1</button><small>' + esc(offer.reason) + '</small></article>';
  }).join('');
  const eggs = (Object.keys(PET_SPECIES) as PetSpecies[]).map(species => {
    const info = PET_SPECIES[species], requirement = PET_EGGS[species];
    const abilityAt = (xp:number) => petGrowthPreview({species,name:info.name,hunger:100,xp}).current;
    const comparison = `<details class="pet-ability-comparison"><summary>${petAbilityIcon(species)} Compare support potential</summary><p>Level 1: ${abilityAt(0)}</p><p>Level 10: ${abilityAt(40*9*9)}</p><small>At full hunger while following in solo expeditions. Bonuses are disabled in co-op; hunger can reduce strength.</small></details>`;
    const hatched = state.companions.some(pet => pet.species === species), egg = state.eggs.find(entry => entry.species === species);
    const ready = !!egg && egg.xp >= requirement.xp;
    const status: PetEggStatus = hatched ? "hatched" : ready ? "ready" : egg ? "incubating" : "available";
    const badge = hatched ? "Hatched" : ready ? "Ready to hatch" : egg ? "Incubating" : "Available";
    const progress = egg ? '<div class="pet-incubation"><label>Incubation XP <b>' + egg.xp + '/' + requirement.xp + '</b></label><progress value="' + egg.xp + '" max="' + requirement.xp + '" aria-label="' + info.name + ' incubation"></progress></div>' : '';
    const forecast = egg && !ready ? `<p class="pet-incubation-plan">✦ ${requirement.xp-egg.xp} XP remaining · About ${Math.ceil((requirement.xp-egg.xp)/PET_EXTRACTION_XP)} successful extractions at ${PET_EXTRACTION_XP} XP each. Enemy encounters and trials can shorten this.</p>` : "";
    const action = hatched ? '<p class="pet-owned">✓ Companion in your nursery</p>' : egg ?
      '<button class="v6-btn" data-egg-hatch="' + species + '" ' + (ready ? '' : 'disabled') + '>' + (ready ? 'Hatch egg' : 'Incubating') + '</button>' :
      '<div class="pet-price">' + iconHtml('banana', 24) + '<b>' + requirement.price + '</b><span>bananas</span></div><button class="v6-btn" data-egg-buy="' + species + '" ' + (save.money < requirement.price ? 'disabled' : '') + '>Buy egg</button>' +
      (save.money < requirement.price ? '<small>Need ' + (requirement.price - save.money) + ' more bananas</small>' : '');
    return '<article class="pet-egg-card" data-egg-state="' + status + '" style="--pet-color:' + info.color + '">' + '<span class="pet-state">' + petEggStateIcon(status) + badge + '</span><div class="pet-egg-display">' + petPortrait(species, !hatched) +
      (ready ? '<svg class="pet-shell-crack" viewBox="0 0 128 128" aria-hidden="true"><path d="m31 77 18 8 13-21 12 20 22-10" fill="none" stroke="#fff7d8" stroke-width="4" stroke-linejoin="round"/></svg>' : '') + '</div>' +
      '<h3>' + info.name + (hatched ? '' : ' egg') + '</h3><p class="pet-ability">' + petAbilityIcon(species) + '<span>' + info.ability + '</span></p>' +
      comparison + (!egg && !hatched ? '<p class="pet-xp">✦ ' + requirement.xp + ' XP to hatch</p>' : '') + progress + forecast + '<div class="pet-purchase">' + action + '</div></article>';
  }).join('');
  const companions = state.companions.map(pet => {
    const recommended = recommendedPetFood(pet,supplies);
    const support = petSupportForecast(pet), duration = (s: number) => `${Math.floor(s/60)}m ${s%60}s`;
    const info = PET_SPECIES[pet.species], following = state.active === pet.species;
    const growth = petGrowthPreview(pet);
    const stage = petGrowthStage(pet);
    const stagesHtml = `<section class="pet-stage-progress" aria-label="Companion life stages"><ol>${PET_GROWTH_STAGES.map((s, i) => `<li class="${i <= stage.index ? "reached" : "future"}" ${i === stage.index ? 'aria-current="step"' : ""}>${petPortrait(pet.species, false, i)}<b>${s.name}</b><small>Lv ${s.level}</small></li>`).join("")}</ol>` +
      `<label>${stage.next ? `${stage.current.name} → ${stage.next.name} · ${stage.xpNeeded} XP remaining` : "Fully grown · continue training abilities to level 10"}</label><progress max="1" value="${stage.progress}" aria-label="Progress to next life stage"></progress><small>Grow through dedicated pet food, enemy encounters, extractions and companion trials. Hunger never reverses growth.</small></section>`;
    const growthHtml = `<details class="pet-growth"><summary>✦ Ability growth · ${growth.level === 10 ? "Maximum level" : `${growth.xpNeeded} XP to level ${growth.next}`}</summary>` +
      `<p>When following in solo expeditions, at current hunger:</p><p><b>Level ${growth.level}:</b> ${growth.current}</p>` +
      (growth.level < 10 ? `<p><b>Level ${growth.next}:</b> ${growth.upcoming}</p>` : `<p>Maximum ability growth reached.</p>`) +
      `<small>Below 20 hunger, ability strength decreases. At zero hunger, the companion rests.</small></details>`;
    const meals = food.map(entry => {
      const preview = petFeedingPreview(pet, entry.id as keyof typeof PET_FOOD);
      return '<label class="pet-food-choice ' + (!entry.count ? 'unavailable' : '') + '"><input type="radio" name="pet-food-' + pet.species + '" data-pet-food="' + pet.species + '" value="' + entry.id + '" ' + (entry.id === recommended ? 'checked' : '') + ' ' + (!entry.count ? 'disabled' : '') + '>' +
        iconHtml(entry.id, 48) + '<b>' + esc(itemDef(entry.id).name) + '</b><small>Owned ' + entry.count + (entry.id === recommended ? ' · ✓ Recommended: least waste' : '') + '</small>' +
        `<span>After feeding: ${preview.hunger.toFixed(1)}/100 (+${preview.gained.toFixed(1)})</span><span>✦ XP +${preview.xpGain} → ${preview.xp} · Level ${preview.level}</span>` +
        (preview.wasted > 0 ? `<small>⚠ ${preview.wasted.toFixed(1)} hunger recovery would be wasted</small>` : '<small>✓ Full serving benefit</small>') + '</label>';
    }).join('');
    return '<article class="pet-companion-card ' + (following ? 'following' : '') + '"><div class="pet-companion-portrait">' + petPortrait(pet.species, false, stage.index) +
      '<span class="pet-state">' + (following ? 'Following you' : 'Resting at home') + '</span></div><div class="pet-companion-body"><div class="pet-companion-heading"><div><h3>' + info.name + '</h3>' +
      '<span class="pet-stage">' + petStage(pet) + ' · Level ' + petLevel(pet) + ' · ✦ ' + pet.xp + ' XP</span></div><button class="v6-btn" data-pet-follow="' + pet.species + '">' + (following ? 'Let rest' : 'Take along') + '</button></div>' +
      '<label class="pet-name">Companion name<input maxlength="24" data-pet-name="' + pet.species + '" value="' + esc(pet.name) + '"></label>' +
      '<p class="pet-ability">' + petAbilityIcon(pet.species) + '<span>' + info.ability + '</span></p>' +
      `<div class="pet-bond-actions"><button class="v6-btn" data-pet-action="pet" data-pet-action-for="${pet.species}">♥ Pet</button><button class="v6-btn" data-pet-action="call" data-pet-action-for="${pet.species}">♬ Call</button><button class="v6-btn" data-pet-action="rest" data-pet-action-for="${pet.species}">☾ Brief rest</button></div>` +
      stagesHtml + growthHtml + `<p class="pet-support-budget">◷ Following budget: ${pet.hunger < 20 ? "Already weakened" : `full strength for about ${duration(support.weakenedIn)}`} · rests in about ${duration(support.restingIn)} without feeding. Hunger pauses at home.</p>` + '<div class="pet-hunger"><label>Hunger <b>' + Math.round(pet.hunger) + '/100</b></label><progress value="' + pet.hunger + '" max="100" aria-label="' + esc(pet.name) + ' hunger"></progress></div>' +
      '<fieldset class="pet-food-grid"><legend>Food from your supplies</legend>' + meals + '</fieldset><button class="v6-btn" data-pet-feed="' + pet.species + '" ' + (pet.hunger >= 100 || !firstFood ? 'disabled' : '') + '>Feed selected food</button>' +
      (!firstFood ? '<p class="pet-empty-food">Collect food in expeditions or prepare supplies at the vault.</p>' : '') + '</div></article>';
  }).join('');
  return head('Pet shop and nursery', 'Eggs, companions and feeding') + '<div class="pet-summary"><span>◉ ' + state.companions.length + ' companions</span><span>◌ ' + state.eggs.length + ' incubating eggs</span><span>' + iconHtml('banana', 22) + save.money + ' bananas</span></div>' +
    '<p data-pet-status role="status" aria-live="polite"></p>' +
    '<nav class="pet-shop-nav" aria-label="Pet shop sections">' +
      '<button class="v6-btn" data-pet-section="eggs" aria-pressed="' + (section === 'eggs') + '">' + petPortrait('fox', true) + 'Eggs &amp; incubation</button>' +
      '<button class="v6-btn" data-pet-section="food" aria-pressed="' + (section === 'food') + '">' + iconHtml('banana', 26) + 'Food shop</button>' +
      '<button class="v6-btn" data-pet-section="companions" aria-pressed="' + (section === 'companions') + '">' + petPortrait('fox') + 'Your companions</button></nav>' +
    '<section data-pet-panel="eggs" aria-label="Eggs and incubation" ' + (section === 'eggs' ? '' : 'hidden') + '><h3 class="pet-section-title">Egg shop &amp; incubation</h3><div class="pet-egg-grid">' + eggs + '</div></section>' +
    '<section data-pet-panel="food" aria-label="Pet food shop" ' + (section === 'food' ? '' : 'hidden') + '><h3 class="pet-section-title">Pet food shop</h3><p>Companion food only. These supplies cannot feed your character; bananas, coconuts and other character meals cannot feed pets. Purchases go to your stash.</p><label><input type="checkbox" data-pet-available> Only show available purchases</label><div class="pet-food-shop">' + foodShop + '</div><p data-pet-shop-empty hidden>No food can be purchased with your current bananas and stash space.</p></section>' +
    '<section data-pet-panel="companions" aria-label="Your companions" ' + (section === 'companions' ? '' : 'hidden') + '><h3 class="pet-section-title">Your companions</h3>' + (companions || '<div class="pet-empty"><span aria-hidden="true">♧</span><p>Hatch an egg to meet your first companion.</p></div>') + '</section>' +
    '<details class="pet-help"><summary>Hatching, feeding and companion trials</summary><p>Incubation uses XP from raids, enemy bonks, extractions or companion trials, not a waiting timer. Food is taken from your pack, stash or delivery. Hungry companions rest and never die.</p>' +
    '<p>Fed companions also gain 2 XP per 12 seconds of actual movement on land, up to 40 XP per expedition. Standing still, teleporting and swimming grant no travel XP. Travel training does not incubate eggs.</p>' +
    '<p>Companion trials grant 120 XP once per day to eggs and a fed active companion. Companion rewards cost 20 hunger; eggs do not need food.</p></details>' +
    `<p class="pet-trial-availability">${esc(trial.reason)}</p>` + '<div class="pet-footer"><button class="v6-btn" data-pet-trial ' + (trial.ok ? '' : 'disabled') + '>✦ Start companion trial</button><button class="v6-btn" data-close>Close</button></div>';
}
