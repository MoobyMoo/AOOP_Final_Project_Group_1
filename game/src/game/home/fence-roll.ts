// Double or Nothing at the Fence's counter, in 3D (home/econ-ui.ts plays it when you roll on the payout slip). The
// result is already decided and paid by core/gamble.ts before anything moves: this file only shows it. The coin is
// tossed and lands on exactly the side that was rolled (or on its edge); the wheel's rotor spins and the ball drops
// into a pocket of exactly the rolled colour. The props are Fable's (home/factory-models.md): fence_coin (0.24 across,
// 0.05 thick, heads = +y), fence_roulette with its rotor roulette_top (37 pockets: pocket k is green for k = 0, red for
// odd k, black for even k; pocket k sits at angle k x 360/37 degrees in Blender, so -k x 360/37 about +y here).
//
// Timing follows the sounds: coinFlip on the toss, coinLand on the touchdown; the rouletteSpin take carries the ball's
// slowing ticks, goes quiet at 2.65 s and drops the ball at 3.0 s, so the ball lands in its pocket at 3.0 s.
import * as THREE from "three";
import { mat } from "../render/shading";

const SEG = (Math.PI * 2) / 37;
export type FenceRig = {
  wheel: THREE.Object3D;
  top: THREE.Mesh;
  coin: THREE.Object3D;
  ball: THREE.Mesh;
  base: number;
  rest: { pos: THREE.Vector3; rot: THREE.Euler };
};
const rigs = new WeakMap<THREE.Object3D, FenceRig>();

/** the Fence's props, made ready to animate (once per model): the ball baked into the rotor is hidden (its vertices
 *  collapse to a point) and replaced by a loose ball the roll can move; null when the props aren't there */
export function fenceRig(fence: THREE.Object3D | null): FenceRig | null {
  if (!fence) return null;
  const hit = rigs.get(fence);
  if (hit) return hit;
  const wheel = fence.getObjectByName("roulette_wheel"),
    top = wheel?.getObjectByName("roulette_top") as THREE.Mesh | undefined,
    coin = fence.getObjectByName("fence_coin");
  if (!wheel || !top?.isMesh || !coin) return null;
  // the baked ball: rotor-local, centre 0.02 up at radius 0.147 in pocket 8, radius 0.015. Find its centre from the
  // vertices that can only be the ball (between the pocket radii and above the floor at y 0.008), then collapse every
  // vertex within its radius to one point (the pocket floor's vertices lie on radii 0.118 and 0.176, out of reach)
  const geo = top.geometry.clone(),
    pos = geo.getAttribute("position") as THREE.BufferAttribute,
    c = new THREE.Vector3();
  let n = 0;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i),
      r = Math.hypot(x, z);
    if (r > 0.128 && r < 0.168 && y > 0.0105) {
      c.x += x;
      c.z += z;
      n++;
    }
  }
  // the baked ball rests in pocket 8 (vault_factory.py: "the eighth pocket"): its angle anchors the ring
  const base = n ? Math.atan2(c.z, c.x) : -8 * SEG;
  if (n) {
    c.set(c.x / n, 0.02, c.z / n);
    for (let i = 0; i < pos.count; i++)
      if (Math.hypot(pos.getX(i) - c.x, pos.getY(i) - c.y, pos.getZ(i) - c.z) < 0.0175) pos.setXYZ(i, c.x, 0.004, c.z);
    pos.needsUpdate = true;
    geo.computeBoundingSphere();
    top.geometry = geo;
  }
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(0.0165, 14, 10),
    mat("#fffaf0", { rough: 0.3, emissive: "#fff2d8", ei: 0.35 }),
  );
  ball.name = "roulette_ball";
  ball.castShadow = true;
  top.add(ball);
  const rig: FenceRig = {
    wheel,
    top,
    coin,
    ball,
    base: base + 8 * SEG,
    rest: { pos: coin.position.clone(), rot: coin.rotation.clone() },
  };
  placeBall(rig, 8, 0.147, 0.02);
  rigs.set(fence, rig);
  return rig;
}
/** rotor-local angle of pocket k (about +y, three.js atan2(z, x) convention) */
const pocketAngle = (rig: FenceRig, k: number) => rig.base - k * SEG;
function placeBall(rig: FenceRig, k: number, r: number, y: number, off = 0) {
  const a = pocketAngle(rig, k) + off;
  rig.ball.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
}
/** which colour the ball sits on: the colour of the pocket-floor triangle under it (tests read this to check the
 *  outcome) */
export function ballColour(rig: FenceRig): string {
  const g = rig.top.geometry,
    pos = g.getAttribute("position"),
    col = g.getAttribute("color"),
    idx = g.getIndex(),
    b = rig.ball.position;
  if (!col) return "unknown";
  const tris = idx ? idx.count / 3 : pos.count / 3,
    v = (t: number, j: number) => (idx ? idx.getX(t * 3 + j) : t * 3 + j);
  const floor = (i: number) => {
    const y = pos.getY(i);
    return y > 0.006 && y < 0.0105;
  };
  for (let t = 0; t < tris; t++) {
    const a = v(t, 0),
      bb = v(t, 1),
      cc = v(t, 2);
    if (!floor(a) || !floor(bb) || !floor(cc)) continue;
    const ax = pos.getX(a),
      az = pos.getZ(a),
      bx = pos.getX(bb),
      bz = pos.getZ(bb),
      cx = pos.getX(cc),
      cz = pos.getZ(cc);
    const d1 = (b.x - bx) * (az - bz) - (ax - bx) * (b.z - bz),
      d2 = (b.x - cx) * (bz - cz) - (bx - cx) * (b.z - cz),
      d3 = (b.x - ax) * (cz - az) - (cx - ax) * (b.z - az);
    if ((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0)) continue;
    const R = (col.getX(a) + col.getX(bb) + col.getX(cc)) / 3,
      G = (col.getY(a) + col.getY(bb) + col.getY(cc)) / 3,
      B = (col.getZ(a) + col.getZ(bb) + col.getZ(cc)) / 3;
    return G > R * 1.2 && G > B ? "green" : R > G * 1.6 && R > B * 1.6 ? "red" : "black";
  }
  return "unknown";
}
/** the colour of every pocket, k = 0..36, read off the rotor (a test aid: it should be green, then red/black
 *  alternating) */
export function pocketColours(rig: FenceRig): string[] {
  const keep = rig.ball.position.clone(),
    out: string[] = [];
  for (let k = 0; k < 37; k++) {
    placeBall(rig, k, 0.147, 0.02);
    out.push(ballColour(rig));
  }
  rig.ball.position.copy(keep);
  return out;
}
/** which face of the coin is up: heads (+y), tails, or edge */
export function coinFace(rig: FenceRig): string {
  rig.coin.updateMatrixWorld(true);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(rig.coin.getWorldQuaternion(new THREE.Quaternion()));
  return up.y > 0.7 ? "heads" : up.y < -0.7 ? "tails" : "edge";
}

// ---------------------------------------------------------------- the animations (driven by the caller's clock)
export type Roll = { step(t: number): void; duration: number; land: number; focus(): THREE.Vector3 };
const easeOut = (k: number, p: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, k)), p);
/** the coin: tossed about 0.75 m, spinning end over end, in slow motion as it comes down, landing at `land` s on the
 *  rolled face. The edge wobbles before it settles upright. step(duration) is the final pose exactly. */
export function coinRoll(rig: FenceRig, side: string): Roll {
  const coin = rig.coin,
    p0 = rig.rest.pos.clone(),
    yaw = rig.rest.rot.y,
    H = 0.7,
    FLY = 2.3,
    SETTLE = side === "edge" ? 1.1 : 0.6;
  const end = Math.PI * 2 * 4 + (side === "tails" ? Math.PI : side === "edge" ? Math.PI / 2 : 0);
  const landY = side === "edge" ? p0.y - 0.025 + 0.12 : p0.y; // on its edge the centre stands a radius above the marble
  // it lands a hand's width nearer you, away from the Fence
  const p1 = p0.clone().add(new THREE.Vector3(-0.06, 0, 0.12));
  coin.rotation.order = "YXZ";
  const pose = (s: number, flip: number, hop: number) => {
    coin.position.lerpVectors(p0, p1, s);
    coin.position.y = THREE.MathUtils.lerp(p0.y, landY, s) + H * 4 * s * (1 - s) + hop;
    coin.rotation.set(flip, yaw, 0);
  };
  return {
    duration: FLY + SETTLE,
    land: FLY,
    // framed from the front: the coin's arc on the left, the Fence's head and shoulders behind the counter (his
    // window's space: the counter top is y 1.07, he stands at z -0.55)
    focus: () => coin.parent!.localToWorld(new THREE.Vector3(p0.x * 0.5, 1.5, -0.1)),
    step(t) {
      if (t < FLY) {
        const s = easeOut(t / FLY, 1.7);
        pose(s, end * easeOut(t / FLY, 1.25), 0);
        return;
      }
      const u = Math.min(1, (t - FLY) / SETTLE),
        damp = (1 - u) * (1 - u);
      if (side === "edge")
        pose(1, end + 0.42 * damp * Math.sin(u * 22), 0); // teetering, then upright
      // a little hop and a rattle
      else pose(1, end + 0.18 * damp * Math.sin(u * 30), 0.035 * Math.max(0, Math.sin(u * Math.PI * 2)) * damp);
    },
  };
}
/** the wheel: the rotor spins down over about 4 s; the ball runs the other way round the bowl, spirals in and drops
 *  into pocket k at `land` (3.0 s, the take's drop), then rides it until the rotor stops with that pocket facing
 *  `toward` */
export function wheelRoll(rig: FenceRig, k: number, toward: THREE.Vector3): Roll {
  const top = rig.top,
    DROP = 3.0,
    STOP = 4.3,
    TURNS = Math.PI * 2 * 3,
    CHASE = Math.PI * 2 * 6;
  // end with pocket k facing the camera: its bowl-frame angle (pocket angle - rotor angle) = the camera's direction
  const dir = top.parent!.worldToLocal(toward.clone()).sub(top.position),
    face = Math.atan2(dir.z, dir.x);
  const start = top.rotation.y,
    need = pocketAngle(rig, k) - face;
  const endRot = start + TURNS + THREE.MathUtils.euclideanModulo(need - start - TURNS, Math.PI * 2);
  return {
    duration: STOP + 0.5,
    land: DROP,
    focus: () => rig.wheel.localToWorld(new THREE.Vector3(0, 0.1, 0)),
    step(t) {
      top.rotation.y = endRot - (endRot - start) * (1 - easeOut(t / STOP, 3));
      if (t < DROP) {
        const u = t / DROP,
          off = -CHASE * (1 - u) * (1 - u); // the ball against the rotor, caught at the drop
        const r = u < 0.72 ? 0.235 : THREE.MathUtils.lerp(0.235, 0.147, easeOut((u - 0.72) / 0.28, 2));
        const y =
          0.02 +
          (0.022 * (r - 0.147)) / 0.088 +
          (u > 0.72 ? 0.008 * Math.abs(Math.sin((u - 0.72) * 40)) * (1 - u) * 3 : 0); // it skips over the frets
        placeBall(rig, k, r, y, off);
      } else {
        const v = Math.min(1, (t - DROP) / 0.25);
        placeBall(rig, k, 0.147, 0.02 + 0.01 * Math.sin(v * Math.PI) * (1 - v));
      }
    },
  };
}
/** put the coin back where it rests on the counter */
export function restCoin(rig: FenceRig) {
  rig.coin.position.copy(rig.rest.pos);
  rig.coin.rotation.copy(rig.rest.rot);
}
