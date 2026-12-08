import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { storySupplies } from "./story-supplies";
import { iconHtml } from "./itemicon";
import { GIVER } from "../story/guidance-data";
import { esc } from "../story/dialogue";
import "./story-pickup.css";

let raid = "", counts = new Map<string, number>(), next = 0, until = 0, card: HTMLElement | null = null;
/** Observe actual inventory counts, so all pickup paths (including cooperative transfers) share this feedback. */
export function updateStoryPickup() {
  if (performance.now() < next) return;
  next = performance.now() + 200;
  const hero = localPlayer(), id = G.save.activeRaid?.id ?? "";
  if (G.scene !== "raid" || !hero.alive) { card?.remove(); raid = ""; counts.clear(); return; }
  const rows = storySupplies(G.save, hero.pack), current = new Map(rows.map(r => [r.task.item, r.carried]));
  if (id !== raid) { raid = id; counts = current; return; }
  const gained = rows.filter(r => r.carried > (counts.get(r.task.item) ?? r.carried));
  counts = current;
  if (gained.length) {
    const parent = document.querySelector(".ui-ref.h3"); if (!parent) return;
    if (!card?.isConnected) { card = document.createElement("aside"); card.className = "story-pickup"; card.setAttribute("role", "status"); parent.appendChild(card); }
    card.innerHTML = '<strong>◆ Main story supply secured</strong>' + gained.slice(0, 3).map(r =>
      `<div>${iconHtml(r.task.item, 32)}<span><b>${esc(r.task.noun)} · ${r.carried}/${r.task.n}</b><small>${r.quest.turnIn === "raid" ? "Deliver in the field" : "Extract, then deliver"} to ${esc(GIVER[r.quest.giver])}</small></span></div>`).join("");
    until = performance.now() + 5500;
  }
  if (performance.now() > until) card?.remove();
}
