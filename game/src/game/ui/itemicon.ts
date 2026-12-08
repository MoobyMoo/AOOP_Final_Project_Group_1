// Item icon markup: the rendered 3D icon (public/icons/<id>.png, Fable D; ids in ui/icons.ts) when it exists,
// else the emoji fallback. A gun's icon carries the class "gun": it is a full-bleed picture that fills its cell.
import { ITEM_ASSET_ALIAS, itemDef } from "../loot/items";
import { hasIcon, iconUrl } from "./icons";
import { LOOKS_LIKE } from "../loot/attachments";
import { storyPartIcon } from "../loot/story-part-art";
import { petFoodIcon } from "../loot/pet-food-data";
import { itemEffectSummary } from "./item-effects";
const escapeTitle = (value: string) => value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
/** icon-only names: an enemy's Kingpin is the gun row "kingpin45", whose icon is "kingpin" (the bound Kingpin's id).
 *  Not in ITEM_ASSET_ALIAS, which loot/ground.ts also reads for GLB names */
const ICON_ALIAS: Record<string, string> = { kingpin45: "kingpin" };
/** equipment instances carry "#durability"; an attachment with no icon of its own borrows its look-alike's */
export const iconId = (inst: string): string => {
  const item = inst.split(/[#@~]/)[0];
  if (hasIcon(item)) return item;
  const id = ICON_ALIAS[item] ?? ITEM_ASSET_ALIAS[item];
  return id ?? (LOOKS_LIKE[item] ? iconId(LOOKS_LIKE[item]) : item);
};
export function iconHtml(item: string, size = 40) {
  const html = rawIconHtml(item, size), effect = itemEffectSummary(item);
  if (!effect) return html;
  const title = escapeTitle(`${itemDef(item).name} · ${effect}`);
  if (html.startsWith("<svg")) return html.replace(/^(<svg[^>]*>)/, `$1<title>${title}</title>`);
  return html.replace(/^(<[^\s>]+)/, `$1 title="${title}"`);
}
function rawIconHtml(item: string, size: number) {
  const petFood = petFoodIcon(item.split(/[#@~]/)[0], size);
  if (petFood) return petFood;
  const part = storyPartIcon(item.split(/[#@~]/)[0], size);
  if (part) return part;
  const d = itemDef(item),
    id = iconId(item);
  return hasIcon(id)
    ? `<img class="ico${d.kind === "gun" ? " gun" : ""}" src="${iconUrl(id)}" srcset="${iconUrl(id, true)} 2x" width="${size}" height="${size}" alt="${d.name}" draggable="false">`
    : `<span class="emo" style="font-size:${Math.round(size * 0.62)}px">${d.icon}</span>`;
}
/** a display-only item cell in the loot screen's v6 look (ui/loot6.css .c6, its quality fill from data-rar, as
 *  lead/rarity-fill draws it: no stripe): the
 *  vault's plates show items this way (the Fence's counter, the trophy wall), so there is one cell rule, not two.
 *  corner = a small line top right (a price), count = the stack's count pill, badge = the quest "!"
 *  (ui/questbadge.ts) */
export function itemCellHtml(
  inst: string,
  o: { corner?: string; count?: number; cls?: string; title?: string; badge?: string } = {},
) {
  const d = itemDef(inst),
    r = d.rarity;
  const count = o.count && o.count > 1 ? `<span class="ct num">${o.count}</span>` : "";
  const corner = o.corner ? `<span class="v num">${o.corner}</span>` : "";
  return (
    `<div class="c6 static${o.cls ? " " + o.cls : ""}" style="--rar:var(--rar-${r})" data-rar="${r}"` +
    ` title="${escapeTitle(o.title ?? [d.name, itemEffectSummary(inst)].filter(Boolean).join(" · "))}">${iconHtml(inst, 58)}${o.badge ?? ""}${corner}${count}</div>`
  );
}
