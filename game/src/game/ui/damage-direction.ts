import { G } from "../core/state";
import { recentIncomingDamage } from "../core/damage-log";
import { GAME_CAMERA } from "../render/camera-data";
import "./damage-direction.css";
let indicator: HTMLElement | null = null;
let log: HTMLElement | null = null;
export function updateDamageDirection() {
  const parent = document.querySelector<HTMLElement>(".ui-ref.h3");
  if (!parent) return;
  const events = recentIncomingDamage(G.raidT);
  const latest = events.at(-1);
  if (!latest) { indicator?.remove(); log?.remove(); return; }
  if (!indicator?.isConnected) {
    indicator = document.createElement("div"); indicator.className = "damage-bearing";
    indicator.textContent = "▲"; indicator.setAttribute("aria-label", "Incoming damage direction");
    parent.appendChild(indicator);
  }
  if (!log?.isConnected) {
    log = document.createElement("aside"); log.className = "damage-recent"; parent.appendChild(log);
  }
  const yaw = GAME_CAMERA.yaw * Math.PI / 180;
  const dx = -latest.awayX, dz = -latest.awayZ;
  const up = -dx * Math.sin(yaw) - dz * Math.cos(yaw);
  const right = dx * Math.cos(yaw) - dz * Math.sin(yaw);
  const angle = Math.atan2(right, up) * 180 / Math.PI;
  indicator.style.transform = `translate(-50%,-50%) rotate(${angle}deg) translateY(-140px)`;
  indicator.style.opacity = String(Math.max(0, 1 - (G.raidT - latest.time) / 2));
  const text = "Recent damage\n" + events.slice(-3).reverse().map((entry) =>
    `${Math.ceil(entry.amount)} · ${entry.source.replace(/_/g, " ")} · ${Math.floor(G.raidT - entry.time)}s ago`).join("\n");
  if (log.textContent !== text) log.textContent = text;
}
