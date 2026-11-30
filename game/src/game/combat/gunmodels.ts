// GUN MODELS: one GunView for any gun id in GUNS (combat/guns.ts).
//   kingpin45  the authored Kingpin (combat/kingpin.ts), unchanged
//   others     public/models/guns/<id>.glb when the artist's file has landed, else a built-in placeholder
// preloadGunModels() once at boot (it also loads the Kingpin); createGunView(id) and gunPickupModel(id) are synchronous
// after it. Before the preload, or with no file, a gun shows its placeholder.
//
// GLB LAYOUT (Fable's guns kit, tools/blender/guns/manifest.json): `<gunId>` > `body` > nodes; `frame` is the fixed
// part. Grip at the origin, bore along +z, ejection on +x. Points `muzzle_flash` (the muzzle) and `eject`; empties
// socket_sight / socket_muzzle / socket_mag / socket_rail (laser) / socket_grip / socket_stock with extras.rides naming
// the part each moves with. The root's extras say what moves and how: `moving` (slide, bolt, fore_end, hammer,
// bolt_handle) runs back `travel` u along -z, or turns `swing` deg about +x (the revolver hammer), or for a bolt action
// lifts `boltLift` deg about +z on its pivot (the node origin) then runs back; `mag` names the magazine node (mag,
// box_mag, or a loading point: cylinder, shells, tube, which bob on reload and show no mag attachment); `builtinSight`
// hides while a sight is fitted. No clips: the motion is procedural from {fireT, reloadT}. The Kingpin-era names
// (`slide`/`bolt`, `mag`, `muzzle`, rides "slide"/"mag") still work. The bipod stays folded. HOLD: every non-pistol is
// two-handed; `support` (the off hand) sits on socket_grip, else on the pump fore-end (riding it), else under the
// handguard 60% of the way to the muzzle; `stockReach` = how far the frame reaches behind the grip.
//
// PLACEHOLDERS: chunky per-class silhouettes from a few rounded boxes and cylinders, vertex coloured and merged into
// three meshes (static body, slide/bolt, magazine): <= 3 draw calls, cached per id. Dark gunmetal and wood like the
// Kingpin, with one band in the gun's tier colour. Lengths (grip at the origin; the Kingpin measures 1.11 u, z -0.37 to
// 0.74): pistol 1.06 (Pocket Change 0.91), SMG 1.55 (Insider Trader's can 1.77), rifle 2.08, shotgun 2.2, sniper 2.49
// (Long Ledger 2.6), LMG 2.25. Attachments mount on the same named sockets as on the Kingpin, with its models.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { GunView, GunAtts, AttSlot } from "../contracts";
import { GUNS, GLB_GUN_IDS } from "./guns";
import { createKingpin } from "./kingpin";
import { preloadKingpin, attachmentAsset, gunMaterial, SOCKET_OF } from "./kingpin-asset";
import { gunMat } from "./kingpin-mat";
import {
  handguardPoint,
  type Built,
  supportPoint,
  LIFT,
  SWING,
  SLIDE,
  motionOf,
  buildPlaceholder,
} from "./gun-placeholders";

const KINGPIN_ID = "kingpin45";
const GUN_URL = (id: string) => `${import.meta.env.BASE_URL}models/guns/${id}.glb`;
export type GunModelSource = "glb" | "placeholder" | "kingpin";
const sstep = (x: number) => {
  x = x < 0 ? 0 : x > 1 ? 1 : x;
  return x * x * (3 - 2 * x);
};
const seg = (t: number, a: number, b: number) => {
  const x = (t - a) / (b - a);
  return x < 0 ? 0 : x > 1 ? 1 : x;
};

// ================================================================================================ GLB guns
/** per-gun data in the GLB root's extras (tools/blender/guns/manifest.json "extras"): the moving part and how it moves
 *  (travel u along -z; swing deg about +x; boltLift deg about +z, then travel), the magazine node and its kind
 *  (cylinder / shells / tube: a loading point, not a detachable magazine), the built-in sight a fitted one replaces */
type GlbExtras = {
  moving?: string;
  travel?: number;
  swing?: number;
  boltLift?: number;
  mag?: string;
  magKind?: string;
  builtinSight?: string;
  bipodDeploy?: number;
};
/** a loaded gun GLB, prepared once: materials swapped for the gun material, sockets brought under the parts they ride,
 *  the off-hand point found. Views clone `scene` (geometry and materials shared). fadeOf: a per-view dissolving copy of
 *  a material (the magazine's). support: in scene space, or in the local space of the node `on` (the pump). */
type GlbAsset = {
  scene: THREE.Object3D;
  fadeOf: Map<THREE.Material, () => THREE.Material>;
  ex: GlbExtras;
  support: { on: string | null; pos: THREE.Vector3 } | null;
  stockReach: number;
};
const GLBS = new Map<string, GlbAsset>();
const MISSING = new Set<string>();
const LOADING_POINTS = ["cylinder", "shells", "tube"];

function prepGlb(id: string, scene: THREE.Object3D): GlbAsset {
  const fadeOf: GlbAsset["fadeOf"] = new Map(),
    made = new Map<THREE.Material, THREE.Material>();
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    m.receiveShadow = true;
    if (!m.geometry.attributes.color) {
      const n = m.geometry.attributes.position.count;
      m.geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    }
    const src = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
    let mat = made.get(src);
    if (!mat) {
      const map = src.map ?? null,
        orm = src.metalnessMap ?? src.roughnessMap ?? null;
      if (!map && src.emissive && src.emissive.getHex() !== 0) {
        // a glowing part (a sight dot, an LED): unlit, like attachments.glb
        mat = new THREE.MeshBasicMaterial({
          color: src.emissive.clone().multiplyScalar(Math.max(1, src.emissiveIntensity ?? 1) * 2.5),
          toneMapped: false,
        });
      } else if (map && map.name === "kingpin_palette") {
        // the guns kit paints with the Kingpin's palette (COLOR_0 = tint x AO, all three channels): its own material
        mat = gunMaterial();
        fadeOf.set(mat, () => gunMaterial("uniform"));
      } else {
        for (const t of [map, orm])
          if (t?.image && ((t.image as { width?: number }).width ?? 999) <= 64) {
            t.magFilter = t.minFilter = THREE.NearestFilter;
            t.generateMipmaps = false;
            t.needsUpdate = true;
          }
        const rough = map ? 0.4 : (src.roughness ?? 0.5),
          pbr = map ? { map, orm } : undefined,
          color = map ? new THREE.Color(1, 1, 1) : src.color.clone();
        const make = (fade: "none" | "uniform") => {
          const g = gunMat(rough, fade, pbr) as THREE.MeshStandardMaterial;
          g.color.copy(color);
          return g;
        };
        mat = make("none");
        fadeOf.set(mat, () => make("uniform"));
      }
      made.set(src, mat);
    }
    m.material = mat;
  });
  let ex: GlbExtras = {};
  scene.traverse((o) => {
    const u = o.userData as GlbExtras & { gunId?: string };
    if (!ex.moving && (u.gunId || u.moving)) ex = u;
  });
  // sockets move under the part they ride (extras.rides names it: slide, fore_end, mag, cylinder, shells, tube,
  // box_mag)
  scene.updateMatrixWorld(true);
  for (const name of Object.values(SOCKET_OF)) {
    const o = scene.getObjectByName(name);
    if (!o) continue;
    const rides = String((o.userData as { rides?: string }).rides ?? "body"),
      to = rides === "body" ? null : (scene.getObjectByName(rides) ?? null);
    let under = false;
    for (let p = o.parent; p; p = p.parent) if (p === to) under = true;
    if (to && !under) to.attach(o);
  }
  // fixed points a file may lack: the muzzle at the front of the bounds on the bore line, the port on +x
  const box = new THREE.Box3().setFromObject(scene),
    c = box.getCenter(new THREE.Vector3());
  if (!scene.getObjectByName("muzzle_flash") && !scene.getObjectByName("muzzle")) {
    const o = new THREE.Object3D();
    o.name = "muzzle";
    o.position.set(0, c.y + (box.max.y - c.y) * 0.4, box.max.z);
    scene.add(o);
  }
  if (!scene.getObjectByName("eject")) {
    const o = new THREE.Object3D();
    o.name = "eject";
    o.position.set(box.max.x, c.y + (box.max.y - c.y) * 0.5, Math.max(box.min.z, 0.1));
    scene.add(o);
  }
  scene.updateMatrixWorld(true);
  // the off hand and the stock, from the fixed frame
  const pistol = GUNS[id].cls === "pistol",
    frame = (scene.getObjectByName("frame") as THREE.Mesh | undefined) ?? null;
  const mz = (scene.getObjectByName("muzzle_flash") ?? scene.getObjectByName("muzzle")!).getWorldPosition(
    new THREE.Vector3(),
  );
  const gripS = scene.getObjectByName("socket_grip"),
    fore = ex.moving === "fore_end" ? (scene.getObjectByName("fore_end") ?? null) : null;
  let support: GlbAsset["support"] = null;
  if (!pistol) {
    if (gripS) support = { on: null, pos: gripS.getWorldPosition(new THREE.Vector3()) };
    else if (fore)
      support = {
        on: "fore_end",
        pos: fore.worldToLocal(new THREE.Box3().setFromObject(fore).getCenter(new THREE.Vector3())),
      };
    else
      support = {
        on: null,
        pos: frame?.isMesh
          ? handguardPoint(frame.geometry.attributes.position, frame.matrixWorld, mz)
          : new THREE.Vector3(0, mz.y - 0.12, mz.z * 0.6),
      };
  }
  const stockReach = pistol ? 0 : Math.max(0, -new THREE.Box3().setFromObject(frame ?? scene).min.z);
  scene.name = `${id}_glb`;
  return { scene, fadeOf, ex, support, stockReach };
}

async function loadGlb(id: string): Promise<THREE.Object3D | null> {
  const url = GUN_URL(id);
  let buf: ArrayBuffer;
  try {
    const res = await fetch(url);
    // 404, or a dev server's SPA fallback page
    if (!res.ok || (res.headers.get("content-type") ?? "").includes("text/html")) return null;
    buf = await res.arrayBuffer();
  } catch {
    return null;
  }
  // not a binary glTF ("glTF")
  if (buf.byteLength < 12 || new DataView(buf).getUint32(0, true) !== 0x46546c67) return null;
  try {
    return (await new GLTFLoader().parseAsync(buf, url.slice(0, url.lastIndexOf("/") + 1))).scene;
  } catch (e) {
    console.warn(`models/guns/${id}.glb did not load; using the placeholder`, e);
    return null;
  }
}

let preloading: Promise<void> | null = null;
/** Load the Kingpin and every gun GLB that exists (once). Never throws: a gun with no file (or a broken one) keeps its
 *  placeholder. One console.info lists the guns on placeholders. */
export function preloadGunModels(): Promise<void> {
  return (preloading ??= (async () => {
    const ids = GLB_GUN_IDS;
    const [kp, ...got] = await Promise.allSettled([preloadKingpin(), ...ids.map(loadGlb)]);
    if (kp.status === "rejected") console.warn("preloadGunModels: the Kingpin did not load", kp.reason);
    got.forEach((r, i) => {
      // prepared after the Kingpin: the guns share its palette material
      const sc = r.status === "fulfilled" ? r.value : null;
      try {
        if (sc) {
          GLBS.set(ids[i], prepGlb(ids[i], sc));
          return;
        }
      } catch (e) {
        console.warn(`models/guns/${ids[i]}.glb: prepare failed; using the placeholder`, e);
      }
      MISSING.add(ids[i]);
    });
    if (MISSING.size) console.info(`gun models: placeholders for ${[...MISSING].join(", ")}`);
  })().catch((e) => {
    console.warn("preloadGunModels:", e);
  }));
}

/** where a gun's model comes from right now (for the capture tools) */
export function gunModelSource(id: string): GunModelSource {
  return id === KINGPIN_ID || !Object.hasOwn(GUNS, id) ? "kingpin" : GLBS.has(id) ? "glb" : "placeholder";
}

function buildGlb(id: string, A: GlbAsset, mounts: boolean): Built {
  const root = new THREE.Group();
  root.name = id;
  const body = new THREE.Group();
  body.name = "body";
  root.add(body);
  const scene = A.scene.clone(true);
  body.add(scene);
  const ex = A.ex,
    D2R = Math.PI / 180;
  const mover =
    (ex.moving
      ? scene.getObjectByName(ex.moving)
      : (scene.getObjectByName("slide") ?? scene.getObjectByName("bolt"))) ?? null;
  const mag = scene.getObjectByName(ex.mag ?? "mag") ?? null,
    loadPoint = LOADING_POINTS.includes(ex.magKind ?? ex.mag ?? "");
  const fades: { value: number }[] = [];
  if (mag && mounts && !loadPoint) {
    // the magazine's materials become per-view fading copies, so a dropped one dissolves alone
    const copies = new Map<THREE.Material, THREE.Material>();
    mag.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const src = m.material as THREE.Material,
        make = A.fadeOf.get(src);
      if (!make) return;
      let c = copies.get(src);
      if (!c) {
        c = make();
        fades.push(c.userData.uFade as { value: number });
        copies.set(src, c);
      }
      m.material = c;
    });
  }
  const m: Built["mounts"] = {};
  if (mounts)
    for (const [slot, name] of Object.entries(SOCKET_OF) as [AttSlot, string][]) {
      const o = scene.getObjectByName(name);
      if (!o) continue;
      const g = new THREE.Group();
      g.name = `${name}_mount`;
      o.add(g);
      m[slot] = g;
    }
  const S = A.support,
    support = S ? supportPoint((S.on ? scene.getObjectByName(S.on) : null) ?? scene, S.pos) : null;
  return {
    root,
    body,
    mover,
    kind: ex.boltLift ? LIFT : ex.swing ? SWING : SLIDE,
    travel: ex.travel ?? motionOf(GUNS[id]).travel,
    swing: (ex.swing ?? 0) * D2R,
    lift: (ex.boltLift ?? 0) * D2R,
    mag,
    loadPoint,
    fades,
    builtin: ex.builtinSight ? (scene.getObjectByName(ex.builtinSight) ?? null) : null,
    muzzle: scene.getObjectByName("muzzle_flash") ?? scene.getObjectByName("muzzle")!,
    eject: scene.getObjectByName("eject")!,
    mounts: m,
    support,
    stockReach: A.stockReach,
  };
}

const _v = new THREE.Vector3();
function makeView(id: string, B: Built): GunView {
  const M = motionOf(GUNS[id]),
    { body, mover, mag, muzzle, mounts, fades } = B;
  const mz0 = mover ? mover.position.z : 0,
    rx0 = mover ? mover.rotation.x : 0,
    ry0 = mover ? mover.rotation.y : 0,
    rz0 = mover ? mover.rotation.z : 0;
  const magY = mag ? mag.position.y : 0,
    muzzleRest = muzzle.position.clone();
  const shown: Partial<Record<AttSlot, string | null>> = {};
  const laser = new THREE.Object3D();
  laser.name = "laserEmit";
  // the Kingpin palette, fading with this gun's magazine (a mag attachment)
  let magPalette: THREE.Material | null = null;
  const view: GunView = {
    root: B.root,
    muzzle,
    eject: B.eject,
    laser: null,
    hold: GUNS[id].cls === "pistol" ? "one" : "two",
    support: B.support,
    stockReach: B.stockReach,
    setVariant() {
      /* the extended magazine is an attachment on these guns */
    },
    setAttachments(fitted: GunAtts) {
      for (const slot of Object.keys(fitted) as AttSlot[]) {
        const id2 = fitted[slot],
          g = mounts[slot];
        if (shown[slot] === id2) continue;
        shown[slot] = id2;
        // a loading point (revolver cylinder, shell holder, tube) takes the mag's stats but shows no magazine
        const a = slot === "mag" && B.loadPoint ? undefined : attachmentAsset(id2);
        if (g) {
          g.clear();
          if (a) {
            const o = a.obj.clone(true);
            let pal: THREE.Material = gunMaterial();
            if (slot === "mag" && fades.length) {
              if (!magPalette) {
                magPalette = gunMaterial("uniform");
                fades.push(magPalette.userData.uFade as { value: number });
              }
              pal = magPalette;
            }
            o.traverse((q) => {
              const mm = q as THREE.Mesh;
              if (mm.isMesh && mm.userData.palette) mm.material = pal;
            });
            g.add(o);
            if (a.emit && slot === "laser") {
              laser.position.copy(a.emit);
              g.add(laser);
            }
          }
        }
        if (slot === "sight" && B.builtin) B.builtin.visible = !(g && a); // a fitted sight replaces the built-in scope
        if (slot === "laser") view.laser = g && a?.emit ? laser : null;
        // a muzzle device moves the flash and tracer origin to its own tip (through world space: the socket may sit
        // anywhere in a GLB's hierarchy)
        if (slot === "muzzle") {
          if (a?.tip && g && muzzle.parent) {
            B.root.updateWorldMatrix(true, true);
            muzzle.position.copy(muzzle.parent.worldToLocal(g.localToWorld(_v.copy(a.tip))));
          } else muzzle.position.copy(muzzleRest);
        }
      }
    },
    pose(s) {
      const f = s.fireT,
        r = s.reloadT,
        firing = f >= 0 && f < 1;
      let kick = 0,
        cyc = 0,
        lift = 0;
      if (firing) {
        if (B.kind === LIFT) {
          // bolt action: kick, lift the handle, run it back, forward, down
          const a = 1 - seg(f, 0, 0.25);
          kick = a * a * a;
          lift = sstep(seg(f, 0.18, 0.28)) * (1 - sstep(seg(f, 0.7, 0.8)));
          cyc = sstep(seg(f, 0.28, 0.42)) * (1 - sstep(seg(f, 0.56, 0.7)));
        } else if (M.slow) {
          const a = 1 - seg(f, 0, 0.25);
          kick = a * a * a;
          cyc = sstep(seg(f, 0.22, 0.42)) * (1 - sstep(seg(f, 0.56, 0.8)));
        } // kick, then the pump
        else {
          const a = 1 - seg(f, 0, 0.5);
          kick = a * a * a;
          cyc = 1 - sstep(seg(f, 0, 0.5));
        } // blow-back
      }
      let tilt = 0,
        drop = 0,
        alpha = 1,
        bob = 0;
      if (r >= 0 && r <= 1) {
        tilt = sstep(seg(r, 0, 0.2)) * (1 - sstep(seg(r, 0.75, 1)));
        if (B.loadPoint) bob = Math.sin(Math.PI * seg(r, 0.15, 0.85));
        else if (r < 0.5) {
          drop = sstep(seg(r, 0.15, 0.45));
          alpha = 1 - sstep(seg(r, 0.25, 0.45));
        } else {
          drop = 1 - sstep(seg(r, 0.5, 0.75));
          alpha = sstep(seg(r, 0.5, 0.62));
        }
      }
      body.rotation.set(-M.recoil * kick + M.tiltX * tilt, 0, M.roll * kick + M.tiltZ * tilt);
      body.position.set(0, M.up * kick, -M.back * kick);
      if (mover) {
        if (B.kind === SWING) mover.rotation.set(rx0 + B.swing * cyc, ry0, rz0);
        else {
          mover.position.z = mz0 - B.travel * cyc;
          if (B.kind === LIFT) mover.rotation.set(rx0, ry0, rz0 + B.lift * lift);
        }
      }
      if (mag) {
        mag.position.y = magY - M.drop * drop - 0.03 * bob;
        for (let i = 0; i < fades.length; i++) fades[i].value = alpha;
        mag.visible = fades.length ? alpha > 0.01 : alpha > 0.5;
      }
    },
  };
  view.pose({ fireT: 1, reloadT: -1 });
  return view;
}

/** A GunView for any gun id: the Kingpin as authored (one-handed), the gun's GLB when it has loaded, else its
 *  placeholder. Cheap to call again (geometry and materials are shared; each view is a new small Object3D graph). */
export function createGunView(id: string): GunView {
  if (id === KINGPIN_ID || !Object.hasOwn(GUNS, id))
    return Object.assign(createKingpin(), { hold: "one" as const, support: null, stockReach: 0 });
  const A = GLBS.get(id);
  return makeView(id, A ? buildGlb(id, A, true) : buildPlaceholder(id, true));
}

/** A static model of the gun for the ground and for icons: at rest, no attachments, no fading materials. */
export function gunPickupModel(id: string): THREE.Object3D {
  if (id === KINGPIN_ID || !Object.hasOwn(GUNS, id)) return createKingpin().root;
  const A = GLBS.get(id);
  return (A ? buildGlb(id, A, false) : buildPlaceholder(id, false)).root;
}
