// Uncle Barney's arrow over the thing to use, and the pointer at the screen's edge when that thing is off screen
// (story/tutorial.ts sets the target each step; split from it, never lost 2026-11-28).
import * as THREE from "three";
import { G } from "../core/state";

let arrow: THREE.Group | null = null;
// ---------------------------------------------------------------- the arrow over the thing to use
export type ArrowTarget = { x: number; y: number; z: number; name: string };
export function arrowAt(target: ArrowTarget | null) {
  edgePointer(target);
  if (!target) {
    if (arrow) arrow.visible = false;
    return;
  }
  if (!arrow) {
    arrow = new THREE.Group();
    arrow.name = "tut_arrow";
    // drawn over everything and half again as big (never lost, 2026-11-28: at the 45 degree camera the old arrow sat
    // off the top of the screen over the pod, or hidden in it)
    const m = new THREE.MeshBasicMaterial({
      color: new THREE.Color("#ff8a2a").multiplyScalar(1.4),
      toneMapped: false,
      depthTest: false,
      depthWrite: false,
    });
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.6, 4), m);
    cone.rotation.x = Math.PI;
    arrow.add(cone);
    const stem = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 0.16), m);
    stem.position.y = 0.5;
    arrow.add(stem);
    arrow.renderOrder = 10;
    for (const c of arrow.children) c.renderOrder = 10;
    arrow.scale.setScalar(2);
  }
  if (arrow.parent !== G.stage.scene) G.stage.scene.add(arrow);
  arrow.visible = true;
  arrow.position.set(target.x, target.y + 0.35 + Math.sin(G.time * 4) * 0.18, target.z);
  arrow.rotation.y += 0.04;
}
/** the way to a target that is off the screen or at its very edge: an orange pointer at the edge, turned toward it,
 *  with the thing's name (never lost, 2026-11-28: at the 45 degree camera the Banana Express sits above the top of the
 *  screen from most of the vault, and a stranger saw no arrow at all). Kept inside the HUD's corners */
let edge: HTMLDivElement | null = null;
const EDGE_IN = 0.86; // the share of the half-screen the pointer stays inside
const toScreen = new THREE.Vector3();
function edgePointer(target: ArrowTarget | null) {
  const p = target ? toScreen.set(target.x, target.y, target.z).project(G.stage.camera) : null;
  const behind = !!p && p.z > 1;
  const off = !!p && (behind || Math.abs(p.x) > EDGE_IN || Math.abs(p.y) > EDGE_IN);
  if (!target || !p || !off) {
    edge?.classList.remove("on");
    return;
  }
  if (!edge) {
    edge = document.createElement("div");
    edge.className = "tut-edge";
    edge.innerHTML =
      `<i><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h12M12 6l6 6-6 6" fill="none" ` +
      `stroke="#fff8ec" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg></i><span></span>`;
    document.body.appendChild(edge);
  }
  let x = behind ? -p.x : p.x,
    y = behind ? -p.y : p.y;
  const k = EDGE_IN / Math.max(Math.abs(x), Math.abs(y), 1e-6);
  x *= k;
  y *= k;
  const a = Math.atan2(-y, x);
  edge.style.transform = `translate(${((x + 1) / 2) * innerWidth}px,${((1 - y) / 2) * innerHeight}px)`;
  edge.querySelector("i")!.style.transform = `rotate(${a.toFixed(2)}rad)`;
  edge.querySelector("span")!.textContent = target.name;
  edge.classList.add("on");
}
