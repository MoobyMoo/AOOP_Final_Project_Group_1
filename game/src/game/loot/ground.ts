// Items on the ground as their own models (G1.5 row 04+). Moo: "they shouldn't be like pngs, they should drop like
// real assets". Sources and choices:
//  - POLISH_FINDINGS 1: Duckov's pickup shows the item's own graphic. A drop throws it along the aim, +-22.5 deg,
//    at 1.5-3 horizontal and 2.5 vertical, rotation frozen; the physics comes off after 3 s (6 s when it is still
//    falling). Procedural loot skips the throw: it is placed at rest with a random yaw. Pickup is manual (E), one
//    selected item.
//  - POLISH_FINDINGS 13: our own dark 1.5-2 px silhouette for readability, a warm rim (1, 0.85, 0.25) on the selected
//    one, a small contact shade, the item itself lit like the world. No rarity beams: the silhouette itself takes the
//    item's tier colour from Standard (q2) up (loot/tiers.ts; Duckov tints the icon glow by display quality), so a
//    good find reads on the ground without a light column.
// Models: the 40 Blender item GLBs (public/models/items, the icon set's meshes), the wearable meshes
// (actors/wearables.ts) for gear that has no item GLB, the gun GLB for a gun. Small items are shown larger than life
// (longest side at least 0.42 u) so a 14 cm ammo box still reads from the gameplay camera. Every model is pooled: one
// merged item mesh, one outline hull and one shade per pickup (3 draw calls), reused when picked up.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { G } from "../core/state";
import { groundHeight, meshHeightMax } from "../world/terrain-height";
import { walkable } from "../world/grid-core";
import { baseId, hasWearable } from "../actors/wearables";
import { MODEL_LIKE } from "./attachments";
import { gunId } from "../combat/guns";
import { itemDef } from "./items";
import { tierOf } from "./tiers";
import { GLBS, GUN_GLBS, RAW, groundHooks, template } from "./ground-models";

/** loot ids -> item GLB names (the icon set's short names; ui/itemicon.ts uses the same) */
const ALIAS: Record<string, string> = {
  banana: "bunch",
  vine_rope: "rope",
  golden_banana: "golden",
  honey_pot: "honey",
  old_gear: "gear",
  sunset_mango: "mango",
  brass_compass: "compass",
  banana_idol: "idol",
  vine_key: "key",
  ammo45: "ammo",
  factory_parts: "machine_parts",
  plantation_seal: "radio_key",
  oar: "plank",
  note_bottle_80: "bottle_note",
  note_bottle_81: "bottle_note",
  note_bottle_82: "bottle_note",
  note_alien_voucher: "voucher", // the story bible's plants (tools/items/models_story.py)
  ...MODEL_LIKE,
};
/** POLISH_FINDINGS 1 / 13 numbers */
const THROW = { hMin: 1.5, hMax: 3, up: 2.5, spread: Math.PI / 8, gravity: 9.81, physicsOff: 3, recover: 6 };
export const PICK_REACH = 1.35;
let loading: Promise<void> | null = null;
/** the outline hull: back faces pushed out along smooth normals by a fixed number of screen pixels */
const HULL_U = { uRes: { value: new THREE.Vector2(1920, 1080) } };
function hullMaterial(color: string, px: number, opacity = 1) {
  const m = new THREE.MeshBasicMaterial({
    color,
    side: THREE.BackSide,
    transparent: opacity < 1,
    opacity,
    depthWrite: opacity >= 1,
    toneMapped: false,
  });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, HULL_U, { uPx: { value: px } });
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nuniform vec2 uRes;\nuniform float uPx;")
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
  { vec4 cn = projectionMatrix * vec4(normalize(normalMatrix * normal), 0.0);
    vec2 d = cn.xy; float l = length(d); if (l > 1e-5) gl_Position.xy += d / l * uPx * 2.0 / uRes * gl_Position.w; }`,
      );
  };
  m.customProgramCacheKey = () => `hull${px}`;
  return m;
}
let DARK: THREE.Material | null = null,
  WARM: THREE.Material | null = null,
  SHADE: THREE.MeshBasicMaterial | null = null;
const SHADE_GEO = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
function shadeMaterial() {
  if (SHADE) return SHADE;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const x = c.getContext("2d")!,
    g = x.createRadialGradient(32, 32, 2, 32, 32, 31);
  g.addColorStop(0, "rgba(0,0,0,0.62)");
  g.addColorStop(0.45, "rgba(0,0,0,0.38)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  return (SHADE = new THREE.MeshBasicMaterial({
    map: t,
    color: "#1a1408",
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  }));
}

/** load the item GLBs once (raid start; the wearables come with the characters) */
export function preloadGroundItems(base = `${import.meta.env.BASE_URL}models/items/`): Promise<void> {
  loading ??= Promise.all([
    ...GLBS.map((n) =>
      new GLTFLoader().loadAsync(`${base}${n}.glb`).then(
        (g) => {
          RAW.set(n, g.scene);
        },
        () => undefined,
      ),
    ),
    ...GUN_GLBS.map((n) =>
      new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/guns/${n}.glb`).then(
        (g) => {
          RAW.set(n, gunOnGround(g.scene));
        },
        () => undefined,
      ),
    ),
    new GLTFLoader()
      .loadAsync(`${import.meta.env.BASE_URL}models/attachments.glb`)
      .then(addAttachments, () => undefined),
  ]).then(() => undefined);
  return loading;
}
/** Kingpin-palette models (the attachments, the kit guns) on the ground. Their colour lives in the palette texture and
 *  the item material is vertex colour only, so each vertex takes its palette texel times its COLOR_0 (ambient
 *  occlusion on the attachments, tint x occlusion on the kit guns: all three channels count). */
const PX = new Map<unknown, { d: Uint8ClampedArray; w: number; h: number } | null>();
function pixels(img: unknown) {
  if (PX.has(img)) return PX.get(img)!;
  let out: { d: Uint8ClampedArray; w: number; h: number } | null = null;
  try {
    const im = img as { width: number; height: number },
      c = document.createElement("canvas");
    c.width = im.width;
    c.height = im.height;
    const x = c.getContext("2d")!;
    x.drawImage(img as CanvasImageSource, 0, 0);
    out = { d: x.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height };
  } catch {
    out = null;
  }
  PX.set(img, out);
  return out;
}
function bakePalette(node: THREE.Object3D) {
  const col = new THREE.Color();
  node.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const src = m.material as THREE.MeshStandardMaterial,
      geo = m.geometry.clone(),
      n = geo.getAttribute("position").count;
    const vc = geo.getAttribute("color"),
      uv = geo.getAttribute("uv"),
      tex = src.map ? pixels(src.map.image) : null,
      c3 = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      if (tex && uv) {
        const u = Math.min(tex.w - 1, Math.max(0, Math.floor((((uv.getX(i) % 1) + 1) % 1) * tex.w))),
          v = Math.min(tex.h - 1, Math.max(0, Math.floor((((uv.getY(i) % 1) + 1) % 1) * tex.h))),
          k = (v * tex.w + u) * 4;
        col.setRGB(tex.d[k] / 255, tex.d[k + 1] / 255, tex.d[k + 2] / 255, THREE.SRGBColorSpace);
      } else col.copy(src.emissive && src.emissive.getHex() ? src.emissive : src.color);
      c3.set(vc ? [col.r * vc.getX(i), col.g * vc.getY(i), col.b * vc.getZ(i)] : [col.r, col.g, col.b], i * 3);
    }
    geo.setAttribute("color", new THREE.BufferAttribute(c3, 3));
    m.geometry = geo;
    m.material = new THREE.MeshStandardMaterial({ roughness: src.map ? 0.45 : 0.3, metalness: src.map ? 0.25 : 0 });
  });
  return node;
}
/** gun attachments (attachments.glb, one root node per id) */
function addAttachments(g: { scene: THREE.Object3D }) {
  for (const top of g.scene.children) {
    if (!/^att_[a-z0-9_]+$/.test(top.name)) continue;
    const node = top.clone(true);
    node.position.set(0, 0, 0);
    node.quaternion.identity();
    RAW.set(top.name, bakePalette(node));
  }
}
/** a kit gun: rolled a quarter turn about its bore, so it lies on its ejection side with the show side up */
function gunOnGround(scene: THREE.Object3D) {
  const lay = new THREE.Group();
  lay.add(bakePalette(scene));
  scene.rotation.z = -Math.PI / 2;
  return lay;
}

/** which model an item shows: an item GLB, a wearable mesh, or the fallback crate-pack */
function modelKey(item: string) {
  const id = baseId(item) ?? item,
    glb = ALIAS[id] ?? id;
  if (RAW.has(glb)) return "glb:" + glb; // the kit guns land here (GUN_GLBS, palette-baked, on their side)
  const gid = gunId(item);
  if (gid && groundHooks.gunModel) return "gun:" + gid; // a gun whose GLB is missing: its in-hand model
  if (hasWearable(id)) return "wear:" + id;
  return "glb:bunch";
}

// ---------------------------------------------------------------- pooled instances
const pool = new Map<string, THREE.Group[]>();
/** a ground model for an item: the item, its dark silhouette, its warm selection rim (hidden) and its contact shade */
export function takeModel(item: string): { obj: THREE.Group; key: string } {
  const key = modelKey(item),
    free = pool.get(key);
  const reuse = free?.pop();
  if (reuse) {
    reuse.visible = true;
    (reuse.userData.warm as THREE.Object3D).visible = false;
    reuse.scale.setScalar(1);
    (reuse.userData.dark as THREE.Mesh).material = rimFor(item);
    return { obj: reuse, key };
  }
  const t = template(key),
    g = new THREE.Group();
  g.name = "pickup:" + key;
  const body = new THREE.Group();
  g.add(body);
  for (const m of t.meshes) {
    const mesh = new THREE.Mesh(m.geo, m.mat);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    body.add(mesh);
  }
  DARK ??= hullMaterial("#1d1409", 1.75);
  WARM ??= hullMaterial("#ffd940", 4.2, 0.9);
  const dark = new THREE.Mesh(t.hull, rimFor(item)),
    warm = new THREE.Mesh(t.hull, WARM);
  dark.renderOrder = 1;
  warm.renderOrder = 0;
  warm.visible = false;
  body.add(dark, warm);
  const shade = new THREE.Mesh(SHADE_GEO, shadeMaterial());
  shade.scale.set(t.foot * 1.35 + 0.25, 1, t.foot * 1.35 + 0.25);
  shade.renderOrder = -1;
  g.add(shade);
  g.userData = { body, warm, dark, shade, foot: t.foot, h: t.h };
  return { obj: g, key };
}
/** the silhouette: the shared dark one, or (from Standard up) a slightly wider one in the item's tier colour */
const RIMS = new Map<string, THREE.Material>();
function rimFor(item: string): THREE.Material {
  DARK ??= hullMaterial("#1d1409", 1.75);
  const t = tierOf(itemDef(item).rarity);
  if (t.q < 2) return DARK;
  let m = RIMS.get(t.key);
  if (!m) {
    m = hullMaterial(t.color, 2.4);
    RIMS.set(t.key, m);
  }
  return m;
}
export function releaseModel(obj: THREE.Object3D, key: string) {
  obj.visible = false;
  obj.removeFromParent();
  (pool.get(key) ?? pool.set(key, []).get(key)!).push(obj as THREE.Group);
}

// ---------------------------------------------------------------- the throw (Duckov's ItemExtensions numbers)
const tmp = new THREE.Vector3();
/** start a pickup's flight: aim = the direction it goes (radians, world yaw: x = sin, z = cos), +-22.5 deg */
export function throwVelocity(aim: number, rng: () => number) {
  const a = aim + (rng() * 2 - 1) * THROW.spread,
    h = THROW.hMin + rng() * (THROW.hMax - THROW.hMin);
  return new THREE.Vector3(Math.sin(a) * h, THROW.up, Math.cos(a) * h);
}
/** one physics step for a thrown pickup. Returns true while it still moves */
export function stepThrow(
  p: { p: THREE.Vector3; v?: THREE.Vector3; landed: boolean; t: number; land?: number },
  dt: number,
) {
  if (!p.v) return false;
  const v = p.v;
  if (!p.landed) {
    v.y -= THROW.gravity * dt;
    const nx = p.p.x + v.x * dt,
      nz = p.p.z + v.z * dt;
    // a wall or a collider stops it sideways (it drops where it hit, on the near side)
    if (walkable(nx, nz)) {
      p.p.x = nx;
      p.p.z = nz;
    } else {
      v.x *= -0.15;
      v.z *= -0.15;
    }
    p.p.y += v.y * dt;
    const gy = groundHeight(p.p.x, p.p.z);
    if (p.p.y <= gy) {
      p.p.y = gy;
      p.landed = true;
      p.land = 0;
      v.y = 0;
    }
    if (p.t > THROW.recover) {
      p.p.y = gy;
      p.landed = true;
      p.land = 0;
    } // Duckov's fall recovery: put it on the ground
  } else {
    // no bounce, no spin: it skids a little and stops (the physics comes off at 3 s either way)
    const k = Math.exp(-14 * dt);
    v.x *= k;
    v.z *= k;
    const nx = p.p.x + v.x * dt,
      nz = p.p.z + v.z * dt;
    if (walkable(nx, nz)) {
      p.p.x = nx;
      p.p.z = nz;
    }
    p.p.y = groundHeight(p.p.x, p.p.z);
    if (Math.hypot(v.x, v.z) < 0.04 || p.t > THROW.physicsOff) {
      p.v = undefined;
      return false;
    }
  }
  return true;
}
/** pose a pickup's model from its state: position, landing squash, shade on the drawn ground, selection rim */
export function poseModel(
  obj: THREE.Object3D,
  p: THREE.Vector3,
  landT: number | undefined,
  selected: boolean,
  dt: number,
) {
  const u = obj.userData as { body: THREE.Object3D; warm: THREE.Object3D; shade: THREE.Mesh; foot: number; h: number };
  obj.position.set(p.x, 0, p.z);
  u.body.position.y = p.y;
  if (landT !== undefined && landT < 0.18) {
    const k = Math.sin((landT / 0.18) * Math.PI) * 0.16;
    u.body.scale.set(1 + k * 0.5, 1 - k, 1 + k * 0.5);
  } else u.body.scale.set(1, 1, 1);
  // resting on top of something (a crate, a barrel: loose finds) the shade lies on that top, not on the ground below
  const onTop = landT !== undefined && p.y - groundHeight(p.x, p.z) > 0.15;
  const gy = onTop ? p.y - 0.035 : meshHeightMax(p.x, p.z, Math.min(0.45, u.foot * 0.5)),
    air = onTop ? 0 : Math.max(0, p.y - groundHeight(p.x, p.z));
  u.shade.position.y = gy + 0.045;
  (u.shade.material as THREE.Material).opacity = 1;
  const s = (u.foot * 1.35 + 0.25) * (1 + air * 0.35);
  u.shade.scale.set(s, 1, s);
  u.shade.visible = air < 2.5;
  u.warm.visible = selected;
  void dt;
  void tmp;
}
/** keep the outline width in pixels when the canvas resizes */
export function hullResolution(w: number, h: number) {
  HULL_U.uRes.value.set(w, h);
}
void G;
