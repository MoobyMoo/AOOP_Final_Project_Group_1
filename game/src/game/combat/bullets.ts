// Bullets in flight (code-health D, split from combat/combat.ts): the pooled bullets and their trails, what each one
// hits along its path, impacts and near-miss flybys, damage and knock-outs (with the KO voices).
import * as THREE from "three";
import { raidDifficulty } from "../core/difficulty";
import { G, flat, type Enemy } from "../core/state";
import { BRIEFCASE, FEEL } from "./weapons";
import { rayShot, wallAt } from "../world/grid-query";
import { sfx, sfxAt } from "../core/audio";
import { acousticAt } from "./acoustics";
import { burst, floatText } from "../../fx";
import { hud } from "../ui/hudport";
import { alertEnemy, hearNoise } from "../ai/senses";
import { dropLoot } from "../loot/raidloot";
import { recordBotCombat } from "../core/bot";
import type { KingpinFx } from "./gunfx-state";
import { headCenter } from "./headshot";
import { damageNumber, glanceNumber, hitMarker, clearFeedback } from "./feedback";
import { surfaceAt, groundAt } from "./surface";
import { bossDamage, bossOpenHit } from "./boss_hooks";
import { factionHostile, protectFactionHit } from "../ai/factions";
import type { Player } from "../core/state";
import { targetablePlayers } from "../core/players";
import { holdWorld } from "../core/session";
import { cosmeticRandom } from "../core/rngs";

export const tmp = new THREE.Vector3();
export const to = new THREE.Vector3();
const hitAt = new THREE.Vector3();
// ---- projectile bullets (Moo 2026-11-15: "we should be able to see the bullets like Duckov"): each round is a visible
// glowing streak that travels at BULLET_SPEED and hits on arrival; swept against walls and enemies every sim step.
// G1.5 row 03: the streak is what a 0.04 s trail behind the round would cover (Duckov's ordinary trail retention, its
// width 0.19; ours 0.14), and when the round stops the tail keeps running into the stop point for those 0.04 s
// instead of the whole streak blinking out. Bullets are pooled (MAX_BULLETS objects, reused).
// Speed is per round (the gun's bulletSpeed, combat/guns.ts; a suppressor takes 10% off: combat/gunstats.ts GUN).
// A bullet belongs to a team: player rounds hit enemies; enemy rounds (AI shooters, fireGun) hit the player through
// bulletHooks.hitPlayer (actors/player.ts wires it to hurtPlayer, so the roll contract still protects).
const TRAIL_T = 0.04;
export type Team = "player" | "enemy";
type Bullet = {
  p: THREE.Vector3;
  d: THREE.Vector3;
  left: number;
  flown: number;
  alive: boolean;
  dieT: number;
  damage: number;
  crit: boolean;
  head: Enemy | null;
  speed: number;
  team: Team;
  owner: Enemy | null;
  /** the player who fired it (a player round); null for an enemy's */
  shooter: Player | null;
  /** the gun that fired it (a gun id; "" when the shot named none), for the KO record (jobs with a weapon) */
  gun: string;
  /** a near miss already whizzed past the hero */ flyby?: boolean;
  /** drawn only: a co-op guest's copy of a round the host owns (it stops where it hits and hurts no one) */
  ghost?: boolean;
};
const MAX_BULLETS = 128;
// an SMG at 18 /s and a 5-pellet shotgun both fit with room for enemy fire
export const pool: Bullet[] = Array.from({ length: MAX_BULLETS }, () => ({
  p: new THREE.Vector3(),
  d: new THREE.Vector3(),
  left: 0,
  flown: 0,
  alive: false,
  dieT: -1,
  damage: 0,
  crit: false,
  head: null,
  speed: 48,
  team: "player" as Team,
  owner: null,
  shooter: null,
  gun: "",
}));
export const bulletHooks = {
  hitPlayer: null as null | ((victim: Player, from: THREE.Vector3, damage: number, owner: Enemy | null) => void),
  /** co-op host (core/net/host.ts): a player's round or swing hurt an enemy, so the guest can show it (on a kill,
   *  e.ko already says who landed it and how) */
  hitEnemy: null as
    | null
    | ((hero: Player, e: Enemy, n: number, crit: boolean, kill: boolean, armoured: boolean, at: THREE.Vector3) => void),
};
let bulletMesh: THREE.InstancedMesh | null = null;
const bm = new THREE.Matrix4(),
  bq = new THREE.Quaternion(),
  bs = new THREE.Vector3(),
  FWD = new THREE.Vector3(0, 0, 1);
function ensureBulletMesh() {
  if (bulletMesh && bulletMesh.parent === G.stage.scene) return bulletMesh;
  if (!bulletMesh) {
    const g = new THREE.CylinderGeometry(0.07, 0.02, 1, 8, 1, true);
    g.rotateX(Math.PI / 2);
    g.translate(0, 0, -0.5); // head at z=0, tail behind
    bulletMesh = new THREE.InstancedMesh(
      g,
      new THREE.MeshBasicMaterial({
        color: new THREE.Color("#ffe08a").multiplyScalar(4.5),
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
      MAX_BULLETS,
    );
    bulletMesh.frustumCulled = false;
    bulletMesh.renderOrder = 6;
  }
  G.stage.scene.add(bulletMesh);
  return bulletMesh;
}
const fxk = (hero: Player) => hero.fx as KingpinFx;
/** advance bullets one sim step; hits resolve on contact */
/** move every round one step. Enemy rounds are tested against every player (the first one along the round is hit);
 *  `view` is this machine's player: whose impact effects pool and whose ears the impacts use */
export function updateBullets(view: Player, dt: number) {
  for (const b of pool) {
    if (!b.alive) {
      if (b.dieT >= 0) {
        b.dieT += dt;
        if (b.dieT > TRAIL_T) b.dieT = -1;
      }
      continue;
    }
    const step = Math.min(b.left, b.speed * dt);
    const wallD = rayShot(b.p.x, b.p.z, b.d.x, b.d.z, step + 0.01);
    let hit: Enemy | null = null,
      hitD = Math.min(step, wallD),
      victim: Player | null = null;
    if (b.team === "enemy")
      for (const p of targetablePlayers()) {
        const px = p.pp.x - b.p.x,
          pz = p.pp.z - b.p.z,
          along = px * b.d.x + pz * b.d.z;
        if (p.alive && along >= -0.3 && along <= hitD && Math.abs(px * b.d.z - pz * b.d.x) < 0.45 + 0.12) {
          hitD = Math.max(0, along);
          victim = p;
        }
      }
    const playerHit = !!victim;
    for (const e of G.enemies) {
      if (
        b.team !== "player" &&
        (!b.owner?.armed || e === b.owner || !factionHostile(b.owner.armed.faction, e.armed?.faction ?? "wild"))
      )
        continue;
      if (e.down) continue;
      const ex = e.p.x - b.p.x,
        ez = e.p.z - b.p.z,
        along = ex * b.d.x + ez * b.d.z;
      if (along < -0.3 || along > hitD) continue;
      if (Math.abs(ex * b.d.z - ez * b.d.x) < e.rig.bounds.radius + 0.12) {
        hit = e;
        hitD = Math.max(0, along);
      }
    }
    if (b.team === "enemy" && !playerHit && !b.flyby && view.alive) nearMiss(view, b, hitD);
    if (hit) {
      b.p.addScaledVector(b.d, hitD);
      b.flown += hitD;
      b.alive = false;
      b.dieT = 0;
      if (b.shooter) b.shooter.log.hits++;
      // the effect sits where the round was aimed: the head for a headshot on that enemy, else mid-body
      if (b.crit && b.head === hit) headCenter(hit, hitAt);
      else hitAt.copy(b.p).setY(hit.p.y + hit.rig.bounds.height * 0.5);
      b.p.y = hitAt.y;
      // the KO counts on the shooter's log (an enemy's round that drops another enemy: this machine's, as before)
      if (!b.ghost)
        damage(
          b.shooter ?? view,
          hit,
          b.damage,
          b.team === "player" ? "pistol" : "slam",
          b.d,
          b.crit,
          hitAt,
          b.crit && b.head === hit,
          b.gun,
        );
      fxk(view).impactOn(hitAt, b.d, "enemy", b.crit);
    } else if (victim) {
      b.p.addScaledVector(b.d, hitD);
      b.alive = false;
      b.dieT = 0;
      if (!b.ghost) bulletHooks.hitPlayer?.(victim, hitAt.copy(b.p).addScaledVector(b.d, -2), b.damage, b.owner);
    } else if (wallD <= step) {
      b.p.addScaledVector(b.d, wallD);
      b.flown += wallD;
      b.alive = false;
      b.dieT = 0;
      const surf = surfaceAt(b.p.x + b.d.x * 0.2, b.p.z + b.d.z * 0.2);
      fxk(view).impactOn(b.p, b.d, surf);
      sfx(IMPACT_SFX[surf], Math.max(0.15, 1 - flat(b.p, view.pp) / 28));
      const w = wallAt(b.p.x + b.d.x * 0.3, b.p.z + b.d.z * 0.3);
      if (w && b.team === "player") hud.toast("Bullets won't break that. Try the briefcase!");
    } else {
      b.p.addScaledVector(b.d, step);
      b.left -= step;
      b.flown += step;
      if (b.left <= 0) {
        b.alive = false;
        b.dieT = 0;
        groundImpact(view, b.p);
      }
    }
  }
}
/** NEAR MISSES (G1.5 council fix round D): a hostile round whose path this step passes within FLYBY_R of the hero
 *  without hitting cracks past once, panned to the side it went by; one flyby per listener per FLYBY_GAP so a burst
 *  reads as a burst, not a buzz. A different take each time (the sample rotation never repeats one back to back) */
const FLYBY_R = 1.5,
  FLYBY_GAP = 0.1;
let lastFlyby = -1;
function nearMiss(hero: Player, b: Bullet, travel: number) {
  const px = hero.pp.x - b.p.x,
    pz = hero.pp.z - b.p.z,
    along = px * b.d.x + pz * b.d.z;
  if (along < 0 || along > travel) return;
  const side = px * b.d.z - pz * b.d.x,
    off = Math.abs(side);
  if (off > FLYBY_R) return;
  b.flyby = true;
  if (G.time - lastFlyby < FLYBY_GAP) return;
  lastFlyby = G.time;
  sfxAt(
    "flyby",
    1 - (0.45 * off) / FLYBY_R,
    acousticAt({ x: hero.pp.x - Math.sign(side) * b.d.z * 6, z: hero.pp.z + Math.sign(side) * b.d.x * 6 }).pan,
  ); // 6 u to that side: far enough to read on screen
}
/** a round that runs out of range lands on the ground: the impact by what it lands in (sand, water, mud, planks, stone,
 *  grass or dirt), quieter with distance like the wall hits */
const GROUND_SFX = {
  sand: "impactSand",
  water: "impactWater",
  mud: "impactMud",
  plank: "impactWood",
  stone: "impactStone",
  cave: "impactStone",
  grass: "impactDirt",
  dirt: "impactDirt",
} as const;
export function groundImpact(hero: Player, p: { x: number; z: number }) {
  const v = Math.max(0, 1 - flat(p as THREE.Vector3, hero.pp) / 28);
  if (v < 0.05) return;
  sfx(GROUND_SFX[groundAt(p.x, p.z)], Math.max(0.15, v));
}
const IMPACT_SFX = {
  dirt: "impactDirt",
  wood: "impactWood",
  metal: "impactMetal",
  foliage: "impactFoliage",
  stone: "impactStone",
} as const;
const BULLET_ENEMY_COLOR = new THREE.Color("#ff413c"),
  BULLET_HERO_COLOR = new THREE.Color("#ffffff");
/** draw live bullets as streaks pointing along their flight (one draw call); a stopped round's tail runs in for 0.04
 *  s */
export function renderBullets() {
  const m = ensureBulletMesh();
  let n = 0;
  for (const b of pool) {
    if (!b.alive && b.dieT < 0) continue;
    if (n >= MAX_BULLETS) break; // capacity, not m.count (count is how many we drew last frame)
    const trail = Math.min(b.speed * TRAIL_T, b.flown + 0.2) - (b.alive ? 0 : b.speed * b.dieT);
    if (trail <= 0.02) continue;
    bq.setFromUnitVectors(FWD, b.d);
    bs.set(1, 1, trail);
    bm.compose(b.p, bq, bs);
    m.setMatrixAt(n, bm);
    m.setColorAt(n++, b.team === "enemy" ? BULLET_ENEMY_COLOR : BULLET_HERO_COLOR);
  }
  m.count = n;
  m.visible = n > 0;
  if (n > 0) {
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
}
export function clearBullets() {
  for (const b of pool) {
    b.alive = false;
    b.dieT = -1;
  }
  if (bulletMesh) {
    bulletMesh.count = 0;
    bulletMesh.removeFromParent();
  }
  clearFeedback();
}
/** apply damage to an enemy. Player-origin hits (pistol, briefcase) get a damage number, a hit marker and its sound;
 *  crit = the round was classified critical at aim time (headshot.ts); at = where it landed (for the number); head =
 *  it hit the head; gun = the gun that fired it (the KO record) */
export function damage(
  hero: Player,
  e: Enemy,
  n: number,
  by: "pistol" | "briefcase" | "slam" | "ram",
  dir: THREE.Vector3,
  crit = false,
  at?: THREE.Vector3,
  head = false,
  gun = "",
) {
  if (e.down) return;
  if (e.kind === "sleeper" && e.state !== "stunned") {
    // awake hits do nothing (advisor 18): a small grey 0 says so, where a "plink" word used to float
    glanceNumber(at ?? hitAt.copy(e.p).setY(e.p.y + e.rig.bounds.height * 0.6));
    sfx("hit", 0.4);
    if (e.state === "sleep") hearNoise(e, 3);
    return;
  }
  if (by === "pistol" || by === "briefcase") n *= raidDifficulty.outgoing;
  const raw = n;
  const open = bossOpenHit(e); // read before the hit: a stagger it causes belongs to the next one
  if (e.armed?.faction === "hired" && e.gear) n = protectFactionHit(e.gear, n, head);
  n = Math.max(
    1,
    Math.round(bossDamage(e, n, head ? "head" : "body", by, dir, by === "pistol" ? (hero.hand.stats.pen ?? 0) : 0)),
  );
  const armoured = n < raw; // a helmet, a plate or the Foreman's hide took some of it: the protected-hit confirm
  e.hp -= n;
  e.flash = FEEL.flash;
  e.hitAt = G.raidT;
  const player = by === "pistol" || by === "briefcase",
    kill = e.hp <= 0;
  if (player && kill) e.ko = { by: hero, weapon: by === "briefcase" ? "briefcase" : gun, head };
  if (player) {
    const where = at ?? hitAt.copy(e.p).setY(e.p.y + e.rig.bounds.height * 0.6);
    damageNumber(n, where, crit || open);
    // the hit marker is the shooter's: a co-op guest's comes from the host (core/net)
    if (hero.local) hitMarker(kill ? (crit ? "critKill" : "kill") : crit ? "crit" : "hit", undefined, armoured);
    bulletHooks.hitEnemy?.(hero, e, n, crit, kill, armoured, where);
  }
  if (by !== "pistol") sfx("bonk");
  if (e.kind !== "brute" && e.kind !== "sleeper")
    e.vel.addScaledVector(dir, by === "briefcase" ? BRIEFCASE.knock : 2.5);
  // bullets bring their own pop (kingpin impactOn)
  if (by !== "pistol") burst(e.p.clone().setY(1.2), by === "briefcase" ? 10 : 5, "#fff3b0", 0.7);
  if (e.state === "sleep" || e.state === "patrol" || e.state === "return") alertEnemy(e, true);
  if (kill) knockOut(hero, e, by);
}
/** the KO voice plays sometimes, not on every kill (Moo: "it shouldn't play after each kill, it plays sometimes"):
 *  about one KO in three, never within 4 s of the last one, and always if it has been quiet for 25 s. Cosmetic, so it
 *  rolls Math.random rather than G.rng and leaves the seeded sim and the bots untouched. */
const KO_VOICE = { chance: 0.35, gap: 4, quiet: 25 };
let koVoiceAt = -1e9;
function koVoiceRoll(): boolean {
  const t = performance.now() / 1000,
    since = t - koVoiceAt;
  if (since < KO_VOICE.gap || (since < KO_VOICE.quiet && cosmeticRandom() >= KO_VOICE.chance)) return false;
  koVoiceAt = t;
  return true;
}
function knockOut(hero: Player, e: Enemy, by: string) {
  if (G.bot)
    recordBotCombat("kill", by === "briefcase" ? "melee" : by === "pistol" ? "pistol" : "environment", G.raidT, e.id);
  e.down = true;
  e.state = "down";
  e.downT = 0;
  e.vel.set(0, 0, 0);
  hero.log.kills[e.fauna ?? e.kind] = (hero.log.kills[e.fauna ?? e.kind] ?? 0) + 1;
  if (by === "pistol" || by === "briefcase") hero.log.killsBy[by]++;
  sfx("ko");
  if (hero.local)
    G.stage.kick.add(
      e.p
        .clone()
        .sub(hero.pp)
        .setY(0)
        .normalize()
        .multiplyScalar(FEEL.killKick * 0.5),
    );
  if (by === "briefcase") holdWorld(FEEL.hitStopKill);
  // the floater and the monkey's voice say the same thing (Moo: "the monkey spurts out cute sounds")
  const line = e.id % 4;
  floatText(
    e.kind === "sleeper" ? "THE SLEEPER IS OUT COLD!" : ["OOF!", "WHOOPS!", "NIGHTY NIGHT!", "BONKED!"][line],
    e.p.clone().setY(e.rig.bounds.height + 0.8),
    "#ffd84a",
    e.kind === "sleeper" ? 34 : 24,
  );
  if (!e.fauna && (e.kind === "wild" || e.kind === "bandit") && koVoiceRoll())
    sfx((["koOof", "koWhoops", "koNighty", "koBonked"] as const)[line]);
  if (e.ring) e.ring.visible = false;
  if (e.stripe) e.stripe.visible = false;
  if (e.rang) {
    e.rang.back = true;
  }
  dropLoot(e);
  hud.enemyDown(e);
}
