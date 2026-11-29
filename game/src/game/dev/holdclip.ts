// Does a held gun pass through the monkey that holds it? (Moo 2026-11-21: "we gotta make sure when the player models
// hold the guns they dont phase thru the player".) A dev probe for tools/gunclip.mjs, reached as window.__ui.holdClip
// under ?dev. It puts the local player in a held state through the real fields, runs the real render pass
// (core/raid-render.ts renderRaid: the rig's pose, the long-gun hold, the gun in the hand), then measures the posed
// meshes:
//   the gun    points sampled over every visible gun triangle (SAMPLE apart), in world space
//   the body   every visible triangle of the rig and what it wears, skinned to the pose, in world space
//   inside     a gun point is under the surface when its nearest body triangle faces away from it and the winding
//              number of that mesh about the point is over a half; its depth is the distance to that triangle
// Each body triangle is named by the bone that moves it most, so a result says which part the gun went into. The
// hands that grip the gun, and the wrists behind them, are left out: a hand is meant to wrap the grip.
import * as THREE from "three";
import { G, type Player } from "../core/state";
import { localPlayer } from "../core/players";
import { renderRaid } from "../core/raid-render";

/** gun points are this far apart at most, in world units (the monkey is 2.0 tall) */
const SAMPLE = 0.05;
/** the winding number's clumps are cells this wide, and a clump this many widths away is one dipole */
const CLUMP = 0.2;
const FAR = 3;
/** the furthest a point's nearest surface is looked for; nothing is this deep in a monkey's arm or chest */
const MAX_DEPTH = 0.45;
/** body triangles further than this from the gun's box are not tested */
const REACH = 0.3;
const STEP = 1 / 60;
/** frames a state is held before it is measured, so the rig's eased layers (aim, long hold) have settled */
const SETTLE = 45;
/** a moving state is measured at this many moments of its stride, the worst kept */
const PHASES = 3;
const GRIP = /^(sk_)?(hand|thumb)_/;
/** the wrist behind a gripping hand counts as the grip too: body triangles this near a hand that is on the gun are
 *  left out (a monkey's sleeve is 0.16 wide, and a pistol's slide ends 0.2 behind its grip, over the wrist) */
const WRIST = 0.22;
/** a hand is on the gun when its socket is this near a gun point */
const ON_GUN = 0.12;

/** one held state: how the player moves and which timed action is at which moment */
export type HoldState = {
  /** ground speed, u/s */
  speed?: number;
  /** the way the legs go against the aim, radians (0 forward, PI backwards) */
  moveVsAim?: number;
  fire?: number;
  reload?: number;
  hurt?: number;
  roll?: number;
  /** sprinting (the carry), and the aim's world yaw when the picture needs one (else the cursor's) */
  sprint?: boolean;
  aim?: number;
  /** a crate's loot screen is open; a heal is this far through (0-1); the gun was drawn this many seconds ago */
  search?: boolean;
  use?: number;
  draw?: number;
  /** frames the state is held before it is looked at, when fewer than the settle time: a change caught part-way;
   *  and the settled state it is come to from (a sprint, a dash), when the way between the two is the point */
  frames?: number;
  from?: HoldState;
};
export type ClipResult = {
  /** gun points tested and how many were under the body's surface */
  points: number;
  inside: number;
  /** the deepest point, world units, and the part it was in */
  depth: number;
  part: string;
  /** per part: [points inside, deepest] */
  parts: Record<string, [number, number]>;
};

type P3 = THREE.Vector3;
type Tri = { a: P3; b: P3; c: P3; n: P3; mid: P3; r: number };
/** a clump of a mesh's triangles, for the winding number from afar: where it is, how wide, its summed area normal */
type Clump = { tris: Tri[]; mid: THREE.Vector3; r: number; lean: THREE.Vector3 };
/** one body mesh in the pose: all of it in clumps (for the winding number) and the triangles near the gun, by part */
type Shell = { clumps: Clump[]; near: { tri: Tri; part: string }[] };
const V = new THREE.Vector3(),
  CP = new THREE.Vector3(),
  TRI = new THREE.Triangle(),
  A = new THREE.Vector3(),
  B = new THREE.Vector3(),
  C = new THREE.Vector3();

function shown(o: THREE.Object3D, top: THREE.Object3D) {
  for (let p: THREE.Object3D | null = o; p && p !== top.parent; p = p.parent) if (!p.visible) return false;
  return true;
}
/** the bone that moves a vertex most; a rigid piece takes its own name, or the name of what it hangs from */
function partOf(mesh: THREE.Mesh, i: number) {
  const g = mesh.geometry,
    si = g.getAttribute("skinIndex"),
    sw = g.getAttribute("skinWeight");
  if (!(mesh instanceof THREE.SkinnedMesh) || !si || !sw) {
    for (let p: THREE.Object3D | null = mesh; p; p = p.parent) if (p.name) return p.name;
    return "prop";
  }
  let best = 0;
  for (let k = 1; k < 4; k++) if (sw.getComponent(i, k) > sw.getComponent(i, best)) best = k;
  return mesh.skeleton.bones[si.getComponent(i, best)]?.name ?? mesh.name;
}
/** a mesh's vertices where the pose puts them, in world space */
function posed(mesh: THREE.Mesh) {
  const n = mesh.geometry.getAttribute("position").count,
    out: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) out.push(mesh.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld));
  return out;
}
function triangles(mesh: THREE.Mesh, each: (i: number, j: number, k: number) => void) {
  const idx = mesh.geometry.index,
    n = idx ? idx.count : mesh.geometry.getAttribute("position").count;
  for (let t = 0; t + 2 < n; t += 3) {
    if (idx) each(idx.getX(t), idx.getX(t + 1), idx.getX(t + 2));
    else each(t, t + 1, t + 2);
  }
}

/** the body's meshes that reach the gun's box, posed */
function bodyShells(rig: THREE.Object3D, gun: THREE.Object3D, box: THREE.Box3, grips: THREE.Vector3[]) {
  const reach = box.clone().expandByScalar(REACH),
    out: Shell[] = [];
  rig.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !shown(mesh, rig)) return;
    for (let p: THREE.Object3D | null = mesh; p; p = p.parent) if (p === gun) return;
    const at = posed(mesh),
      cells = new Map<string, Clump>(),
      shell: Shell = { clumps: [], near: [] };
    triangles(mesh, (i, j, k) => {
      const a = at[i],
        b = at[j],
        c = at[k],
        n = new THREE.Vector3().subVectors(b, a).cross(V.subVectors(c, a));
      if (n.lengthSq() < 1e-12) return;
      const mid = new THREE.Vector3().add(a).add(b).add(c).divideScalar(3),
        r = Math.max(mid.distanceTo(a), mid.distanceTo(b), mid.distanceTo(c)),
        key = `${Math.floor(mid.x / CLUMP)},${Math.floor(mid.y / CLUMP)},${Math.floor(mid.z / CLUMP)}`,
        clump = cells.get(key) ?? { tris: [], mid: new THREE.Vector3(), r: 0, lean: new THREE.Vector3() };
      cells.set(key, clump);
      clump.lean.addScaledVector(n, 0.5); // the cross product is twice the triangle's area, along its normal
      const tri = { a, b, c, n: n.clone().normalize(), mid, r };
      clump.tris.push(tri);
      if (reach.distanceToPoint(mid) > r) return;
      shell.near.push({ tri, part: grips.some((g) => g.distanceTo(mid) < WRIST) ? "hand_grip" : partOf(mesh, i) });
    });
    if (!shell.near.length) return;
    for (const clump of cells.values()) {
      for (const t of clump.tris) clump.mid.add(t.mid);
      clump.mid.divideScalar(clump.tris.length);
      for (const t of clump.tris) clump.r = Math.max(clump.r, clump.mid.distanceTo(t.mid) + t.r);
      shell.clumps.push(clump);
    }
    out.push(shell);
  });
  return out;
}

/** points over the gun's visible triangles, SAMPLE apart at most, once each */
function gunPoints(gun: THREE.Object3D) {
  const seen = new Set<string>(),
    out: THREE.Vector3[] = [];
  const add = (p: THREE.Vector3) => {
    const key = `${Math.round(p.x * 100)},${Math.round(p.y * 100)},${Math.round(p.z * 100)}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(p.clone());
  };
  gun.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !shown(mesh, gun)) return;
    const at = posed(mesh);
    triangles(mesh, (i, j, k) => {
      const a = at[i],
        b = at[j],
        c = at[k],
        steps = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / SAMPLE));
      for (let u = 0; u <= steps; u++)
        for (let v = 0; u + v <= steps; v++) {
          const s = u / steps,
            t = v / steps;
          add(
            V.copy(a)
              .multiplyScalar(1 - s - t)
              .addScaledVector(b, s)
              .addScaledVector(c, t),
          );
        }
    });
  });
  return out;
}

/** The winding number of a mesh about a point: the solid angles of its triangles, summed, over 4 pi. About 1 inside
 *  a closed mesh and 0 outside it, and it stays a fair answer where a mesh is open (a cuff, a collar, a hat's
 *  underside), which a nearest-face or ray-parity test does not. A clump FAR times its width away is taken as one
 *  dipole (its summed area normal at its middle), the usual fast winding number. */
function winding(p: THREE.Vector3, shell: Shell) {
  let sum = 0;
  for (const clump of shell.clumps) {
    const d = V.subVectors(clump.mid, p),
      far = d.length();
    if (far > clump.r * FAR) {
      sum += clump.lean.dot(d) / (far * far * far);
      continue;
    }
    for (const t of clump.tris) {
      A.subVectors(t.a, p);
      B.subVectors(t.b, p);
      C.subVectors(t.c, p);
      const la = A.length(),
        lb = B.length(),
        lc = C.length();
      sum += 2 * Math.atan2(A.dot(V.crossVectors(B, C)), la * lb * lc + A.dot(B) * lc + A.dot(C) * lb + B.dot(C) * la);
    }
  }
  return sum / (4 * Math.PI);
}

/** how far the posed gun is inside the posed body, right now */
function measureClip(rig: THREE.Object3D, gun: THREE.Object3D, hands: THREE.Object3D[]): ClipResult {
  rig.updateMatrixWorld(true);
  const points = gunPoints(gun),
    grips = hands
      .map((h) => h.getWorldPosition(new THREE.Vector3()))
      .filter((h) => points.some((p) => p.distanceTo(h) < ON_GUN)),
    shells = bodyShells(rig, gun, new THREE.Box3().setFromPoints(points), grips),
    res: ClipResult = { points: points.length, inside: 0, depth: 0, part: "", parts: {} };
  for (const p of points) {
    // the nearest surface, and whether it faces away (cheap); then the winding number settles it
    let best = MAX_DEPTH,
      part = "",
      under = false,
      shell: Shell | null = null;
    for (const s of shells)
      for (const { tri: t, part: name } of s.near) {
        if (p.distanceTo(t.mid) - t.r >= best) continue;
        TRI.set(t.a, t.b, t.c).closestPointToPoint(p, CP);
        const d = CP.distanceTo(p);
        if (d >= best) continue;
        best = d;
        part = name;
        shell = s;
        under = V.subVectors(p, CP).dot(t.n) < 0;
      }
    if (!under || !shell || GRIP.test(part) || winding(p, shell) < 0.5) continue;
    res.inside++;
    const entry = (res.parts[part] ??= [0, 0]);
    entry[0]++;
    entry[1] = Math.max(entry[1], best);
    if (best > res.depth) {
      res.depth = best;
      res.part = part;
    }
  }
  return res;
}

/** stands for the crate whose loot screen is open: the pose only asks whether there is one */
const BEING_SEARCHED = {} as NonNullable<Player["searching"]>;
/** put the local player in a held state through the real fields, run `settle` frames of the real render pass, and
 *  hand back what puts its fields back (tools/gunclip.mjs measures in between, tools/gunhold.mjs takes a picture) */
export function enterHold(state: HoldState) {
  const me = localPlayer(),
    keep = {
      fireT: me.fireT,
      reloadT: me.reloadT,
      hurtT: me.hurtT,
      rollT: me.rollT,
      meleeT: me.meleeT,
      moveYaw: me.moveYaw,
      aimYaw: me.aimYaw,
      sprinting: me.sprinting,
      searching: me.searching,
      useItem: me.useItem,
      drawT: me.drawT,
      vel: me.vel.clone(),
      aimPoint: me.aimPoint.clone(),
    };
  if (state.from) enterHold({ ...state.from, aim: state.aim });
  const speed = state.speed ?? 0;
  me.fireT = state.fire ?? 1;
  me.reloadT = state.reload ?? -1;
  me.hurtT = state.hurt ?? -1;
  me.rollT = state.roll ?? -1;
  me.meleeT = -1;
  me.sprinting = !!state.sprint;
  if (state.search) me.searching = BEING_SEARCHED;
  if (state.use !== undefined) me.useItem = { id: "bandage", t: state.use, time: 1 };
  if (state.draw !== undefined) me.drawT = state.draw;
  if (state.aim !== undefined) {
    me.aimYaw = state.aim;
    me.aimPoint.set(me.pp.x + Math.sin(state.aim) * 6, me.pp.y + 1, me.pp.z + Math.cos(state.aim) * 6);
  }
  me.moveYaw = me.aimYaw + (state.moveVsAim ?? 0);
  me.vel.set(Math.sin(me.moveYaw) * speed, 0, Math.cos(me.moveYaw) * speed);
  for (let i = 0; i < (state.frames ?? SETTLE); i++) holdFrame();
  return () => {
    Object.assign(me, { ...keep, vel: me.vel.copy(keep.vel), aimPoint: me.aimPoint.copy(keep.aimPoint) });
  };
}
function holdFrame() {
  G.time += STEP;
  renderRaid(STEP);
}

/** hold the local player in a state through the real render pass and measure the gun against the body */
export function holdClip(state: HoldState = {}): ClipResult {
  const me = localPlayer(),
    leave = enterHold(state),
    hands = [me.rig.sockets.handR, me.rig.sockets.handL];
  let worst = measureClip(me.rig.root, me.gun.root, hands);
  for (let i = 1; (state.speed ?? 0) > 0 && i < PHASES; i++) {
    for (let k = 0; k < 9; k++) holdFrame();
    const next = measureClip(me.rig.root, me.gun.root, hands);
    if (next.depth > worst.depth) worst = next;
  }
  leave();
  return worst;
}
