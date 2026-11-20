// The gun effects (GunFx): one pooled sprite batch, the brass pool and the muzzle light, built once by createGunFx
// (code-health D: its closure became GunFxState, and its parts became modules).
import * as THREE from "three";
import { BRASS, gunMat, merged, rod } from "./kingpin-mat";
import {
  FLAME,
  FREE,
  GRAV,
  GROUND,
  GunFxState,
  KingpinFx,
  LIGHT_I,
  LIGHT_T,
  SHELLS,
  SPARK,
  SPRITES,
  SPRITE_FRAG,
  SPRITE_VERT,
} from "./gunfx-state";
import { dust, speedLine, write } from "./gunfx-batch";
import { doImpact } from "./gunfx-impact";
import { fireFx } from "./gunfx-fire";
export function createGunFx(scene: THREE.Scene): KingpinFx {
  // ---- sprite batch
  const gfx = {} as GunFxState;
  gfx.sg = new THREE.InstancedBufferGeometry();
  gfx.sg.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3),
  );
  gfx.sg.setIndex([0, 1, 2, 0, 2, 3]);
  gfx.iattr = (name: string, size: number) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(SPRITES * size), size);
    a.setUsage(THREE.DynamicDrawUsage);
    gfx.sg.setAttribute(name, a);
    return a;
  };
  gfx.aPos = gfx.iattr("iPos", 3);
  gfx.aAxis = gfx.iattr("iAxis", 3);
  gfx.aShape = gfx.iattr("iShape", 4);
  gfx.aColor = gfx.iattr("iColor", 4);
  gfx.aMisc = gfx.iattr("iMisc", 2);
  gfx.sg.instanceCount = 0;
  gfx.sprites = new THREE.Mesh(
    gfx.sg,
    new THREE.ShaderMaterial({
      vertexShader: SPRITE_VERT,
      fragmentShader: SPRITE_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    }),
  );
  gfx.sprites.frustumCulled = false;
  gfx.sprites.renderOrder = 20;
  gfx.sprites.name = "kingpinFxSprites";
  scene.add(gfx.sprites);
  // ---- particle state (struct of arrays; a ring allocator overwrites the oldest when full)
  gfx.F = () => new Float32Array(SPRITES);
  gfx.kind = new Uint8Array(SPRITES);
  gfx.shape = new Uint8Array(SPRITES);
  gfx.age = gfx.F();
  gfx.life = gfx.F();
  gfx.px = gfx.F();
  gfx.py = gfx.F();
  gfx.pz = gfx.F();
  gfx.vx = gfx.F();
  gfx.vy = gfx.F();
  gfx.vz = gfx.F();
  gfx.sx = gfx.F();
  gfx.sy = gfx.F();
  gfx.grow = gfx.F();
  gfx.rot = gfx.F();
  gfx.spin = gfx.F();
  gfx.cr = gfx.F();
  gfx.cg = gfx.F();
  gfx.cb = gfx.F();
  gfx.al = gfx.F();
  gfx.fadeAt = gfx.F();
  gfx.add = gfx.F();
  gfx.grav = gfx.F();
  gfx.drag = gfx.F();
  gfx.pull = gfx.F();
  gfx.next = 0;
  gfx.seed = 0x2f6e2b1;
  gfx.rnd = () => {
    gfx.seed = (gfx.seed * 1664525 + 1013904223) >>> 0;
    return gfx.seed / 4294967296;
  };
  gfx.rr = (a: number, b: number) => a + (b - a) * gfx.rnd();
  gfx.col = (hex: string, boost = 1) => new THREE.Color(hex).multiplyScalar(boost);
  gfx.C = {
    // linear working colours; boosts above 1 are what the bloom pass picks up
    flash: gfx.col("#ffb347", 5),
    flashCore: gfx.col("#ff9a2a", 2.4),
    tracer: gfx.col("#ffd76a", 5.5),
    light: new THREE.Color("#ffc170"),
    starHot: gfx.col("#fffbe6", 2.6),
    starGold: gfx.col("#ffc81e", 1.5),
    starOrange: gfx.col("#ff9a1f", 1.15),
    spark: gfx.col("#ffe2a8", 4),
    dustA: gfx.col("#c9a468"),
    dustB: gfx.col("#9a7245"),
    dustC: gfx.col("#dcbf8a"),
    chipA: gfx.col("#6e4a28"),
    chipB: gfx.col("#b98f58"),
  };
  gfx.SMOKE = gfx.col("#f3ece0");
  // ---- brass pool
  gfx.shellGeo = (() => {
    // oversized so it reads from 40 u
    const parts = [rod(BRASS, 0.036, 0.125, 0, 0, 0, 8), rod("#c98a2c", 0.041, 0.018, 0, 0, -0.062, 8)];
    return merged(parts);
  })();
  gfx.shellFade = new THREE.InstancedBufferAttribute(new Float32Array(SHELLS).fill(1), 1);
  gfx.shellFade.setUsage(THREE.DynamicDrawUsage);
  gfx.shellGeo.setAttribute("iFade", gfx.shellFade);
  gfx.shellMat = gunMat(0.3, "attr");
  gfx.shells = new THREE.InstancedMesh(gfx.shellGeo, gfx.shellMat, SHELLS);
  gfx.shells.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  gfx.shells.frustumCulled = false;
  gfx.shells.name = "kingpinFxShells";
  gfx.shells.count = 0;
  scene.add(gfx.shells);
  gfx.sT = new Float32Array(SHELLS).fill(-1);
  gfx.sP = new Float32Array(SHELLS * 3);
  gfx.sV = new Float32Array(SHELLS * 3);
  gfx.sAx = new Float32Array(SHELLS * 3);
  gfx.sAng = new Float32Array(SHELLS);
  gfx.sSpin = new Float32Array(SHELLS);
  gfx.sYaw = new Float32Array(SHELLS);
  gfx.sState = new Uint8Array(SHELLS); // 0 flying, 1 bounced, 2 lying
  gfx.sLife = new Float32Array(SHELLS); // total seconds from ejection, 0.9-1.2 (sT runs from the ejection)
  gfx.sNext = 0;
  // ---- light
  gfx.light = new THREE.PointLight(gfx.C.light, 0, 7, 2);
  gfx.light.name = "kingpinFxLight";
  scene.add(gfx.light);
  gfx.lightT = 1;
  // ---- scratch
  gfx.m0 = new THREE.Vector3();
  gfx.dir = new THREE.Vector3();
  gfx.e0 = new THREE.Vector3();
  gfx.right = new THREE.Vector3();
  gfx.back = new THREE.Vector3();
  gfx.n = new THREE.Vector3();
  gfx.t1 = new THREE.Vector3();
  gfx.t2 = new THREE.Vector3();
  gfx.mtx = new THREE.Matrix4();
  gfx.q = new THREE.Quaternion();
  gfx.q2 = new THREE.Quaternion();
  gfx.ax = new THREE.Vector3();
  gfx.pos = new THREE.Vector3();
  gfx.scl = new THREE.Vector3();
  gfx.UP = new THREE.Vector3(0, 1, 0);
  gfx.liveSprites = 0;
  gfx.liveShells = 0;

  gfx.SURF = {
    // per-surface colours (linear; > 1 feeds the bloom)
    dirt: {
      dust: [gfx.col("#9a7448"), gfx.col("#7c5a38"), gfx.col("#b28c5c")],
      chip: [gfx.col("#4e3620"), gfx.col("#6a4a2c")],
    },
    wood: { dust: [gfx.C.dustA, gfx.C.dustB, gfx.C.dustC], chip: [gfx.col("#c79a5e"), gfx.C.chipA] },
    stone: {
      dust: [gfx.col("#b9b1a4"), gfx.col("#9d968b"), gfx.col("#cfc8bb")],
      chip: [gfx.col("#8d877c"), gfx.col("#6f6a62")],
    },
    metal: {
      dust: [gfx.col("#9da0a6"), gfx.col("#b9bcc2"), gfx.col("#8a8d94")],
      chip: [gfx.col("#5d6168"), gfx.col("#7d8189")],
    },
    foliage: {
      dust: [gfx.col("#8fc461"), gfx.col("#a9d47a"), gfx.col("#79b04f")],
      chip: [gfx.col("#4f9a3a"), gfx.col("#7cc04f")],
    },
  };
  gfx.sparkHot = gfx.col("#fff0c8", 5);
  gfx.sparkDim = gfx.col("#fff0c8", 3);
  gfx.sparkWarm = gfx.col("#ffb347", 3.2);
  gfx.critBurst = gfx.col("#ff6b57", 3);
  gfx.critCore = gfx.col("#ffe14a", 3.4);
  // ---- generic emitters the dash, footsteps and others share (same batch, no extra draw call)
  gfx.dustC = new THREE.Color();
  gfx.lineC = gfx.col("#d8f6ff", 1.6);
  gfx.fx = {
    groundY: () => 0,
    impact(at, d, hit) {
      doImpact(gfx, at, d, hit === "enemy" ? "enemy" : "dirt");
    },
    impactOn(at, d, what, crit) {
      doImpact(gfx, at, d, what, crit);
    },
    dust(at, dx, dz, count, color, size) {
      dust(gfx, at, dx, dz, count, color, size);
    },
    speedLine(at, ax, ay, az, width, life, alpha) {
      speedLine(gfx, at, ax, ay, az, width, life, alpha);
    },
    fire(muzzle, eject, to, hit) {
      fireFx(gfx, muzzle, eject, to, hit);
    },
    update(dt) {
      updateFx(gfx, dt);
    },
    stats: () => ({
      drawCalls: (gfx.liveSprites > 0 ? 1 : 0) + (gfx.liveShells > 0 ? 1 : 0),
      sprites: gfx.liveSprites,
      shells: gfx.liveShells,
      triangles: gfx.liveSprites * 2 + gfx.liveShells * (gfx.shellGeo.attributes.position.count / 3),
    }),
  };
  return gfx.fx;
}
function updateFx(gfx: GunFxState, dt: number) {
  for (let i = 0; i < SPRITES; i++) {
    if (!gfx.kind[i]) continue;
    gfx.age[i] += dt;
    if (gfx.age[i] >= gfx.life[i]) {
      gfx.kind[i] = 0;
      continue;
    }
    if ((gfx.kind[i] !== FREE && gfx.kind[i] !== SPARK) || gfx.shape[i] === FLAME) continue;
    const d = Math.exp(-gfx.drag[i] * dt);
    gfx.vy[i] -= gfx.grav[i] * dt;
    gfx.vx[i] *= d;
    gfx.vy[i] *= d;
    gfx.vz[i] *= d;
    gfx.px[i] += gfx.vx[i] * dt;
    gfx.py[i] += gfx.vy[i] * dt;
    gfx.pz[i] += gfx.vz[i] * dt;
    gfx.rot[i] += gfx.spin[i] * dt;
  }
  if (gfx.lightT < 1) {
    gfx.lightT = Math.min(1, gfx.lightT + dt / LIGHT_T);
    const k = 1 - gfx.lightT;
    gfx.light.intensity = LIGHT_I * k * k;
  }
  for (let i = 0; i < SHELLS; i++) {
    if (gfx.sT[i] < 0) continue;
    const o = i * 3;
    gfx.sT[i] += dt;
    if (gfx.sT[i] > gfx.sLife[i]) {
      gfx.sT[i] = -1;
      continue;
    }
    if (gfx.sState[i] === 2) continue;
    gfx.sV[o + 1] -= GRAV * dt;
    gfx.sP[o] += gfx.sV[o] * dt;
    gfx.sP[o + 1] += gfx.sV[o + 1] * dt;
    gfx.sP[o + 2] += gfx.sV[o + 2] * dt;
    gfx.sAng[i] += gfx.sSpin[i] * dt;
    const gy = gfx.fx.groundY(gfx.sP[o], gfx.sP[o + 2]) + GROUND;
    if (gfx.sP[o + 1] <= gy && gfx.sV[o + 1] < 0) {
      gfx.sP[o + 1] = gy;
      if (gfx.sState[i] === 0) {
        gfx.sState[i] = 1;
        gfx.sV[o + 1] *= -0.38;
        gfx.sV[o] *= 0.5;
        gfx.sV[o + 2] *= 0.5;
        gfx.sSpin[i] *= 0.6;
      } // the one bounce
      else gfx.sState[i] = 2; // then it lies there
    }
  }
  write(gfx);
}
