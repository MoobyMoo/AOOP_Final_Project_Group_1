import * as THREE from "three";
import { G } from "../core/state";
import { nightBlend, worldClockLabel, worldClock } from "../core/world-clock";
import "./day-night.css";
let base: { sun: number; sunColor: THREE.Color; hemi: number; sky: THREE.Color; ground: THREE.Color; bounce: number } | null = null;
const scenes = new WeakMap<THREE.Scene, { background: THREE.Color | null; fog: THREE.Color | null }>();
const moon = new THREE.Color("#7795cf"), sky = new THREE.Color("#627bb8"), ground = new THREE.Color("#1a2535");
let label: HTMLElement | null = null;
export function renderDayNight() {
  const stage = G.stage;
  base ??= { sun: stage.sun.intensity, sunColor: stage.sun.color.clone(), hemi: stage.hemi.intensity,
    sky: stage.hemi.color.clone(), ground: stage.hemi.groundColor.clone(), bounce: stage.bounce.intensity };
  if (!scenes.has(stage.scene)) scenes.set(stage.scene, {
    background: stage.scene.background instanceof THREE.Color ? stage.scene.background.clone() : null,
    fog: stage.scene.fog && "color" in stage.scene.fog ? stage.scene.fog.color.clone() : null,
  });
  const saved = scenes.get(stage.scene)!;
  const amount = G.scene === "raid" ? nightBlend() : 0;
  stage.sun.intensity = base.sun * (1 - amount * .85); stage.sun.color.copy(base.sunColor).lerp(moon, amount);
  stage.hemi.intensity = base.hemi * (1 - amount * .45); stage.hemi.color.copy(base.sky).lerp(sky, amount);
  stage.hemi.groundColor.copy(base.ground).lerp(ground, amount); stage.bounce.intensity = base.bounce * (1 - amount * .8);
  if (saved.background && stage.scene.background instanceof THREE.Color) stage.scene.background.copy(saved.background).lerp(ground, amount);
  if (saved.fog && stage.scene.fog) stage.scene.fog.color.copy(saved.fog).lerp(ground, amount);
  const parent = document.querySelector<HTMLElement>(".ui-ref.h3");
  if (G.scene !== "raid" || !parent || !worldClock.enabled) { label?.remove(); return; }
  if (!label?.isConnected) { label = document.createElement("aside"); label.className = "world-time"; parent.appendChild(label); }
  const text = worldClockLabel(); if (label.textContent !== text) label.textContent = text;
}
