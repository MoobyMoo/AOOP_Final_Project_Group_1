import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { exits } from "../world/props-live";
import { exitStatus } from "../world/props";
import { EXIT_DEFS } from "../world/extraction";
import { UNDER_X } from "../world/layout";
import { countItems } from "../loot/stacks";
import { itemDef } from "../loot/items";
import { cap } from "./glyphs";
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
  const nearby = exits.filter(e => (e.x > UNDER_X) === (hero.pp.x > UNDER_X) && Math.hypot(e.x - hero.pp.x, e.z - hero.pp.z) < 8)
    .sort((a,b) => Math.hypot(a.x-hero.pp.x,a.z-hero.pp.z)-Math.hypot(b.x-hero.pp.x,b.z-hero.pp.z))[0];
  const rows = storySupplies(G.save, hero.pack);
  if (G.scene !== "raid" || !hero.alive || !parent || !nearby) { card?.remove(); return; }
  if (!card?.isConnected) {
    card = document.createElement("aside"); card.className = "extraction-supplies";
    card.innerHTML = '<details><summary>↗ Extraction checklist</summary><div></div></details>';
    parent.appendChild(card);
  }
  const def = EXIT_DEFS[nearby.kind], status = exitStatus(nearby);
  const requirements = def.requirements.map(req => {
    const ready = req.kind === "item" ? countItems(hero.pack, req.item) >= 1 : req.kind === "boss" ? G.save.fixtures.includes(req.flag) : G.raidT >= req.from && G.raidT <= req.until;
    const label = req.kind === "item" ? `${itemDef(req.item).name} · ${req.consume ? "1 consumed on successful extraction" : "kept"}` : req.kind === "boss" ? "Guard defeated" : `Available ${req.from}–${req.until}s`;
    return `<div class="extraction-supply-row">${req.kind === "item" ? iconHtml(req.item, 30) : "◷"}<span>${ready ? "✓" : "◇ Missing:"} ${esc(label)}</span></div>`;
  }).join("");
  const preparation = `<b>${esc(nearby.id.replaceAll("-", " "))}</b><p>${status.open ? "✓ Ready" : `◇ ${esc(status.reason)}`}</p>${requirements}` +
    (def.activation ? `<p>${nearby.activated ? "✓ Pickup activated" : `◇ ${cap("use")} ${esc(def.activation)}`}</p>` : "") +
    `<p>◷ Wait ${def.dwellSeconds}s inside the ring${def.interruptOnDamage ? " · Taking damage resets the countdown" : " · Taking damage does not reset it"}.</p>` +
    (!nearby.armed ? '<p>◇ Leave this arrival point by more than 8 m, then return to arm extraction.</p>' : "");
  const html = preparation + rows.map(row => {
    const inField = row.quest.turnIn === "raid";
    const missing = Math.max(0, row.task.n - row.carried - (inField ? 0 : row.atHome));
    return `<div class="extraction-supply-row">${iconHtml(row.task.item, 30)}<span><b>${esc(row.task.noun)}</b><small>Carried ${row.carried} · Home ${row.atHome}</small><small>${missing ? `◇ Still missing ${missing}` : "✓ Required supplies secured"}${inField ? " · Deliver in the field" : ""}</small></span></div>`;
  }).join("") + '<p>You can extract now even if supplies are incomplete.</p>';
  const body = card.querySelector("details > div")!;
  if (body.innerHTML !== html) body.innerHTML = html;
}
