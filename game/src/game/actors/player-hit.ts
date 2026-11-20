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

/** spend stamina; recovery waits PLAYER.stamina.delay */
export function useStamina(n: number) {
  G.stamina = Math.max(0, G.stamina - n);
  G.staminaDelay = PLAYER.stamina.delay;
}
/** the ROLL CONTRACT is enforced here: no damage while rolling, from any source. Returns damage dealt. */
export function hurtPlayer(from: THREE.Vector3, src: string, dmg: number, steal?: Enemy, armorScale = 1): number {
  if (!G.alive || G.iframes > 0 || G.rollT >= 0 || G.zipping) return 0;
  const crit = G.rng() < ENEMY_CRIT.chance;
  const raw = dmg * (crit ? ENEMY_CRIT.damage : 1),
    n = protectPlayerHit(raw, crit, armorScale);
  G.hp = Math.max(0, G.hp - n);
  G.iframes = PLAYER.iframesHurt;
  G.hurtT = 0;
  G.log.hurt += n;
  G.factionLog.damage[src] = (G.factionLog.damage[src] ?? 0) + n;
  if (G.hp <= 0) G.factionLog.deathCause = src;
  G.painT = PLAYER.pain.time;
  useStamina(PLAYER.stamina.pain);
  G.sprinting = false;
  if (G.useItem) {
    G.useItem = null;
    hud.use(null);
    hud.toast("Interrupted!");
  }
  const away = G.pp.clone().sub(from).setY(0).normalize();
  G.vel.addScaledVector(away, 6);
  G.stage.trauma = Math.min(1, G.stage.trauma + FEEL.hurtTrauma * Math.min(1, n / 20 + 0.3));
  G.stage.kick.addScaledVector(away, 0.22);
  G.hitStop = 0.05;
  sfx("hurt");
  if (n < Math.round(raw)) sfx("hitArmour", 0.7); // your armour took some of it
  floatText(`-${n}`, G.pp.clone().setY(2.5), "#ff5a4a", 26);
  hud.hurt(src);
  hud.health(); // an ordinary hit never cancels a reload (row 20)
  if (steal && G.pack.length > G.pouchSlots) {
    const loose = G.pack.splice(G.pouchSlots, 1)[0];
    steal.stolen.push(loose);
    hud.toast(`A bandit snatched your ${itemDef(loose).name}! Bonk him to get it back`);
    hud.pack();
  }
  if (G.hp <= 0) {
    G.alive = false;
    hud.bonkOut();
  }
  return n;
}
