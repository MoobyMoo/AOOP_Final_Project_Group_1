import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { shoreOf, waterAt } from "../actors/swim";
import { SWIM } from "../actors/swim-data";
import { compassDirection } from "../core/directions";
import { walkable } from "../world/grid-core";
import { hud } from "./hudport";
import "./water-warning.css";
let card: HTMLElement | null = null, nextAt = 0, warned = false;
export function updateWaterWarning() {
  if (performance.now() < nextAt) return;
  nextAt = performance.now() + 250;
  const hero = localPlayer(), parent = document.querySelector(".ui-ref.h3");
  const swimming = hero.swim.state === "swim";
  const ahead = hero.swim.state === "wade" || waterAt(hero.pp.x + Math.sin(hero.moveYaw) * 3, hero.pp.z + Math.cos(hero.moveYaw) * 3).state === "swim";
  if (G.scene !== "raid" || !hero.alive || !parent || !swimming && !ahead) { card?.remove(); warned = false; return; }
  if (!card?.isConnected) { card = document.createElement("aside"); card.className = "water-warning"; parent.appendChild(card); }
  const shore = shoreOf(hero.pp.x, hero.pp.z), distance = Math.hypot(shore.x - hero.pp.x, shore.z - hero.pp.z);
  const urgent = swimming && (hero.stamina <= 25 || hero.swim.drowning);
  if (urgent && !warned) { hud.toast("Low breath! Return to shallower water now.", "info"); warned = true; }
  const html = `<b>◈ ${swimming ? hero.swim.drowning ? "Drowning · return to shore" : "Deep water" : "Deep water nearby"}</b>` +
    (swimming ? `<progress max="100" value="${hero.stamina}" aria-label="Remaining swimming stamina"></progress><p>Stamina ${Math.ceil(hero.stamina)}/100 · ~${Math.ceil(hero.stamina / SWIM.drain)}s at normal paddling speed</p>` : `<p>Deep water drains stamina. Check your return route before entering.</p>`) +
    (swimming && walkable(shore.x, shore.z) && distance > 1 ? `<small>Shore: ${compassDirection(shore.x - hero.pp.x, shore.z - hero.pp.z)} · ~${Math.round(distance)}m straight line</small>` : "");
  if (card.innerHTML !== html) card.innerHTML = html;
  card.classList.toggle("urgent", urgent);
}
