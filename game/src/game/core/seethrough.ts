// Who the see-through keeps visible. The hero always: behind a wall, a tower or a crate he shows as a stippled
// silhouette (render/silhouette.ts, as in Duckov), and enemy bodies dither where they cover his two capsules (body,
// gun; seeThroughActor). Plus the two nearest enemies that are attacking you right now (a windup, a charge, a bite, a
// burst of fire): the world dithers away over their body and the end they attack with (render/capsules.ts screen
// capsules; G1.5 council fix round, track C). An attacker's capsule fades in and out over FADE s, so a cut never pops.
// And the threats: the boss, anything telegraphing and anything fighting near the hero get a clearing in the plants
// like the hero's own (seeThroughFoci), so a crown never hides a wind-up.
import * as THREE from "three";
import { G, flat, type Enemy } from "./state";
import { CAPS, FOCI, type Focus } from "../render/cutout";
import { seeThroughActor, type Capsule } from "../render/capsules";
import { isBoss } from "../ai/bossrules";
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
/** states in which an enemy is in the fight but not striking this moment: it still earns a clearing when it is close */
const FIGHTING = new Set(["chase", "aim", "kite", "reposition", "recover", "reload", "notice", "roar", "stunned"]);
/** who gets a clearing like the hero's (lead, 2026-11-28; research/look/boss/FOREMAN_V2.md: at the 45 degree camera
 *  the yard's crowns covered the Foreman for whole wind-ups). The boss and anything telegraphing within `view` u of
 *  the hero (the screen reaches 16 u ahead; the rest is the aim lead and a margin), anything fighting within `near`
 *  u. A clearing eases in over `rise` s and out over `fall` s. Its radius is a share of the hero's that grows with
 *  the body: `size` = [share at no height, share per u of height, least, most] */
const THREAT = { view: 26, near: 12, rise: 0.2, fall: 0.45, size: [0.4, 0.12, 0.55, 0.9] } as const;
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
  // body near you also lets the hero show through it (render/capsules.ts seeThroughActor; once per rig)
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
/** the threat in each of the clearing's slots (it keeps its slot while it fades out, so nothing jumps) */
const held: (Enemy | null)[] = Array.from({ length: FOCI }, () => null);
const foci: Focus[] = Array.from({ length: FOCI }, () => ({ p: new THREE.Vector3(), size: 1, strength: 0 }));
const wanted: Enemy[] = [];
/** how much an enemy needs to be seen right now: 3 the boss, 2 telegraphing, 1 fighting close by, 0 not at all */
function threat(e: Enemy, hero: THREE.Vector3) {
  if (!e.active || e.down) return 0;
  const d = flat(e.p, hero);
  if (d > THREAT.view) return 0;
  if (isBoss(e)) return 3;
  if (ATTACKING.has(e.state)) return 2;
  return FIGHTING.has(e.state) && d < THREAT.near ? 1 : 0;
}
/** the threats the plants clear for, one per slot of render/cutout.ts updateFoci: the FOCI most pressing, then the
 *  nearest */
export function seeThroughFoci(dt: number): readonly Focus[] {
  const hero = localPlayer().pp;
  wanted.length = 0;
  for (const e of G.enemies) if (threat(e, hero) > 0) wanted.push(e);
  wanted.sort((a, b) => threat(b, hero) - threat(a, hero) || flat(a.p, hero) - flat(b.p, hero));
  wanted.length = Math.min(wanted.length, FOCI);
  // a wanted threat without a slot takes a free one
  for (const e of wanted) {
    if (held.includes(e)) continue;
    const free = held.indexOf(null);
    if (free >= 0) held[free] = e;
  }
  for (let i = 0; i < FOCI; i++) {
    const e = held[i];
    const f = foci[i];
    if (!e) continue;
    const on = wanted.includes(e);
    f.strength = Math.max(0, Math.min(1, f.strength + (on ? dt / THREAT.rise : -dt / THREAT.fall)));
    if (f.strength <= 0) {
      held[i] = null;
      continue;
    }
    const h = e.rig.bounds.height;
    const [base, perU, least, most] = THREAT.size;
    f.p.set(e.p.x, e.p.y + h * 0.5, e.p.z);
    f.size = Math.max(least, Math.min(most, base + perU * h));
  }
  return foci;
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
/** forget the attackers and the threats (a new raid) */
export function resetSeeThrough() {
  fade.clear();
  heroIn = 0;
  for (let i = 0; i < FOCI; i++) {
    held[i] = null;
    foci[i].strength = 0;
  }
}
