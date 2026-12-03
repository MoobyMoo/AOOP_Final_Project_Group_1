import * as THREE from "three";
import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { isLargeCargo } from "../loot/large-cargo";
import "./escape-cargo.css";

let model: THREE.Group | null = null;
let label: HTMLElement | null = null;
export function renderEscapeCargo() {
  const hero = localPlayer();
  const carrying = G.scene === "raid" && hero.alive && hero.pack.some(isLargeCargo);
  if (!carrying) { model?.removeFromParent(); label?.remove(); return; }
  if (!model) {
    model = new THREE.Group();
    const casing = new THREE.MeshStandardMaterial({ color: "#697b81", roughness: 0.8 });
    const strap = new THREE.MeshStandardMaterial({ color: "#caab62", roughness: 0.9 });
    const engine = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.38, 0.3), casing);
    engine.castShadow = true; model.add(engine);
    for (const x of [-0.13, 0.13]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.41, 0.32), strap);
      band.position.x = x; model.add(band);
    }
    model.position.set(0, 0.8, 0.25);
  }
  if (model.parent !== hero.rig.root) hero.rig.root.add(model);
  const parent = document.querySelector(".ui-ref.h3");
  if (parent && !label?.isConnected) {
    label = document.createElement("aside"); label.className = "escape-cargo-label";
    label.textContent = "Marine engine · 36 kg · No sprint · Not protected by the pouch";
    parent.appendChild(label);
  }
}
