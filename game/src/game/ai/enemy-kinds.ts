// The four kinds of ordinary enemy, one state machine each: the wild monkey (throws boomerangs from range), the
// bandit (closes in, swings, steals from your pack), the brute (slams) and the Sleeper (wakes, charges, gets dizzy
// against a tree). Also what a kind sees, the boomerangs in flight, and the six-attacker cap. ai/enemies.ts runs them;
// armed enemies are ai/gunners.ts, the Foreman ai/boss*.ts. Out of ai/enemies.ts (code-health C).
import * as THREE from "three";
import { G, V, flat, type Enemy, simRandom } from "../core/state";
import { ENEMY, aimRang } from "../combat/weapons";
import { makeRangVisual } from "../combat/rangfx";
import { los } from "../world/grid";
import { gates } from "../world/grid-core";
import { sfx } from "../core/audio";
import { floatText, burst } from "../../fx";
import { hurtPlayer } from "../actors/player-hit";
import { hitWall } from "../combat/combat";
import { damage } from "../combat/bullets";
import { impactRing } from "./telegraph";
import { alertEnemy } from "./senses";
import { targetablePlayers } from "../core/players";
import type { Player } from "../core/state";
import { goTo, patrol, scr } from "./enemy-nav";
import { attackVisible, engaged, sees, toPlayer } from "./enemy-sight";
import { clearSearch, searchLastSeen } from "./search-memory";
// ---------------------------------------------------------------- wild monkey
export function wild(hero: Player, e: Enemy, dt: number, d: number) {
  const s = ENEMY.wild;
  switch (e.state) {
    case "patrol":
      patrol(e, dt, 1.6);
      if (sees(hero, e, s.sight)) {
        e.lastSeen = hero.pp.clone();
        alertEnemy(e, true);
      }
      break;
    case "notice":
      e.vel.set(0, 0, 0);
      e.face = Math.atan2(hero.pp.x - e.p.x, hero.pp.z - e.p.z);
      if (e.t <= 0) {
        e.state = "kite";
        e.t = 0.8 + simRandom();
      }
      break;
    case "kite": {
      if (!hero.alive) {
        e.state = "return";
        break;
      }
      const tp = toPlayer(hero, e).normalize();
      e.face = Math.atan2(tp.x, tp.z);
      const want = d < s.keep[0] ? -1 : d > s.keep[1] ? 1 : 0;
      const sway = Math.sin(G.time * 0.9 + e.id) * 0.8 * s.speed * 0.6;
      const goal = scr.want.set(tp.x * want * s.speed - tp.z * sway, 0, tp.z * want * s.speed + tp.x * sway);
      e.vel.lerp(goal, Math.min(1, dt * 5));
      if (d > 14 && !los(e.p.x, e.p.z, hero.pp.x, hero.pp.z)) {
        goTo(e, hero.pp.x, hero.pp.z, s.speed, dt);
      }
      if (
        e.t <= 0 &&
        d < s.rangMax + 1 &&
        los(e.p.x, e.p.z, hero.pp.x, hero.pp.z) &&
        attackVisible(e, hero) &&
        engaged() < 6
      ) {
        e.state = "windup";
        e.t = s.wind;
        e.vel.set(0, 0, 0);
        sfx("windup", 0.5);
      }
      if (d > 26) e.state = "return";
      break;
    }
    case "windup":
      e.face = Math.atan2(hero.pp.x - e.p.x, hero.pp.z - e.p.z);
      if (e.t <= 0) {
        throwRang(hero, e);
        e.state = "throwing";
        e.t = 0.2;
      }
      break;
    case "throwing":
      if (e.t <= 0) e.state = "rooted";
      break;
    case "rooted":
      e.vel.set(0, 0, 0);
      if (!e.rang) {
        e.state = "kite";
        e.t = s.recover + simRandom() * 1.2;
      }
      break;
    case "return":
      goTo(e, e.home.x, e.home.z, 2.5, dt);
      if (flat(e.p, e.home) < 1) e.state = "patrol";
      if (sees(hero, e, 7)) alertEnemy(e);
      break;
  }
}
function throwRang(hero: Player, e: Enemy, angle = 0) {
  const holder = makeRangVisual();
  G.stage.scene.add(holder); // the readable look lives in combat/rangfx.ts (G1.5 row 19)
  const flight = e.group ? Math.min(0.5, flat(e.p, hero.pp) / ENEMY.wild.rangSpeed) : 0;
  const target = toPlayer(hero, e).clone().addScaledVector(hero.vel, flight);
  const out = Math.min(ENEMY.wild.rangMax, flat(e.p, hero.pp) + 1.5);
  const aim = aimRang(target.x, target.z, out),
    dir = e.group ? V(aim.x, aim.z) : target.normalize();
  dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
  const r = {
    p: e.p.clone().setY(e.p.y + 1.1),
    from: e.p.clone(),
    dir,
    t: 0,
    out,
    mesh: holder,
    owner: e,
    hitDone: false,
    back: false,
  };
  e.rang = r;
  G.rangs.push(r);
  sfx("throw");
}
export function updateRangs(dt: number) {
  for (let i = G.rangs.length - 1; i >= 0; i--) {
    const r = G.rangs[i];
    r.t += dt;
    const sp = ENEMY.wild.rangSpeed,
      travelled = r.t * sp;
    // out along dir with a sideways curve, then home to the owner along a mirrored curve
    if (!r.back && travelled > r.out) {
      r.back = true;
      r.hitDone = false;
    }
    if (!r.back) {
      const k = travelled / r.out;
      r.p.set(
        r.from.x + r.dir.x * travelled - r.dir.z * Math.sin(k * Math.PI) * 1.6,
        r.from.y + 1.1,
        r.from.z + r.dir.z * travelled + r.dir.x * Math.sin(k * Math.PI) * 1.6,
      );
    } else {
      const tgt = r.owner.p;
      const dx = tgt.x - r.p.x;
      const dz = tgt.z - r.p.z;
      const L = Math.hypot(dx, dz);
      if (L < 0.8) {
        remove(i, r, r.owner.down);
        continue;
      }
      r.p.x += ((dx + dz * 0.35) / L) * sp * dt;
      r.p.z += ((dz - dx * 0.35) / L) * sp * dt;
    }
    r.mesh.position.copy(r.p);
    r.mesh.rotation.y += dt * 22;
    // it keeps flying: dodge the throw and the return
    for (const hero of targetablePlayers())
      if (flat(r.p, hero.pp) < 0.8 && !r.hitDone && hurtPlayer(hero, r.p, "boomerang", ENEMY.wild.dmg))
        r.hitDone = true;
    if (r.t > 4) remove(i, r, true);
  }
  function remove(i: number, r: (typeof G.rangs)[number], drop: boolean) {
    G.stage.scene.remove(r.mesh);
    G.rangs.splice(i, 1);
    if (r.owner.rang === r) r.owner.rang = null;
    void drop;
  }
}
// ---------------------------------------------------------------- bandit snatcher
export function bandit(hero: Player, e: Enemy, dt: number, d: number) {
  const s = ENEMY.bandit;
  if (e.state === "search") {
    if (sees(hero, e, 24)) { clearSearch(e); e.lastSeen = hero.pp.clone(); e.lostT = 0; e.state = "chase"; }
    else if (!searchLastSeen(e, dt, s.speed, goTo)) e.state = "return";
    return;
  }
  switch (e.state) {
    case "patrol":
      patrol(e, dt, 1.6);
      if (sees(hero, e, s.sight * (e.group === "landing" || e.group === "ruin" ? 1.4 : 1))) {
        e.lastSeen = hero.pp.clone();
        alertEnemy(e, true);
      }
      break;
    case "notice":
      e.vel.set(0, 0, 0);
      e.face = Math.atan2(hero.pp.x - e.p.x, hero.pp.z - e.p.z);
      if (e.t <= 0) e.state = "chase";
      break;
    case "chase":
      if (!hero.alive) {
        e.state = "return";
        break;
      }
      if (sees(hero, e, 24)) {
        clearSearch(e);
        e.lastSeen = hero.pp.clone();
        e.lostT = 0;
      }
      goTo(e, e.lastSeen?.x ?? e.home.x, e.lastSeen?.z ?? e.home.z, s.speed, dt);
      if (d < s.reach + 0.3 && los(e.p.x, e.p.z, hero.pp.x, hero.pp.z) && attackVisible(e, hero) && engaged() < 6) {
        e.state = "windup";
        e.t = s.wind;
        e.vel.set(0, 0, 0);
        sfx("windup", 0.4);
        e.flash = 0.05;
      }
      if (d > 24 || !los(e.p.x, e.p.z, hero.pp.x, hero.pp.z)) {
        e.lostT += dt;
        if (e.lostT > (e.group === "landing" || e.group === "ruin" ? 9 : 6)) {
          e.state = "search";
          e.lostT = 0;
        }
      } else e.lostT = 0;
      break;
    case "windup":
      e.face = Math.atan2(hero.pp.x - e.p.x, hero.pp.z - e.p.z);
      if (e.t <= 0) {
        e.state = "swipe";
        e.t = 0.3;
        if (flat(e.p, hero.pp) < s.reach + 0.4 && los(e.p.x, e.p.z, hero.pp.x, hero.pp.z)) {
          if (hurtPlayer(hero, e.p, "swipe", s.dmg, e) && e.stolen.length) {
            e.state = "flee";
            e.t = 3.5;
            sfx("snatch");
            floatText("YOINK!", e.p.clone().setY(2.6), "#c0392b", 24);
          }
        }
      }
      break;
    case "swipe":
      if (e.t <= 0) {
        e.state = "recover";
        e.t = s.recover;
      }
      break;
    case "recover":
      e.vel.set(0, 0, 0);
      if (e.t <= 0) e.state = "chase";
      break;
    case "flee": {
      const away = toPlayer(hero, e).normalize().multiplyScalar(-6);
      goTo(e, e.p.x + away.x, e.p.z + away.z, s.flee, dt);
      if (e.t <= 0) e.state = "chase";
      break;
    }
    case "return":
      goTo(e, e.home.x, e.home.z, 2.6, dt);
      if (flat(e.p, e.home) < 1) e.state = "patrol";
      if (sees(hero, e, 7)) alertEnemy(e);
      break;
  }
}
// ---------------------------------------------------------------- gorilla brute
export function brute(hero: Player, e: Enemy, dt: number, d: number) {
  const s = ENEMY.brute;
  if (e.state === "search") {
    if (sees(hero, e, s.sight)) { clearSearch(e); e.lastSeen = hero.pp.clone(); e.lostT = 0; e.state = "chase"; }
    else if (!searchLastSeen(e, dt, s.speed, goTo)) e.state = "return";
    return;
  }
  switch (e.state) {
    case "patrol":
      patrol(e, dt, 1.2);
      if (sees(hero, e, s.sight)) { e.lastSeen = hero.pp.clone(); alertEnemy(e); }
      break;
    case "notice":
      e.vel.set(0, 0, 0);
      e.face = Math.atan2(hero.pp.x - e.p.x, hero.pp.z - e.p.z);
      if (e.t <= 0) {
        e.state = "chase";
        sfx("roar", 0.5);
      }
      break;
    case "chase":
      if (!hero.alive) {
        e.state = "return";
        break;
      }
      if (sees(hero, e, s.sight)) { clearSearch(e); e.lastSeen = hero.pp.clone(); e.lostT = 0; }
      else e.lostT += dt;
      goTo(e, e.lastSeen?.x ?? e.home.x, e.lastSeen?.z ?? e.home.z, s.speed, dt);
      if (d < s.slam - 0.2 && los(e.p.x, e.p.z, hero.pp.x, hero.pp.z) && attackVisible(e, hero)) {
        e.state = "windup";
        e.t = s.wind;
        e.vel.set(0, 0, 0);
        sfx("windup");
      }
      if (d > 22 && e.lostT > 3) e.state = "return";
      else if (e.lostT > 4) e.state = "search";
      break;
    case "windup": {
      // (no ground ring: fists up, dust at his feet and the lock glint carry the telegraph, ai/telegraph.ts)
      if (e.t <= 0) {
        e.state = "slam";
        e.t = 0.25;
        impactRing(e.p, s.slam + 0.3);
        sfx("slam");
        G.stage.trauma = Math.min(1, G.stage.trauma + 0.45);
        burst(e.p.clone().setY(0.3), 22, "#c9a46a", 1.4, 2.2);
        if (flat(e.p, hero.pp) < s.slam + 0.3 && los(e.p.x, e.p.z, hero.pp.x, hero.pp.z))
          hurtPlayer(hero, e.p, "slam", s.dmg);
        for (const g of gates)
          if (g.hp !== undefined && !g.open && Math.hypot(g.x - e.p.x, g.z - e.p.z) < s.slam + 1.5 + g.w * 0.25)
            hitWall(hero, g.id, 3, V(g.x, g.z, 1)); // the slam smashes breakable walls and boarded doors
        for (const o of G.enemies)
          if (o !== e && !o.down && flat(o.p, e.p) < s.slam)
            damage(hero, o, 20, "slam", o.p.clone().sub(e.p).setY(0).normalize());
      }
      break;
    }
    case "slam":
      if (e.t <= 0) {
        e.state = "recover";
        e.t = s.recover;
      }
      break;
    case "recover":
      e.vel.set(0, 0, 0);
      if (e.t <= 0) e.state = "chase";
      break;
    case "return":
      goTo(e, e.home.x, e.home.z, 2.2, dt);
      if (flat(e.p, e.home) < 1.2) e.state = "patrol";
      if (sees(hero, e, 6)) alertEnemy(e);
      break;
  }
}
