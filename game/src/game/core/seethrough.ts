// Who the see-through keeps visible. The hero always: behind a wall, a tower or a crate he shows as a stippled
// silhouette (render/silhouette.ts, as in Duckov), and enemy bodies dither where they cover his two capsules (body,
// gun; seeThroughActor). Plus the two nearest enemies that are attacking you right now (a windup, a charge, a bite, a
// burst of fire): the world dithers away over their body and the end they attack with (render/cutout.ts screen
// capsules; G1.5 council fix round, track C). An attacker's capsule fades in and out over FADE s, so a cut never pops.
import * as THREE from "three";
import { G, flat, type Enemy } from "./state";
import { CAPS, seeThroughActor, type Capsule } from "../render/cutout";
import { RENDER_ORDER, silhouetteOf, sizeSilhouette } from "../render/silhouette";
import { localPlayer } from "./players";

/** states in which an enemy is coming for you (ai/enemies.ts, ai/fauna.ts, ai/gunners.ts, ai/boss.ts) */
const ATTACKING = new Set([
  "windup",
  "charge",
  "bite",
  "gunwind",
  "burst",
  "cutlass",
  "slam",
  "swipe",
  "throwing",
  "lunge",
]);
const FADE = 0.12,
  RANGE = 24;
const fade = new Map<Enemy, number>();
const pool: Capsule[] = Array.from({ length: CAPS }, () => ({
  a: new THREE.Vector3(),
  b: new THREE.Vector3(),
  r: 0,
  s: 0,
  floor: 0,
}));
const dir = new THREE.Vector3();
let heroIn = 0;

/** every enemy's body gets its see-through variant now, at raid start, so stage.warm compiles it behind the curtain
 *  (the patch used to land the first time an actor came within 40 u: a 40-60 ms compile mid-fight, PERF_PLAN
 *  follow-ups 9 and 10). Actors spawned later share these programs */
export function seeThroughAll() {
  for (const e of G.enemies) {
    if (e.rig.root.userData.seeThrough) continue;
    seeThroughActor(e.rig.root);
    e.rig.root.userData.seeThrough = true;
  }
}
export function seeThroughCapsules(dt: number): Capsule[] {
  const me = localPlayer();
  const out: Capsule[] = [];
  // the hero: a capsule from the shins to under the hat brim (the radius rounds it off over the hat), and the gun
  heroIn = Math.min(1, heroIn + dt / FADE);
  const h = me.rig?.bounds.height ?? 2,
    p = me.pp;
  const body = pool[0];
  body.a.set(p.x, p.y + 0.35, p.z);
  body.b.set(p.x, p.y + Math.max(0.6, h - 0.45), p.z);
  body.r = 0.5;
  body.s = me.alive ? heroIn : 0;
  body.floor = p.y + 0.12;
  out.push(body);
  dir.copy(me.aimPoint).sub(p).setY(0);
  if (dir.lengthSq() < 1e-4) dir.set(Math.sin(me.aimYaw), 0, Math.cos(me.aimYaw));
  dir.normalize();
  const gun = pool[1];
  gun.a.set(p.x, p.y + 1.05, p.z);
  gun.b.copy(gun.a).addScaledVector(dir, 1.15);
  gun.r = 0.28;
  gun.s = body.s;
  gun.floor = body.floor;
  out.push(gun);
  // attackers: fade each in while it attacks, out after; the two nearest that are showing get the slots. Every enemy
  // body near you also lets the hero show through it (render/cutout.ts seeThroughActor; once per rig)
  for (const e of G.enemies) {
    if (!e.rig.root.userData.seeThrough && flat(e.p, me.pp) < 40) {
      seeThroughActor(e.rig.root);
      e.rig.root.userData.seeThrough = true;
    }
    const on = e.active && !e.down && ATTACKING.has(e.state) && flat(e.p, me.pp) < RANGE;
    const k = Math.max(0, Math.min(1, (fade.get(e) ?? 0) + (on ? dt : -dt) / FADE));
    if (k > 0) fade.set(e, k);
    else fade.delete(e);
  }
  const live = [...fade]
    .filter(([e]) => !e.down && e.active)
    .sort((a, b) => flat(a[0].p, me.pp) - flat(b[0].p, me.pp))
    .slice(0, (CAPS - 2) / 2);
  for (const [e, k] of live) {
    const r = e.rig.bounds.radius,
      eh = e.rig.bounds.height,
      fx = Math.sin(e.face),
      fz = Math.cos(e.face),
      i = out.length;
    const b = pool[i],
      f = pool[i + 1];
    b.a.set(e.p.x, e.p.y + Math.min(0.3, eh * 0.4), e.p.z);
    b.b.set(e.p.x, e.p.y + Math.max(eh - r * 0.5, eh * 0.6), e.p.z);
    b.r = Math.max(0.35, r);
    b.s = k;
    b.floor = e.p.y + 0.12;
    // the long axis and the business end: from behind the middle of the body out past its front (a croc's jaws reach
    // 0.95 u ahead of its origin; its back half lies along the same line)
    f.a.set(e.p.x - fx * r * 0.9, e.p.y + eh * 0.5, e.p.z - fz * r * 0.9);
    f.b.set(e.p.x + fx * (r + 0.9), e.p.y + eh * 0.5, e.p.z + fz * (r + 0.9));
    f.r = Math.max(0.35, Math.min(0.6, eh * 0.6));
    f.s = k;
    f.floor = b.floor;
    out.push(b, f);
  }
  return out;
}
let silhouette: THREE.SkinnedMesh | null = null;
const bufferSize = new THREE.Vector2();
const drawAfterWorld = (o: THREE.Object3D) => {
  if ((o as THREE.Mesh).isMesh && o !== silhouette) o.renderOrder = RENDER_ORDER.hero;
};
function heroBody(): THREE.SkinnedMesh | null {
  const me = localPlayer();
  let body: THREE.SkinnedMesh | null = null;
  me.rig.root.traverse((o) => {
    if (!body && (o as THREE.SkinnedMesh).isSkinnedMesh && o.userData.rigBody) body = o as THREE.SkinnedMesh;
  });
  return body;
}
/** the hero's silhouette for this raid: made (or moved onto a new body) at raid start, so stage.warm compiles it behind
 *  the curtain. show = false hides it (the vault has its own camera and no cover to stand behind) */
export function heroSilhouette(show: boolean) {
  const me = localPlayer();
  if (!me.rig) return;
  if (!show) {
    if (silhouette) silhouette.visible = false;
    return;
  }
  const body = heroBody();
  if (!body || !body.parent) return;
  if (!silhouette || silhouette.skeleton !== body.skeleton) {
    silhouette?.removeFromParent();
    silhouette = silhouetteOf(body);
  }
  if (silhouette.parent !== body.parent) body.parent.add(silhouette);
  silhouette.visible = true;
}
/** per raid frame: the silhouette follows the body's look, and whatever the hero wears or holds now draws after it */
export function updateHeroSilhouette() {
  const me = localPlayer();
  if (!silhouette || !silhouette.visible) return;
  const body = silhouette.parent?.children.find((o) => o.userData.rigBody) as THREE.SkinnedMesh | undefined;
  if (body && silhouette.geometry !== body.geometry) silhouette.geometry = body.geometry; // the look can change parts
  if (body) silhouette.visible = body.visible && me.alive;
  me.rig.root.traverse(drawAfterWorld);
  sizeSilhouette(G.stage.renderer.getDrawingBufferSize(bufferSize).y);
}
/** forget the attackers (a new raid) */
export function resetSeeThrough() {
  fade.clear();
  heroIn = 0;
}
