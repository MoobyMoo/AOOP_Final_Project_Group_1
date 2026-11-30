// The Kingpin .45: the Businessman's sidearm (fictional; no real make or model). The model and its fire/reload motion
// are authored in Blender by tools/blender/kingpin/build_kingpin.py and shipped as public/models/kingpin45.glb: nodes
// body > { frame, slide, hammer, trigger, mag, mag_ext, muzzle, eject }, clips "fire" and "reload" baked at 100 fps.
// Grip at the origin, barrel along +z, ejection port on +x (the handR side). preloadKingpin() loads the file once
// (await it at boot); createKingpin() is synchronous after that. Two draw calls per gun: frame + slide + hammer +
// trigger are merged into one rigidly skinned mesh (one bone per moving part) and the magazine is its own mesh (it
// swaps geometry and dissolves when dropped). GunView.pose() samples the clips by normalised time, so it is still a
// pure function of {fireT, reloadT} and gameplay owns the clock. No allocation after createKingpin(). GunFx is pooled
// (no allocation after createGunFx). FX sources: research/look/FINDINGS.md VFX row (punchy flash, ejected brass, bright
// tracers, directional impact bursts) and research/duckov-re/CODE_FINDINGS.md 2.5 (flash-class feedback fades in 56-125
// ms).
import * as THREE from "three";
import type { GunView, GunAtts, AttSlot } from "../contracts";
import { seg } from "./kingpin-mat";
import {
  ASSET,
  NP,
  PARTS,
  S7,
  SKIN,
  SLIDE,
  SOCKET_OF,
  attachmentAsset,
  gunMaterial,
  sample,
  sstep,
} from "./kingpin-asset";

const IDENT = new THREE.Matrix4(),
  _a = new Float32Array(S7),
  _b = new Float32Array(S7),
  _q = new THREE.Quaternion(),
  _q2 = new THREE.Quaternion();

export function createKingpin(): GunView {
  if (!ASSET) throw new Error("createKingpin(): await preloadKingpin() first");
  const A = ASSET;
  const bodyM = gunMaterial();
  const root = new THREE.Group();
  root.name = "kingpin45";
  const body = new THREE.Group();
  body.name = "body";
  root.add(body); // recoil + reload motion live here, never on root
  const bones = SKIN.map((name) => {
    const b = new THREE.Bone();
    b.name = name;
    body.add(b);
    return b;
  });
  const skin = new THREE.SkinnedMesh(A.body, bodyM);
  skin.name = "kingpinBody";
  skin.castShadow = true;
  skin.receiveShadow = true;
  body.add(skin);
  skin.bind(new THREE.Skeleton(bones, A.boneInv), IDENT);
  skin.boundingSphere = A.sphere;
  const magMat = gunMaterial("uniform"),
    magFade = magMat.userData.uFade as { value: number }; // per gun: the dropped magazine dissolves
  const mag = new THREE.Mesh(A.mag, magMat);
  mag.name = "mag";
  mag.castShadow = true;
  mag.receiveShadow = true;
  body.add(mag);
  const muzzle = new THREE.Object3D();
  muzzle.name = "muzzle";
  muzzle.position.copy(A.muzzle);
  body.add(muzzle);
  const eject = new THREE.Object3D();
  eject.name = "eject";
  eject.position.copy(A.eject);
  body.add(eject);
  const target: THREE.Object3D[] = [body, bones[1], bones[2], bones[3], mag]; // PARTS order
  // attachment mounts: one group per socket the GLB has, under the part it rides (extras.rides: the sight rides the
  // slide as it cycles, the mag extension rides the magazine through the reload; muzzle and rail ride the body)
  const mounts: Partial<Record<AttSlot, THREE.Group>> = {};
  const restOf = (p: number) =>
    new THREE.Matrix4().compose(
      new THREE.Vector3().fromArray(A.rest, p * S7),
      new THREE.Quaternion().fromArray(A.rest, p * S7 + 3),
      new THREE.Vector3(1, 1, 1),
    );
  for (const [slot, k] of Object.entries(A.sockets) as [AttSlot, { m: THREE.Matrix4; rides: string }][]) {
    const g = new THREE.Group();
    g.name = SOCKET_OF[slot];
    const p = k.rides === "slide" ? SLIDE : k.rides === "mag" ? PARTS.indexOf("mag") : -1,
      part = p >= 0 ? target[p] : body;
    (p >= 0 ? restOf(p).invert().multiply(k.m) : k.m).decompose(g.position, g.quaternion, g.scale);
    part.add(g);
    mounts[slot] = g;
  }
  const shown: Partial<Record<AttSlot, string | null>> = {};
  const model = attachmentAsset;
  const laser = new THREE.Object3D();
  laser.name = "laserEmit";
  const view: GunView = {
    root,
    muzzle,
    eject,
    laser: null,
    setVariant(v) {
      mag.geometry = v.extMag ? A.magExt : A.mag;
    },
    setAttachments(fitted: GunAtts) {
      for (const slot of Object.keys(fitted) as AttSlot[]) {
        const id = fitted[slot],
          g = mounts[slot];
        if (shown[slot] === id) continue;
        shown[slot] = id;
        const a = model(id);
        if (g) {
          g.clear();
          if (a) {
            const o = a.obj.clone(true);
            // palette parts take the gun's material; the mag extension takes the magazine's, so it dissolves with it
            o.traverse((q) => {
              const m = q as THREE.Mesh;
              if (m.isMesh && m.userData.palette) m.material = slot === "mag" ? magMat : bodyM;
            });
            g.add(o);
            if (a.emit && slot === "laser") {
              laser.position.copy(a.emit);
              g.add(laser);
            }
          }
        }
        if (slot === "laser") view.laser = g && a?.emit ? laser : null;
        // a muzzle device moves the flash and tracer origin to its own tip
        if (slot === "muzzle") {
          if (a?.tip && g) muzzle.position.copy(a.tip).applyQuaternion(g.quaternion).add(g.position);
          else muzzle.position.copy(A.muzzle);
        }
      }
    },
    pose(s) {
      const f = s.fireT,
        r = s.reloadT,
        firing = f >= 0 && f < 1,
        reloading = r >= 0 && r <= 1,
        rest = A.rest;
      for (let p = 0; p < NP; p++) {
        const o = p * S7,
          t = target[p];
        if (reloading && A.reload.has[p]) sample(A.reload, p, r, _a);
        else for (let k = 0; k < S7; k++) _a[k] = rest[o + k];
        t.position.set(_a[0], _a[1], _a[2]);
        t.quaternion.set(_a[3], _a[4], _a[5], _a[6]);
        if (firing && A.fire.has[p]) {
          // the shot rides on top as its difference from rest (so alone it is exactly the fire clip)
          sample(A.fire, p, f, _b);
          t.position.x += _b[0] - rest[o];
          t.position.y += _b[1] - rest[o + 1];
          t.position.z += _b[2] - rest[o + 2];
          t.quaternion.multiply(_q.copy(A.restInv[p]).multiply(_q2.set(_b[3], _b[4], _b[5], _b[6])));
        }
      }
      const sl = target[SLIDE];
      if (sl.position.z < A.slideMin) sl.position.z = A.slideMin; // a shot during the rack can't push it past its stop
      let alpha = 1;
      if (reloading) {
        const m = A.magFade;
        alpha = r < m[0] ? 1 : r < m[1] ? 1 - sstep(seg(r, m[0], m[1])) : r < m[2] ? 0 : sstep(seg(r, m[2], m[3]));
      }
      magFade.value = alpha;
      mag.visible = alpha > 0.01;
      mag.castShadow = alpha > 0.5;
    },
  };
  view.pose({ fireT: 1, reloadT: -1 });
  return view;
}
