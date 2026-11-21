// Item icon markup: the rendered 3D icon (public/icons/<id>.png, Fable D; ids in ui/icons.ts) when it exists,
// else the emoji fallback. A gun's icon carries the class "gun": it is a full-bleed picture that fills its cell.
import { ITEM_ASSET_ALIAS, itemDef } from "../loot/items";
import { hasIcon, iconUrl } from "./icons";
import { LOOKS_LIKE } from "../loot/attachments";
/** equipment instances carry "#durability"; an attachment with no icon of its own borrows its look-alike's */
const iconId = (inst: string): string => {
  const item = inst.split(/[#@~]/)[0];
  return hasIcon(item) ? item : (ITEM_ASSET_ALIAS[item] ?? (LOOKS_LIKE[item] ? iconId(LOOKS_LIKE[item]) : item));
};
export function iconHtml(item: string, size = 40) {
  const d = itemDef(item),
    id = iconId(item);
  return hasIcon(id)
    ? `<img class="ico${d.kind === "gun" ? " gun" : ""}" src="${iconUrl(id)}" srcset="${iconUrl(id, true)} 2x" width="${size}" height="${size}" alt="${d.name}" draggable="false">`
    : `<span class="emo" style="font-size:${Math.round(size * 0.62)}px">${d.icon}</span>`;
}
