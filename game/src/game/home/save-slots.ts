import type { SaveV1 } from "../contracts";
import {
  SAVE_SLOTS, currentSaveSlot, saveSlotName, saveSlotSummary, renameSaveSlot, selectSaveSlot, type SaveSlot,
} from "../core/save-slots";
import { head } from "./plate";
import { createSaveBackup,parseSaveBackup } from "../core/save-backup";
import { slotSaveKey } from "../core/save-slots";
import { downloadBackup } from "./save-backup";
import { saveSlotQuestIds,saveSlotPetData } from "../core/save-slots";
import { sanitizePets,petGrowthStage } from "../core/pets";
import { petPortrait } from "./pet-icons";
import { STORY_CHAPTERS,storyChapterIndex } from "../core/main-story";

const esc = (text: string) => text.replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function saveSlotsHtml(save: SaveV1, canSwitch: boolean) {
  return `${head("Characters", "3 separate save slots")}` +
    `<p class="dim">Each character has its own appearance, inventory, jobs and progress. Character 1 keeps your original save.</p>` +
    `<p class="dim">Switching saves your current character and reloads the game. Leave co-op before switching.</p>` +
    `<p data-slot-status role="status" aria-live="polite"></p><div class="character-slots">` +
    SAVE_SLOTS.map((slot) => {
      const current = slot === currentSaveSlot;
      const summary = current
        ? { empty: false, readable: true, raids: save.raids, extracts: save.stats.extracts, money: save.money }
        : saveSlotSummary(slot);
      const description = !summary.readable ? "This save could not be read. It has been kept unchanged."
        : summary.empty ? "Empty slot. Create a new character."
        : `${summary.raids} raids · ${summary.extracts} extractions · ${summary.money} bananas`;
      const action = current ? "Active character" : summary.empty ? "Create character" : "Switch character";
      const done=current?save.quests?.done??[]:saveSlotQuestIds(slot), chapter=storyChapterIndex(done);
      const pets=sanitizePets(current?save.pets:saveSlotPetData(slot)),pet=pets.companions.find(p=>p.species===pets.active);
      const companion=pet?`<div class="slot-companion">${petPortrait(pet.species,false,petGrowthStage(pet).index)}<span>${esc(pet.name)}<small>${petGrowthStage(pet).current.name} · Hunger ${Math.round(pet.hunger)}/100</small></span></div>`:pets.companions.length?`<p>${pets.companions.length} companions resting at home</p>`:"";
      return `<article class="character-slot${current ? " active" : ""}"><h3>Slot ${slot + 1}${current ? " · Active" : ""}</h3>` +
        `<label>Character name<input type="text" maxlength="24" data-slot-name="${slot}" ` +
        `value="${esc(saveSlotName(slot))}" aria-label="Slot ${slot + 1} character name"></label><p>${esc(description)}</p>` +
        (!summary.empty&&summary.readable ? `<p class="slot-story">◆ Chapter ${chapter+1}/4 · ${STORY_CHAPTERS[chapter].title}${done.includes("final_escape")?" · Island escape completed":""}</p>` : "") +
        (!summary.empty&&summary.readable?companion:"") +
        `<button type="button" class="v6-btn" data-save-slot="${slot}" data-slot-action="${action}" ` +
        `${current || !summary.readable || !canSwitch ? "disabled" : ""}>${action}</button><button type="button" class="v6-btn" data-slot-export="${slot}" ${summary.empty||!summary.readable?"disabled":""}>Export this character</button></article>`;
    }).join("") + `</div><button type="button" class="v6-btn" data-slot-cancel disabled>Cancel character switch</button><button type="button" class="v6-btn" data-close>Close</button>`;
}

export function mountSaveSlots(root: HTMLElement, persistCurrent: () => void, canSwitch: () => boolean) {
  const status = root.querySelector<HTMLElement>("[data-slot-status]")!;
  let armed: SaveSlot | null = null;
  const cancel=root.querySelector<HTMLButtonElement>("[data-slot-cancel]")!;
  const clearSelection=()=>{armed=null;cancel.disabled=true;root.querySelectorAll<HTMLButtonElement>("[data-save-slot]").forEach(b=>{b.textContent=b.dataset.slotAction!;});};
  cancel.onclick=()=>{clearSelection();status.textContent="Character switch cancelled. The current character stays open.";};
  root.querySelectorAll<HTMLButtonElement>("[data-slot-export]").forEach(button=>{button.onclick=()=>{
    try{const slot=Number(button.dataset.slotExport) as SaveSlot;if(slot===currentSaveSlot)persistCurrent();const raw=localStorage.getItem(slotSaveKey(slot));if(!raw)throw Error("No saved character in this slot.");const parsed=parseSaveBackup(raw);downloadBackup(createSaveBackup(parsed.save,saveSlotName(slot)),`Bananaville-slot-${slot+1}`);status.textContent="Selected character exported without switching.";}catch(error){status.textContent=error instanceof Error?error.message:"Could not export this character.";}
  };});
  root.querySelectorAll<HTMLInputElement>("[data-slot-name]").forEach((input) => {
    input.onchange = () => {
      try {
        const slot = Number(input.dataset.slotName) as SaveSlot;
        renameSaveSlot(slot, input.value);
        input.value = saveSlotName(slot);
        clearSelection();
        status.textContent = "Character name saved.";
      } catch {
        status.textContent = "Could not save the character name. Please try again.";
      }
    };
  });
  root.querySelectorAll<HTMLButtonElement>("[data-save-slot]").forEach((button) => {
    button.onclick = () => {
      if (!canSwitch()) {
        status.textContent = "Return to the vault and leave co-op before switching characters.";
        return;
      }
      const slot = Number(button.dataset.saveSlot) as SaveSlot;
      if (slot === currentSaveSlot) return;
      if (armed !== slot) {
        root.querySelectorAll<HTMLButtonElement>("[data-save-slot]").forEach((b) => {
          b.textContent = b.dataset.slotAction!;
        });
        armed = slot;
        cancel.disabled=false;
        button.textContent = "Confirm switch";
        status.textContent = `Switch to ${saveSlotName(slot)}? Click Confirm switch to save and reload.`;
        return;
      }
      try {
        persistCurrent();
        selectSaveSlot(slot);
        location.assign(location.pathname);
      } catch {
        status.textContent = "Could not save the character selection. Your current character remains open.";
      }
    };
  });
}
