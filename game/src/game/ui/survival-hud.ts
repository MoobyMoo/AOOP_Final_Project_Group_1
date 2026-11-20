// Thirst and hunger as Duckov-style rings (DESIGN 12; HANDOFF raid HUD: a dark disc, an open C-arc about 75% around
// opening right, 5 px wide with a soft glow; ours carry a drop and a banana). The rules and numbers are Sol's
// (core/survival.ts, core/survival-data.ts); this file only draws them, and writes the DOM only when a value changes.
// The current/max numbers sit in a small pill under each ring while the "Hunger and thirst numbers" setting is on.
import type { SurvivalState } from "../core/survival";
import { SURVIVAL, FOODS } from "../core/survival-data";
import { consumablePreview } from "../core/consumables";
import "./survival.css";

const DROP = `<path d="M37.5 22c5.4 7 8.6 11.6 8.6 15.6a8.6 8.6 0 0 1-17.2 0c0-4 3.2-8.6 8.6-15.6z" fill="#fff"/>`;
const BANANA =
  `<path d="M27 26.5c1.4 10.4 7.6 17.4 19.4 17.4 1.4 0 2.6-.6 2.6-1.7 0-.9-.8-1.3-2-1.4` +
  `-8.4-.8-12.6-6.6-14-14.6` +
  `-.3-1.3-1-2.2-2.2-2.2-1.6 0-2.9 1-3.8 2.5z" fill="#fff"/>` +
  `<path d="M27.2 26.2l-1.6-2.4" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>`;
/** thirst first, then hunger (the section 9 order: water ring at x522, energy ring at x608) */
const METERS = [
  { key: "water", label: "Thirst", glyph: DROP },
  { key: "energy", label: "Hunger", glyph: BANANA },
] as const;

function ringSvg(glyph: string) {
  const arc = `cx="37.5" cy="37.5" r="27" pathLength="100" transform="rotate(45 37.5 37.5)"`;
  return (
    `<svg viewBox="0 0 75 75" aria-hidden="true"><circle class="disc" cx="37.5" cy="37.5" r="35"/>` +
    `<circle class="track" ${arc}/><circle class="amount" ${arc}/>${glyph}</svg>`
  );
}
export function survivalHtml(): string {
  return METERS.map(
    (m) =>
      `<div class="survival-meter" data-meter="${m.key}" tabindex="0" role="meter" ` +
      `aria-label="${m.label}" aria-valuemin="0" aria-valuemax="${SURVIVAL.max}">` +
      `<small class="missing"></small>${ringSvg(m.glyph)}<b class="num"></b></div>`,
  ).join("");
}
export function updateSurvivalHud(root: HTMLElement | null, state: SurvivalState, numbers: boolean): void {
  if (!root) return;
  const key = `${state.energy.toFixed(2)}|${state.water.toFixed(2)}|${numbers}`;
  if (root.dataset.survival === key) return;
  root.dataset.survival = key;
  for (const m of METERS) {
    const element = root.querySelector<HTMLElement>(`[data-meter="${m.key}"]`);
    if (!element) continue;
    const value = state[m.key];
    const current = Math.ceil(value);
    const missing = Math.floor(SURVIVAL.max - value);
    element.setAttribute("aria-valuenow", String(current));
    element.title = `${m.label}: ${current}/${SURVIVAL.max}`;
    element.classList.toggle("low", value <= SURVIVAL.warning);
    element.style.setProperty("--arc", ((value / SURVIVAL.max) * 75).toFixed(2));
    element.querySelector("b")!.textContent = numbers ? `${current}/${SURVIVAL.max}` : "";
    element.querySelector(".missing")!.textContent = `Missing ${missing}`;
  }
}
export function consumableFacts(type: string, state: SurvivalState, hp: number, maxHp: number, modifier = 1): string {
  if (!FOODS[type]) return "";
  const preview = consumablePreview(type, state, hp, maxHp, modifier);
  // UI v6 phase 2 (less text): the rows only; "Eat it or sell it" is the card's two buttons
  const row = (label: string, restored: number, wasted: number) =>
    `<li><span>${label}</span><span class="num">+${Math.round(restored)}` +
    `${wasted >= 0.5 ? ` · ${Math.round(wasted)} unused` : ""}</span></li>`;
  return (
    row("Energy", preview.energy, preview.wastedEnergy) +
    row("Water", preview.water, preview.wastedWater) +
    (preview.healed > 0 || preview.wastedHeal > 0 ? row("Health", preview.healed, preview.wastedHeal) : "")
  );
}
