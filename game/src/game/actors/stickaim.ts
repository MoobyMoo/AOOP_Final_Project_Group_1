// Right-stick aim for the controller (PLAN: "Controller support is in the demo", twin-stick with light aim assist on
// the stick only). The stick points a virtual cursor around the hero on screen; the rest of the aim pipeline (the
// ground pick, the head check, recoil, the crosshair, the camera lead) runs on that cursor exactly as on the mouse.
// - Direction is the stick's angle; tilt sets the reach (a small tilt aims close, a full one far; aiming with the left
//   trigger reaches further, like the mouse's longer ADS lead).
// - The cursor eases toward the stick in polar form (angle and reach separately, so a flick turns around the hero
//   instead of cutting through him). Small tilts ease slower, which keeps a thumb resting near the dead zone steady.
// - Released, the aim holds for `hold` s (flick, release, shoot), then follows your walking direction at the near
//   reach, as twin-stick games do.
// - Assist: while the stick is pushed, an enemy within `assistDeg` of it pulls the aim part of the way toward him and
//   the reach onto him, more the closer he is to the line. The mouse never gets this.
// Runs in the 60 Hz sim step; allocation-free.
import * as THREE from "three";
import { G, angDiff } from "../core/state";
import { prefs } from "../core/prefs";
import { tuneObject } from "../core/tune";
import type { Intent } from "../core/input";
import type { Player } from "../core/state";

const STICK = tuneObject(
  "stickAim",
  {
    reachMin: 0.12,
    reachMax: 0.34,
    reachAds: 0.44,
    turn: 18,
    hold: 0.4,
    assistDeg: 9,
    assistPull: 0.6,
    assistRange: 22,
  },
  {
    reachMin: { min: 0.02, max: 0.4, step: 0.01, label: "reach at small tilt (x screen height)" },
    reachMax: { min: 0.1, max: 0.5, step: 0.01, label: "reach at full tilt" },
    reachAds: { min: 0.1, max: 0.6, step: 0.01, label: "reach at full tilt, aiming" },
    turn: { min: 4, max: 60, step: 1, label: "cursor ease rate (/s at sensitivity 1)" },
    hold: { min: 0, max: 2, step: 0.05, label: "aim hold after release (s)" },
    assistDeg: { min: 0, max: 25, step: 0.5, label: "assist cone (deg)" },
    assistPull: { min: 0, max: 1, step: 0.05, label: "assist pull share" },
    assistRange: { min: 4, max: 40, step: 1, label: "assist range (u)" },
  },
  { note: "controller aim (actors/stickaim.ts)" },
);

const scratch = new THREE.Vector3();
const out = { x: 0, y: 0 };
const cursor = { ang: -Math.PI / 2, reach: 0, tAng: 0, tReach: 0, idle: 0, live: false };

/** forget the cursor (a new raid) */
export function resetStickAim() {
  cursor.live = false;
  cursor.idle = 0;
}

function screenOf(x: number, y: number, z: number) {
  scratch.set(x, y, z).project(G.stage.camera);
  return scratch;
}
/** pull the target angle and reach toward the enemy nearest the stick's line */
function assist(hero: Player, hx: number, hy: number, ang: number, reach: number, H: number, W: number) {
  const cone = (STICK.assistDeg * Math.PI) / 180;
  let best = cone,
    bx = 0,
    by = 0;
  for (const e of G.enemies) {
    if (e.down || !e.active) continue;
    const dx = e.p.x - hero.pp.x,
      dz = e.p.z - hero.pp.z;
    if (dx * dx + dz * dz > STICK.assistRange * STICK.assistRange) continue;
    const s = screenOf(e.p.x, e.p.y + 1, e.p.z);
    if (s.z > 1 || Math.abs(s.x) > 1 || Math.abs(s.y) > 1) continue;
    const ex = (s.x * 0.5 + 0.5) * W - hx,
      ey = (-s.y * 0.5 + 0.5) * H - hy;
    const d = Math.abs(angDiff(Math.atan2(ey, ex), ang));
    if (d < best) {
      best = d;
      bx = ex;
      by = ey;
    }
  }
  if (best >= cone) return;
  const k = STICK.assistPull * (1 - (best / cone) ** 2); // strong near the line, fading to nothing at the cone's edge
  cursor.tAng = ang + angDiff(Math.atan2(by, bx), ang) * k;
  cursor.tReach = reach + (Math.hypot(bx, by) - reach) * k;
}

/** turn the right stick into i.aimNdc (and leave the mouse's aim alone) */
export function resolveStickAim(hero: Player, i: Intent, dt: number) {
  const s = i.aimStick;
  if (!s) return;
  const W = innerWidth,
    H = innerHeight;
  const h = screenOf(hero.pp.x, hero.pp.y + 1, hero.pp.z);
  const hx = (h.x * 0.5 + 0.5) * W,
    hy = (-h.y * 0.5 + 0.5) * H;
  if (!cursor.live) {
    // start where the aim already is (the mouse's last point, or the walking direction)
    cursor.live = true;
    const a = screenOf(hero.aimPoint.x, hero.aimPoint.y, hero.aimPoint.z);
    const ax = (a.x * 0.5 + 0.5) * W - hx,
      ay = (-a.y * 0.5 + 0.5) * H - hy;
    cursor.ang = Math.atan2(ay, ax);
    cursor.reach = Math.max(STICK.reachMin * H, Math.min(STICK.reachMax * H, Math.hypot(ax, ay)));
    cursor.tAng = cursor.ang;
    cursor.tReach = cursor.reach;
  }
  const far = i.ads ? STICK.reachAds : STICK.reachMax;
  if (s.m > 0) {
    cursor.idle = 0;
    cursor.tAng = Math.atan2(s.y, s.x);
    cursor.tReach = (STICK.reachMin + (far - STICK.reachMin) * s.m) * H;
    if (prefs.stick.assist) assist(hero, hx, hy, cursor.tAng, cursor.tReach, H, W);
  } else {
    cursor.idle += dt;
    const mv = i.move;
    if (cursor.idle > STICK.hold && mv.x * mv.x + mv.z * mv.z > 0.04) {
      cursor.tAng = Math.atan2(mv.z, mv.x);
      cursor.tReach = STICK.reachMin * H;
    }
  }
  const rate = STICK.turn * prefs.stick.aimSens * (s.m > 0 ? Math.min(1, 0.4 + s.m) : 0.5);
  const k = 1 - Math.exp(-dt * rate);
  cursor.ang += angDiff(cursor.tAng, cursor.ang) * k;
  cursor.reach += (cursor.tReach - cursor.reach) * k;
  out.x = ((hx + Math.cos(cursor.ang) * cursor.reach) / W) * 2 - 1;
  out.y = -(((hy + Math.sin(cursor.ang) * cursor.reach) / H) * 2 - 1);
  i.aimNdc = out;
}
