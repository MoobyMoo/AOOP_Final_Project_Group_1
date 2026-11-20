// Where a bullet lands: sparks on metal and stone, splinters, clods and leaf flecks by surface (combat/surface.ts),
// and a cartoon star on an enemy (no blood, ever); a crit adds a coral burst (code-health D, split from
// combat/kingpin.ts).
import * as THREE from "three";
import type { Surface } from "./surface";
import { BURST, CHIP, FREE, GLOW, GunFxState, PUFF, SPARK, STAR, STREAK } from "./gunfx-state";
import { emit } from "./gunfx-batch";

function sparks(gfx: GunFxState, to: THREE.Vector3, n: THREE.Vector3, count: number, hot: number) {
  // count sparks off a hard surface, fanned around the normal n
  for (let i = 0; i < count; i++) {
    const side = gfx.rr(-1.4, 1.4),
      sp = gfx.rr(5, 13),
      up = gfx.rr(0.5, 4.5);
    emit(
      gfx,
      SPARK,
      STREAK,
      to.x,
      to.y,
      to.z,
      n.x * sp * 0.7 + gfx.right.x * side * sp * 0.4,
      up,
      n.z * sp * 0.7 + gfx.right.z * side * sp * 0.4,
      gfx.rr(0.05, 0.075),
      1,
      1,
      gfx.rr(0.15, 0.35),
      i % 2 ? (hot < 1 ? gfx.sparkDim : gfx.sparkHot) : gfx.sparkWarm,
      1,
      1,
      0.5,
      18,
      2.2,
      0,
      0,
      0.45,
    );
  }
}
function puffs(
  gfx: GunFxState,
  to: THREE.Vector3,
  n: THREE.Vector3,
  count: number,
  pal: THREE.Color[],
  spread = 1,
  size = 1,
) {
  for (let i = 0; i < count; i++) {
    const side = (i - (count - 1) / 2) * 0.75 * spread + gfx.rr(-0.4, 0.4),
      sp = gfx.rr(1.1, 2.6),
      sz = gfx.rr(0.13, 0.19) * size;
    emit(
      gfx,
      FREE,
      PUFF,
      to.x + n.x * 0.1,
      to.y + gfx.rr(-0.08, 0.08),
      to.z + n.z * 0.1,
      n.x * sp + gfx.right.x * side,
      gfx.rr(0.3, 1.3),
      n.z * sp + gfx.right.z * side,
      sz,
      sz,
      gfx.rr(1.9, 2.5),
      gfx.rr(0.42, 0.6),
      pal[i % pal.length],
      0.95,
      0,
      0.45,
      -0.6,
      4.2,
      0,
      0,
      0.45,
    );
  }
}
function chips(
  gfx: GunFxState,
  to: THREE.Vector3,
  n: THREE.Vector3,
  count: number,
  pal: THREE.Color[],
  w: number,
  h0: number,
  h1: number,
  grav = 14,
  drg = 0.4,
  life0 = 0.34,
  life1 = 0.44,
) {
  for (let i = 0; i < count; i++) {
    const side = gfx.rr(-2.2, 2.2),
      sp = gfx.rr(1.6, 3.8);
    emit(
      gfx,
      FREE,
      CHIP,
      to.x + n.x * 0.1,
      to.y,
      to.z + n.z * 0.1,
      n.x * sp + gfx.right.x * side,
      gfx.rr(1.8, 3.6),
      n.z * sp + gfx.right.z * side,
      w,
      gfx.rr(h0, h1),
      1,
      gfx.rr(life0, life1),
      pal[i % pal.length],
      1,
      0,
      0.75,
      grav,
      drg,
      gfx.rnd() * 6,
      gfx.rr(-16, 16),
      0.45,
    );
  }
}
export function doImpact(
  gfx: GunFxState,
  to: THREE.Vector3,
  dir: THREE.Vector3,
  what: Surface | "enemy",
  crit = false,
) {
  gfx.n.copy(dir).negate();
  gfx.right.crossVectors(gfx.UP, gfx.n);
  if (gfx.right.lengthSq() < 1e-6) gfx.right.set(1, 0, 0);
  gfx.right.normalize();
  if (what === "enemy") {
    // cartoon pop: one gold star with a hot core, then 1-3 little flecks (stars) flying off. No blood, ever.
    const r0 = gfx.rr(-0.5, 0.5),
      big = crit ? 1.25 : 1;
    emit(
      gfx,
      FREE,
      STAR,
      to.x,
      to.y,
      to.z,
      0,
      0,
      0,
      0.34 * big,
      0.34 * big,
      2.4,
      0.17,
      crit ? gfx.critBurst : gfx.C.starOrange,
      1,
      0,
      0.55,
      0,
      0,
      r0,
      3,
      0.75,
    );
    emit(
      gfx,
      FREE,
      STAR,
      to.x,
      to.y,
      to.z,
      0,
      0,
      0,
      0.23 * big,
      0.23 * big,
      2.3,
      0.15,
      crit ? gfx.critCore : gfx.C.starHot,
      1,
      0,
      0.5,
      0,
      0,
      r0 + 0.63,
      3,
      0.8,
    );
    if (crit)
      emit(
        gfx,
        FREE,
        BURST,
        to.x,
        to.y,
        to.z,
        0,
        0,
        0,
        0.42,
        0.42,
        1.5,
        0.12,
        gfx.critBurst,
        1,
        1,
        0.4,
        0,
        0,
        gfx.rnd() * 6,
        0,
        0.85,
      );
    const flecks = crit ? 3 : 1 + Math.floor(gfx.rnd() * 3);
    for (let i = 0; i < flecks; i++) {
      const side = (i - (flecks - 1) / 2) * gfx.rr(1.2, 1.9),
        back2 = gfx.rr(0.6, 2.2),
        up = gfx.rr(2.8, 4.6),
        sz = gfx.rr(0.15, 0.22) * (crit ? 1.15 : 1);
      emit(
        gfx,
        FREE,
        STAR,
        to.x,
        to.y,
        to.z,
        gfx.right.x * side + gfx.n.x * back2,
        up,
        gfx.right.z * side + gfx.n.z * back2,
        sz,
        sz,
        0.75,
        gfx.rr(0.55, 0.7),
        i % 2 ? gfx.C.starHot : gfx.C.starGold,
        1,
        0,
        0.7,
        11,
        0.6,
        gfx.rnd() * 6,
        gfx.rr(-9, 9),
        0.8,
      );
    }
    return;
  }
  const P = gfx.SURF[what];
  if (what === "metal") {
    // a hot flash, 5-8 bright sparks, a little grey smoke
    emit(gfx, FREE, GLOW, to.x, to.y, to.z, 0, 0, 0, 0.45, 0.45, 1.4, 0.06, gfx.C.spark, 1, 1, 0.3, 0, 0, 0, 0, 0.5);
    sparks(gfx, to, gfx.n, 5 + Math.floor(gfx.rnd() * 4), 1);
    puffs(gfx, to, gfx.n, 2, P.dust, 0.7, 0.8);
  } else if (what === "stone") {
    // 2-4 duller sparks, grey dust, chips
    emit(gfx, FREE, GLOW, to.x, to.y, to.z, 0, 0, 0, 0.32, 0.32, 1.3, 0.05, gfx.C.spark, 0.7, 1, 0.3, 0, 0, 0, 0, 0.5);
    sparks(gfx, to, gfx.n, 2 + Math.floor(gfx.rnd() * 3), 0.6);
    puffs(gfx, to, gfx.n, 4, P.dust);
    chips(gfx, to, gfx.n, 3, P.chip, 0.05, 0.06, 0.1);
  } else if (what === "wood") {
    // tan dust and long splinters
    puffs(gfx, to, gfx.n, 4, P.dust);
    chips(gfx, to, gfx.n, 5, P.chip, 0.045, 0.12, 0.2);
  } else if (what === "foliage") {
    // leaf flecks that flutter down, a green puff
    puffs(gfx, to, gfx.n, 2, P.dust, 0.6, 1.1);
    chips(gfx, to, gfx.n, 5, P.chip, 0.07, 0.07, 0.11, 3.5, 2.2, 0.7, 0.95);
  } else {
    // dirt: a dusty spray and clods
    puffs(gfx, to, gfx.n, 5, P.dust, 1.1, 1.3);
    chips(gfx, to, gfx.n, 4, P.chip, 0.06, 0.06, 0.09, 16, 0.3);
  }
}
