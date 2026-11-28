// A Banana Express return tube (world/map/exit-sites.ts): a brass tube mouth flush with the ground, which you stand on,
// and a column of green signal smoke over it, so an open tube reads from across the map like Duckov's green extraction
// beacon. Neither blocks anything: the mouth is floor and the smoke is smoke. Code-built (WORKFLOW.md rules).
import * as THREE from "three";

/** the smoke column: how many puffs, how high it climbs (u) and how fast (u/s) */
const SMOKE = { puffs: 44, height: 9, rise: 1.5, size: 2.2, color: "#7fe08c" };
/** the tube mouth's radius (u): inside the exit ring's 1.75 */
const MOUTH_R = 0.8;
const BRASS = new THREE.MeshStandardMaterial({ color: "#c79a3e", metalness: 0.55, roughness: 0.38 });
const THROAT = new THREE.MeshBasicMaterial({ color: "#1d1a14" });
let puff: THREE.PointsMaterial | null = null;
/** one soft round puff, shared by every tube (made on first use: a canvas needs the page) */
function puffMaterial() {
  if (puff) return puff;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const x = c.getContext("2d")!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.45, "rgba(255,255,255,0.55)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  puff = new THREE.PointsMaterial({
    color: SMOKE.color,
    map: new THREE.CanvasTexture(c),
    size: SMOKE.size,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
  });
  return puff;
}
const GOLDEN = 2.399963;
export type Tube = { marker: THREE.Group; smoke: THREE.Points; base: Float32Array };
/** the mouth and its smoke at a ground point (y = ground height there) */
export function buildTube(x: number, y: number, z: number): Tube {
  const marker = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.TorusGeometry(MOUTH_R, 0.12, 8, 28), BRASS);
  rim.rotation.x = -Math.PI / 2;
  rim.position.y = 0.1;
  const throat = new THREE.Mesh(new THREE.CircleGeometry(MOUTH_R - 0.05, 28), THROAT);
  throat.rotation.x = -Math.PI / 2;
  throat.position.y = 0.09;
  marker.add(rim, throat);
  marker.position.set(x, y, z);
  // each puff's fixed place in the column (a golden-angle spiral, no random draw) and its starting height
  const base = new Float32Array(SMOKE.puffs * 3);
  for (let i = 0; i < SMOKE.puffs; i++) {
    const r = 0.25 + 0.35 * ((i * 0.618) % 1);
    base[i * 3] = Math.cos(i * GOLDEN) * r;
    base[i * 3 + 1] = (i / SMOKE.puffs) * SMOKE.height;
    base[i * 3 + 2] = Math.sin(i * GOLDEN) * r;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(base), 3));
  const smoke = new THREE.Points(geo, puffMaterial());
  smoke.position.set(x, y, z);
  smoke.frustumCulled = false;
  return { marker, smoke, base };
}
/** climb and drift the puffs (allocation-free; t = seconds) */
export function stepTube(tube: Tube, t: number) {
  const pos = tube.smoke.geometry.attributes.position as THREE.BufferAttribute;
  const arr = pos.array as Float32Array;
  for (let i = 0; i < SMOKE.puffs; i++) {
    const y = (tube.base[i * 3 + 1] + t * SMOKE.rise) % SMOKE.height;
    const spread = 1 + y * 0.12;
    arr[i * 3] = tube.base[i * 3] * spread + Math.sin(y * 0.9 + i) * 0.25;
    arr[i * 3 + 1] = y;
    arr[i * 3 + 2] = tube.base[i * 3 + 2] * spread;
  }
  pos.needsUpdate = true;
}
/** an open exit's light column (Moo, 2026-11-29: "i still dont see actual extraction points"; Duckov marks its exits
 *  with a column of light): a short pillar on the site, fading out at the top, drawn additively so it never hides what
 *  stands behind it. Short on purpose: at the 45° camera a tall one south of the hero leans up the screen across them,
 *  and its top glints through the dissolved canopy; exits out of frame are the HUD pill's arrow's job. Looks only */
const BEAM = { height: 7, rTop: 0.6, rBottom: 1.1, opacity: 0.42 };
export function buildBeacon(x: number, y: number, z: number, color: string): THREE.Mesh {
  const g = new THREE.CylinderGeometry(BEAM.rTop, BEAM.rBottom, BEAM.height, 16, 6, true);
  const pos = g.getAttribute("position");
  const col = new Float32Array(pos.count * 4);
  const c = new THREE.Color(color);
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) / BEAM.height + 0.5; // 0 at the foot, 1 at the top
    col.set([c.r, c.g, c.b, (1 - t) * (1 - t)], i * 4);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 4));
  const m = new THREE.Mesh(
    g,
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: BEAM.opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  m.position.set(x, y + BEAM.height / 2, z);
  m.renderOrder = 3;
  m.frustumCulled = false;
  m.name = "exit-beacon";
  return m;
}
