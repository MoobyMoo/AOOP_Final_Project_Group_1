// Text on the kit's models. A part named `*_label` is a quad with UVs (tools/blender/build/lib.py Asset.label; the kit
// ingest keeps its uv: world/kit_build.ts), laid out so a canvas reads upright on it. The story code draws the text.
import * as THREE from "three";

export type Ink = (x: CanvasRenderingContext2D, w: number, h: number) => void;
/** a material for a label quad: w x h pixels of `bg`, then `ink` draws on it. Lit like the model it sits on */
export function labelMat(w: number, h: number, bg: string, ink: Ink): THREE.MeshStandardMaterial {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const x = c.getContext("2d")!;
  x.fillStyle = bg;
  x.fillRect(0, 0, w, h);
  x.textAlign = "center";
  x.textBaseline = "middle";
  ink(x, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.9, metalness: 0 });
  m.addEventListener("dispose", () => t.dispose());
  return m;
}
export const MONO = '700 %px "IBM Plex Mono", monospace';
/** one line of type, centred; `font` is a CSS font with % where the pixel size goes, `size` the type's share of the
 *  height */
export const typed =
  (text: string, fg: string, font = MONO, size = 0.5): Ink =>
  (x, w, h) => {
    x.fillStyle = fg;
    x.font = font.replace("%", String(Math.round(h * size)));
    x.fillText(text, w / 2, h / 2 + 1, w * 0.94);
  };
/** put a material on a model's label quad; false if the model has no such node */
export function setLabel(root: THREE.Object3D, name: string, m: THREE.Material): boolean {
  const q = root.getObjectByName(name) as THREE.Mesh | undefined;
  if (!q?.isMesh) return false;
  q.material = m;
  q.castShadow = false;
  q.userData.ownedMaterial = true;
  return true;
}
