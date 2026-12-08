import * as THREE from "three";
import type { ContainerType } from "./containers";
type State = "unsearched" | "searched" | "empty";
const textures = new Map<string, THREE.CanvasTexture>();
const badgeGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const badgeMaterials = new Map<ContainerType, THREE.MeshBasicMaterial>();
/** A physical lid emblem stays part of the box, including when its floating marker is hidden. */
export function addContainerEmblem(root: THREE.Object3D, type: ContainerType, color: string) {
  const box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3());
  const at = box.getCenter(new THREE.Vector3()); at.y = box.max.y + .025;
  const material = badgeMaterials.get(type) ?? new THREE.MeshBasicMaterial({ map: texture(type, "unsearched", color), transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1 });
  badgeMaterials.set(type, material);
  const badge = new THREE.Mesh(badgeGeometry, material); badge.name = `supply-emblem:${type}`;
  badge.position.copy(root.worldToLocal(at));
  badge.scale.setScalar(Math.max(.2, Math.min(.65, size.x * .65, size.z * .65)));
  root.add(badge);
}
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
