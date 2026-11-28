// How enemies notice things: the "!" cue over a head, the sleeper waking, an alert passed round a group, and noise
// heard (code-health C: out of ai/enemies.ts, so combat can alert and wake enemies without importing the enemy
// module, which imports combat back: an import cycle). ai/enemies.ts owns the rest of the brains and reads these maps.
import * as THREE from "three";
import { G, flat, type Enemy, simRandom } from "../core/state";
import { ENEMY } from "../combat/weapons";
import { GROUP_RINGS } from "../world/layout";
import { sfx } from "../core/audio";
import { floatText, burst } from "../../fx";
import { hud } from "../ui/hudport";
import { BOSS, type BossBrain } from "./boss";
import { AI_PRESETS } from "./factions";
import { cueCanvas } from "./telegraph";

/** the boss brains by enemy (ai/boss.ts); set at raid start by ai/enemies.ts */
export const bossBrains = new Map<Enemy, BossBrain>();
/** group mates told by a shout, each answering after its own short delay (ai/enemies.ts steps them) */
export const sharedAlerts = new Map<Enemy, { delay: number; at: THREE.Vector3 }>();

// Cue badges sit up and to the right of the head, like a speech bubble, so they never share pixels with the health bar
// (centred over the head) or the damage numbers (rising from the head): G1 council fix 5, "separate anchors".
// "!" on a yellow bubble = noticed you. A red spiky burst with claw marks = the hit is coming (wind-up).
const CUE_CENTER = new THREE.Vector2(-0.42, 0.18),
  CUE_Y = 0.35;
/** the bubble with its glyph: yellow "!" = noticed you, pale "?" = lost you and looking (the foreman's search) */
const bubble = (glyph: string, fill: string) =>
  cueCanvas((x) => {
    x.fillStyle = fill;
    x.strokeStyle = "#2a1a12";
    x.lineWidth = 9;
    x.beginPath();
    x.moveTo(12, 118);
    x.lineTo(34, 78);
    x.lineTo(58, 98);
    x.closePath();
    x.stroke();
    x.fill(); // the tail points at the head
    x.beginPath();
    x.arc(70, 56, 44, 0, 7);
    x.stroke();
    x.fill();
    x.beginPath();
    x.moveTo(34, 78);
    x.lineTo(58, 98);
    x.lineTo(60, 80);
    x.closePath();
    x.fill(); // hide the outline where the tail joins
    x.fillStyle = "#2a1a12";
    x.font = "bold 72px Trebuchet MS";
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.fillText(glyph, 70, 60);
  });
const MARKS = { "!": bubble("!", "#ffd84a"), "?": bubble("?", "#e8eef4") };
export function mark(e: Enemy, glyph: keyof typeof MARKS = "!") {
  if (!e.alertMark) {
    e.alertMark = new THREE.Sprite(new THREE.SpriteMaterial({ map: MARKS[glyph], depthTest: false }));
    e.alertMark.renderOrder = 21;
    e.alertMark.center.copy(CUE_CENTER);
    e.rig.root.add(e.alertMark);
  }
  e.alertMark.material.map = MARKS[glyph];
  e.alertMark.position.set(0, e.rig.bounds.height + CUE_Y, 0);
  e.alertMark.scale.setScalar(0.01);
  e.alertMark.visible = true;
  const m = e.alertMark;
  let k = 0;
  const grow = () => {
    k += 0.08;
    m.scale.setScalar(Math.min(0.85, k * 1.8));
    if (k < 1) requestAnimationFrame(grow);
    else setTimeout(() => (m.visible = false), 700);
  };
  grow();
}
/** the notice cue (rule 9) + local group alert (rule 11) */
export function alertEnemy(e: Enemy, direct = false) {
  if (e.down || e.fauna) return;
  const boss = bossBrains.get(e);
  if (boss) {
    boss.alerted = true;
    if (e.state === "patrol" || e.state === "return") {
      boss.state = "notice";
      boss.timer = BOSS.reaction;
      e.state = "notice";
      mark(e);
    }
    return;
  }
  if (e.kind === "sleeper") {
    if (e.state === "sleep") {
      e.zs = 0;
      wake(e);
    }
    return;
  }
  if (e.state === "patrol" || e.state === "return") {
    e.state = "notice";
    e.t = e.armed ? AI_PRESETS[e.armed.faction].reaction : e.kind === "bandit" ? ENEMY.bandit.notice : 0.35;
    mark(e);
    sfx("notice", 0.7);
    if (direct && e.group && GROUP_RINGS[e.group]) {
      const ring = GROUP_RINGS[e.group];
      if (flat(e.p, ring) < ring.r)
        for (const ally of G.enemies)
          if (
            ally !== e &&
            ally.group === e.group &&
            flat(ally.p, ring) < ring.r &&
            !ally.down &&
            ["patrol", "return"].includes(ally.state)
          ) {
            sharedAlerts.set(ally, { delay: 0.45 + simRandom() * 0.35, at: (e.lastSeen ?? e.p).clone() });
          }
    }
  }
}
/** a noise reaches an enemy: a sleeper sheds his Zs and wakes on the last, a boss heads for what he heard, a patrol
 *  turns to look */
export function hearNoise(e: Enemy, loud: number, at?: THREE.Vector3) {
  if (e.down || e.fauna) return; // animals hear through ai/fauna.ts
  if (e.kind === "sleeper") {
    if (e.state !== "sleep") return;
    const before = Math.ceil(e.zs);
    e.zs = Math.max(0, e.zs - loud);
    e.quiet = 0;
    for (let i = Math.ceil(e.zs); i < before; i++) {
      const z = e.rig.root.getObjectByName("z" + i);
      if (z) {
        z.visible = false;
        burst(z.getWorldPosition(new THREE.Vector3()), 6, "#cfe8ff", 0.5);
      }
    }
    if (Math.ceil(e.zs) < before)
      floatText(e.zs > 0 ? `💤 ${Math.ceil(e.zs)} left` : "uh oh...", e.p.clone().setY(4.4), "#5a4a6a", 20);
    if (e.zs <= 0) wake(e);
    return;
  }
  const boss = bossBrains.get(e);
  if (boss && at) {
    boss.lastKnown.x = at.x;
    boss.lastKnown.z = at.z;
    boss.unseenT = 0;
  } // he heads for what he heard
  if ((e.state === "patrol" || e.state === "return") && at) {
    e.lastSeen = at.clone();
    if (e.armed) e.armed.memoryAt = G.raidT;
    alertEnemy(e, true);
  }
}
function wake(e: Enemy) {
  for (let i = 0; i < 3; i++) {
    const z = e.rig.root.getObjectByName("z" + i);
    if (z) z.visible = false;
  }
  e.state = "roar";
  e.t = ENEMY.sleeper.roar;
  sfx("roar");
  G.stage.trauma = Math.min(1, G.stage.trauma + 0.6);
  floatText("ROOAAR!", e.p.clone().setY(4.2), "#c0392b", 38);
  hud.toast("The Sleeper's awake! Dodge his charge into a tree. Hit him while he's dizzy.");
}
