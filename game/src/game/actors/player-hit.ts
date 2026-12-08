// The hero takes a hit (code-health C: out of actors/player.ts, so the enemies, the boss and the animals can hurt the
// hero without importing the whole controller, which imports combat, which imports them: an import cycle).
import { packCells } from "../loot/pack-cells";
import type * as THREE from "three";
import { G, type Enemy, simRandom } from "../core/state";
import { PLAYER, FEEL } from "../combat/weapons";
import { ENEMY_CRIT } from "../loot/equipment";
import { protectPlayerHit } from "../loot/equipment-actions";
import { sfx } from "../core/audio";
import { hud } from "../ui/hudport";
import { itemDef } from "../loot/items";
import { floatText } from "../../fx";
import type { Player } from "../core/state";
import { holdWorld } from "../core/session";
import { raidDifficulty } from "../core/difficulty";
import { noteIncomingDamage } from "../core/damage-log";
import { petPower } from "../core/pets";
import { nightDamageScale } from "../core/world-clock";
import { isSleeping } from "../core/shelter-state";
import { combatResponse } from "../ui/combat-response";
const dodgeAt=new WeakMap<Player,number>();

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
  if(hero.alive&&hero.rollT>=0&&!hero.zipping&&dmg>0&&!/sea|swamp|drown|fall/i.test(src)&&G.raidT>=(dodgeAt.get(hero)??-Infinity)){
    dodgeAt.set(hero,G.raidT+.65);
    if(hero.local)combatResponse("dodge");else playerHooks.remoteDodge?.(hero);
  }
  if (!hero.alive || hero.iframes > 0 || hero.rollT >= 0 || hero.zipping || (hero.local && isSleeping())) return 0;
  const crit = simRandom() < ENEMY_CRIT.chance;
  const raw = dmg * raidDifficulty.incoming * nightDamageScale() * (1 - Math.min(.3, hero.local ? petPower(G.save, "turtle") * .08 : 0)) * (crit ? ENEMY_CRIT.damage : 1),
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
    if (hero.local) {
      hud.use(null);
      hud.toast("Interrupted!");
    }
  }
  const away = hero.pp.clone().sub(from).setY(0).normalize();
  hero.vel.addScaledVector(away, 6);
  // what the hit looks and sounds like is for the player it hit: on this machine, or on a co-op guest's (core/net)
  if (hero.local) hurtFeedback(hero, n, away, src, n < Math.round(raw));
  else playerHooks.remoteHurt?.(hero, n, from, src, n < Math.round(raw));
  // a thief takes the first item outside the cheek pouch cells (loot/pack-cells.ts)
  const loose =
    steal && hero.local
      ? packCells(hero)
          .slice(hero.pouchSlots)
          .find((inst) => !!inst)
      : null;
  if (steal && loose) {
    hero.pack.splice(hero.pack.indexOf(loose), 1);
    steal.stolen.push(loose);
    hud.toast(`A bandit snatched your ${itemDef(loose).name}! Bonk him to get it back`);
    hud.pack();
  }
  if (hero.hp <= 0) {
    hero.alive = false;
    if (hero.local) hud.bonkOut();
  }
  return n;
}
/** the hit as the hurt player feels it: the shake and kick, the beat, the squeak, the number and the HUD. armoured:
 *  the armour took some of it. A co-op guest plays this when the host says it was hit (core/net/guest.ts) */
export function hurtFeedback(hero: Player, n: number, away: THREE.Vector3, src: string, armoured: boolean) {
  combatResponse(armoured?"armor":"hit",n);
  noteIncomingDamage({ amount: n, source: src, awayX: away.x, awayZ: away.z, time: G.raidT });
  G.stage.trauma = Math.min(1, G.stage.trauma + FEEL.hurtTrauma * Math.min(1, n / 20 + 0.3));
  G.stage.kick.addScaledVector(away, 0.22);
  holdWorld(0.05);
  sfx("hurt");
  if (armoured) sfx("hitArmour", 0.7); // your armour took some of it
  floatText(`-${n}`, hero.pp.clone().setY(2.5), "#ff5a4a", 26);
  hud.hurt(src);
  hud.health(); // an ordinary hit never cancels a reload (row 20)
}
/** co-op (core/net/host.ts): a hit on a player another machine shows, so that machine can play it */
export const playerHooks = {
  remoteDodge: null as null | ((hero: Player) => void),
  remoteHurt: null as null | ((hero: Player, n: number, from: THREE.Vector3, src: string, armoured: boolean) => void),
};
