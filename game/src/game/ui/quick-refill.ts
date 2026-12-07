import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { quickItem, quickBindingType, setQuick } from "./quickslots";
import { selectedQuick } from "./held-items";
import { packPurpose } from "../loot/pack-organize";
import { HEALS } from "../combat/weapons";
import { itemType } from "../loot/instances";
import { itemDef } from "../loot/items";
import { iconHtml } from "./itemicon";
import "./quick-refill.css";
let card: HTMLElement | null = null, nextAt = 0, raid = "", previous: (string | null)[] = [], depleted: number | null = null;
export function updateQuickRefill() {
  if (performance.now() < nextAt) return;
  nextAt = performance.now() + 250;
  const hero = localPlayer(), parent = document.querySelector(".ui-ref.h3");
  const id = G.save.activeRaid?.id ?? "", current = Array.from({ length: 6 }, (_, k) => quickItem(k));
  if (id !== raid) { raid = id; previous = current; depleted = null; }
  current.forEach((value, k) => { if (previous[k] && !value) depleted = k; }); previous = current;
  const selected = selectedQuick(hero), k = selected !== null && !current[selected] ? selected : depleted;
  const bound = k === null ? null : quickBindingType(k);
  const candidates = bound ? [...new Map(hero.pack.filter(inst => HEALS[itemType(inst)] && packPurpose(inst) === packPurpose(bound)).map(inst => [itemType(inst), inst])).values()].slice(0, 2) : [];
  if (G.scene !== "raid" || !hero.alive || !parent || k === null || current[k] || !candidates.length) { card?.remove(); return; }
  if (!card?.isConnected) { card = document.createElement("aside"); card.className = "quick-refill"; parent.appendChild(card); }
  const html = `<b>Quick slot ${k + 3} depleted</b><small>Bind a carried alternative · does not consume it</small>` +
    candidates.map((inst, i) => `<button type="button" class="v6-btn" data-refill="${i}" aria-label="Bind ${itemDef(inst).name}">${iconHtml(inst, 28)}${itemDef(inst).name}</button>`).join("");
  if (card.innerHTML !== html) card.innerHTML = html;
  card.onclick = event => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-refill]");
    if (!button || !hero.alive || G.scene !== "raid" || current[k]) return;
    event.stopPropagation();
    const inst = candidates[Number(button.dataset.refill)];
    if (!inst || !hero.pack.includes(inst) || quickItem(k) || quickBindingType(k) !== bound) return;
    setQuick(k, inst); depleted = null; nextAt = 0; updateQuickRefill();
  };
}
