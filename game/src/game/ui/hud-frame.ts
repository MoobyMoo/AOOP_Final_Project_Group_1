// The HUD each frame (code-health D, split from ui/hud.ts): the pieces that follow the character, the crosshair and
// the action ring, the toast, banner and prompt timers, enemy health bars and threat arrows, the clock, the waypoint
// and the noise rings. Writes are skipped when nothing changed.
import { updateSurvivalHud } from "./survival-hud";
import { updateWishlistHud } from "./wishlist-hud";
import { updateWaterWarning } from "./water-warning";
import { updatePlayerStatus } from "./player-status";
import { updateExtractionSupplies } from "./extraction-supplies";
import { updateStoryPickup } from "./story-pickup";
import { recordThreatActivity } from "./threat-memory";
import { recentPackItems } from "../loot/pack-cells";
import { updateQuickRefill } from "./quick-refill";
import { updateDamageDirection } from "./damage-direction";
import * as THREE from "three";
import { G, flat } from "../core/state";
import { itemDef } from "../loot/items";
import { CLEARINGS } from "../world/layout";
import { placeAt } from "../world/grid";
import { drainEquipmentEvents, heardEnemies } from "../loot/equipment-actions";
import { drawTime } from "../combat/arsenal";
import { waypoint } from "./mapview";
import { GAME_CAMERA } from "../render/camera-data";
import { toRef } from "./scale";
import { bossHud } from "./hudboss";
import { currentScatter, restScatter } from "../combat/handling";
import { tuneObject } from "../core/tune";
import { prefs, applyHudPreferences } from "../core/prefs";
import { glyphs } from "../core/bindings";
import { refreshCaps } from "./glyphs";
import { shortName } from "../loot/shortnames";
import { drawReload } from "./hudbar";
import { updateLoot } from "./lootview";
import { localPlayer } from "../core/players";
import { hs, nextHudFrame, root, toScreen } from "./hud-state";
import { combatLive, hudToast, notify, screenUp, showQueued } from "./hud-notes";
import { hudAmmo, hudHealth, hudLoad, hudPack } from "./hud-vitals";

/** the enemy health-bar anchor scratch */
const ehpAt = new THREE.Vector3();
let recentScanAt = 0;
/** `owner` is the enemy id the slot last showed: a new owner gets a fresh fill so its bar never slides from the last
 *  enemy's health (the fill eases over .12 s, hud6.css .h3-ehp b) */
type EhpSlot = { i: HTMLElement; b: HTMLElement; x: number; y: number; w: number; on: boolean; owner: number };
type HeardSlot = { el: HTMLElement; x: number; y: number; on: boolean };
type ArrowSlot = { el: HTMLElement; x: number; y: number; ang: string; hot: boolean; on: boolean };
const ehpPool: EhpSlot[] = [];
const heardPool: HeardSlot[] = [];
const arrowPool: ArrowSlot[] = [];
let rlCircles: SVGCircleElement[] = [];
let actBarFill: HTMLElement | null = null;
let actLabelEl: HTMLElement | null = null;
/** clear cached DOM pools whenever hudBuild() recreates the raid HUD root */
export function resetHudFrame() {
  ehpPool.length = 0;
  heardPool.length = 0;
  arrowPool.length = 0;
  rlCircles = [];
  actBarFill = null;
  actLabelEl = null;
}
/** how long held radio waits for a lull before it is dropped from the screen (ms; the radio log keeps it) */
const RADIO_HOLD = 30000;
/** the timed action in progress, for the ring and the bar: a reload, a heal, putting gear on, the gun's draw */
function currentAction(): { k: number; label: string; cancel: boolean; ringOnly?: boolean } | null {
  const me = localPlayer();
  // a reload also reads on the ammo tag (hudbar drawReload); the bar is here for its Cancel line (Duckov prints
  // "[X] Cancel" under every reload, frames/reload)
  if (me.reloadT >= 0) return { k: me.reloadT, label: "Reloading", cancel: true };
  if (me.useItem) return { k: me.useItem.t / me.useItem.time, label: shortName(me.useItem.id), cancel: true };
  if (me.equipping) return { k: me.equipping.t / me.equipping.time, label: shortName(me.equipping.inst), cancel: true };
  const draw = drawTime(me);
  if (me.drawT < draw) return { k: me.drawT / draw, label: "", cancel: false, ringOnly: true };
  return null;
}
/** the crosshair reads the gun (POLISH_FINDINGS 16, Duckov AimMarker): each tick sits base + perDeg x scatter px from
 *  the centre (1440-tall reference, scaled to the window), the shown scatter chasing the live cone at `chase` deg/s.
 *  ADS fades in a brass ring at the same radius and a second, inner ring at the resting cone, so you see the bloom
 *  above rest shrink back. The whole cross sits on the kicked aim point, so recoil moves it. */
const CROSS = tuneObject(
  "crosshair",
  { base: 20, perDeg: 5, chase: 500 },
  {
    base: { min: 0, max: 80, step: 0.5, label: "gap at zero scatter (px @1440)" },
    perDeg: { min: 0, max: 20, step: 0.1, label: "px per degree of scatter (@1440)" },
    chase: { min: 5, max: 2000, step: 5, label: "shown scatter chase (deg/s)" },
  },
  { note: "crosshair (ui/hud.ts)" },
);
export const noiseRings: { m: THREE.Mesh; t: number }[] = [];
const heroAt = new THREE.Vector3();
const set = (el: HTMLElement | undefined, html: string) => {
  if (el && el.innerHTML !== html) el.innerHTML = html;
};
const pad2 = (n: number) => String(n).padStart(2, "0");
/** the clock's word for the hour (Duckov shows the time of day under its clock) */
const timeOfDay = (h: number) => (h >= 5 && h < 10 ? "Morning" : h < 17 ? "Day" : h < 20 ? "Evening" : "Night");
const WP_ICON =
  `<svg viewBox="0 0 40 40" aria-hidden="true">` +
  `<circle cx="20" cy="20" r="17" fill="none" stroke="#b6f2a8" ` +
  `stroke-width="3"/><path d="M20 28V13M13.5 19.5L20 13l6.5 6.5" fill="none" stroke="#b6f2a8" stroke-width="3.2" ` +
  `stroke-linecap="round" stroke-linejoin="round"/></svg>`;
/** which way an exit lies on screen, in degrees clockwise from straight up: the camera looks along
 *  -(sin yaw, cos yaw) (render/stage.ts sets its arm from GAME_CAMERA.yaw) */
function exitBearing(fromX: number, fromZ: number, toX: number, toZ: number) {
  const yaw = (GAME_CAMERA.yaw * Math.PI) / 180;
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  const up = -dx * Math.sin(yaw) - dz * Math.cos(yaw);
  const right = dx * Math.cos(yaw) - dz * Math.sin(yaw);
  return (Math.atan2(right, up) * 180) / Math.PI;
}
export function hudUpdate(dt: number) {
  updateWaterWarning();
  updatePlayerStatus();
  updateExtractionSupplies();
  updateStoryPickup();
  recordThreatActivity();
  updateQuickRefill();
  if (performance.now() >= recentScanAt) { recentPackItems(localPlayer()); recentScanAt = performance.now() + 250; }
  applyHudPreferences();
  updateWishlistHud();
  updateDamageDirection();
  const you = localPlayer();
  if (!hs.E.cross) return;
  nextHudFrame();
  updateSurvivalHud(hs.E.survival, G.save.survival, prefs.survivalNumbers !== false);
  updateLoot(dt);
  // follow-character pieces: projected each frame, written in reference px
  const me = toScreen(heroAt.copy(you.pp).setY(you.pp.y + 1.2)),
    mx = toRef(me.x),
    my = toRef(me.y);
  if (glyphs.version !== hs.shownGlyphs) {
    // a rebind or a device switch: redraw every keycap once
    hs.shownGlyphs = glyphs.version;
    refreshCaps(root());
    hs.lastPrompt = "";
  }
  {
    // stamina ring beside the character, hidden when full (Duckov: stamina under FollowCharacterHUD, offset left)
    const k = you.stamina / 100,
      v = k >= 0.999 ? "full" : `${k.toFixed(2)}|${you.stamina < 20}`;
    if (v !== hs.lastStam) {
      hs.lastStam = v;
      hs.E.stam.style.opacity = v === "full" ? "0" : "1";
      hs.E.stam.style.setProperty("--k", k.toFixed(3));
      hs.E.stam.classList.toggle("low", you.stamina < 20);
    }
    if (v !== "full") hs.E.stam.style.transform = `translate(${(mx - 54).toFixed(1)}px,${(my - 18).toFixed(1)}px)`;
  }
  if (hs.promptT > 0) hs.E.prompt.style.transform = `translate(${(mx + 46).toFixed(1)}px,${(my - 4).toFixed(1)}px)`;
  hudAmmo();
  hudLoad();
  if (hs.bar && you.reloadT >= 0) drawReload(hs.bar, you.reloadT);
  {
    const draw = drawTime(you),
      dr = you.drawT < draw ? (you.drawT / draw).toFixed(2) : "";
    if (hs.bar && dr !== hs.lastRl) {
      hs.lastRl = dr;
      const c = hs.bar.weapons.querySelector(`[data-k="${you.slot}"]`) as HTMLElement | null;
      c?.querySelector<HTMLElement>(".draw")?.style.setProperty("--dr", dr || "1");
    }
  }
  if ((hs.wpT -= dt) <= 0) {
    hs.wpT = 0.25;
    const w = waypoint(),
      turn = w && w.x !== undefined ? exitBearing(you.pp.x, you.pp.z, w.x, w.z!) : 0,
      k = w ? `${w.svg}|${w.label}|${Math.round(w.d)}|${Math.round(turn)}` : "";
    if (k !== hs.lastWp) {
      hs.lastWp = k;
      hs.E.wp.style.display = w ? "" : "none";
      if (w) {
        const ic = hs.E.wp.querySelector(".ic") as HTMLElement;
        ic.innerHTML = w.kind === "exit" ? WP_ICON : w.svg;
        // the exit's arrow points at it on screen (Moo, 2026-11-29: "i still dont see actual extraction points")
        ic.style.transform = w.kind === "exit" ? `rotate(${turn}deg)` : "";
        hs.E.wp.classList.toggle("pin", w.kind === "pin");
        set(hs.E.wp.querySelector("small") as HTMLElement, w.label + (w.kind === "pin" && w.x !== undefined ? ` <span class="wp-bearing" style="display:inline-block;transform:rotate(${turn}deg)" aria-label="Direction to marker">↑</span>` : ""));
        set(hs.E.wp.querySelector("b") as HTMLElement, w.inArea ? "In area" : `${String(Math.round(w.d)).padStart(2, "0")} m`);
      }
    }
  }
  hs.toastT -= dt;
  hs.bannerT -= dt;
  hs.promptT -= dt;
  bossHud.update(dt, !!hs.E.banner?.classList.contains("on"));
  if (hs.held && performance.now() - hs.held.t0 > RADIO_HOLD)
    hs.held = null; // still in the Notes tab's radio log
  else if (hs.held && !combatLive() && !screenUp()) {
    const h = hs.held;
    hs.held = null;
    notify(h);
  }
  const bannerUp = hs.E.banner.classList.contains("on") && hs.bannerT > 0;
  if (hs.cur && hs.queue.length && performance.now() - hs.cur.t0 > 1400)
    showQueued(); // the next one waits its turn
  else if (hs.toastT <= 0 && hs.cur) {
    hs.cur = null;
    hs.E.toast.classList.remove("on");
    if (hs.queue.length && !bannerUp) showQueued();
  } else if (!hs.cur && hs.queue.length && !bannerUp) showQueued(); // after a banner, the queue resumes
  if (hs.bannerT <= 0 && hs.E.banner.classList.contains("on")) hs.E.banner.classList.remove("on");
  else if (hs.E.banner.classList.contains("on") && !hs.bannerForced && combatLive()) {
    hs.E.banner.classList.remove("on");
    hs.bannerT = 0;
  } // a fight started: the big banner steps aside
  if (hs.promptT <= 0 && hs.E.prompt.classList.contains("on")) hs.E.prompt.classList.remove("on");
  const a = toScreen(you.aimPoint);
  if (hs.E.cross.dataset.sight !== you.hand.arm.sight) hs.E.cross.dataset.sight = you.hand.arm.sight;
  const crossTf = `translate(${a.x.toFixed(1)}px,${a.y.toFixed(1)}px)`;
  if (crossTf !== hs.lastCrossPos) {
    hs.lastCrossPos = crossTf;
    hs.E.cross.style.transform = crossTf;
  }
  {
    // the action ring and bar (POLISH_FINDINGS 12: progress = current / total, alpha approaching shown or hidden at 8
    // per second; frames/reload: the ring at the cursor and the bar over the hotbar together, X cancels)
    const act = currentAction(),
      want = act ? 1 : 0;
    hs.actA = want > hs.actA ? Math.min(want, hs.actA + 8 * dt) : Math.max(want, hs.actA - 8 * dt);
    if (act) {
      hs.actK = act.k;
      if (act.label !== hs.actLabel) {
        hs.actLabel = act.label;
        actLabelEl ??= hs.E.act.querySelector(".l") as HTMLElement;
        actLabelEl.textContent = act.label;
      }
      hs.E.act.classList.toggle("nocancel", !act.cancel);
      hs.E.act.classList.toggle("ringonly", !!act.ringOnly);
    }
    const on = hs.actA > 0.001,
      k = Math.max(0, Math.min(1, hs.actK));
    if (on) {
      if (hs.E.rl.style.display !== "block") {
        hs.E.rl.style.display = "block";
        hs.E.act.style.display = "block";
      }
      const op = hs.actA.toFixed(3);
      hs.E.rl.style.opacity = op;
      hs.E.rl.style.transform = crossTf;
      if (!rlCircles.length) rlCircles = Array.from(hs.E.rl.querySelectorAll<SVGCircleElement>(".fg"));
      const dash = String(100 * (1 - k));
      for (let i = 0; i < rlCircles.length; i++) rlCircles[i].style.strokeDashoffset = dash;
      hs.E.act.style.opacity = op;
      actBarFill ??= hs.E.act.querySelector(".bar i") as HTMLElement;
      actBarFill.style.width = `${(k * 100).toFixed(1)}%`;
    } else if (hs.E.rl.style.display !== "none") {
      hs.E.rl.style.display = "none";
      hs.E.act.style.display = "none";
    }
    hs.E.cross.classList.toggle("act", on && hs.actA > 0.2); // the ticks step out so the ring sits inside them
  }
  {
    // scatter gap, ADS ring (CROSS above)
    const step = CROSS.chase * dt,
      cs = currentScatter(you),
      rs = restScatter(you) * you.handling.move;
    hs.shownScatter =
      Math.abs(cs - hs.shownScatter) <= step ? cs : hs.shownScatter + Math.sign(cs - hs.shownScatter) * step;
    hs.shownRest = Math.abs(rs - hs.shownRest) <= step ? rs : hs.shownRest + Math.sign(rs - hs.shownRest) * step;
    const k = innerHeight / 1440,
      gap = (CROSS.base + CROSS.perDeg * hs.shownScatter) * k,
      rest = (CROSS.base + CROSS.perDeg * hs.shownRest) * k;
    const key = `${gap.toFixed(1)}|${rest.toFixed(1)}|${you.handling.ads.toFixed(2)}`;
    if (key !== hs.lastCross) {
      hs.lastCross = key;
      const st = hs.E.cross.style;
      st.setProperty("--spread", gap.toFixed(1) + "px");
      st.setProperty("--rest", rest.toFixed(1) + "px");
      st.setProperty("--ads", you.handling.ads.toFixed(2));
      hs.E.cross.classList.toggle("ads", you.handling.ads > 0.5);
    }
  }
  const lock = !you.intent.aimNdc;
  if (hs.E.cross.classList.contains("lock") !== lock) hs.E.cross.classList.toggle("lock", lock);
  for (let i = noiseRings.length - 1; i >= 0; i--) {
    const n = noiseRings[i];
    n.t += dt / 0.6;
    const r = (n.m.userData as { r: number }).r;
    n.m.scale.setScalar(r * (0.3 + 0.7 * Math.min(1, n.t)));
    (n.m.material as THREE.MeshBasicMaterial).opacity = 0.5 * (1 - n.t);
    if (n.t >= 1) {
      n.m.removeFromParent();
      (n.m.material as THREE.Material).dispose();
      n.m.geometry.dispose();
      noiseRings.splice(i, 1);
    }
  }
  for (const ev of drainEquipmentEvents(you)) {
    if (ev.type === "broken") hudToast(ev.message ?? "Armor broken!");
    else if (ev.type === "interrupted") hudToast("Interrupted!");
    else if (ev.type === "equipped" && ev.inst) hudToast(`Wearing the ${itemDef(ev.inst).name}`);
    if (ev.type !== "hit") {
      hudHealth();
      hudPack();
    }
  }
  {
    // headphones: footsteps you can hear show as small rings where the enemy is (Duckov SoundVisable)
    let n = 0;
    for (const e of heardEnemies(you)) {
      const s = toScreen(ehpAt.set(e.x, 0.2, e.z));
      if (!s.on) continue;
      const x = Math.round(s.x),
        y = Math.round(s.y);
      let slot = heardPool[n];
      if (!slot) {
        const el = document.createElement("i");
        el.innerHTML = '<span aria-hidden="true">!</span>';
        el.setAttribute("aria-label", "Heard nearby movement");
        hs.E.heard.appendChild(el);
        slot = { el, x: NaN, y: NaN, on: true };
        heardPool.push(slot);
      } else if (!slot.on) {
        slot.el.style.display = "";
        slot.on = true;
      }
      if (x !== slot.x) {
        slot.x = x;
        slot.el.style.left = `${x}px`;
      }
      if (y !== slot.y) {
        slot.y = y;
        slot.el.style.top = `${y}px`;
      }
      n++;
    }
    for (let i = n; i < heardPool.length; i++) {
      if (heardPool[i].on) {
        heardPool[i].el.style.display = "none";
        heardPool[i].on = false;
      }
    }
  }
  {
    // enemy health over anyone fighting you or hit in the last 4 s (pooled, GPU transform positioned)
    let n = 0;
    for (const e of G.enemies) {
      const recent = e.hitAt !== undefined && G.raidT - e.hitAt < 4,
        idle = e.state === "patrol" || e.state === "sleep" || e.state === "return",
        engaged = !idle && flat(e.p, you.pp) < 24;
      if (e.down || !e.active || !(recent || engaged)) continue;
      // a body with a moving top (the foreman's raised fists, measured in ai/bosspose.ts) carries the bar on it
      const top = e.top ? e.top(ehpAt) : ehpAt.copy(e.p).setY(e.rig.bounds.height);
      const s = toScreen(top.setY(top.y + 0.35));
      if (!s.on) continue;
      const x = Math.round(s.x),
        y = Math.round(s.y),
        w = Math.max(0, Math.round((e.hp / e.max) * 100));
      let slot = ehpPool[n];
      if (!slot) {
        const iEl = document.createElement("i");
        const bEl = document.createElement("b");
        iEl.appendChild(bEl);
        hs.E.ehp.appendChild(iEl);
        slot = { i: iEl, b: bEl, x: NaN, y: NaN, w: -1, on: true, owner: e.id };
        ehpPool.push(slot);
      } else if (!slot.on) {
        slot.i.style.display = "";
        slot.on = true;
      }
      if (x !== slot.x || y !== slot.y) {
        slot.x = x;
        slot.y = y;
        slot.i.style.transform = `translate(${x}px,${y}px)`;
      }
      if (slot.owner !== e.id) {
        slot.owner = e.id;
        const fresh = document.createElement("b");
        fresh.style.width = `${w}%`;
        slot.b.replaceWith(fresh);
        slot.b = fresh;
        slot.w = w;
      } else if (w !== slot.w) {
        slot.w = w;
        slot.b.style.width = `${w}%`;
      }
      n++;
    }
    for (let i = n; i < ehpPool.length; i++) {
      if (ehpPool[i].on) {
        ehpPool[i].i.style.display = "none";
        ehpPool[i].on = false;
      }
    }
  }
  {
    let n = 0;
    const cx = innerWidth / 2,
      cy = innerHeight / 2,
      rx = cx - 40,
      ry = cy - 40;
    for (const e of G.enemies) {
      const idle = e.state === "patrol" || e.state === "sleep" || e.state === "return";
      if (e.down || !e.active || idle || flat(e.p, you.pp) > 24) continue;
      if (bossHud.marks(e)) continue; // his own edge badge shows him (ui/hudboss.ts)
      const s = toScreen(ehpAt.copy(e.p).setY(1));
      if (s.on) continue;
      const ang = Math.atan2(s.y - cy, s.x - cx);
      const k = Math.min(rx / Math.abs(Math.cos(ang) || 1e-3), ry / Math.abs(Math.sin(ang) || 1e-3));
      const x = Math.round(cx + Math.cos(ang) * k),
        y = Math.round(cy + Math.sin(ang) * k),
        angStr = ang.toFixed(2),
        hot = e.state === "windup" || e.state === "aim";
      let slot = arrowPool[n];
      if (!slot) {
        const el = document.createElement("div");
        el.className = hot ? "arrow hot" : "arrow";
        hs.E.arrows.appendChild(el);
        slot = { el, x: NaN, y: NaN, ang: "", hot, on: true };
        arrowPool.push(slot);
      } else {
        if (!slot.on) {
          slot.el.style.display = "";
          slot.on = true;
        }
        if (hot !== slot.hot) {
          slot.hot = hot;
          slot.el.className = hot ? "arrow hot" : "arrow";
        }
      }
      if (x !== slot.x || y !== slot.y || angStr !== slot.ang) {
        slot.x = x;
        slot.y = y;
        slot.ang = angStr;
        slot.el.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%) rotate(${angStr}rad)`;
      }
      n++;
    }
    for (let i = n; i < arrowPool.length; i++) {
      if (arrowPool[i].on) {
        arrowPool[i].el.style.display = "none";
        arrowPool[i].on = false;
      }
    }
  }
  // clock: the island's time of day (raid time runs it forward from 10:00), its word, the area and the raid time
  const m = Math.floor(G.raidT / 60),
    s = Math.floor(G.raidT % 60),
    day = 10 * 60 + Math.floor(G.raidT * 2),
    hh = Math.floor(day / 60) % 24,
    mm = day % 60;
  const area = CLEARINGS.find((c) => c.id === (you.area || placeAt(you.pp.x, you.pp.z)))?.name ?? "Exile Beach",
    key = `${hh}:${mm}|${area}|${m}:${s}`;
  if (key !== hs.lastClock) {
    hs.lastClock = key;
    hs.E.clock.querySelector(".digits b")!.textContent = `${pad2(hh)}:${pad2(mm)}`;
    hs.E.clock.querySelector(".tod span")!.textContent = timeOfDay(hh);
    hs.E.clock.querySelector(".tod b")!.textContent = area;
    hs.E.clock.querySelector(".timer b")!.textContent = `${pad2(m)}:${pad2(s)}`;
  }
}
