// World kit: code-built props and foliage in the bright look (moved out of src/look/main.ts for G1).
// Every builder returns a Group/Mesh positioned at the origin; callers place it. Randomness uses the shared seeded rng.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mat } from "../render/shading";
import { rnd, rr, V } from "../core/rng";
import { vnoise } from "./noise";
function withPos<T extends THREE.Object3D>(m: T, p: THREE.Vector3) {
  m.position.copy(p);
  return m;
}
/** a soft lumpy blob with a dark saturated underside and a lit top (vertex colours) */
function smoothBlob(r: number, dark: string, lit: string) {
  const g = new THREE.SphereGeometry(r, 14, 10),
    p = g.attributes.position as THREE.BufferAttribute,
    col = new Float32Array(p.count * 3);
  const cd = new THREE.Color(dark),
    cl = new THREE.Color(lit),
    c = new THREE.Color(),
    off = rr(0, 100);
  for (let i = 0; i < p.count; i++) {
    const v = V(p.getX(i), p.getY(i), p.getZ(i)),
      n = 1 + (vnoise(v.x * 2.2 + off, v.z * 2.2 + v.y * 1.7) - 0.5) * 0.28;
    v.multiplyScalar(n);
    p.setXYZ(i, v.x, v.y, v.z);
    c.copy(cd).lerp(cl, THREE.MathUtils.smoothstep(v.y / r, -0.6, 0.8));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return new THREE.Mesh(g, mat("#ffffff", { vc: true, rim: 0.55, rough: 0.85 }));
}
export function bush(s = 1) {
  const g = new THREE.Group(),
    n = 2 + Math.floor(rnd() * 2);
  for (let i = 0; i < n; i++) {
    const r = (i === 0 ? rr(0.85, 1.1) : rr(0.45, 0.7)) * s,
      b = smoothBlob(r, "#2f4a22", rnd() < 0.5 ? "#6f9a3a" : "#7aa845");
    b.position.set(i === 0 ? 0 : rr(-0.9, 0.9) * s, r * 0.7, i === 0 ? 0 : rr(-0.9, 0.9) * s);
    b.scale.set(rr(1, 1.3), 0.8, rr(0.9, 1.2));
    g.add(b);
  }
  return g;
}
export function rock(s = 1) {
  // rounded boulder with a moss blanket over the top
  const g = new THREE.Group(),
    r = smoothBlob(s, "#857b6a", "#c2b49c");
  r.scale.y = rr(0.5, 0.75);
  r.position.y = s * 0.2;
  g.add(r);
  const moss = smoothBlob(s * 0.8, "#4a7232", "#7aa845");
  moss.scale.set(1.1, 0.18, 1.0);
  moss.position.set(s * 0.1, s * 0.55 * r.scale.y + s * 0.12, -s * 0.1);
  g.add(moss);
  return g;
}
export function crate(kind: "wood" | "gold" = "wood") {
  const g = new THREE.Group(),
    base = kind === "gold" ? "#d9a63a" : "#a8763f",
    trim = kind === "gold" ? "#8a5a1a" : "#6e4a28";
  g.add(withPos(new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.8, 0.8), mat(base, { rough: 0.8 })), V(0, 0.4, 0)));
  for (const y of [0.12, 0.68])
    g.add(withPos(new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.1, 0.84), mat(trim)), V(0, y, 0)));
  for (const x of [-0.5, 0.5])
    g.add(withPos(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.82, 0.84), mat(trim)), V(x, 0.4, 0)));
  if (kind === "gold") {
    // loot reads at a glance: warm glow + a light shaft
    g.add(
      withPos(
        new THREE.Mesh(
          new THREE.BoxGeometry(0.22, 0.2, 0.06),
          mat("#fff1a0", { emissive: "#ffd84a", ei: 2.5, rough: 0.3 }),
        ),
        V(0, 0.42, 0.42),
      ),
    );
    const gc = document.createElement("canvas");
    gc.width = 4;
    gc.height = 64;
    {
      const x = gc.getContext("2d")!,
        gr = x.createLinearGradient(0, 0, 0, 64);
      gr.addColorStop(0, "#000");
      gr.addColorStop(1, "#fff");
      x.fillStyle = gr;
      x.fillRect(0, 0, 4, 64);
    }
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.35, 0.6, 6, 16, 1, true),
      new THREE.MeshBasicMaterial({
        color: "#ffd84a",
        alphaMap: new THREE.CanvasTexture(gc),
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    beam.position.y = 3;
    g.add(beam);
    beam.castShadow = false;
  }
  return g;
}
const STONE = ["#b3a68f", "#bdb098", "#a89b84", "#c4b79f"];
export function ruinBlock(w: number, h: number, d: number) {
  const m = new THREE.Mesh(
    new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.12),
    mat(STONE[Math.floor(rnd() * 4)], { rim: 0.25, rough: 0.9 }),
  );
  m.rotation.y = rr(-0.04, 0.04);
  return m;
}
