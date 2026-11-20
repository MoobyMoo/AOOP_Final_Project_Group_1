// The gun effects' sprite batch: emit() writes one particle into the ring (it overwrites the oldest when full),
// write() ages them and fills the instance buffers, and dust() and speedLine() use it for the dash and footsteps
// (code-health D, split from combat/kingpin.ts).
import * as THREE from "three";
import { seg } from "./kingpin-mat";
import { sstep } from "./kingpin-asset";
import {
  FLAME,
  FREE,
  GunFxState,
  LINE,
  PUFF,
  SHELLS,
  SHELL_FADE,
  SPARK,
  SPRITES,
  STREAK,
  TRACER,
  TRACER_T,
} from "./gunfx-state";

export function emit(
  gfx: GunFxState,
  k: number,
  sh: number,
  x: number,
  y: number,
  z: number,
  wx: number,
  wy: number,
  wz: number,
  w: number,
  h: number,
  g: number,
  lifeS: number,
  c: THREE.Color,
  a: number,
  additive: number,
  fade: number,
  gravity = 0,
  dragK = 0,
  r0 = 0,
  sp = 0,
  pl = 0.35,
) {
  const i = gfx.next;
  gfx.next = (gfx.next + 1) % SPRITES;
  gfx.kind[i] = k;
  gfx.shape[i] = sh;
  gfx.age[i] = 0;
  gfx.life[i] = lifeS;
  gfx.px[i] = x;
  gfx.py[i] = y;
  gfx.pz[i] = z;
  gfx.vx[i] = wx;
  gfx.vy[i] = wy;
  gfx.vz[i] = wz;
  gfx.sx[i] = w;
  gfx.sy[i] = h;
  gfx.grow[i] = g;
  gfx.rot[i] = r0;
  gfx.spin[i] = sp;
  gfx.cr[i] = c.r;
  gfx.cg[i] = c.g;
  gfx.cb[i] = c.b;
  gfx.al[i] = a;
  gfx.fadeAt[i] = fade;
  gfx.add[i] = additive;
  gfx.grav[i] = gravity;
  gfx.drag[i] = dragK;
  gfx.pull[i] = pl;
}
export function write(gfx: GunFxState) {
  let c = 0;
  for (let i = 0; i < SPRITES; i++) {
    if (!gfx.kind[i]) continue;
    const k = Math.min(1, gfx.age[i] / gfx.life[i]),
      e = 1 - (1 - k) * (1 - k),
      s = 1 + (gfx.grow[i] - 1) * e;
    let a = gfx.al[i] * (k <= gfx.fadeAt[i] ? 1 : 1 - sstep((k - gfx.fadeAt[i]) / (1 - gfx.fadeAt[i])));
    const o3 = c * 3,
      o4 = c * 4;
    if (gfx.kind[i] === TRACER) {
      // the streak: head races to the hit point, tail follows it in
      const head = Math.min(1, 0.4 + (0.6 * gfx.age[i]) / 0.012),
        tail = seg(gfx.age[i], 0.012, TRACER_T),
        len = Math.max(0, head - tail);
      gfx.aPos.array[o3] = gfx.px[i] + gfx.vx[i] * tail;
      gfx.aPos.array[o3 + 1] = gfx.py[i] + gfx.vy[i] * tail;
      gfx.aPos.array[o3 + 2] = gfx.pz[i] + gfx.vz[i] * tail;
      gfx.aAxis.array[o3] = gfx.vx[i] * len;
      gfx.aAxis.array[o3 + 1] = gfx.vy[i] * len;
      gfx.aAxis.array[o3 + 2] = gfx.vz[i] * len;
      gfx.aShape.array[o4] = gfx.sx[i];
      a = gfx.al[i];
    } else if (gfx.kind[i] === SPARK) {
      // a hot streak stretched along its velocity, head at the particle
      const st = 0.035 * (1 - 0.5 * k);
      gfx.aPos.array[o3] = gfx.px[i] - gfx.vx[i] * st;
      gfx.aPos.array[o3 + 1] = gfx.py[i] - gfx.vy[i] * st;
      gfx.aPos.array[o3 + 2] = gfx.pz[i] - gfx.vz[i] * st;
      gfx.aAxis.array[o3] = gfx.vx[i] * st;
      gfx.aAxis.array[o3 + 1] = gfx.vy[i] * st;
      gfx.aAxis.array[o3 + 2] = gfx.vz[i] * st;
      gfx.aShape.array[o4] = gfx.sx[i];
    } else if (gfx.kind[i] === LINE) {
      // a speed line: the tail runs up to the head
      const tail = e;
      gfx.aPos.array[o3] = gfx.px[i] + gfx.vx[i] * tail;
      gfx.aPos.array[o3 + 1] = gfx.py[i] + gfx.vy[i] * tail;
      gfx.aPos.array[o3 + 2] = gfx.pz[i] + gfx.vz[i] * tail;
      gfx.aAxis.array[o3] = gfx.vx[i] * (1 - tail);
      gfx.aAxis.array[o3 + 1] = gfx.vy[i] * (1 - tail);
      gfx.aAxis.array[o3 + 2] = gfx.vz[i] * (1 - tail);
      gfx.aShape.array[o4] = gfx.sx[i];
    } else {
      gfx.aPos.array[o3] = gfx.px[i];
      gfx.aPos.array[o3 + 1] = gfx.py[i];
      gfx.aPos.array[o3 + 2] = gfx.pz[i];
      if (gfx.shape[i] === FLAME) {
        gfx.aAxis.array[o3] = gfx.vx[i] * s;
        gfx.aAxis.array[o3 + 1] = gfx.vy[i] * s;
        gfx.aAxis.array[o3 + 2] = gfx.vz[i] * s;
        gfx.aShape.array[o4] = gfx.sx[i] * s;
      } else {
        gfx.aAxis.array[o3] = gfx.aAxis.array[o3 + 1] = gfx.aAxis.array[o3 + 2] = 0;
        gfx.aShape.array[o4] = gfx.sx[i] * s;
      }
    }
    gfx.aShape.array[o4 + 1] = gfx.sy[i] * s;
    gfx.aShape.array[o4 + 2] = gfx.rot[i];
    gfx.aShape.array[o4 + 3] = gfx.shape[i];
    gfx.aColor.array[o4] = gfx.cr[i];
    gfx.aColor.array[o4 + 1] = gfx.cg[i];
    gfx.aColor.array[o4 + 2] = gfx.cb[i];
    gfx.aColor.array[o4 + 3] = a;
    gfx.aMisc.array[c * 2] = gfx.add[i];
    gfx.aMisc.array[c * 2 + 1] = gfx.pull[i];
    c++;
  }
  gfx.liveSprites = gfx.sg.instanceCount = c;
  gfx.sprites.visible = c > 0;
  gfx.aPos.needsUpdate =
    gfx.aAxis.needsUpdate =
    gfx.aShape.needsUpdate =
    gfx.aColor.needsUpdate =
    gfx.aMisc.needsUpdate =
      true;
  let sc = 0;
  for (let i = 0; i < SHELLS; i++) {
    if (gfx.sT[i] < 0) continue;
    const o = i * 3;
    if (gfx.sState[i] === 2) {
      gfx.q.setFromAxisAngle(gfx.UP, gfx.sYaw[i]);
    } else {
      gfx.q.setFromAxisAngle(gfx.ax.set(gfx.sAx[o], gfx.sAx[o + 1], gfx.sAx[o + 2]), gfx.sAng[i]);
      gfx.q2.setFromAxisAngle(gfx.UP, gfx.sYaw[i]);
      gfx.q.multiply(gfx.q2);
    }
    gfx.shells.setMatrixAt(
      sc,
      gfx.mtx.compose(gfx.pos.set(gfx.sP[o], gfx.sP[o + 1], gfx.sP[o + 2]), gfx.q, gfx.scl.set(1, 1, 1)),
    );
    gfx.shellFade.array[sc] = 1 - sstep((gfx.sT[i] - (gfx.sLife[i] - SHELL_FADE)) / SHELL_FADE);
    sc++;
  }
  gfx.liveShells = gfx.shells.count = sc;
  gfx.shells.visible = sc > 0;
  gfx.shells.instanceMatrix.needsUpdate = true;
  gfx.shellFade.needsUpdate = true;
}
export function dust(
  gfx: GunFxState,
  at: THREE.Vector3,
  dx: number,
  dz: number,
  count: number,
  color: string,
  size = 1,
) {
  gfx.dustC.set(color);
  for (let i = 0; i < count; i++) {
    // small and short-lived: grows 1.3-1.6x (it was 2.2-2.8x, a metre-wide smudge at the feet; Moo 2026-11-15
    // "blurred, low quality")
    const a = gfx.rnd() * 6.283,
      sp = gfx.rr(0.3, 1.0),
      sz = gfx.rr(0.12, 0.17) * size;
    emit(
      gfx,
      FREE,
      PUFF,
      at.x + Math.cos(a) * 0.15,
      at.y + 0.08,
      at.z + Math.sin(a) * 0.15,
      dx * gfx.rr(0.6, 1.2) + Math.cos(a) * sp,
      gfx.rr(0.4, 0.9),
      dz * gfx.rr(0.6, 1.2) + Math.sin(a) * sp,
      sz,
      sz,
      gfx.rr(1.3, 1.6),
      gfx.rr(0.34, 0.44),
      gfx.dustC,
      0.9,
      0,
      0.35,
      -0.4,
      3.6,
      0,
      0,
      0.3,
    );
  }
}
// a cool white, matching the dash afterimages
export function speedLine(
  gfx: GunFxState,
  at: THREE.Vector3,
  ax: number,
  ay: number,
  az: number,
  width: number,
  life: number,
  alpha = 0.85,
) {
  emit(gfx, LINE, STREAK, at.x, at.y, at.z, ax, ay, az, width, 1, 1, life, gfx.lineC, alpha, 0, 0.2, 0, 0, 0, 0, 0.2);
}
