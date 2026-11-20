// Loading the structures kit (code-health D, split from world/kit_build.ts): each group's GLB from
// public/models/build/, its vertex colours normalised and re-graded to the L3 palette (GRADE), and turned into
// KitPieces and part nodes by asset(); builders in kit_build.ts call it after preloadBuild().
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { KitPiece, MatId } from "../contracts";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { kitMaterial } from "./kitutil";

export type Built = { pieces: KitPiece[]; parts: Record<string, THREE.Object3D> };
type Meta = { footprint: number; blocksMove: boolean; blocksShot: boolean; tall: boolean; glow: number; tris: number };
type Src = { name: string; meta: Meta; statics: { geo: THREE.BufferGeometry; mat: MatId }[]; nodes: THREE.Object3D[] };
const BUILD_GROUPS = [
  "loot",
  "camp",
  "walls",
  "ruins",
  "landmarks",
  "traversal",
  "bunker",
  "containers",
  "projectiles",
  "vault",
  "factions",
  "story",
  "boss",
] as const;
export const LIB = new Map<string, Src>();
let loading: Promise<void> | null = null;
/** position + normal + colour only, non-indexed (what mergePieces expects), colours as float RGB */
export function normalise(
  geo: THREE.BufferGeometry,
  mat: MatId,
  glow: number,
  m?: THREE.Matrix4,
  keepIndex = false,
  keepUv = false,
) {
  const g = geo.index && !keepIndex ? geo.toNonIndexed() : geo.clone();
  for (const k of Object.keys(g.attributes))
    if (k !== "position" && k !== "normal" && k !== "color" && !(keepUv && k === "uv")) g.deleteAttribute(k);
  const c = g.attributes.color as THREE.BufferAttribute | undefined,
    n = g.attributes.position.count,
    col = new Float32Array(n * 3),
    k = mat === "emissive" ? glow : 1;
  for (let i = 0; i < n; i++) {
    col[i * 3] = (c ? c.getX(i) : 1) * k;
    col[i * 3 + 1] = (c ? c.getY(i) : 1) * k;
    col[i * 3 + 2] = (c ? c.getZ(i) : 1) * k;
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  if (m) g.applyMatrix4(m);
  return g;
}
// Prop grade (G1.5 council fix round, track C): the judges found the wooden crates and barrels in the driftwood's and
// the cave floor's brown (g01, g11), and every prop showroom-clean. At load, in code (the models are untouched):
//  - crates step warmer and a little lighter, barrels redder, so loot and cover part from pale driftwood and dark rock
//  - loose props get light ageing: a grimy foot (darker over the bottom 0.35 u, a baked contact tone that also seats
//    them) and a per-asset value wobble, so a stack of crates isn't one swatch
type Grade = { h?: number; hk?: number; s?: number; l?: number };
const GRADE: Record<string, Grade> = {
  // wood crates rich and a touch deep (they sat on light dirt and paths at 1.1; ground-tune pass): amber, not tan
  crate_wood: { h: 0.075, hk: 0.5, s: 1.4, l: 0.9 },
  crate_wood_b: { h: 0.075, hk: 0.5, s: 1.4, l: 0.9 },
  crate_stack: { h: 0.075, hk: 0.4, s: 1.25, l: 1.0 },
  // loot containers carry the richest colour in the scene, so they read off sunlit grass and dirt alike (ground-tune
  // pass)
  ...Object.fromEntries(
    [
      "cont_weapon",
      "cont_food",
      "cont_ammo",
      "cont_parts",
      "cont_medical",
      "cont_lunchbox",
      "cont_toolbox",
      "cont_medcabinet",
      "cont_safe",
      "cont_trash",
      "cont_sack",
      "cont_jacket",
      "crate_green",
      "crate_gold",
    ].map((k) => [k, { s: 1.45, l: 0.85 }]),
  ),
  barrel_wood: { h: 0.035, hk: 0.45, s: 1.25, l: 1.04 },
  barrel_rust: { s: 1.15 },
  barrel_teal: { s: 1.1 },
};
const AGED =
  /^(crate_|barrel_|sack|ammo_box|banana_stash|satchel|bedroll|log_bench|cart|wheelbarrow|toolbox|lockbox|crate)/;
const hsl = { h: 0, s: 0, l: 0 },
  gc = new THREE.Color();
function grade(g: THREE.BufferGeometry, name: string, local: boolean) {
  const gr = GRADE[name],
    aged = local && AGED.test(name);
  if (!gr && !aged) return;
  const c = g.attributes.color as THREE.BufferAttribute,
    p = g.attributes.position as THREE.BufferAttribute;
  let seed = 0;
  for (const ch of name) seed = (seed * 31 + ch.charCodeAt(0)) % 997;
  const wob = 0.97 + (seed % 7) * 0.01;
  for (let i = 0; i < c.count; i++) {
    gc.setRGB(c.getX(i), c.getY(i), c.getZ(i));
    if (gr) {
      gc.getHSL(hsl);
      if (gr.h !== undefined) hsl.h += (gr.h - hsl.h) * (gr.hk ?? 1);
      gc.setHSL(hsl.h, Math.min(1, hsl.s * (gr.s ?? 1)), Math.min(0.92, hsl.l * (gr.l ?? 1)));
    }
    if (aged) gc.multiplyScalar(wob * (0.86 + 0.14 * THREE.MathUtils.smoothstep(p.getY(i), 0.02, 0.35)));
    c.setXYZ(i, gc.r, gc.g, gc.b);
  }
}
function ingest(scene: THREE.Object3D) {
  scene.updateMatrixWorld(true);
  for (const root of scene.children) {
    const u = root.userData as Partial<Meta> & { asset?: string };
    if (!u.asset) continue;
    const meta: Meta = {
      footprint: u.footprint ?? 0.5,
      blocksMove: !!u.blocksMove,
      blocksShot: !!u.blocksShot,
      tall: !!u.tall,
      glow: u.glow ?? 1.8,
      tris: u.tris ?? 0,
    };
    const src: Src = { name: u.asset, meta, statics: [], nodes: [] },
      inv = root.matrixWorld.clone().invert();
    for (const ch of [...root.children]) {
      const kind = ch.userData.kind as string,
        mat = (ch.userData.mat ?? "matte") as MatId;
      if (kind === "static") {
        const mesh = ch as THREE.Mesh,
          geo = normalise(mesh.geometry, mat, meta.glow, inv.clone().multiply(mesh.matrixWorld));
        if (mat !== "emissive") grade(geo, src.name, true);
        src.statics.push({ geo, mat });
        continue;
      }
      ch.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mm = (o.userData.mat ?? "matte") as MatId;
        // a "<name>_label" part is a quad with UVs, for a canvas texture (lib.py Asset.label): keep them
        const label = /_label$/.test(String(o.userData.part ?? ""));
        mesh.geometry = normalise(mesh.geometry, mm, meta.glow, undefined, true, label);
        if (mm !== "emissive" && !label) grade(mesh.geometry, src.name, false);
        // the vault group's own mats (gloss, glass) are dressed by home/vaultkit.ts
        mesh.material = kitMaterial(mm) ?? kitMaterial("matte");
        mesh.castShadow = mm !== "emissive";
        mesh.receiveShadow = mm !== "emissive";
      });
      ch.name = (ch.userData.part as string) ?? ch.name;
      src.nodes.push(ch);
    }
    LIB.set(src.name, src);
  }
}
/** load every group once (GLTFLoader); resolves when all builders are usable */
export function preloadBuild(
  base = `${import.meta.env.BASE_URL}models/build/`,
  groups: readonly string[] = BUILD_GROUPS,
): Promise<void> {
  loading ??= (async () => {
    const loader = new GLTFLoader();
    const all = await Promise.all(groups.map((g) => loader.loadAsync(`${base}${g}.glb`)));
    for (const gltf of all) ingest(gltf.scene);
  })();
  return loading;
}
export const buildReady = () => LIB.size > 0;
export const buildAssetNames = () => [...LIB.keys()];
export const buildAssetMeta = (name: string) => LIB.get(name)?.meta;
/** any asset by its Blender name (see tools/blender/build/manifest/*.json). m places the static pieces and
 *  parts.root. */
export function asset(
  name: string,
  m?: THREE.Matrix4,
  o: Partial<Pick<KitPiece, "footprint" | "blocksMove" | "blocksShot" | "tall">> = {},
): Built {
  const s = LIB.get(name);
  if (!s) throw new Error(`kit_build: unknown asset "${name}" (did preloadBuild() finish?)`);
  const pieces: KitPiece[] = s.statics.map(({ geo, mat }) => ({
    geo: m ? geo.clone().applyMatrix4(m) : geo.clone(),
    mat,
    footprint: o.footprint ?? s.meta.footprint,
    blocksMove: o.blocksMove ?? s.meta.blocksMove,
    blocksShot: o.blocksShot ?? s.meta.blocksShot,
    tall: o.tall ?? s.meta.tall,
  }));
  const root = new THREE.Group();
  root.name = s.name;
  if (m) m.decompose(root.position, root.quaternion, root.scale);
  const parts: Record<string, THREE.Object3D> = { root };
  for (const n of s.nodes) {
    const c = n.clone(true);
    root.add(c);
    parts[c.name] = c;
  }
  return { pieces, parts };
}
/** several Builts as one: pieces concatenated, every sub-root parented under one root; part names get the prefix */
export function combine(list: { b: Built; prefix?: string }[], name = "set"): Built {
  const root = new THREE.Group();
  root.name = name;
  const parts: Record<string, THREE.Object3D> = { root },
    pieces: KitPiece[] = [];
  for (const { b, prefix = "" } of list) {
    pieces.push(...b.pieces);
    root.add(b.parts.root);
    for (const [k, v] of Object.entries(b.parts)) if (k !== "root") parts[prefix + k] = v;
  }
  return { pieces, parts };
}
/** static pieces as one Object3D (for things gameplay must hide or swap: breakable walls, bunker fixtures) */
export function piecesToObject(pieces: KitPiece[], name: string): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  const by = new Map<MatId, THREE.BufferGeometry[]>();
  for (const p of pieces) (by.get(p.mat) ?? by.set(p.mat, []).get(p.mat)!).push(p.geo);
  for (const [id, geos] of by) {
    const m = new THREE.Mesh(geos.length === 1 ? geos[0] : mergeGeometries(geos, false)!, kitMaterial(id));
    m.castShadow = id !== "emissive";
    m.receiveShadow = id !== "emissive";
    g.add(m);
  }
  return g;
}
export const point = (b: Built, name: string) => b.parts[name]?.position ?? new THREE.Vector3();
