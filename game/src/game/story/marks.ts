// The "!" over someone with work for you (Duckov's quest-giver marker: shown while a job is on offer or ready). The
// vault's cast (story/vault.ts) and the Grove Keeper on the island (story/raid.ts) wear the same one. The giver of the
// primary purpose (story/guidance.ts Guidance.npc) gets the full mark, anyone else with work a smaller, fainter one,
// so a handoff never shows two equal destinations (the audit's G3).
import * as THREE from "three";
import type { NpcId } from "../core/quests";

const LOOK = { primary: { scale: 0.55, opacity: 1 }, secondary: { scale: 0.38, opacity: 0.55 } };
/** how far above the head socket the mark floats, and its bob (m, rad/s) */
const LIFT = 0.75;
const BOB = { amp: 0.06, rate: 3 };

const marks = new Map<NpcId, THREE.Sprite>();
let tex: THREE.CanvasTexture | null = null;
function texture() {
  if (tex) return tex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const x = c.getContext("2d")!;
  x.fillStyle = "#ff8a2a";
  x.beginPath();
  x.arc(32, 32, 26, 0, 7);
  x.fill();
  x.strokeStyle = "#24201c";
  x.lineWidth = 5;
  x.stroke();
  x.fillStyle = "#fff8ec";
  x.font = "900 42px sans-serif";
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText("!", 32, 35);
  tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
/** the one mark sprite for this NPC (named mark_<id>; the next-step checks find it by name) */
export function markOf(id: NpcId) {
  let m = marks.get(id);
  if (!m) {
    const material = new THREE.SpriteMaterial({
      map: texture(),
      depthTest: false,
      toneMapped: false,
      transparent: true,
    });
    m = new THREE.Sprite(material);
    m.scale.setScalar(LOOK.primary.scale);
    m.renderOrder = 20;
    m.name = `mark_${id}`;
    marks.set(id, m);
  }
  return m;
}
/** show it over a head (or hide it): primary = this NPC is the cue's giver */
export function poseMark(m: THREE.Sprite, head: THREE.Object3D, show: boolean, primary: boolean, time: number) {
  m.visible = show;
  if (!show) return;
  const look = primary ? LOOK.primary : LOOK.secondary;
  m.scale.setScalar(look.scale);
  (m.material as THREE.SpriteMaterial).opacity = look.opacity;
  m.userData.primary = primary;
  head.getWorldPosition(m.position);
  m.position.y += LIFT + Math.sin(time * BOB.rate) * BOB.amp;
}
