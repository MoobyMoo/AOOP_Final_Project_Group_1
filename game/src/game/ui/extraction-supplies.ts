import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { exits } from "../world/props-live";
import { storySupplies } from "./story-supplies";
import { iconHtml } from "./itemicon";
import { esc } from "../story/dialogue";
import "./extraction-supplies.css";

let card: HTMLElement | null = null, nextAt = 0;
/** A review beside the exit, never a modal that interrupts extraction. */
export function updateExtractionSupplies() {
  if (performance.now() < nextAt) return;
  nextAt = performance.now() + 300;
  const hero = localPlayer(), parent = document.querySelector(".ui-ref.h3");
  const nearby = exits.some(e => e.open && Math.abs(e.x - hero.pp.x) < 8 && Math.hypot(e.x - hero.pp.x, e.z - hero.pp.z) < 8);
  const rows = storySupplies(G.save, hero.pack);
  if (G.scene !== "raid" || !hero.alive || !parent || !nearby || !rows.length) { card?.remove(); return; }
  if (!card?.isConnected) {
    card = document.createElement("aside"); card.className = "extraction-supplies";
    card.innerHTML = '<details><summary>◆ Extraction cargo check</summary><div></div></details>';
    parent.appendChild(card);
  }
  const html = rows.map(row => {
    const inField = row.quest.turnIn === "raid";
    const missing = Math.max(0, row.task.n - row.carried - (inField ? 0 : row.atHome));
    return `<div class="extraction-supply-row">${iconHtml(row.task.item, 30)}<span><b>${esc(row.task.noun)}</b><small>Carried ${row.carried} · Home ${row.atHome}</small><small>${missing ? `◇ Still missing ${missing}` : "✓ Required supplies secured"}${inField ? " · Deliver in the field" : ""}</small></span></div>`;
  }).join("") + '<p>You can extract now even if supplies are incomplete.</p>';
  const body = card.querySelector("details > div")!;
  if (body.innerHTML !== html) body.innerHTML = html;
}
