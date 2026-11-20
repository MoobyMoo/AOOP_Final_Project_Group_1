// A shot's effects: the muzzle flash (Duckov's structure: one card, three secondary cards, three smoke puffs), the
// tracer, the light and the ejected casing (code-health D, split from combat/kingpin.ts).
import * as THREE from "three";
import type { GunFx } from "../contracts";
import {
  BURST,
  FLAME,
  FLASH_T,
  FREE,
  GunFxState,
  LIGHT_I,
  PUFF,
  SHELLS,
  STREAK,
  TRACER,
  TRACER_T,
} from "./gunfx-state";
import { emit, write } from "./gunfx-batch";
import { doImpact } from "./gunfx-impact";

export function fireFx(
  gfx: GunFxState,
  muzzle: THREE.Object3D,
  eject: THREE.Object3D,
  to: THREE.Vector3,
  hit: Parameters<GunFx["fire"]>[3],
) {
  muzzle.updateWorldMatrix(true, false);
  eject.updateWorldMatrix(true, false);
  const me = muzzle.matrixWorld.elements,
    ee = eject.matrixWorld.elements;
  gfx.m0.set(me[12], me[13], me[14]);
  gfx.dir.set(me[8], me[9], me[10]).normalize();
  // ---- muzzle flash (Duckov's structure, POLISH_FINDINGS 4: one 0.1 s card, three secondary cards, three smoke
  // puffs; ours in look). The main card is the rolled star burst ahead of the muzzle, about 0.5 m across (G1
  // council fix 5 kept it orange with a small hot centre so the barrel and tracer still carry the direction).
  // Secondary cards: the tongue along the barrel and two short side jets. Smoke: pale puffs that roll forward.
  const roll = gfx.rnd() * 6.283,
    big = gfx.rr(0.9, 1.15);
  emit(
    gfx,
    FREE,
    BURST,
    gfx.m0.x + gfx.dir.x * 0.2,
    gfx.m0.y + gfx.dir.y * 0.2,
    gfx.m0.z + gfx.dir.z * 0.2,
    0,
    0,
    0,
    0.36 * big,
    0.36 * big,
    1.3,
    FLASH_T,
    gfx.C.flashCore,
    1,
    1,
    0.3,
    0,
    0,
    roll,
    gfx.rr(-6, 6),
    0.7,
  );
  emit(
    gfx,
    FREE,
    FLAME,
    gfx.m0.x,
    gfx.m0.y,
    gfx.m0.z,
    gfx.dir.x * 0.95 * big,
    gfx.dir.y * 0.95 * big,
    gfx.dir.z * 0.95 * big,
    0.12 * big,
    1,
    1.3,
    FLASH_T * 0.7,
    gfx.C.flash,
    1,
    1,
    0.4,
    0,
    0,
    0,
    0,
    0.6,
  );
  gfx.right.crossVectors(gfx.dir, gfx.UP);
  if (gfx.right.lengthSq() < 1e-6) gfx.right.set(1, 0, 0);
  gfx.right.normalize();
  for (const sgn of [-1, 1]) {
    const jx = (gfx.dir.x * 0.45 + gfx.right.x * sgn) * 0.32 * big,
      jy = gfx.dir.y * 0.45 * 0.32 * big,
      jz = (gfx.dir.z * 0.45 + gfx.right.z * sgn) * 0.32 * big;
    emit(
      gfx,
      FREE,
      FLAME,
      gfx.m0.x + gfx.dir.x * 0.08,
      gfx.m0.y + gfx.dir.y * 0.08,
      gfx.m0.z + gfx.dir.z * 0.08,
      jx,
      jy,
      jz,
      0.07 * big,
      1,
      1.2,
      FLASH_T * 0.6,
      gfx.C.flash,
      0.9,
      1,
      0.4,
      0,
      0,
      0,
      0,
      0.6,
    );
  }
  for (let i = 0; i < 3; i++) {
    const sp = gfx.rr(3, 8) * 0.35,
      sz = gfx.rr(0.13, 0.18),
      sd = gfx.rr(-0.6, 0.6);
    emit(
      gfx,
      FREE,
      PUFF,
      gfx.m0.x + gfx.dir.x * 0.25,
      gfx.m0.y + gfx.dir.y * 0.25 + 0.03,
      gfx.m0.z + gfx.dir.z * 0.25,
      gfx.dir.x * sp + gfx.right.x * sd,
      gfx.rr(0.2, 0.7),
      gfx.dir.z * sp + gfx.right.z * sd,
      sz,
      sz,
      gfx.rr(2.2, 2.8),
      gfx.rr(0.1, 0.2),
      gfx.SMOKE,
      0.35,
      0,
      0.3,
      -0.5,
      6,
      gfx.rnd() * 6,
      0,
      0.5,
    );
  }
  gfx.light.position.copy(gfx.m0).addScaledVector(gfx.dir, 0.35);
  gfx.light.position.y += 0.35;
  gfx.lightT = 0;
  gfx.light.intensity = LIGHT_I;
  // ---- tracer
  gfx.t1.copy(to).sub(gfx.m0);
  const dist = gfx.t1.length();
  if (dist > 0.6) {
    gfx.t2.copy(gfx.m0).addScaledVector(gfx.dir, 0.3);
    gfx.t1.copy(to).sub(gfx.t2);
    emit(
      gfx,
      TRACER,
      STREAK,
      gfx.t2.x,
      gfx.t2.y,
      gfx.t2.z,
      gfx.t1.x,
      gfx.t1.y,
      gfx.t1.z,
      0.07,
      1,
      1,
      TRACER_T,
      gfx.C.tracer,
      1,
      1,
      1,
      0,
      0,
      0,
      0,
      0.2,
    );
  }
  // ---- brass: out of the port to the gun's +x, up and a little back
  const o = gfx.sNext * 3;
  gfx.sNext = (gfx.sNext + 1) % SHELLS;
  const si = o / 3;
  gfx.e0.set(ee[12], ee[13], ee[14]);
  gfx.right.set(ee[0], ee[1], ee[2]).normalize();
  gfx.back.set(-ee[8], -ee[9], -ee[10]).normalize();
  gfx.sP[o] = gfx.e0.x;
  gfx.sP[o + 1] = gfx.e0.y;
  gfx.sP[o + 2] = gfx.e0.z;
  const vr = gfx.rr(1.7, 2.6),
    vu = gfx.rr(2.6, 3.6),
    vb = gfx.rr(0.2, 0.9);
  gfx.sV[o] = gfx.right.x * vr + gfx.back.x * vb;
  gfx.sV[o + 1] = gfx.right.y * vr + gfx.back.y * vb + vu;
  gfx.sV[o + 2] = gfx.right.z * vr + gfx.back.z * vb;
  gfx.ax.set(gfx.rr(-1, 1), gfx.rr(-0.3, 0.3), gfx.rr(-1, 1)).normalize();
  gfx.sAx[o] = gfx.ax.x;
  gfx.sAx[o + 1] = gfx.ax.y;
  gfx.sAx[o + 2] = gfx.ax.z;
  gfx.sAng[si] = gfx.rnd() * 6.283;
  gfx.sSpin[si] = gfx.rr(18, 30) * (gfx.rnd() < 0.5 ? -1 : 1);
  gfx.sYaw[si] = Math.atan2(gfx.dir.x, gfx.dir.z) + gfx.rr(-0.5, 0.5);
  gfx.sT[si] = 0;
  gfx.sState[si] = 0;
  gfx.sLife[si] = gfx.rr(0.9, 1.2);
  // ---- impact, thrown back along the shot (instant mode only; projectile bullets call impact() on arrival)
  if (hit !== "none") doImpact(gfx, to, gfx.dir, hit === "enemy" ? "enemy" : "dirt");
  write(gfx);
}
