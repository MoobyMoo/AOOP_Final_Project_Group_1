import type { SaveV1 } from "../contracts";
import { applyLoadout, sanitizeLoadouts } from "../core/loadouts";
import { iconHtml } from "../ui/itemicon";
import { itemDef } from "../loot/items";
import { head } from "./plate";
const esc = (text: string) => text.replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export function loadoutsHtml(save: SaveV1) {
  const presets = sanitizeLoadouts(save.loadouts);
  return `${head("Loadout presets", `${presets.length} / 6 saved`)}` +
    `<p>Save your worn equipment, two guns and attachments. Applying a preset uses items already equipped or in the locker. Pack supplies remain as packed.</p>` +
    `<div class="backup-form"><label>Preset name<input data-loadout-name maxlength="32" value="Loadout ${presets.length + 1}"></label>` +
    `<button class="v6-btn" data-loadout-save ${presets.length >= 6 ? "disabled" : ""}>Save current equipment</button></div>` +
    `<p data-loadout-status role="status"></p>` + presets.map((preset) => {
      const items = [...Object.values(preset.gear), ...preset.guns.map((g) => g?.inst)].filter((i): i is string => !!i);
      const preview = applyLoadout(save,preset);
      const attachments = preset.guns.flatMap(g => g ? Object.values(g.atts).filter((i): i is string => !!i) : []);
      return `<article class="achievement-card"><div><h3>${esc(preset.name)}</h3><p>${esc(items.map((i) => itemDef(i).name).join(", ") || "Empty equipment slots")}</p></div>` +
        `<details><summary>${preview.save ? "✓ Ready to equip" : "◇ Requirements missing"}</summary><p>${esc(preview.save ? "All equipment and attachment instances are available. Preview changes nothing." : preview.message)}</p><div>${[...items,...attachments].map(i => iconHtml(i,32)).join("")}</div></details>` +
        `<button class="v6-btn" data-loadout-apply="${esc(preset.id)}" ${preview.save ? "" : "disabled"}>Equip</button>` +
        `<label>Rename<input data-loadout-rename-input="${esc(preset.id)}" maxlength="32" value="${esc(preset.name)}"></label><button class="v6-btn" data-loadout-rename="${esc(preset.id)}">Save name</button>` +
        `<details><summary>Update from current equipment</summary><p>Replace this preset's equipment choices with what you are wearing now. Its name stays the same; no owned items are moved.</p><button class="v6-btn" data-loadout-update="${esc(preset.id)}">Replace preset equipment</button></details>` +
        `<button class="v6-btn" data-loadout-delete="${esc(preset.id)}">Delete</button></article>`;
    }).join("") + `<button class="v6-btn" data-close>Close</button>`;
}
