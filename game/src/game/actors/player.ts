// Player controller on Duckov's body mechanisms (combat/weapons.ts header): HP + armor, stamina (sprint, dodge,
// melee, pain), weight states, timed healing, aim-down-sights. Implements the roll contract and the one cancel rule.
import { slowAt } from "../world/hazards";
import * as THREE from "three";
import { G, V, flat, angDiff, activeCaliber, type Enemy } from "../core/state";
import { CALIBERS } from "../combat/calibers";
import { PLAYER, BRIEFCASE, HEALS } from "../combat/weapons";
import { itemType } from "../loot/instances";
import { consumeInstance } from "../core/raid-journal";
import { completeUse, usefulConsumable } from "../core/consumables";
import { tickSurvival, survivalRecovery, survivalMovement, survivalWarning, survivalDamage } from "../core/survival";
import { updateHandling, kickedNdc } from "../combat/handling";
import { tuneObject } from "../core/tune";
import { gearStats } from "../loot/equipment";
import { EQUIP_MOVE, interruptEquip, updateEquipment } from "../loot/equipment-actions";
import { zoneAt, roadDist } from "../world/grid";
import { collide } from "../world/grid-collide";
import { standHeight } from "../world/terrain-height";
import { sfx, stepOn } from "../core/audio";
import { shoot, swingBriefcase } from "../combat/combat";
import { bulletHooks } from "../combat/bullets";
import { makeNoise } from "../combat/noise";
import { hud } from "../ui/hudport";
import { hurtPlayer, useStamina } from "./player-hit";
import { carriedWeight, weightState } from "./carry";
import { floatText, burst } from "../../fx";
import { updateAimHead, aimHead } from "../combat/headshot";
import { startReload, cancelReload, updateReload, emptyTrigger } from "../combat/reload";
import { switchTo, cycleGun, drawing } from "../combat/arsenal";
import { PULL_BUFFER, canFire, triggerStep, type TriggerGun } from "../combat/trigger";
import { startDash, dustColor } from "./dash";
import { resolveStickAim } from "./stickaim";
import { swimSpeed, swimY, canBeAt, type SwimEvents } from "./swim";
import { stepHeroSwim, wadeStep } from "./swimhero";
import { SWIM_TEXT } from "./swim-data";
import type { KingpinFx } from "../combat/gunfx-state";
import type { Player } from "../core/state";

tuneObject(
  "player",
  PLAYER,
  {
    speed: { min: 1, max: 12, step: 0.1, label: "walk speed (u/s)" },
    sprint: { min: 1, max: 16, step: 0.1, label: "sprint speed (u/s)" },
    "stamina.max": { min: 10, max: 300, step: 1, label: "stamina max" },
    "stamina.sprintDrain": { min: 0, max: 40, step: 0.5, label: "sprint drain /s" },
    "stamina.recover": { min: 0, max: 100, step: 1, label: "stamina recover /s" },
    "stamina.delay": { min: 0, max: 5, step: 0.05, label: "recover delay (s)" },
    "stamina.sprintStart": { min: 0, max: 100, step: 1, label: "stamina needed to start a sprint" },
    "stamina.roll": { min: 0, max: 50, step: 1, label: "dash cost" },
    "stamina.melee": { min: 0, max: 50, step: 1, label: "briefcase cost" },
    "stamina.pain": { min: 0, max: 50, step: 1, label: "pain cost" },
    "pain.time": { min: 0, max: 3, step: 0.05, label: "pain slow time (s)" },
    "pain.slow": { min: 0, max: 0.9, step: 0.01, label: "pain slow" },
    "roll.time": { min: 0.1, max: 1, step: 0.01, label: "dash time (s)" },
    "roll.dist": { min: 0.5, max: 8, step: 0.1, label: "dash distance (u)" },
    "roll.skid": { min: 0, max: 1, step: 0.01, label: "skid time (s)" },
    "roll.skidSpeed": { min: 0, max: 1, step: 0.01, label: "skid speed" },
    "roll.cooldown": { min: 0, max: 3, step: 0.05, label: "dash cooldown (s)" },
    "weight.lightBonus": { min: 0, max: 0.6, step: 0.01, label: "light load bonus" },
    "weight.heavySlow": { min: 0, max: 0.9, step: 0.01, label: "heavy load slow" },
    "weight.overSlow": { min: 0, max: 0.95, step: 0.01, label: "overloaded slow" },
    maxWeight: { min: 5, max: 100, step: 1, label: "carry limit (kg)" },
  },
  { note: "movement and stamina (combat/weapons.ts PLAYER)" },
);
const UP = new THREE.Vector3(0, 1, 0);
const tmp = new THREE.Vector3(),
  moveScratch = new THREE.Vector3(),
  stepDelta = new THREE.Vector3();
/** the gun in hand as the trigger sees it, refilled each step (no allocation per step) */
const TRIG: TriggerGun = { fire: "semi", interval: 1 };

/** enemy nearest the aim ray (advisor 14), used by keyboard lock and the bullet magnet */
/** the ground under a point for footsteps: a painted road (boardwalk planks, dirt tracks) wins over its zone's
 *  ground */
const roadHit: NonNullable<Parameters<typeof roadDist>[2]> = { road: null };
function groundUnder(x: number, z: number) {
  return roadDist(x, z, roadHit) <= 0 && roadHit.road ? roadHit.road.ground : zoneAt(x, z)?.ground;
}
function nearestToRay(hero: Player, maxD: number, maxAng: number, from = hero.pp, yaw = hero.aimYaw): Enemy | null {
  let best: Enemy | null = null,
    bs = 1e9;
  for (const e of G.enemies) {
    if (e.down || !e.active) continue;
    const d = flat(from, e.p);
    if (d > maxD) continue;
    const a = Math.abs(angDiff(Math.atan2(e.p.x - from.x, e.p.z - from.z), yaw));
    if (a > maxAng) continue;
    const score = a * 3 + d * 0.08;
    if (score < bs) {
      bs = score;
      best = e;
    }
  }
  return best;
}
export function updatePlayer(hero: Player, dt: number) {
  const i = hero.intent,
    st = G.stage,
    S = PLAYER.stamina;
  hero.iframes = Math.max(0, hero.iframes - dt);
  hero.fireCd -= dt;
  hero.meleeCd -= dt;
  hero.rollCd -= dt;
  hero.fireT += dt / 0.25;
  hero.painT -= dt;
  if (hero.hurtT >= 0) {
    hero.hurtT += dt / 0.35;
    if (hero.hurtT >= 1) hero.hurtT = -1;
  }
  if (!hero.alive || hero.zipping) return;
  const damage = survivalDamage(
    hero.hp,
    tickSurvival(G.save.survival, dt, G.scene === "raid"),
    G.tutorialRaid,
    G.save.raids,
  );
  if (damage > 0) {
    hero.hp -= damage;
    hero.log.hurt += damage;
    G.factionLog.damage.starvation = (G.factionLog.damage.starvation ?? 0) + damage;
    hud.health();
    if (hero.hp <= 0) {
      G.factionLog.deathCause = "starvation";
      hero.alive = false;
      hud.bonkOut();
      return;
    }
  }
  const warning = survivalWarning(G.save.survival);
  if (warning) {
    hud.toast(`${warning}: food and drink restore supplies`);
    sfx("ui", 0.35);
  }
  hero.staminaDelay -= dt;
  if (hero.staminaDelay <= 0 && !hero.sprinting) {
    hero.stamina = Math.min(S.max, hero.stamina + S.recover * survivalRecovery(G.save.survival) * dt);
  }
  updateEquipment(hero, dt);
  hero.weight = carriedWeight(hero);

  // ---- aim (RMB = aim down sights over 0.3 s: tighter scatter, longer camera lead, slower walk, wider magnet).
  // combat/handling.ts runs the aim amount, scatter recovery and the recoil kick; the kick moves the cursor itself, so
  // the aim point, the crosshair, the head check and the next shot all see it
  resolveStickAim(hero, i, dt); // the controller's right stick becomes the cursor here (actors/stickaim.ts)
  updateHandling(hero, dt, i);
  if (i.aimNdc) {
    const ndc = kickedNdc(hero, i.aimNdc);
    const p = st.pick(ndc.x, ndc.y, hero.pp.y + 1.0);
    hero.aimPoint.copy(p);
    // on a head (headshot.ts): half the correction toward the head centre, Duckov's aim-height fix, so the shot and the
    // crosshair go for the enemy the cursor is on, not for the ground plane behind its head
    if (updateAimHead(hero, ndc)) {
      hero.aimPoint.x += (aimHead.point.x - hero.aimPoint.x) * 0.5;
      hero.aimPoint.z += (aimHead.point.z - hero.aimPoint.z) * 0.5;
    }
    hero.aimYaw = Math.atan2(hero.aimPoint.x - hero.pp.x, hero.aimPoint.z - hero.pp.z);
    hero.lockTarget = null;
  } else {
    updateAimHead(hero, null);
    if (!hero.lockTarget || hero.lockTarget.down || flat(hero.lockTarget.p, hero.pp) > 13)
      hero.lockTarget = nearestToRay(hero, 12, Math.PI * 0.6, hero.pp, hero.moveYaw);
    if (hero.lockTarget) {
      hero.aimYaw = Math.atan2(hero.lockTarget.p.x - hero.pp.x, hero.lockTarget.p.z - hero.pp.z);
      hero.aimPoint.copy(hero.lockTarget.p).setY(1);
    } else {
      hero.aimYaw = hero.moveYaw;
      hero.aimPoint.copy(hero.pp).addScaledVector(V(Math.sin(hero.moveYaw), Math.cos(hero.moveYaw)), 6);
    }
  }

  // ---- ninja dash (Space; buffered 0.12 s; costs 10 stamina). The ROLL CONTRACT in weapons.ts is unchanged: 0.34 s,
  // full protection from the press, 3.2 u, then the skid; it only looks different (actors/dash.ts). G1.5 row 14.
  if (i.roll) hero.rollBuffer = PLAYER.roll.buffer;
  else hero.rollBuffer -= dt;
  const meleeWindup = hero.meleeT >= 0 && hero.meleeT < BRIEFCASE.wind / BRIEFCASE.cycle;
  if (hero.rollBuffer > 0 && hero.swim.state === "swim") hero.rollBuffer = 0; // no dash in deep water
  if (hero.rollBuffer > 0 && hero.rollT < 0 && hero.rollCd <= 0 && !meleeWindup) {
    if (hero.stamina < S.roll) {
      if (i.roll) {
        hud.toast("Too tired to dash! (stamina)");
        sfx("nope");
      }
      hero.rollBuffer = 0;
    } else {
      hero.rollBuffer = 0;
      hero.rollT = 0;
      hero.log.rolls++;
      if (hero.log.firstRoll < 0) hero.log.firstRoll = G.raidT;
      useStamina(hero, S.roll);
      const mv = moveVec(i.move);
      hero.rollDir.copy(mv.lengthSq() > 0.01 ? mv.normalize() : V(Math.sin(hero.aimYaw), Math.cos(hero.aimYaw)));
      hero.meleeT = -1;
      interruptEquip(hero);
      if (hero.useItem) {
        hero.useItem = null;
        hud.use(null);
      }
      cancelReload(hero); // a dash cancels a reload (weapons.ts CANCEL RULE)
      sfx("dash");
      makeNoise(hero, hero.pp, PLAYER.roll.noise, "roll");
      startDash(hero, hero.rollDir);
    }
  }
  if (hero.rollT >= 0) {
    hero.rollT += dt / PLAYER.roll.time;
    const sp = PLAYER.roll.dist / PLAYER.roll.time;
    move(hero, stepDelta.copy(hero.rollDir).multiplyScalar(sp * dt));
    hero.moveYaw = Math.atan2(hero.rollDir.x, hero.rollDir.z);
    hero.vel.copy(hero.rollDir).multiplyScalar(sp);
    if (hero.rollT >= 1) {
      hero.rollT = -1;
      hero.skidT = PLAYER.roll.skid;
      hero.rollCd = PLAYER.roll.cooldown;
    }
    return;
  }

  // ---- move: walk/sprint, weight state, pain, skid, item use, shooting/ADS
  const mv = moveVec(i.move),
    moving = mv.lengthSq() > 0.01;
  // reloading does not stop a sprint (row 20)
  const busy = hero.fireCd > -0.25 || i.ads || hero.useItem || hero.equipping || hero.meleeT >= 0;
  const wading = hero.swim.state === "wade";
  const swimming = hero.swim.state === "swim";
  if (hero.sprinting) {
    if (!i.sprint || !moving || busy || hero.stamina <= 0 || wading) hero.sprinting = false;
  } else if (i.sprint && moving && !busy && hero.stamina >= S.sprintStart && !wading) hero.sprinting = true;
  if (hero.sprinting && !swimming) useStamina(hero, S.sprintDrain * dt); // swimming drains by its own rule (swim.ts)
  const ws = weightState(hero),
    W = PLAYER.weight;
  const wMul =
    ws === "light" ? 1 + W.lightBonus : ws === "heavy" ? 1 - W.heavySlow : ws === "over" ? 1 - W.overSlow : 1;
  const base = hero.sprinting && !swimming ? PLAYER.sprint : PLAYER.speed;
  // attachments: Duckov MoveSpeedMultiplier
  let speed = base * wMul * gearStats(hero.gear).speed * hero.hand.stats.moveSpeed;
  speed *= survivalMovement(G.save.survival);
  speed *= swimSpeed(hero.swim, hero.sprinting); // wading 0.7x, a paddle, a sprint-paddle (swim.ts)
  if (hero.equipping) speed *= EQUIP_MOVE;
  if (hero.skidT > 0) speed *= PLAYER.roll.skidSpeed;
  hero.skidT -= dt;
  speed *= slowAt(hero.pp.x, hero.pp.z); // molasses (world/hazards.ts): walking only, the dash keeps its full distance
  if (hero.painT > 0) speed *= 1 - PLAYER.pain.slow;
  if (hero.useItem) speed *= 1 - HEALS[itemType(hero.useItem.id)].slow;
  if (hero.ads) speed *= hero.hand.h.adsWalk;
  else if (hero.fireCd > -0.25) speed *= 0.85; // Duckov: walk x AdsWalkSpeedMultiplier while aiming
  hero.vel.lerp(mv.multiplyScalar(speed), Math.min(1, dt * 14));
  move(hero, stepDelta.copy(hero.vel).multiplyScalar(dt));
  if (hero.vel.lengthSq() > 0.3) {
    hero.moveYaw = Math.atan2(hero.vel.x, hero.vel.z);
    hero.stepT -= dt * hero.vel.length();
    if (hero.stepT < 0) {
      hero.stepT = 1.7;
      if (hero.swim.state !== "dry") wadeStep(hero);
      else stepOn(groundUnder(hero.pp.x, hero.pp.z), ws === "heavy" || ws === "over" ? 1 : 0.6);
      if (hero.sprinting || ws === "heavy" || ws === "over") makeNoise(hero, hero.pp, hero.sprinting ? 7 : 5, "step");
      // footstep dust: one puff per sprinting step on loose ground (POLISH_FINDINGS 4)
      const dc = hero.sprinting && hero.swim.state === "dry" ? dustColor(hero.pp.x, hero.pp.z) : null;
      if (dc) (hero.fx as KingpinFx).dust(hero.pp, -hero.vel.x * 0.08, -hero.vel.z * 0.08, 1, dc, 0.8);
    }
  } else if (Math.abs(angDiff(hero.aimYaw, hero.moveYaw)) > 1.3) hero.moveYaw = hero.aimYaw;
  // the water: drain, drown, the rip current, the wake (swim.ts)
  swimHud(hero, stepHeroSwim(hero, dt, hero.sprinting, moving));
  if (!hero.alive) return;

  // ---- healing: hold-free timed use (Q uses your best heal); a roll or a hit interrupts it
  if (hero.useItem) {
    hero.useItem.t += dt;
    hud.use(hero.useItem);
    if (hero.useItem.t >= hero.useItem.time) {
      const result = completeUse(
        hero.pack,
        hero.useItem.id,
        G.save.survival,
        hero.hp,
        hero.maxHp,
        gearStats(hero.gear).heal,
      );
      if (result) {
        hero.hp = result.hp;
        consumeInstance(result.used);
        sfx("heal");
        burst(hero.pp.clone().setY(1.5), 12, "#ff9ec4", 0.6);
        floatText(
          `+${result.healed} HP +${result.energy} energy +${result.water} water`,
          hero.pp.clone().setY(2.6),
          "#6ad16a",
          24,
        );
      }
      hero.useItem = null;
      hud.use(null);
      hud.health();
      hud.pack();
    }
  } else if (i.heal && !hero.equipping && swimming) hud.toast(SWIM_TEXT.noHeal);
  else if (i.heal && !hero.equipping) {
    const id = hero.pack.find((inst) => usefulConsumable(itemType(inst), G.save.survival, hero.hp, hero.maxHp));
    if (!id) hud.toast("No useful food, drink or medicine in your pack");
    else {
      hero.useItem = { id, t: 0, time: HEALS[itemType(id)].time };
      cancelReload(hero);
      sfx("ui");
    }
  }

  // ---- weapon slots (combat/arsenal.ts): 1 / 2 draw a gun, the wheel cycles; a draw takes 0.15 s before it can fire
  hero.drawT += dt;
  if (i.swap1) switchTo(hero, 0);
  else if (i.swap2) switchTo(hero, 1);
  else if (i.wheel) cycleGun(hero, i.wheel > 0 ? 1 : -1);

  // ---- reload (combat/reload.ts): R, or the trigger on an empty gun; walk and run freely meanwhile
  const loaded = hero.mag;
  if (!hero.useItem) updateReload(hero, dt);
  if (i.reload && !hero.useItem && !swimming) startReload(hero, hero.hand.def);
  if (hero.mag !== loaded) hud.ammo();

  // ---- melee (V): the briefcase; costs stamina
  if (hero.meleeT >= 0) {
    const before = hero.meleeT;
    hero.meleeT += dt / BRIEFCASE.cycle;
    const hitAt = BRIEFCASE.wind / BRIEFCASE.cycle + 0.05;
    if (before < hitAt && hero.meleeT >= hitAt) swingBriefcase(hero);
    if (hero.meleeT >= 1) hero.meleeT = -1;
  } else if (i.melee && hero.meleeCd <= 0 && !hero.useItem && !hero.equipping && !swimming) {
    if (hero.stamina < PLAYER.stamina.meleeMin) {
      hud.toast("Too tired to swing!");
      sfx("nope");
    } else {
      hero.meleeT = 0;
      hero.meleeCd = BRIEFCASE.cycle;
      sfx("swing");
      useStamina(hero, PLAYER.stamina.melee);
      hero.sprinting = false;
      cancelReload(hero); // the briefcase is a weapon swap: it cancels a reload
      if (!i.aimNdc) {
        const t = nearestToRay(hero, 3, Math.PI, hero.pp, hero.moveYaw);
        if (t) hero.aimYaw = Math.atan2(t.p.x - hero.pp.x, t.p.z - hero.pp.z);
      }
    }
  }

  // ---- fire (combat/trigger.ts): an auto gun fires while the trigger is held; a semi or bolt gun fires once per pull
  // and a burst gun one burst per pull (playtester 2026-11-20: "pistols should be semi auto not full auto fire"), with
  // a short press buffer so a fast clicker's early click still fires. Empty: a dry click (one per 200 ms) and a fresh
  // pull starts the reload; autoReload guns (the single-shot) reload by themselves after the shot
  if (!(i.fire || i.firePressed)) hero.dryLatch = false;
  // guns stay put away in deep water
  const ready = canFire({
    meleeT: hero.meleeT,
    reloadT: hero.reloadT,
    usingItem: Boolean(hero.useItem),
    equipping: Boolean(hero.equipping),
    armed: hero.hand.stats.armed,
    drawing: drawing(hero),
    swimming,
  });
  TRIG.fire = hero.hand.arm.fire;
  TRIG.interval = hero.hand.stats.interval;
  TRIG.burst = hero.hand.arm.burst;
  TRIG.burstGap = hero.hand.arm.burstGap;
  // the bot gets no press buffer: it aims and taps in the same step, on its own clock at the gun's interval
  // (core/bot.ts nextShot), and drops a tap the gun can't take. A buffered bot tap fired later at a stale aim (seed 3's
  // boss raid: hits 101 -> 88, bonked); with no buffer every bot run replays exactly as before the semi rule
  const pull = triggerStep(
    TRIG,
    hero,
    i.fire,
    i.firePressed,
    hero.mag > 0,
    ready,
    dt,
    G.raidT,
    G.bot ? 0 : PULL_BUFFER,
  );
  if (pull !== "none") hero.sprinting = false;
  if (pull === "shot") {
    hero.mag--;
    hero.fireT = 0;
    shoot(hero);
    hud.ammo();
    if (hero.log.firstShot < 0) hero.log.firstShot = G.raidT;
    if (hero.mag === 0) {
      hero.burstLeft = 0;
      if (hero.hand.def.autoReload) startReload(hero, hero.hand.def);
    }
  } else if (pull !== "none") {
    const fresh = pull === "dryPull";
    const click = fresh || !hero.dryLatch;
    hero.dryLatch = true;
    const reloading = emptyTrigger(hero, hero.hand.def, click, fresh);
    if (!reloading && hero.ammo <= 0 && fresh) {
      hud.toast(`Out of ${GUN_CAL(hero)}: switch guns (1 / 2) or bonk them with the briefcase (V)`);
    }
  }
}
const GUN_CAL = (hero: Player) => {
  const c = activeCaliber(hero);
  return c ? CALIBERS[c].name.toLowerCase() : "rounds";
};

/** the sea's lines on the HUD for one step (actors/swimhero.ts returns the events) */
function swimHud(hero: Player, ev: SwimEvents) {
  if (ev.entered && hero.useItem) {
    hero.useItem = null;
    hud.use(null);
    hud.toast(SWIM_TEXT.noHeal);
  }
  if (ev.breathless) hud.toast(SWIM_TEXT.breath);
  if (ev.hint) hud.toast(SWIM_TEXT.rip);
  if (ev.damage > 0) hud.health();
  if (ev.drowned) hud.banner(SWIM_TEXT.sweptTitle, SWIM_TEXT.sweptSub, { force: true });
}
/** where the hero may be: land, or the sea by a coast (made once, not per move) */
const can = (x: number, z: number) => canBeAt(x, z, G.bot);
function moveVec(m: { x: number; z: number }) {
  return moveScratch.set(m.x, 0, m.z).applyAxisAngle(UP, G.stage.cam.yaw);
}
function move(hero: Player, d: THREE.Vector3) {
  tmp.copy(hero.pp).add(d);
  // the land, or the sea by a coast (swim.ts canBeAt: the bot and every other actor keep to the land)
  if (!can(tmp.x, tmp.z) && can(hero.pp.x, hero.pp.z)) {
    if (can(tmp.x, hero.pp.z)) tmp.z = hero.pp.z;
    else if (can(hero.pp.x, tmp.z)) tmp.x = hero.pp.x;
    else tmp.copy(hero.pp);
  }
  hero.pp.x = tmp.x;
  hero.pp.z = tmp.z;
  collide(hero.pp, PLAYER.radius, !G.bot);
  hero.pp.y = swimY(hero.swim, standHeight(hero.pp.x, hero.pp.z));
}

/** Enemy rounds (fireGun with team "enemy") land through hurtPlayer, so the roll contract and armour apply. Called
 *  once by main.ts at boot, in its fixed order (it used to run when this module loaded) */
export function initPlayer() {
  bulletHooks.hitPlayer = (victim, from, damage, owner) => {
    hurtPlayer(victim, from, `${owner?.armed?.faction ?? "wild"} gun`, damage);
  };
}
