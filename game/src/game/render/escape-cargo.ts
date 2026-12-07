import * as THREE from "three";
import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { isLargeCargo } from "../loot/large-cargo";
import "./escape-cargo.css";
import { carriedWeight } from "../actors/carry";
import { carryLimit } from "../ui/equipui";
import { iconHtml } from "../ui/itemicon";
import { packCells } from "../loot/pack-cells";
import { secondary } from "../ui/loot-actions";
import { cap } from "../ui/glyphs";

let model: THREE.Group | null = null;
export function renderEscapeCargo() {
  const hero = localPlayer();
  const carrying = G.scene === "raid" && hero.alive && hero.pack.some(isLargeCargo);
  if (!carrying) { model?.removeFromParent(); return; }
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
}
export function cargoStatusHtml() {
  const hero = localPlayer();
  return `${iconHtml("launch_engine", 40)}<b>Marine engine · 36 kg</b><p>Total load ${carriedWeight(hero).toFixed(1)} / ${carryLimit().toFixed(1)} kg</p><small>No sprint · Lost if bonked · ${cap("pack")} to manage pack</small><button class="v6-btn" data-cargo-down>Set engine down</button>`;
}
export function setCargoDown(button: HTMLButtonElement) {
  const hero = localPlayer();
  const item = hero.pack.find(isLargeCargo);
  if (!item || document.querySelector(".pause6,.lv,.mv3,.mb3-page")) return;
  const i = packCells(hero).indexOf(item);
  if (i < 0) return;
  secondary("drop", { z: "pack", i });
  if (hero.pack.includes(item)) {
    button.textContent = "Repeat within 6s to confirm";
    setTimeout(() => { if (button.isConnected) button.textContent = "Set engine down"; }, 6000);
  }
}
