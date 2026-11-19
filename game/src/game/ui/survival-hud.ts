import type { SurvivalState } from "../core/survival";
import { SURVIVAL, FOODS } from "../core/survival-data";
import { consumablePreview } from "../core/consumables";
import "./survival.css";

export function survivalHtml(): string {
  return ["energy", "water"].map((meter) =>
    `<div class="survival-meter" data-meter="${meter}" tabindex="0" role="meter" ` +
    `aria-label="${meter}" aria-valuemin="0" aria-valuemax="${SURVIVAL.max}">` +
    `<small class="missing"></small><span>${meter === "energy" ? "Energy" : "Water"}</span>` +
    `<svg viewBox="0 0 44 44" aria-hidden="true">` +
    `<circle cx="22" cy="22" r="18"/><circle class="amount" cx="22" cy="22" r="18" pathLength="100"/>` +
    `</svg><b></b></div>`
  ).join("");
}
export function updateSurvivalHud(root: HTMLElement | null, state: SurvivalState, numbers: boolean): void {
  if (!root) return;
  const key = `${state.energy.toFixed(2)}|${state.water.toFixed(2)}|${numbers}`;
  if (root.dataset.survival === key) return;
  root.dataset.survival = key;
  for (const meter of ["energy", "water"] as const) {
    const element = root.querySelector<HTMLElement>(`[data-meter="${meter}"]`);
    if (!element) continue;
    const current = Math.ceil(state[meter]);
    const missing = Math.floor(SURVIVAL.max - state[meter]);
    element.setAttribute("aria-valuenow", String(current));
    element.title = `${meter}: ${current}/${SURVIVAL.max}; missing ${missing}`;
    element.classList.toggle("low", state[meter] <= SURVIVAL.warning);
    element.style.setProperty("--supply", String(state[meter]));
    element.querySelector("b")!.textContent = numbers ? `${current}/${SURVIVAL.max}` : "";
    element.querySelector(".missing")!.textContent = `Missing ${missing}`;
  }
}
export function consumableFacts(type: string, state: SurvivalState, hp: number, maxHp: number, modifier = 1): string {
  if (!FOODS[type]) return "";
  const preview = consumablePreview(type, state, hp, maxHp, modifier);
  const row = (label: string, restored: number, wasted: number) =>
    `<li><span>${label}</span><span>+${restored.toFixed(1)}, unused ${wasted.toFixed(1)}</span></li>`;
  return row("Energy", preview.energy, preview.wastedEnergy) + row("Water", preview.water, preview.wastedWater) +
    row("Health", preview.healed, preview.wastedHeal) +
    `<li><span>Choice</span><span>Eat it or sell it. Bananas are power.</span></li>`;
}
