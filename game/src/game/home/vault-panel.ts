import { updateTrainingBest } from "./training-records";
// The vault's panels (code-health D, split from home/bunker.ts): the station plates (showPanel, closePanel), the HUD
// across the top, the money and stash counters, build mode and the locker. A plate's buttons run vault.act
// (home/vault-port.ts).
import { menuChipHtml } from "../ui/backout";
import { petTrialEligibility } from "../core/pets";
import { observeStoryMilestones } from "../ui/story-milestone";
import { mainStoryCardHtml, mainStorySummaryHtml } from "../story/main-story-ui";
import { finalSouvenirHtml } from "../ui/final-ending";
import { radioRepairHtml, mountRadioRepair } from "./radio-repair";
import { escapeRepairHtml, mountEscapeRepair } from "./escape-repair";
import { openNpc, openQuestLog } from "../story/vault";
import { questOf, track } from "../core/quests";
import { mainStory, syncMainStory } from "../core/main-story";
import { suppliesHtml } from "./supplies";
import { survivalHtml, updateSurvivalHud } from "../ui/survival-hud";
import { prefs } from "../core/prefs";
import { mountScrollCues } from "../ui/scrollcue";
import { G } from "../core/state";
import { sfx } from "../core/audio";
import { openLoot, closeLoot, lootHooks } from "../ui/lootview";
import { has, stashCapacity, stashUsed } from "./facilities";
import { openBuild } from "./basebuild";
import { menuClosed } from "../ui/menubar";
import { mountDialogue } from "../story/typewriter";
import { titleChipHtml, marketBoardHtml } from "./econ-ui";
import { localPlayer } from "../core/players";
import { vault, type VaultKey } from "./vault-port";
import { bunkerScene, objects, room, vel } from "./bunker-state";
import { sync } from "./vault-room";
import { cap } from "../ui/glyphs";
import { focusFirst } from "../ui/menunav";
import { raidHistoryHtml, type HistoryFilter } from "./raid-history";
import "./raid-history.css";
import { achievementsHtml, achievementsLabel, type AchievementFilter, type AchievementOrder } from "./achievements";
import { claimAchievement, claimAllAchievements, achievementProgress } from "../core/achievements";
import { commitSave } from "../core/save";
import "./achievements.css";
import { itemCodexHtml, mountItemCodex } from "./item-codex";
import "./item-codex.css";
import { currentSaveSlot, saveSlotName } from "../core/save-slots";
import { saveSlotsHtml, mountSaveSlots } from "./save-slots";
import { coop } from "../net/coop";
import "./save-slots.css";
import { saveBackupHtml, mountSaveBackup } from "./save-backup";
import "./save-backup.css";
import { dailyChallengesHtml, mountDailyReset, type DailyFilter } from "./daily-challenges";
import { claimDailyChallenge, claimAllDailyChallenges, dailyChallenges } from "../core/daily-challenges";
import { DIFFICULTIES, isDifficulty } from "../core/difficulty";
import { trainingRangeHtml, mountTrainingRange } from "./training-range";
import { accessoriesHtml } from "./accessories";
import { claimAccessory, ACCESSORY_REWARDS, sanitizeAccessoryClaims } from "../core/accessories";
import { applyLoadout, captureLoadout, sanitizeLoadouts } from "../core/loadouts";
import { loadoutsHtml } from "./loadouts";
import { refreshEquipment } from "../loot/equipment-actions";
import { wishlistHtml, mountWishlistFilters } from "./wishlist";
import { addStoryWishlist, sanitizeWishlist } from "../core/wishlist";
import { petsHtml, mountPetShopFilters, type PetShopSection } from "./pets";
import { buyPetEgg, hatchPetEgg, feedPet, sanitizePets, activePet, rewardPetTrial } from "../core/pets";
import { buyPetFood, petFoodOffer } from "../core/pet-shop";
import { challengeDay } from "../core/daily-challenges";
import { socialHtml, mountSocial } from "./social";
import { joinCoop } from "../net/coop";
import { supplyExchangeHtml, mountSupplyExchange } from "./supplies-exchange";
import { featureIcon } from "./feature-icons";
import { showPetFeeding } from "./pet-feeding";
import { storyDeliveryChipHtml, readyDeliveriesHtml, readyStoryDeliveries } from "./story-deliveries";
import { requestCompanionInteraction, type CompanionAction } from "../core/pet-interactions";

let featureCategory: string | null = null;
let storyExpanded = false;
let featureEvents: AbortController | null = null;
function readyRewards() {
  const claims = sanitizeAccessoryClaims(G.save.accessoryClaims);
  return achievementProgress(G.save).filter(a => a.unlocked && !a.claimed).length +
    dailyChallenges(G.save).filter(a => a.ready && !a.claimed).length +
    ACCESSORY_REWARDS.filter(a => G.save.stats.extracts >= a.extracts && !claims.includes(a.id)).length;
}
const featureGroup = (id: string, label: string, buttons: string[]) =>
  '<details class="home-feature-group" name="home-features" data-feature-category="' + id + '" ' + (featureCategory === id ? 'open' : '') + '><summary aria-label="' + label + '">' + featureIcon(id) + '<span class="home-feature-tooltip" aria-hidden="true">' + label + '</span>' + (id === "records" ? '<span class="home-reward-badge" hidden></span>' : '') + '</summary><div><b class="home-feature-title">' + label + '</b>' + buttons.join('') + '</div></details>';

export function drawHud() {
  featureEvents?.abort();
  featureEvents = new AbortController();
  lootHooks.petCare = () => { closeLoot(); petShopSection = "companions"; openPets(); };
  const me = localPlayer();
  const ui = document.getElementById("ui")!;
  // UI v6 phase 3: the vault's chrome on the reference layer (1920x1080 px, ui/scale.ts), like the raid HUD
  const chips =
    `<span class="home-chips">${titleChipHtml()}<span class="home-stash num" title="Stash slots used">Stash ` +
    `<b>${stashUsed(G.save)}</b>/${stashCapacity(G.save)}</span><span class="home-money num">🍌 <b>${G.save.money}</b>` +
    `</span>${storyDeliveryChipHtml(G.save)}${menuChipHtml()}</span>`;
  const place = `<div class="place"><b>The Vault</b><span>Under Exile Beach</span></div>`;
  const features = `<nav class="home-features-bar" aria-label="Vault features">` +
    featureGroup("prepare", "Expedition preparation", [
      '<button class="v6-btn" data-supplies>Prepare supplies</button>',
      '<button class="v6-btn" data-difficulty>Difficulty: ' + DIFFICULTIES[G.save.difficulty ?? "normal"].name + '</button>',
      '<button class="v6-btn" data-loadouts>Loadout presets</button>', '<button class="v6-btn" data-wishlist>Supply wishlist</button>',
    ]) + featureGroup("story", "Main story facilities", [
      '<button class="v6-btn" data-radio-repair>Communications</button>', '<button class="v6-btn" data-escape-repair>Escape launch</button>',
    ]) + featureGroup("records", "Records and collections", [
      '<button class="v6-btn" data-history>Raid history</button>', '<button class="v6-btn" data-achievements>' + achievementsLabel(G.save) + '</button>',
      '<button class="v6-btn" data-codex>Item codex</button>', '<button class="v6-btn" data-daily>Daily challenges</button>',
      '<button class="v6-btn" data-accessories>Extraction rewards</button>',
    ]) + featureGroup("character", "Character and saves", [
      '<button class="v6-btn" data-characters>Characters</button>', '<button class="v6-btn" data-save-backup>Save backup</button>',
    ]) + featureGroup("training", "Training", [
      '<button class="v6-btn" data-training>Practice range</button>', '<button class="v6-btn" data-training-course>Training course' + (G.save.trainingCourse ? ' ✓' : '') + '</button>',
    ]) + featureGroup("social", "Companions and social", [
      '<button class="v6-btn" data-pets>Pet shop</button>', '<button class="v6-btn" data-social>Friends & clubs</button>',
      '<button class="v6-btn" data-supply-exchange>Friend supplies</button>',
    ]) + '</nav>';
  const top = `<div class="home-top">${place}${features}${chips}</div>`;
  const right = `<div class="home-right"><details class="main-story-fold" ${storyExpanded ? "open" : ""}><summary aria-label="Expand or collapse Main Story"><span data-story-summary>${mainStorySummaryHtml(G.save)}</span><span class="story-fold-arrow" aria-hidden="true">▸</span></summary>` +
    `<section class="main-story-card" aria-label="Main story">${mainStoryCardHtml(G.save)}</section></details>` +
    `<div class="home-supplies"><div class="survival-hud">${survivalHtml()}</div></div></div>`;
  // no key list (phase 1's rule): walking and Use show on the prompt; Pack, Jobs and Build have no place to be
  // found else.
  // They are buttons, the word then its key like the Menu chip beside the money: a chip that names an action does it
  // on a click too (research/ux/AFFORDANCE_AUDIT.md 5.6; they used to look like that chip and do nothing)
  const chip = (id: VaultKey, name: string) =>
    `<button type="button" data-vkey="${id}" tabindex="-1">${name}${cap(id, id === "pack" ? "kbonly" : "")}</button>`;
  const hint = `<div class="home-hint">${chip("pack", "Pack")}${chip("jobs", "Jobs")}${chip("build", "Build")}</div>`;
  ui.innerHTML =
    `<div class="ui-ref v6 home6">${top}<div class="hud-prompt" id="hp"></div>${marketBoardHtml()}${right}${hint}` +
    `</div>`;
  observeStoryMilestones(G.save);
  refreshRewardBadge();
  ui.querySelector(".home-chips")?.addEventListener("click",event=>{
    if(!(event.target as HTMLElement).closest("[data-ready-deliveries]"))return;
    const ready=readyStoryDeliveries(G.save);
    if(ready.length===1)vault.act(`q:turnin:${ready[0].id}`);
    else showPanel(readyDeliveriesHtml(G.save),"story-deliveries");
  });
  const nav = ui.querySelector<HTMLElement>(".home-features-bar")!;
  document.addEventListener("pointerdown", event => {
    if (!nav.isConnected) { featureEvents?.abort(); return; }
    if (event.target instanceof Node && !nav.contains(event.target)) {
      nav.querySelectorAll<HTMLDetailsElement>("details[open]").forEach(section => { section.open = false; });
      featureCategory = null;
    }
  }, { signal: featureEvents.signal });
  nav.addEventListener("click", event => {
    if ((event.target as HTMLElement).closest("button")) {
      nav.querySelectorAll<HTMLDetailsElement>("details[open]").forEach(section => { section.open = false; });
      featureCategory = null;
    }
  });
  ui.querySelectorAll<HTMLDetailsElement>("[data-feature-category]").forEach(section => {
    section.addEventListener("toggle", () => {
      if (section.open) featureCategory = section.dataset.featureCategory!;
      else if (featureCategory === section.dataset.featureCategory) featureCategory = null;
    });
  });
  const storyFold = ui.querySelector<HTMLDetailsElement>(".main-story-fold")!;
  storyFold.addEventListener("toggle", () => { storyExpanded = storyFold.open; });
  for (const b of ui.querySelectorAll<HTMLButtonElement>("[data-vkey]")) {
    b.onclick = () => {
      b.blur(); // the chip never keeps the focus: Space and Enter stay the game's keys
      vault.key(b.dataset.vkey as VaultKey);
    };
  }
  ui.querySelector("[data-supplies]")?.addEventListener("click", () => {
    showPanel(suppliesHtml(G.save, !!me.useItem), "supplies");
  });
  ui.querySelector("[data-history]")?.addEventListener("click", () => openRaidHistory());
  ui.querySelector("[data-radio-repair]")?.addEventListener("click", () => openRadioRepair());
  ui.querySelector("[data-escape-repair]")?.addEventListener("click", () => openEscapeRepair());
  ui.querySelector(".main-story-card")?.addEventListener("click", (event) => {
    if ((event.target as HTMLElement).closest("[data-story-jobs]")) vault.key("jobs");
    else if ((event.target as HTMLElement).closest("[data-story-souvenir]")) showPanel(finalSouvenirHtml(G.save), "ending-journal");
    else if ((event.target as HTMLElement).closest("[data-story-explore]")) vault.act("dests");
    else if ((event.target as HTMLElement).closest("[data-story-auto]")) {
      const quest = mainStory(G.save).quest;
      if (!quest) return;
      try { const next = structuredClone(G.save); track(next, null);syncMainStory(next); G.save = commitSave(next); sfx("ui"); }
      catch { sfx("nope"); }
    }
  });
  ui.querySelector("[data-achievements]")?.addEventListener("click", () => openAchievements());
  ui.querySelector("[data-daily]")?.addEventListener("click", () => openDailyChallenges());
  ui.querySelector("[data-accessories]")?.addEventListener("click", () => openAccessoryRewards());
  ui.querySelector("[data-loadouts]")?.addEventListener("click", () => openLoadouts());
  ui.querySelector("[data-wishlist]")?.addEventListener("click", () => openWishlist());
  ui.querySelector("[data-pets]")?.addEventListener("click", () => openPets());
  ui.querySelector("[data-supply-exchange]")?.addEventListener("click", () => {
    showPanel(supplyExchangeHtml(), "social-panel");
    if (room.panel) mountSupplyExchange(room.panel, {
      getSave: () => G.save,
      persist: (save) => { G.save = commitSave(save); money(); },
      canTrade: () => G.scene === "bunker" && !G.save.activeRaid,
    });
  });
  ui.querySelector("[data-social]")?.addEventListener("click", () => {
    showPanel(socialHtml(), "social-panel");
    if (room.panel) mountSocial(room.panel, (code) => { closePanel(); void joinCoop(code); });
  });
  ui.querySelector("[data-training-course]")?.addEventListener("click", () => {
    showPanel(trainingRangeHtml(true), "training-range");
    if (room.panel) mountTrainingRange(room.panel, true, (trainingCourse) => {
      G.save = commitSave({ ...G.save, trainingCourse, trainingBests:updateTrainingBest(G.save.trainingBests,trainingCourse) });
    });
  });
  ui.querySelector("[data-training]")?.addEventListener("click", () => {
    showPanel(trainingRangeHtml(), "training-range");
    if (room.panel) mountTrainingRange(room.panel);
  });
  ui.querySelector("[data-difficulty]")?.addEventListener("click", () => {
    showPanel(`<header><h2>Solo difficulty</h2></header><p>Applies to your next solo raid. Co-op uses Normal.</p>` +
      `<table class="difficulty-comparison"><caption>Combat and successful extraction comparison</caption><thead><tr><th scope="col">Solo mode</th><th scope="col">Damage taken</th><th scope="col">Damage dealt</th><th scope="col">Haul bonus</th></tr></thead><tbody>${Object.values(DIFFICULTIES).map(d=>`<tr${(G.save.difficulty??"normal")===d.id?' class="up"':""}><th scope="row">${d.name}${(G.save.difficulty??"normal")===d.id?" ✓":""}</th><td>${Math.round(d.incoming*100)}%</td><td>${Math.round(d.outgoing*100)}%</td><td>+${Math.round(d.bonus*100)}%</td></tr>`).join("")}</tbody></table>` +
      Object.values(DIFFICULTIES).map((d) => `<article class="achievement-card"><div><h3>${d.name}</h3><p>${d.text}</p></div>` +
        `<button class="v6-btn" data-choose-difficulty="${d.id}">${(G.save.difficulty ?? "normal") === d.id ? "Selected" : "Choose"}</button></article>`).join("") +
      `<button class="v6-btn" data-close>Close</button>`, "achievements");
    room.panel?.querySelectorAll<HTMLButtonElement>("[data-choose-difficulty]").forEach((button) => {
      button.onclick = () => {
        const difficulty = button.dataset.chooseDifficulty;
        if (!isDifficulty(difficulty)) return;
        try { G.save = commitSave({ ...G.save, difficulty }); }
        catch { button.textContent = "Could not save"; return; }
        closePanel();
        drawHud();
      };
    });
  });
  ui.querySelector("[data-codex]")?.addEventListener("click", () => {
    showPanel(itemCodexHtml(G.save), "item-codex");
    if (room.panel) mountItemCodex(room.panel, G.save, wishlist=>{try{G.save=commitSave({...G.save,wishlist});return true;}catch{return false;}});
  });
  ui.querySelector("[data-characters]")?.addEventListener("click", () => {
    const canSwitch = () => G.scene === "bunker" && !G.save.activeRaid &&
      (coop.state === "idle" || coop.state === "error");
    showPanel(saveSlotsHtml(G.save, canSwitch()), "save-slots");
    if (room.panel) mountSaveSlots(room.panel, () => { G.save = commitSave(G.save); }, canSwitch);
  });
  const charactersButton = ui.querySelector<HTMLElement>("[data-characters]");
  if (charactersButton) charactersButton.title = `Current character: ${saveSlotName(currentSaveSlot)}`;
  ui.querySelector("[data-save-backup]")?.addEventListener("click", () => {
    showPanel(saveBackupHtml(), "save-backup");
    if (room.panel) mountSaveBackup(room.panel, {
      saveCurrent: () => (G.save = commitSave(G.save)),
      adopt: (save) => { G.save = save; },
      canRestore: () => G.scene === "bunker" && !G.save.activeRaid &&
        (coop.state === "idle" || coop.state === "error"),
    });
  });
  updateSurvivalHud(ui.querySelector(".survival-hud"), G.save.survival, prefs.survivalNumbers !== false);
}
let petShopSection: PetShopSection = "eggs";
export function openPets(message = "") {
  showPanel(petsHtml(G.save, petShopSection), "pet-shop");
  if(room.panel) mountPetShopFilters(room.panel);
  room.panel?.querySelectorAll<HTMLButtonElement>("[data-pet-section]").forEach(button => {
    button.onclick = () => {
      petShopSection = button.dataset.petSection as PetShopSection;
      room.panel?.querySelectorAll<HTMLElement>("[data-pet-panel]").forEach(panel => { panel.hidden = panel.dataset.petPanel !== petShopSection; });
      room.panel?.querySelectorAll<HTMLElement>("[data-pet-section]").forEach(tab => { tab.setAttribute("aria-pressed", String(tab.dataset.petSection === petShopSection)); });
      sfx("ui");
    };
  });
  const status = room.panel?.querySelector("[data-pet-status]");
  if (status) status.textContent = message;
  room.panel?.querySelectorAll<HTMLButtonElement>("[data-pet-action]").forEach(button=>{
    button.onclick=()=>{if(status)status.textContent=requestCompanionInteraction(button.dataset.petAction as CompanionAction,button.dataset.petActionFor);};
  });
  room.panel?.querySelector("[data-pet-trial]")?.addEventListener("click", () => {
    const trial = petTrialEligibility(G.save);
    if (!trial.ok) {
      if (status) status.textContent = trial.reason;
      return;
    }
    showPanel(trainingRangeHtml(false, true), "training-range");
    if (room.panel) mountTrainingRange(room.panel, false, () => {
      const next = rewardPetTrial(G.save);
      if (!next) throw new Error("Reward unavailable");
      G.save = commitSave(next);
    }, true);
  });
  const persist = (next: typeof G.save | null, message = "Companion saved.") => {
    if (!next) { if (status) status.textContent = "Check your bananas, food and companion's hunger before trying again."; return false; }
    try { G.save = commitSave(next); money(); openPets(message); return true; }
    catch { if (status) status.textContent = "Could not save the companion."; return false; }
  };
  room.panel?.querySelectorAll<HTMLButtonElement>("[data-egg-buy]").forEach((button) => {
    button.onclick = () => persist(buyPetEgg(G.save, button.dataset.eggBuy!));
  });
  room.panel?.querySelectorAll<HTMLButtonElement>("[data-pet-food-buy]").forEach(button => {
    button.onclick = () => {
      const type = button.dataset.petFoodBuy!, offer = petFoodOffer(G.save, type);
      if (!offer.ok) { if (status) status.textContent = offer.reason; return; }
      persist(buyPetFood(G.save, type), "Food purchased and stored in your stash.");
    };
  });
  room.panel?.querySelectorAll<HTMLButtonElement>("[data-egg-hatch]").forEach((button) => {
    button.onclick = () => persist(hatchPetEgg(G.save, button.dataset.eggHatch!));
  });
  room.panel?.querySelectorAll<HTMLButtonElement>("[data-pet-feed]").forEach((button) => {
    button.onclick = () => {
      const species=button.dataset.petFeed!, before=G.save.pets?.companions.find(p=>p.species===species);
      const food=room.panel?.querySelector<HTMLInputElement>(`[data-pet-food="${species}"]:checked`)?.value??"";
      const next=feedPet(G.save,species,food);
      if(before&&next&&persist(next,"Meal saved. Your companion enjoyed its food.")) {
        const after=G.save.pets?.companions.find(p=>p.species===species);if(after)showPetFeeding(before,after,food);
      } else if(!next) persist(null);
    };
  });
  room.panel?.querySelectorAll<HTMLButtonElement>("[data-pet-follow]").forEach((button) => {
    button.onclick = () => {
      const pets = sanitizePets(G.save.pets);
      const species = pets.companions.find((p) => p.species === button.dataset.petFollow)?.species;
      if (species) { pets.active = pets.active === species ? null : species; persist({ ...G.save, pets }); }
    };
  });
  room.panel?.querySelectorAll<HTMLInputElement>("[data-pet-name]").forEach((input) => {
    input.onchange = () => {
      const pets = sanitizePets(G.save.pets);
      const pet = pets.companions.find((p) => p.species === input.dataset.petName);
      if (pet) { pet.name = input.value.trim().slice(0, 24) || pet.name; persist({ ...G.save, pets }); }
    };
  });
}
function openWishlist(message = "") {
  showPanel(wishlistHtml(G.save), "achievements");
  if (room.panel) mountWishlistFilters(room.panel);
  const status = room.panel?.querySelector("[data-wish-status]");
  if (status) status.textContent = message;
  const persist = (wishlist: NonNullable<typeof G.save.wishlist>) => {
    try { G.save = commitSave({ ...G.save, wishlist }); openWishlist("Wishlist saved."); }
    catch { if (status) status.textContent = "Could not save the wishlist."; }
  };
  room.panel?.querySelector("[data-wish-add]")?.addEventListener("click", () => {
    const item = room.panel?.querySelector<HTMLSelectElement>("[data-wish-item]")?.value;
    const target = Number(room.panel?.querySelector<HTMLInputElement>("[data-wish-target]")?.value);
    if (!item || !Number.isSafeInteger(target) || target < 1 || target > 999) {
      if (status) status.textContent = "Choose an item and a quantity from 1 to 999."; return;
    }
    const entries = sanitizeWishlist(G.save.wishlist);
    const existing=entries.find(e=>e.item===item);
    if(existing){existing.target=target;persist(entries);return;}
    if (entries.length >= 12) { if (status) status.textContent = "Remove a goal before adding another."; return; }
    persist([...entries, { item, target }]);
  });
  room.panel?.querySelector("[data-wish-story]")?.addEventListener("click", () => {
    const result = addStoryWishlist(G.save);
    persist(result.entries);
    const message = room.panel?.querySelector("[data-wish-status]");
    if (message) message.textContent = result.skipped ? `Saved available story goals. ${result.skipped} could not fit; remove a goal to add more.` : "Missing active main story supplies added; existing goals retained.";
  });
  room.panel?.querySelectorAll<HTMLButtonElement>("[data-wish-remove]").forEach((button) => {
    button.onclick = () => persist(sanitizeWishlist(G.save.wishlist).filter((e) => e.item !== button.dataset.wishRemove));
  });
  room.panel?.querySelectorAll<HTMLButtonElement>("[data-wish-save]").forEach(button=>{
    button.onclick=()=>{
      const input=button.closest("article")?.querySelector<HTMLInputElement>("[data-wish-edit]"),target=Number(input?.value);
      if(!Number.isSafeInteger(target)||target<1||target>999){if(status)status.textContent="Choose a whole target quantity from 1 to 999.";input?.focus();return;}
      const entries=sanitizeWishlist(G.save.wishlist),entry=entries.find(e=>e.item===button.dataset.wishSave);
      if(entry){entry.target=target;persist(entries);}
    };
  });
  room.panel?.querySelectorAll<HTMLButtonElement>("[data-wish-priority]").forEach(button => {
    button.onclick = () => {
      const entries = sanitizeWishlist(G.save.wishlist), chosen = entries.find(e => e.item === button.dataset.wishPriority);
      if (chosen) persist([chosen,...entries.filter(e => e !== chosen)]);
    };
  });
}
function openLoadouts(message = "") {
  showPanel(loadoutsHtml(G.save), "achievements loadout-presets");
  const status = room.panel?.querySelector("[data-loadout-status]");
  if (status) status.textContent = message;
  const persist = (next: typeof G.save, text: string) => {
    try { G.save = commitSave(next); }
    catch { if (status) status.textContent = "Could not save changes."; return; }
    localPlayer().gear = { ...G.save.gear };
    refreshEquipment(localPlayer());
    money();
    openLoadouts(text);
  };
  room.panel?.querySelector("[data-loadout-save]")?.addEventListener("click", () => {
    const presets = sanitizeLoadouts(G.save.loadouts);
    if (presets.length >= 6 || G.save.activeRaid) return;
    const name = room.panel?.querySelector<HTMLInputElement>("[data-loadout-name]")?.value || "Loadout";
    persist({ ...G.save, loadouts: [...presets, captureLoadout(G.save, name)] }, "Equipment preset saved.");
  });
  room.panel?.querySelectorAll<HTMLButtonElement>("[data-loadout-apply]").forEach((button) => {
    button.onclick = () => {
      const preset = sanitizeLoadouts(G.save.loadouts).find((p) => p.id === button.dataset.loadoutApply);
      if (!preset) return;
      const result = applyLoadout(G.save, preset);
      if (result.save) persist(result.save, result.message);
      else if (status) status.textContent = result.message;
    };
  });
  room.panel?.querySelectorAll<HTMLButtonElement>("[data-loadout-rename]").forEach(button => {
    button.onclick = () => {
      if (G.save.activeRaid) return;
      const id = button.dataset.loadoutRename, input = [...(room.panel?.querySelectorAll<HTMLInputElement>("[data-loadout-rename-input]") ?? [])].find(i => i.dataset.loadoutRenameInput === id);
      const name = input?.value.trim().slice(0,32);
      if (!name) { if(status) status.textContent="Enter a name from 1 to 32 characters."; return; }
      persist({ ...G.save, loadouts: sanitizeLoadouts(G.save.loadouts).map(p => p.id === id ? { ...p, name } : p) }, "Preset renamed.");
    };
  });
  room.panel?.querySelectorAll<HTMLButtonElement>("[data-loadout-update]").forEach(button => {
    button.onclick = () => {
      if (G.save.activeRaid) return;
      const presets = sanitizeLoadouts(G.save.loadouts), old = presets.find(p => p.id === button.dataset.loadoutUpdate);
      if (!old) return;
      const replacement = { ...captureLoadout(G.save,old.name), id: old.id };
      persist({ ...G.save, loadouts: presets.map(p => p.id === old.id ? replacement : p) }, "Preset updated from current equipment.");
    };
  });
  room.panel?.querySelectorAll<HTMLButtonElement>("[data-loadout-delete]").forEach((button) => {
    button.onclick = () => {
      if (button.dataset.confirm !== "yes") { button.dataset.confirm = "yes"; button.textContent = "Confirm delete"; return; }
      persist({ ...G.save, loadouts: sanitizeLoadouts(G.save.loadouts).filter((p) => p.id !== button.dataset.loadoutDelete) }, "Preset deleted.");
    };
  });
}
function openAccessoryRewards() {
  showPanel(accessoriesHtml(G.save), "achievements");
  room.panel?.querySelectorAll<HTMLButtonElement>("[data-accessory-claim]").forEach((button) => {
    button.onclick = () => {
      const next = claimAccessory(G.save, button.dataset.accessoryClaim!);
      if (!next) return;
      try { G.save = commitSave(next); }
      catch { button.textContent = "Could not save"; return; }
      openAccessoryRewards();
      const status = room.panel?.querySelector("[data-accessory-status]");
      if (status) status.textContent = "Reward saved. Check your locker, or delivery if the stash is full.";
      money();
    };
  });
}
let dailyFilter: DailyFilter = "all";
function openDailyChallenges() {
  showPanel(dailyChallengesHtml(G.save, dailyFilter), "achievements daily-challenges");
  if (room.panel) mountDailyReset(room.panel,openDailyChallenges);
  room.panel?.querySelector("[data-daily-all]")?.addEventListener("click",() => {
    const next = claimAllDailyChallenges(G.save); if (!next) return;
    try { G.save = commitSave(next); }
    catch { const status = room.panel?.querySelector("[data-daily-status]"); if(status) status.textContent="Could not save rewards. No rewards were claimed."; return; }
    money();openDailyChallenges();sfx("ui");
  });
  room.panel?.querySelectorAll<HTMLButtonElement>("[data-daily-filter]").forEach(button => {
    button.onclick = () => { dailyFilter = button.dataset.dailyFilter as DailyFilter; openDailyChallenges(); };
  });
  room.panel?.querySelectorAll<HTMLButtonElement>("[data-daily-claim]").forEach((button) => {
    button.onclick = () => {
      const next = claimDailyChallenge(G.save, button.dataset.dailyClaim!);
      if (!next) return;
      try { G.save = commitSave(next); }
      catch {
        const status = room.panel?.querySelector("[data-daily-status]");
        if (status) status.textContent = "Could not save the reward. Please try again.";
        return;
      }
      money();
      openDailyChallenges();
      sfx("ui");
    };
  });
}
let achievementFilter: AchievementFilter = "all";
let achievementOrder: AchievementOrder = "default";
function openAchievements(message = "") {
  showPanel(achievementsHtml(G.save,achievementFilter,achievementOrder), "achievements");
  room.panel?.querySelector<HTMLSelectElement>("[data-achievement-order]")?.addEventListener("change",event=>{achievementOrder=(event.target as HTMLSelectElement).value as AchievementOrder;openAchievements();});
  room.panel?.querySelector("[data-achievement-all]")?.addEventListener("click",()=>{
    const next=claimAllAchievements(G.save);if(!next)return;
    try{G.save=commitSave(next);}catch{const status=room.panel?.querySelector(".achievement-message");if(status)status.textContent="Could not save rewards. Please try again.";return;}
    money();openAchievements("All ready rewards claimed and saved.");sfx("ui");
  });
  room.panel?.querySelectorAll<HTMLButtonElement>("[data-achievement-filter]").forEach(button=>{button.onclick=()=>{achievementFilter=button.dataset.achievementFilter as AchievementFilter;openAchievements();};});
  const status = room.panel?.querySelector<HTMLElement>(".achievement-message");
  if (status) status.textContent = message;
  room.panel?.querySelectorAll<HTMLButtonElement>("[data-achievement-claim]").forEach((button) => {
    button.onclick = () => {
      const next = claimAchievement(G.save, button.dataset.achievementClaim!);
      if (!next) return;
      try {
        G.save = commitSave(next);
      } catch {
        if (status) status.textContent = "Could not save your reward. Please try again.";
        return;
      }
      money();
      const lobbyButton = document.querySelector("[data-achievements]");
      if (lobbyButton) lobbyButton.textContent = achievementsLabel(G.save);
      openAchievements("Reward claimed and saved.");
      sfx("ui");
    };
  });
}
function openRaidHistory(filter: HistoryFilter = "all", page = 0, search = "") {
  showPanel(raidHistoryHtml(G.save.settlements ?? [], filter, page, search), "raid-history");
  room.panel?.querySelector("[data-history-search-form]")?.addEventListener("submit",event => {
    event.preventDefault();openRaidHistory(filter,0,room.panel?.querySelector<HTMLInputElement>("[data-history-search]")?.value.slice(0,80) ?? "");
  });
  room.panel?.querySelectorAll<HTMLButtonElement>("[data-history-filter]").forEach((button) => {
    button.onclick = () => openRaidHistory(button.dataset.historyFilter as HistoryFilter,0,search);
  });
  room.panel?.querySelectorAll<HTMLButtonElement>("[data-history-page]").forEach((button) => {
    button.onclick = () => openRaidHistory(filter, Number(button.dataset.historyPage),search);
  });
}
export function openRadioRepair(message = "") {
  showPanel(radioRepairHtml(G.save, message), "radio-repair");
  if (room.panel) mountRadioRepair(room.panel, {
    getSave: () => G.save,
    persist: next => { G.save = commitSave(next); money(); sync(); },
    refresh: openRadioRepair,
    onReply: () => { sfx("rare"); openNpc("radio", questOf("comms_restore")!.done); },
  });
}
export function openEscapeRepair(message = "") {
  showPanel(escapeRepairHtml(G.save, message), "escape-repair");
  if (room.panel) mountEscapeRepair(room.panel, {
    getSave: () => G.save,
    persist: next => { G.save = commitSave(next); money(); sync(); },
    refresh: openEscapeRepair,
    onReady: () => { sfx("rare"); openNpc("radio", questOf("escape_ready")!.done); },
    onEnding: () => openNpc("radio", questOf("final_escape")!.done),
  });
}
function refreshRewardBadge() {
  const badge = document.querySelector<HTMLElement>(".home-reward-badge");
  if (!badge) return;
  const count = readyRewards();
  badge.hidden = count === 0;
  badge.textContent = String(count);
  badge.parentElement?.setAttribute("aria-label", `Records and collections${count ? ` · ${count} rewards ready` : ""}`);
}
export function money() {
  observeStoryMilestones(G.save);
  refreshRewardBadge();
  const delivery=document.querySelector<HTMLElement>("[data-ready-deliveries]");
  if(delivery)delivery.outerHTML=storyDeliveryChipHtml(G.save);
  const el = document.querySelector(".home-money b");
  if (el) el.textContent = String(G.save.money);
  const tc = document.querySelector(".home-title");
  if (tc) tc.outerHTML = titleChipHtml();
  const st = document.querySelector(".home-stash");
  if (st) st.innerHTML = `Stash <b>${stashUsed(G.save)}</b>/${stashCapacity(G.save)}`;
}
/** a station plate on UI v6 (phase 3): the dimmed vault and one navy panel centred on the reference layer. Its way out
 *  is the one "Close [Esc]" chip top right (ui/backout.ts; the affordance audit, row 7: the plate's own Close put the
 *  key on the other side) */
const stationFrame = (html: string) =>
  `<div class="scrim"></div><div class="ui-ref"><div class="v6-panel st6"><div class="st6-body">${html}</div></div></div>`;
/** what had the focus before a panel opened: it gets it back when the panel closes (the keyboard contract, rule 3) */
let focusBack: HTMLElement | null = null;
export function showPanel(html: string, cls = "") {
  closePanel();
  focusBack =
    document.activeElement instanceof HTMLElement && document.activeElement !== document.body
      ? document.activeElement
      : null;
  room.panel = document.createElement("div");
  // screens that draw their own v6 layer (dialogue, job log, payout slip) pass "v6"; the rest are station plates
  const own = /\bv6\b/.test(cls);
  room.panel.className = own ? `panel ${cls}` : `panel v6 station ${cls}`.trim();
  room.panel.innerHTML = own ? html : stationFrame(html);
  document.getElementById("ui")!.appendChild(room.panel);
  room.panel.style.pointerEvents = "auto";
  room.panel
    .querySelectorAll<HTMLButtonElement>("button[data-a]")
    .forEach((b) => (b.onclick = () => vault.act(b.dataset.a!)));
  room.panel.querySelectorAll<HTMLButtonElement>("button[data-close]").forEach(
    (b) =>
      (b.onclick = () => {
        closePanel();
        sfx("ui");
      }),
  );
  room.panel.querySelector<HTMLButtonElement>("[data-result-jobs]")?.addEventListener("click", () => {
    openQuestLog();
    sfx("ui");
  });
  mountDialogue(room.panel); // the giver's lines, a page at a time (story/typewriter.ts)
  room.panel.querySelector("[data-pet-before-raid]")?.addEventListener("click", () => { petShopSection = "companions"; openPets(); });
  room.panel.querySelector("[data-pet-rest-before-raid]")?.addEventListener("click", () => {
    const warning = room.panel?.querySelector(".pet-departure-warning");
    if (!G.save.pets || !warning) return;
    try {
      const next = structuredClone(G.save); next.pets!.active = null; G.save = commitSave(next);
      warning.innerHTML = '<p>✓ Companion will rest at home for this expedition.</p>';
    } catch { warning.textContent = "Companion choice could not be saved. Please reopen the departure briefing to retry."; }
  });
  room.panel.querySelector("[data-ending-journal]")?.addEventListener("click", () => showPanel(finalSouvenirHtml(G.save), "ending-journal"));
  mountScrollCues(room.panel); // a side panel taller than the screen says it scrolls (ui/scrollcue.ts)
  // the focus lands on the default at once, on any device, with its ring (research/ux/KEYBOARD_CONTRACT.md rule 3);
  // a dialogue's A, Enter and click read the lines first (story/typewriter.ts, ui/menunav.ts)
  focusFirst(room.panel);
}
export function closePanel() {
  const part = room.panel?.classList.contains("qlog")
    ? ((room.panel.dataset.part as "jobs" | "notes" | undefined) ?? "jobs")
    : null;
  const had = !!room.panel;
  room.panel?.remove();
  room.panel = null;
  closeLoot();
  if (had && focusBack?.isConnected) focusBack.focus({ preventScroll: true });
  if (had) focusBack = null;
  if (part) menuClosed(part);
}
export function openBuildMode() {
  closePanel();
  vel.set(0, 0, 0);
  openBuild({
    scene: bunkerScene,
    objects,
    sync: () => {
      sync();
      money();
    },
    money,
    exit: () => {
      drawHud();
    },
  });
  // the keyboard contract: the focus lands on build mode's first control (the recommended blueprint)
  const ui = document.querySelector<HTMLElement>(".bld3");
  if (ui) focusFirst(ui);
}
/** the storage screen (Duckov's LootView on a storage box, INVENTORY_WEAPONS_PARITY B fix 10): your equipment and
 *  home pack on the left, the stash (the reserved shelf and the locker as one grid) on the right, the item card
 *  between. Tab opens it anywhere in the vault, as it opens the pack in a raid; the locker opens it too. */
export function openStash() {
  closePanel();
  // your look changes at the Dressing Mirror, a build (PROGRESSION.md section 3)
  const look = {
    label: "Change your look",
    run: () => {
      closeLoot();
      vault.act("look");
    },
  };
  const actions = has(G.save, "mirror") ? [look] : [];
  const sub = "What you bring home lands here";
  openLoot({ name: "Stash", items: [], search: null, kind: "stash", sub, actions });
}
