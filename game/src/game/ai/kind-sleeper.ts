// The Sleeper: asleep under his Zs (noise and walking up wake him), the roar, the charge that ends dizzy against a
// tree, the stunned window to hit him. Out of ai/enemies.ts (code-health C).
import { G, flat, type Enemy } from "../core/state";
import { ENEMY } from "../combat/weapons";
import { ramAt } from "../world/grid-collide";
import { walkable } from "../world/grid-core";
import { sfx } from "../core/audio";
import { floatText, burst } from "../../fx";
import { hurtPlayer } from "../actors/player-hit";
import { hearNoise } from "./senses";
import type { Player } from "../core/state";
import { holdWorld } from "../core/session";
import { goTo } from "./enemy-nav";

// ---------------------------------------------------------------- the Sleeper
export function sleeper(hero: Player, e: Enemy, dt: number, d: number) {
  const s = ENEMY.sleeper;
  const inHollow = flat(hero.pp, e.home) < 17;
  switch (e.state) {
    case "sleep":
      e.vel.set(0, 0, 0);
      e.quiet += dt;
      if (d < 2.2) hearNoise(e, dt * 0.8); // walking right up to him slowly wakes him too
      if (e.zs < 3 && e.quiet > 12) {
        e.quiet = 0;
        const i = Math.ceil(e.zs);
        const z = e.rig.root.getObjectByName("z" + Math.min(2, i));
        if (z) z.visible = true;
        e.zs = Math.min(3, Math.floor(e.zs) + 1);
      }
      break;
    case "roar":
      e.face = Math.atan2(hero.pp.x - e.p.x, hero.pp.z - e.p.z);
      if (e.t <= 0) {
        e.state = "aim";
        e.t = s.aim;
      }
      break;
    case "aim": {
      if (!inHollow || !hero.alive) {
        e.state = "back";
        break;
      }
      if (e.t > s.aim * 0.5) e.face = Math.atan2(hero.pp.x - e.p.x, hero.pp.z - e.p.z);
      if (e.t <= 0) {
        e.state = "charge";
        e.t = 2.2;
      }
      break;
    }
    case "charge": {
      const fx = Math.sin(e.face),
        fz = Math.cos(e.face),
        step = s.charge * dt;
      const nx = e.p.x + fx * step,
        nz = e.p.z + fz * step;
      const ram = ramAt(nx, nz, 1.0);
      if (ram || !walkable(nx + fx * 0.9, nz + fz * 0.9)) {
        if (ram || e.t < 2.0) {
          e.state = "stunned";
          e.t = s.stun;
          sfx("thunk");
          G.stage.trauma = Math.min(1, G.stage.trauma + 0.55);
          holdWorld(0.08);
          floatText("THUNK! Get him now!", e.p.clone().setY(4), "#8a5a34", 28);
          burst(e.p.clone().setY(2), 18, "#7cc24f", 1.2);
        } else {
          e.state = "aim";
          e.t = s.aim;
        }
        e.vel.set(0, 0, 0);
        break;
      }
      e.p.x = nx;
      e.p.z = nz;
      e.vel.set(fx * s.charge, 0, fz * s.charge);
      if (d < 1.6) hurtPlayer(hero, e.p, "charge", s.dmg);
      if (e.t <= 0) {
        e.state = "aim";
        e.t = s.aim + 0.4;
        e.vel.set(0, 0, 0);
        floatText("skrrt", e.p.clone().setY(3.4), "#5a4a6a", 18);
      }
      break;
    }
    case "stunned":
      e.vel.set(0, 0, 0);
      if (e.t <= 0) {
        e.state = "aim";
        e.t = s.aim;
      }
      break;
    case "back":
      goTo(e, e.home.x, e.home.z, 3.5, dt);
      if (flat(e.p, e.home) < 0.8) {
        e.state = "sleep";
        e.zs = 3;
        e.vel.set(0, 0, 0);
        for (let i = 0; i < 3; i++) {
          const z = e.rig.root.getObjectByName("z" + i);
          if (z) z.visible = true;
        }
      }
      if (inHollow && hero.alive && d < 13) {
        e.state = "aim";
        e.t = s.aim;
      }
      break;
  }
}
