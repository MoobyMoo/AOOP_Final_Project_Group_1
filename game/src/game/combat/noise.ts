// Noise: a shot, a smash or a thrown thing is heard by the enemies in range (each faction's hearing; the boss's own
// range) and scatters the ambient animals. Loud ones show a ring on the HUD. (code-health C: out of combat/combat.ts,
// so the raid loot and the gunners can make noise without importing combat, which imports them back.)
import type * as THREE from "three";
import { G, flat, type Enemy } from "../core/state";
import { faunaHear } from "../ai/fauna";
import { hearNoise } from "../ai/senses";
import { AI_PRESETS, factionHostile } from "../ai/factions";
import { enemyHearingRange } from "./boss_hooks";
import { hud } from "../ui/hudport";
import type { Player } from "../core/state";

export function makeNoise(hero: Player, at: THREE.Vector3, r: number, kind: string, source?: Enemy) {
  faunaHear(hero, at, r, kind); // gunfire and the like scatter the ambient animals (ai/fauna.ts)
  for (const e of G.enemies) {
    if (e.down || (source && !factionHostile(source.armed?.faction ?? "wild", e.armed?.faction ?? "wild"))) continue;
    const d = flat(at, e.p);
    if (d < (e.armed ? r * AI_PRESETS[e.armed.faction].hearing : enemyHearingRange(e, r)))
      hearNoise(e, kind === "shot" ? 1 : kind === "smash" ? 1 : 0.5, at);
  }
  if (r >= 8) hud.noiseRing(at, r);
}
