import * as THREE from "three";
import type { ContainerType } from "./containers";
type State = "unsearched" | "searched" | "empty";
const textures = new Map<string, THREE.CanvasTexture>();
function texture(type: ContainerType, state: State, color: string) {
  const key = `${type}:${state}`;
  const cached = textures.get(key); if (cached) return cached;
  const canvas = document.createElement("canvas"); canvas.width = canvas.height = 96;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#132534"; ctx.strokeStyle = state === "empty" ? "#a6b4b9" : color; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(48, 48, 42, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.beginPath();
  if (state === "empty") { ctx.moveTo(27, 47); ctx.lineTo(42, 62); ctx.lineTo(70, 32); }
  else if (["medical", "medcabinet"].includes(type)) { ctx.moveTo(48, 25); ctx.lineTo(48, 71); ctx.moveTo(25, 48); ctx.lineTo(71, 48); }
  else if (type === "ammo") for (const x of [30, 48, 66]) { ctx.moveTo(x - 5, 69); ctx.lineTo(x - 5, 37); ctx.lineTo(x, 26); ctx.lineTo(x + 5, 37); ctx.lineTo(x + 5, 69); ctx.closePath(); }
  else if (["parts", "toolbox"].includes(type)) { ctx.arc(48, 48, 13, 0, Math.PI * 2); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; ctx.moveTo(48 + Math.cos(a) * 17, 48 + Math.sin(a) * 17); ctx.lineTo(48 + Math.cos(a) * 28, 48 + Math.sin(a) * 28); } }
  else if (["food", "lunchbox"].includes(type)) { ctx.moveTo(28, 68); ctx.quadraticCurveTo(20, 30, 70, 25); ctx.quadraticCurveTo(73, 67, 28, 68); ctx.moveTo(28, 68); ctx.lineTo(60, 35); }
  else if (type === "weapon") { ctx.arc(48, 48, 20, 0, Math.PI * 2); ctx.moveTo(48, 18); ctx.lineTo(48, 78); ctx.moveTo(18, 48); ctx.lineTo(78, 48); }
  else { ctx.rect(25, 29, 46, 40); ctx.moveTo(25, 41); ctx.lineTo(71, 41); ctx.moveTo(48, 29); ctx.lineTo(48, 69); }
  ctx.stroke();
  if (state === "searched") { ctx.fillStyle = "#edcf87"; ctx.beginPath(); ctx.arc(76, 76, 10, 0, 7); ctx.fill(); }
  const result = new THREE.CanvasTexture(canvas); textures.set(key, result); return result;
}
export function containerMarker(type: ContainerType, color: string) {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture(type, "unsearched", color), transparent: true, depthTest: false }));
  sprite.scale.setScalar(.55); sprite.userData.containerMarker = { type, color, state: "unsearched" };
  return sprite;
}
export function setContainerMarkerState(marker: THREE.Object3D, state: State) {
  const data = marker.userData.containerMarker;
  if (!data || data.state === state) return;
  data.state = state;
  (marker as THREE.Sprite).material.map = texture(data.type, state, data.color);
  marker.scale.setScalar(state === "empty" ? .42 : .55);
}
