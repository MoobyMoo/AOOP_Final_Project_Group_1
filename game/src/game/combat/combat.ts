// Shots, melee, damage, knockouts, breakable walls, noise. Feedback channels are separate (CODE_FINDINGS rule 8):
// enemy flash 90 ms, sound, camera kick on the shot and on kills/hurt only, knockback, hit-stop only on melee kills.
import * as THREE from "three";
import { G, V, flat, angDiff, type Enemy, simRandom } from "../core/state";
import { BRIEFCASE, ENEMY, FEEL, GEAR_CRIT_BASE } from "./weapons";
import { breakWall, isWall, gate, los, zoneAt } from "../world/grid";
import { rayShot, wallAt } from "../world/grid-query";
import { sfx, gunShot, shellOn } from "../core/audio";
import { acousticAt } from "./acoustics";
import { burst, floatText } from "../../fx";
import { hud } from "../ui/hudport";
import { makeNoise } from "./noise";
import { breakWallVisual } from "../world/props-live";
import { recordBotCombat } from "../core/bot";
import { gearStats } from "../loot/equipment";
import { onShot, scatterDev } from "./handling";
import type { GunDef } from "./guns";
import { aimHead, headCenter } from "./headshot";
import { surfaceAt, groundAt } from "./surface";
import { throwDemo } from "./rangfx";
// -> ../ai/boss once Sol's row-26 commit is merged
import type { Player } from "../core/state";
import { Team, damage, pool, tmp, to } from "./bullets";
/** a shooter, for fireGun: where the rounds leave from and whose they are */
export type Shooter = { team: Team; from: THREE.Vector3; owner?: Enemy | null; player?: Player };
/** what fireGun needs of a gun (a GunDef or a hand's stats; id: which gun, for the co-op shot message) */
export type ShotGun = Pick<GunDef, "damage" | "pellets" | "range" | "bulletSpeed"> & { id?: string };
/** one trigger pull's aim: the yaw of each pellet (one entry per projectile), and the crit classification */
export type ShotAim = { yaws: readonly number[]; crit?: boolean; head?: Enemy | null; critMult?: number };
/** FIRE A GUN (the player's shoot() and AI shooters alike): one projectile per entry in aim.yaws, each carrying the
 *  gun's shot budget split over its pellets (Duckov: Damage / ShotCount per projectile), at the gun's speed and range.
 *  Visual flash, sound and noise are the caller's (the player has its own FX pool; AI shooters bring theirs). */
export function fireGun(shooter: Shooter, gun: ShotGun, aim: ShotAim) {
  const per = gun.damage / Math.max(1, gun.pellets),
    crit = !!aim.crit;
  const dmg = Math.max(1, Math.round(per * (crit ? (aim.critMult ?? 1) : 1)));
  const log = (
    globalThis as { __shotLog?: { x: number; z: number; yaw: number; t: number; team: Team; crit: boolean }[] }
  ).__shotLog; // tools/gunfeel.mjs bench only
  for (const yaw of aim.yaws) {
    log?.push({ x: shooter.from.x, z: shooter.from.z, yaw, t: G.raidT, team: shooter.team, crit });
    // full: recycle the oldest
    const b = pool.find((q) => !q.alive && q.dieT < 0) ?? pool.reduce((x, y) => (y.flown > x.flown ? y : x));
    b.p.copy(shooter.from);
    b.d.set(Math.sin(yaw), 0, Math.cos(yaw));
    b.left = gun.range;
    b.speed = gun.bulletSpeed;
    b.flown = 0;
    b.alive = true;
    b.dieT = -1;
    b.crit = crit;
    b.head = aim.head ?? null;
    b.damage = dmg;
    b.team = shooter.team;
    b.owner = shooter.owner ?? null;
    b.shooter = shooter.player ?? null;
    b.gun = gun.id ?? "";
    b.flyby = false;
    b.ghost = shotHooks.ghost;
  }
  shotHooks.fired?.(shooter, gun, aim, dmg);
}
/** co-op (core/net): the host tells the guest about every round fired; on the guest, every round is a drawn copy
 *  (ghost) and its own shots go to the host, which owns the hits */
export const shotHooks = {
  ghost: false,
  fired: null as null | ((shooter: Shooter, gun: ShotGun, aim: ShotAim, dmg: number) => void),
  /** co-op guest: its briefcase swing goes to the host, which owns the hit */
  swung: null as null | ((hero: Player) => void),
};
/** crit damage multiplier for the gun in hand with the worn gear (weapons.ts CRITS) */
export function critMultiplier(hero: Player) {
  return hero.hand.stats.critMult * (1 + gearStats(hero.gear).critDmg - GEAR_CRIT_BASE);
}
const yaws: number[] = [];
export function shoot(hero: Player) {
  hero.log.shots++;
  if (G.bot) recordBotCombat("shot", "pistol", G.raidT);
  // the magnet: bend toward the enemy nearest the aim ray within the gun's magnet angle (wider while aiming)
  const stats = gearStats(hero.gear);
  let yaw = hero.aimYaw,
    target: Enemy | null = null,
    bestA = (hero.ads ? hero.hand.arm.magnetAds : hero.hand.arm.magnet) + (stats.aim * Math.PI) / 180;
  for (const e of G.enemies) {
    if (e.down || !e.active) continue;
    const d = flat(hero.pp, e.p);
    if (d > hero.hand.stats.range) continue;
    const a =
      Math.abs(angDiff(Math.atan2(e.p.x - hero.pp.x, e.p.z - hero.pp.z), hero.aimYaw)) -
      Math.atan2(e.rig.bounds.radius, d);
    if (a < bestA) {
      bestA = a;
      target = e;
    }
  }
  if (target) yaw = Math.atan2(target.p.x - hero.pp.x, target.p.z - hero.pp.z);
  // the round leaves the muzzle aimed AT the aim point, not parallel to the hero's aim line (Duckov ItemAgent_Gun.cs
  // 982-995: direction = aim point - muzzle, when the aim point is further from the holder than the muzzle + 0.1).
  // Before this the muzzle's side offset carried every round 0.3-0.4 u wide of a target at 6 u (G1.5 Track D bench)
  hero.gun.pose({ fireT: 0, reloadT: -1 });
  hero.gun.root.updateMatrixWorld(true);
  // a gun still on its way back from the carry fires from where its muzzle is on the aim (core/raid-render.ts)
  if (hero.aimedMuzzle.active) to.copy(hero.aimedMuzzle.position);
  else hero.gun.muzzle.getWorldPosition(to);
  {
    const ax = target ? target.p.x : hero.aimPoint.x,
      az = target ? target.p.z : hero.aimPoint.z;
    if (Math.hypot(ax - hero.pp.x, az - hero.pp.z) > Math.hypot(to.x - hero.pp.x, to.z - hero.pp.z) + 0.1)
      yaw = Math.atan2(ax - to.x, az - to.z);
  }
  // scatter (combat/handling.ts): each pellet leaves somewhere inside the live cone, then the cone grows and the cursor
  // kicks
  tmp
    .copy(hero.pp)
    .setY(hero.pp.y + 1)
    .project(G.stage.camera);
  yaws.length = 0;
  yaws.push(yaw + onShot(hero, { x: tmp.x * innerWidth * 0.5, y: tmp.y * innerHeight * 0.5 }));
  for (let k = 1; k < hero.hand.stats.pellets; k++) yaws.push(yaw + scatterDev(hero));
  hero.fx.fire(hero.gun.muzzle, hero.gun.eject, to, "none"); // flash, light, brass; the bullet itself draws the tracer
  // crit at aim time (headshot.ts): the cursor on a head makes this shot critical; body shots crit only via gear perks
  const head = hero.intent.aimNdc ? aimHead.enemy : null,
    critical = !!head || simRandom() < stats.crit;
  fireGun({ team: "player", from: to, player: hero }, hero.hand.stats, {
    yaws,
    crit: critical,
    head,
    critMult: critMultiplier(hero),
  });
  gunShot(hero.hand.arm.sound, 1, acousticAt(hero.pp, true));
  // indoor tail inside; brass by the floor (a ray gun drops none)
  if (hero.hand.arm.sound.set !== "zapper") shellOn(groundAt(hero.pp.x, hero.pp.z));
  G.stage.kick.add(tmp.set(-Math.sin(yaw), 0, -Math.cos(yaw)).multiplyScalar(FEEL.shotKick * hero.hand.arm.kick));
  makeNoise(hero, hero.pp, hero.hand.stats.noise, "shot"); // a suppressor shrinks this (combat/gunstats.ts)
}
export function swingBriefcase(hero: Player) {
  if (shotHooks.ghost && shotHooks.swung) return shotHooks.swung(hero);
  const fx = Math.sin(hero.aimYaw),
    fz = Math.cos(hero.aimYaw);
  let any = false;
  for (const e of G.enemies) {
    if (e.down) continue;
    const d = flat(hero.pp, e.p) - e.rig.bounds.radius;
    if (d > BRIEFCASE.reach) continue;
    const a = Math.abs(angDiff(Math.atan2(e.p.x - hero.pp.x, e.p.z - hero.pp.z), hero.aimYaw));
    if (a > BRIEFCASE.arc / 2 && d > 0.4) continue;
    if (!los(hero.pp.x, hero.pp.z, e.p.x, e.p.z)) continue;
    damage(hero, e, BRIEFCASE.damage, "briefcase", V(fx, fz));
    any = true;
  }
  // breakable walls in front
  for (const r of [0.9, 1.5, 2.0]) {
    const w = wallAt(hero.pp.x + fx * r, hero.pp.z + fz * r);
    if (w) {
      hitWall(hero, w.id, 1, hero.pp.clone().add(V(fx * r, fz * r, 1)));
      any = true;
      break;
    }
  }
  if (any) {
    sfx("bonk");
    G.stage.kick.add(V(fx, fz).multiplyScalar(0.08));
  }
  makeNoise(hero, hero.pp, BRIEFCASE.noise, "melee");
}
const wallHp = new Map<string, number>();
export function hitWall(hero: Player, id: string, n: number, at: THREE.Vector3) {
  const w = gate(id);
  // breakable wall sections and boarded doors are both gates in the grid
  if (!w || w.hp === undefined || w.open) return;
  const hp = (wallHp.get(id) ?? w.hp) - n;
  wallHp.set(id, hp);
  const woody = w.mat === "palisade" || w.mat === "hull" || w.mat === "wood";
  burst(at, 8, woody ? "#a8824f" : "#b9ab94", 0.8);
  sfx(woody ? "impactWood" : "impactStone");
  if (hp <= 0) {
    breakWall(id);
    breakWallVisual(id);
    sfx("crate");
    sfx("thunk");
    G.stage.trauma = Math.min(1, G.stage.trauma + 0.4);
    if (w.reveals) hud.banner(w.reveals);
    hero.log.breaks.push(id);
    makeNoise(hero, at, 10, "smash");
    if (w.persist && !G.save.fixtures.includes("open:" + id)) G.save.fixtures.push("open:" + id);
  } else floatText(["crack!", "CRACK!", "KRAK!"][Math.min(2, w.hp - hp - 1)] ?? "crack!", at, "#7a5a3c", 20);
}
export function resetWalls() {
  wallHp.clear();
}

/** noise: a visible ring when loud; wakes/alerts listeners inside the radius (rule 10: predictable) */
void isWall;
void tmp;
void ENEMY;
// capture and test handle (tools/combatfeel.mjs): read-only queries, no game state changes
// the tools' handle; dev/legacy-g.ts adds groundImpact, damage and critMultiplier bound to the local player
(globalThis as unknown as { __combat: object }).__combat = {
  fireGun,
  acousticAt,
  groundAt,
  surfaceAt,
  headCenter,
  aimHead,
  rayShot,
  throwDemo,
  ground: (x: number, z: number) => zoneAt(x, z)?.ground ?? null,
  live: () => pool.filter((b) => b.alive).length,
};
