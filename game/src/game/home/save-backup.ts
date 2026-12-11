import type { SaveV1 } from "../contracts";
import { createSaveBackup, parseSaveBackup, restoreSaveBackup, recoveryKey, MAX_BACKUP_SIZE } from "../core/save-backup";
import { SAVE_SLOTS, currentSaveSlot, saveSlotName, saveSlotSummary, type SaveSlot } from "../core/save-slots";
import { ownedItems } from "../core/settlement";
import { countItems } from "../loot/stacks";
import { head } from "./plate";

const esc = (text: string) => text.replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const errorText = (error: unknown) => error instanceof Error ? error.message : "Could not complete this action.";
export function downloadBackup(text: string, prefix: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${prefix}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function saveBackupHtml() {
  return `${head("Save backup", esc(saveSlotName(currentSaveSlot)))}` +
    `<p>Export your current character as a JSON file, or preview a backup before restoring it to a character slot.</p>` +
    `<button type="button" class="v6-btn" data-export-save>Export current character</button><button type="button" class="v6-btn" data-copy-save>Copy backup JSON</button>` +
    '<div class="backup-dropzone" data-backup-drop role="button" tabindex="0">Drop one character backup here, or press Enter to choose a file</div>' +
    '<details><summary>Preview pasted backup JSON</summary><label>Backup JSON<textarea data-backup-json rows="5" maxlength="10485760" spellcheck="false"></textarea></label><button type="button" class="v6-btn" data-check-backup-json>Check pasted backup</button></details>' +
    `<div class="backup-form"><label>Backup file<input type="file" accept=".json,application/json" data-import-save></label>` +
    `<label>Restore to<select data-backup-target>${SAVE_SLOTS.map((slot) =>
      `<option value="${slot}" ${slot === currentSaveSlot ? "selected" : ""}>Slot ${slot + 1}: ${esc(saveSlotName(slot))}</option>`).join("")}</select></label></div>` +
    `<p data-backup-status role="status" aria-live="polite"></p><div data-backup-preview></div>` +
    `<p class="dim">Restoring replaces the selected slot. Its previous save is kept locally and can be downloaded below. Restoring the active slot reloads the game.</p>` +
    `<div class="backup-buttons"><button type="button" class="v6-btn" data-restore-save disabled>Restore backup</button>` +
    `<button type="button" class="v6-btn" data-cancel-restore disabled>Cancel selected backup</button>` +
    `<button type="button" class="v6-btn" data-export-recovery>Export previous save</button>` +
    `<button type="button" class="v6-btn" data-close>Close</button></div>`;
}

export function mountSaveBackup(root: HTMLElement, hooks: {
  saveCurrent: () => SaveV1;
  adopt: (save: SaveV1) => void;
  canRestore: () => boolean;
}) {
  const fileInput = root.querySelector<HTMLInputElement>("[data-import-save]")!;
  const target = root.querySelector<HTMLSelectElement>("[data-backup-target]")!;
  const preview = root.querySelector<HTMLElement>("[data-backup-preview]")!;
  const status = root.querySelector<HTMLElement>("[data-backup-status]")!;
  const restore = root.querySelector<HTMLButtonElement>("[data-restore-save]")!;
  const cancel = root.querySelector<HTMLButtonElement>("[data-cancel-restore]")!;
  let pending: ReturnType<typeof parseSaveBackup> | null = null;
  let armed = false;
  let revision = 0;
  const pasted=root.querySelector<HTMLTextAreaElement>("[data-backup-json]")!;
  pasted.oninput=()=>{revision++;pending=null;fileInput.value="";preview.innerHTML="";restore.disabled=true;cancel.disabled=!pasted.value;resetConfirmation();status.textContent="Pasted text changed. Check the backup before restoring.";};
  root.querySelector("[data-check-backup-json]")?.addEventListener("click",()=>{if(!pasted.value.trim()){status.textContent="Paste a character backup first.";return;}const transfer=new DataTransfer();transfer.items.add(new File([pasted.value],"pasted-character.json",{type:"application/json"}));fileInput.files=transfer.files;fileInput.dispatchEvent(new Event("change"));});
  const drop=root.querySelector<HTMLElement>("[data-backup-drop]")!;
  drop.onkeydown=event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();fileInput.click();}};
  drop.ondragover=event=>{event.preventDefault();drop.classList.add("drag-over");};
  drop.ondragleave=()=>drop.classList.remove("drag-over");
  drop.ondrop=event=>{event.preventDefault();event.stopPropagation();drop.classList.remove("drag-over");const files=event.dataTransfer?.files;if(!files||files.length!==1){status.textContent="Drop exactly one backup file.";return;}fileInput.files=files;fileInput.dispatchEvent(new Event("change"));};
  const slot = () => Number(target.value) as SaveSlot;
  function renderTargetComparison() {
    preview.querySelector(".backup-target-comparison")?.remove();
    if(!pending)return;
    const existing=saveSlotSummary(slot()), box=document.createElement("section");box.className="backup-target-comparison";
    box.innerHTML=`<h3>Replacement preview · Slot ${slot()+1}: ${esc(saveSlotName(slot()))}</h3>`+
      (existing.empty ? '<p>This target slot is empty.</p>' : !existing.readable ? '<p>The previous saved character cannot be read. A local recovery copy will be kept when restoring.</p>' :
        `<table><thead><tr><th>Saved progress</th><th>Current target</th><th>Selected backup</th></tr></thead><tbody><tr><td>Expeditions</td><td>${existing.raids}</td><td>${pending.save.raids}</td></tr><tr><td>Extractions</td><td>${existing.extracts}</td><td>${pending.save.stats.extracts}</td></tr><tr><td>Bananas</td><td>${existing.money}</td><td>${pending.save.money}</td></tr></tbody></table>`);
    preview.appendChild(box);
  }
  function resetConfirmation() { armed = false; restore.textContent = "Restore backup"; }
  cancel.onclick=()=>{
    revision++;pending=null;fileInput.value="";preview.innerHTML="";restore.disabled=true;cancel.disabled=true;resetConfirmation();
    pasted.value="";
    status.textContent="Selected backup cleared. No character slots were changed.";
  };
  root.querySelector("[data-export-save]")?.addEventListener("click", () => {
    try {
      downloadBackup(createSaveBackup(hooks.saveCurrent(), saveSlotName(currentSaveSlot)), `Bananaville-slot-${currentSaveSlot + 1}`);
      status.textContent = "Backup exported.";
    } catch (error) { status.textContent = errorText(error); }
  });
  root.querySelector("[data-copy-save]")?.addEventListener("click",async()=>{
    try{
      if(!navigator.clipboard?.writeText)throw new Error("Clipboard is unavailable here. Use Export current character to download a backup.");
      const text=createSaveBackup(hooks.saveCurrent(),saveSlotName(currentSaveSlot));
      await navigator.clipboard.writeText(text);
      if(root.isConnected)status.textContent="Character backup JSON copied to your clipboard.";
    }catch(error){if(root.isConnected)status.textContent=errorText(error);}
  });
  fileInput.onchange = async () => {
    const token = ++revision;
    pending = null;
    cancel.disabled=true;
    restore.disabled = true;
    preview.innerHTML = "";
    resetConfirmation();
    const file = fileInput.files?.[0];
    if (!file) return;
    cancel.disabled=false;
    try {
      if (file.size > MAX_BACKUP_SIZE) throw new Error("This backup is too large. The limit is 10 MB.");
      const parsed = parseSaveBackup(await file.text());
      if (revision !== token || !root.isConnected) return;
      pending = parsed;
      preview.innerHTML = `<div class="backup-preview"><h3>${esc(parsed.name)}</h3>` +
        `<p>${parsed.save.raids} raids · ${parsed.save.stats.extracts} extractions · ${parsed.save.money} bananas</p>` +
        `<p>${countItems(ownedItems(parsed.save))} owned items · ${parsed.save.settlements?.length ?? 0} raid history entries</p>` +
        `<p>${parsed.exportedAt ? `Exported: ${esc(new Date(parsed.exportedAt).toLocaleString("en-GB"))}` : "Original save file"}</p></div>`;
      status.textContent = "Backup checked. Choose a target slot, then select Restore backup.";
      renderTargetComparison();
      restore.disabled = false;
    } catch (error) {
      if (revision === token) status.textContent = errorText(error);
    }
  };
  target.onchange = () => { resetConfirmation();renderTargetComparison(); status.textContent = "Restore target changed."; };
  restore.onclick = () => {
    if (!pending) return;
    if (!hooks.canRestore()) {
      status.textContent = "Return to the vault and leave co-op before restoring a backup.";
      return;
    }
    if (!armed) {
      const existing = saveSlotSummary(slot());
      status.textContent = `Restore to Slot ${slot() + 1}: ${saveSlotName(slot())}? ` +
        (existing.empty ? "This slot is empty." : "This replaces the character currently in that slot.");
      armed = true;
      restore.textContent = "Confirm restore";
      return;
    }
    try {
      hooks.saveCurrent();
      const next = restoreSaveBackup(pending.save, slot());
      resetConfirmation();
      if (slot() === currentSaveSlot) {
        hooks.adopt(next);
        location.assign(location.pathname);
      } else {
        status.textContent = `Backup restored to Slot ${slot() + 1}. Open Characters to switch to it.`;
      }
    } catch (error) { status.textContent = errorText(error); }
  };
  root.querySelector("[data-export-recovery]")?.addEventListener("click", () => {
    try {
      const previous = localStorage.getItem(recoveryKey(slot()));
      if (!previous) { status.textContent = "No previous save is available for this slot."; return; }
      downloadBackup(previous, `Bananaville-slot-${slot() + 1}-previous`);
      status.textContent = "Previous save exported.";
    } catch (error) { status.textContent = errorText(error); }
  });
}
