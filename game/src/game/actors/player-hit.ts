// The hero takes a hit (code-health C: out of actors/player.ts, so the enemies, the boss and the animals can hurt the
// hero without importing the whole controller, which imports combat, which imports them: an import cycle).
import type * as THREE from "three";
import { G, type Enemy } from "../core/state";
import { PLAYER, FEEL } from "../combat/weapons";
import { ENEMY_CRIT } from "../loot/equipment";
import { protectPlayerHit } from "../loot/equipment-actions";
import { sfx } from "../core/audio";
import { hud } from "../ui/hudport";
import { itemDef } from "../loot/tables";
import { floatText } from "../../fx";
import type { Player } from "../core/state";
import { holdWorld } from "../core/session";
import { simRandom } from "../core/state";

/** spend stamina; recovery waits PLAYER.stamina.delay */
export function useStamina(hero: Player, n: number) {
  hero.stamina = Math.max(0, hero.stamina - n);
  hero.staminaDelay = PLAYER.stamina.delay;
}
/** the ROLL CONTRACT is enforced here: no damage while rolling, from any source. Returns damage dealt. */
export function hurtPlayer(
  hero: Player,
  from: THREE.Vector3,
  src: string,
  dmg: number,
  steal?: Enemy,
  armorScale = 1,
): number {
  if (!hero.alive || hero.iframes > 0 || hero.rollT >= 0 || hero.zipping) return 0;
  const crit = simRandom() < ENEMY_CRIT.chance;
  const raw = dmg * (crit ? ENEMY_CRIT.damage : 1),
    n = protectPlayerHit(hero, raw, crit, armorScale);
  hero.hp = Math.max(0, hero.hp - n);
  hero.iframes = PLAYER.iframesHurt;
  hero.hurtT = 0;
  hero.log.hurt += n;
  G.factionLog.damage[src] = (G.factionLog.damage[src] ?? 0) + n;
  if (hero.hp <= 0) G.factionLog.deathCause = src;
  hero.painT = PLAYER.pain.time;
  useStamina(hero, PLAYER.stamina.pain);
  hero.sprinting = false;
  if (hero.useItem) {
    hero.useItem = null;
    hud.use(null);
    hud.toast("Interrupted!");
  }
  const away = hero.pp.clone().sub(from).setY(0).normalize();
  hero.vel.addScaledVector(away, 6);
  G.stage.trauma = Math.min(1, G.stage.trauma + FEEL.hurtTrauma * Math.min(1, n / 20 + 0.3));
  G.stage.kick.addScaledVector(away, 0.22);
  holdWorld(0.05);
  sfx("hurt");
  if (n < Math.round(raw)) sfx("hitArmour", 0.7); // your armour took some of it
  floatText(`-${n}`, hero.pp.clone().setY(2.5), "#ff5a4a", 26);
  hud.hurt(src);
  hud.health(); // an ordinary hit never cancels a reload (row 20)
  if (steal && hero.pack.length > hero.pouchSlots) {
    const loose = hero.pack.splice(hero.pouchSlots, 1)[0];
    steal.stolen.push(loose);
    hud.toast(`A bandit snatched your ${itemDef(loose).name}! Bonk him to get it back`);
    hud.pack();
  }
  if (hero.hp <= 0) {
    hero.alive = false;
    hud.bonkOut();
  }
  return n;
}
