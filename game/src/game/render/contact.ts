// The soft contact shade under characters, animals and ground loot (FINDINGS must-have "Ground Contact Shadows").
// Look v2: ?blob= scales its firmness; with the flag set, animals get one too (they had none).
import * as THREE from "three";

const QS = new URLSearchParams(location.search);
/** firmness of every contact shade (1 = as authored) */
export const CONTACT_K = Number(QS.get("blob") ?? 1);
/** look v2 extras that the flag turns on: a shade under animals */
export const CONTACT_EXTRAS = QS.has("blob");

let blobT: THREE.Texture | null = null;
function blobTex() {
  if (blobT) return blobT;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const x = c.getContext("2d")!;
  const g = x.createRadialGradient(32, 32, 2, 32, 32, 32);
  g.addColorStop(0, "rgba(20,14,10,0.9)");
  g.addColorStop(1, "rgba(20,14,10,0)");
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  blobT = new THREE.CanvasTexture(c);
  return blobT;
}
/** a flat round shade of this radius (u), lying just over the ground */
export function contactBlob(radius: number, opacity = 0.55) {
  const blob = new THREE.Mesh(
    new THREE.CircleGeometry(radius, 24),
    new THREE.MeshBasicMaterial({
      map: blobTex(),
      transparent: true,
      depthWrite: false,
      opacity: Math.min(1, opacity * CONTACT_K),
    }),
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.02;
  return blob;
}
