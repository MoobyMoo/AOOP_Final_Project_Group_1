// Hit feedback (G1.5 row 02): damage numbers and the four hit markers, built on the mechanism in
// research/duckov-re/POLISH_FINDINGS.md section 3 ("Numbers, hit markers and kill feedback"), our own look, kept plain
// (the owner, 2026-11-28: "the dmg and comic book style headshot stuff should look cleaner like duckov not too much
// clutter"; it used to be Lilita One in a 6 px ink stroke, with crits on a coral starburst):
// - one number per hit, never merged; it starts 2 u above the hit, launches up at 6 u/s (+-10 deg) against gravity
//   -10, lives 0.9 s, pops from 1.87x to 1x over the first 0.15 s and fades over the last 0.45 s.
// - numbers do not stack against each other (the label stack's "loose" boxes): a burst is a spray, as in Duckov.
// - numbers and markers are sized in 1080p pixels and grow with the UI scale above 1080p (ui/scale.ts), so they are
//   not specks at 1440p and 4K; below 1080p they keep their size, where the HUD's 0.75x would thin the hairlines out.
// - a number is white Nunito with a hairline dark outline. A crit is 1.2x the size and banana gold, with a small gold
//   diamond beside it (our glyph). A hit that did nothing (the awake Sleeper) is a small grey 0.
// - markers at the crosshair: hit, crit, kill, crit kill, each with its own look and its own sound ("hit", "hitCrit",
//   "kill", "killCrit"). A new marker crossfades in 20 ms; a kill marker can't be cut short by an ordinary hit.
//   Two signs make the four: the ticks are white for a hit and longer and coral for a kill, and a gold diamond in
//   the middle says crit (a crit's ticks are gold too). Lifetimes 0.18 / 0.24 / 0.36 / 0.46 s on the game clock.
// DOM nodes are pooled (24 numbers, one marker); nothing is created per hit after the first build.
import * as THREE from "three";
import { G, simRandom } from "../core/state";
import { cosmeticRandom } from "../core/rngs";
import { sfx } from "../core/audio";
import { claimLabel, newLabelBox, placeLabel, releaseLabel, type LabelBox } from "../ui/labelstack";
import { localPlayer } from "../core/players";
import { uiScale } from "../ui/scale";

export type HitKind = "hit" | "crit" | "kill" | "critKill";
const LIFE = 0.9,
  POP = 0.15,
  FADE = 0.45,
  SPEED = 6,
  GRAV = -10,
  POP0 = 1.87,
  CRIT_SIZE = 1.2,
  GLANCE_SIZE = 0.85,
  BASE_PX = 22,
  N = 24;
/** the launch cone's half angle, in radians (section 3: +-10 deg in X and Z) */
const SPREAD = (10 * Math.PI) / 180;
const INK = "rgba(22,15,19,.92)";
/** numbers and markers grow with the HUD above 1080p and never shrink under their 1080p size */
const feedbackScale = () => Math.max(1, uiScale());

const CSS = `
.dmgnum{position:fixed;left:0;top:0;pointer-events:none;z-index:6;font:800 ${BASE_PX}px/1 "Nunito",system-ui,sans-serif;
  font-size:calc(${BASE_PX}px * max(1, var(--s, 1)));color:#fff;-webkit-text-stroke:.14em ${INK};paint-order:stroke fill;
  text-shadow:0 0 .12em rgba(22,15,19,.5),0 .05em .18em rgba(22,15,19,.55);white-space:nowrap;will-change:transform,opacity;display:none}
.dmgnum.crit{color:#ffd84a}
.dmgnum.crit::before{content:"";position:absolute;right:100%;top:50%;width:.32em;height:.32em;margin:-.16em .24em 0 0;
  transform:rotate(45deg);background:#ffd84a;box-shadow:0 0 0 .06em ${INK}}
.dmgnum.glance{color:#d5dae1}
.hitmark{position:fixed;left:0;top:0;width:0;height:0;pointer-events:none;z-index:7;opacity:0}
.hitmark i{position:absolute;left:-1px;top:-10px;width:2px;height:6px;border-radius:1px;background:#fff;
  box-shadow:0 0 0 1px rgba(22,15,19,.6);transform-origin:1px 10px}
.hitmark i:nth-child(1){transform:rotate(45deg) translateY(-6px)}
.hitmark i:nth-child(2){transform:rotate(135deg) translateY(-6px)}
.hitmark i:nth-child(3){transform:rotate(225deg) translateY(-6px)}
.hitmark i:nth-child(4){transform:rotate(315deg) translateY(-6px)}
.hitmark b{position:absolute;left:-3px;top:-3px;width:6px;height:6px;background:#ffd84a;transform:rotate(45deg);
  display:none;box-shadow:0 0 0 1px rgba(22,15,19,.6)}
.hitmark.crit i{background:#ffd84a}
.hitmark.kill i,.hitmark.critKill i{background:#ff6b57;height:9px}
.hitmark.crit b,.hitmark.critKill b{display:block}
`;
type Num = {
  el: HTMLDivElement;
  t: number;
  p: THREE.Vector3;
  v: THREE.Vector3;
  size: number;
  live: boolean;
  box: LabelBox;
  /** its box at rest, in px; the box it holds in the label stack grows with the pop */
  w: number;
  h: number;
};
/** the drawn size of a number at rest, for stacking: a Nunito 800 digit's advance and the crit diamond's reach on
 *  each side (the number stays centred, so the box grows both ways), in em, and the outline in px */
const GLYPH_W = 0.6,
  CRIT_GLYPH = 0.75,
  OUTLINE = 3;
const nums: Num[] = [];
let mark: HTMLDivElement | null = null,
  markKind: HitKind = "hit",
  built = false,
  ring = 0;
const proj = new THREE.Vector3();
const DUR: Record<HitKind, number> = { hit: 0.18, crit: 0.24, kill: 0.36, critKill: 0.46 };
/** the hit-confirm sound per marker (names the lead fills with samples) */
const SOUND = { hit: "hit", crit: "hitCrit", kill: "kill", critKill: "killCrit" } as const;
const SCALE: Record<HitKind, number> = { hit: 1, crit: 1.1, kill: 1.2, critKill: 1.3 };

function build() {
  if (built) return;
  built = true;
  const st = document.createElement("style");
  st.textContent = CSS;
  document.head.appendChild(st);
  for (let i = 0; i < N; i++) {
    const el = document.createElement("div");
    el.className = "dmgnum";
    el.appendChild(document.createElement("b"));
    document.body.appendChild(el);
    nums.push({
      el,
      t: 0,
      p: new THREE.Vector3(),
      v: new THREE.Vector3(),
      size: 1,
      live: false,
      box: newLabelBox(true),
      w: 0,
      h: 0,
    });
  }
  mark = document.createElement("div");
  mark.className = "hitmark";
  mark.innerHTML = "<i></i><i></i><i></i><i></i><b></b>";
  document.body.appendChild(mark);
}
/** pre-create the stylesheet and pooled nodes behind the raid curtain so the first hit never invalidates page CSS */
export function warmFeedback() {
  build();
}

type NumLook = "" | "crit" | "glance";
const NUM_SIZE: Record<NumLook, number> = { "": 1, crit: CRIT_SIZE, glance: GLANCE_SIZE };
/** take a pooled number and show `text` at a hit point, launched at angles ax and az off straight up */
function launch(text: string, at: THREE.Vector3, look: NumLook, ax: number, az: number) {
  build();
  let k = nums.find((q) => !q.live);
  if (!k) {
    k = nums[ring];
    ring = (ring + 1) % N;
  } // full: reuse the oldest-ish
  k.live = true;
  k.t = 0;
  k.size = NUM_SIZE[look];
  k.p.copy(at);
  k.p.y += 2;
  k.v.set(Math.sin(az) * SPEED, Math.cos(ax) * Math.cos(az) * SPEED, Math.sin(ax) * SPEED);
  k.el.className = look ? "dmgnum " + look : "dmgnum";
  (k.el.firstChild as HTMLElement).textContent = text;
  k.el.style.display = "block";
  proj.copy(k.p).project(G.stage.camera);
  const px = BASE_PX * k.size * feedbackScale();
  const wide = text.length * GLYPH_W + (look === "crit" ? CRIT_GLYPH * 2 : 0);
  k.w = wide * px + OUTLINE;
  k.h = px + OUTLINE;
  // claimed at its popped size, or a KO word born on the same frame prints across the number while it is big
  claimLabel(k.box, (proj.x * 0.5 + 0.5) * innerWidth, (-proj.y * 0.5 + 0.5) * innerHeight, k.w * POP0, k.h * POP0);
  place(k, 0);
}
/** a damage number at a hit point (world); crit numbers are 1.2x and gold, with the crit diamond */
export function damageNumber(n: number, at: THREE.Vector3, crit: boolean) {
  // the launch spread has always drawn the sim's stream (core/rngs.ts): two draws a number, kept so replays hold
  const ax = (simRandom() - 0.5) * 2 * SPREAD,
    az = (simRandom() - 0.5) * 2 * SPREAD;
  launch(String(n), at, crit ? "crit" : "", ax, az);
}
/** a hit that did no damage (the awake Sleeper): a small grey 0 in place of the old "plink" word. Its spread is
 *  cosmetic, so this path still draws nothing from the sim's stream */
export function glanceNumber(at: THREE.Vector3) {
  const ax = (cosmeticRandom() - 0.5) * 2 * SPREAD,
    az = (cosmeticRandom() - 0.5) * 2 * SPREAD;
  launch("0", at, "glance", ax, az);
}
function place(k: Num, dt: number) {
  proj.copy(k.p).project(G.stage.camera);
  const pop = k.t < POP ? POP0 + (1 - POP0) * (k.t / POP) : 1;
  k.box.w = k.w * pop;
  k.box.h = k.h * pop;
  const x = (proj.x * 0.5 + 0.5) * innerWidth,
    y = placeLabel(k.box, x, (-proj.y * 0.5 + 0.5) * innerHeight, dt);
  const a = k.t <= LIFE - FADE ? 1 : Math.max(0, (LIFE - k.t) / FADE);
  k.el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) translate(-50%,-50%) scale(${(pop * k.size).toFixed(3)})`;
  k.el.style.opacity = a.toFixed(3);
}

/** hit marker + its sound. Kill markers have priority: an ordinary hit/crit can't interrupt one that is still
 *  playing */
export function hitMarker(kind: HitKind, at?: THREE.Vector3, armoured = false) {
  const me = localPlayer();
  at ??= me.aimPoint;
  build();
  // armour took part of a non-lethal hit: a metallic protected-hit confirm instead of the flesh hit, so the two never
  // blur
  sfx(armoured && (kind === "hit" || kind === "crit") ? "hitArmour" : SOUND[kind]);
  const isKill = kind === "kill" || kind === "critKill";
  if (!isKill && markT < DUR[markKind] && (markKind === "kill" || markKind === "critKill")) return;
  markKind = kind;
  markT = 0;
  markAt = at;
  mark!.className = "hitmark " + kind;
  placeMark();
}
let markAt = localPlayer().aimPoint,
  markT = 9;
/** the marker on the game clock (so ?ts= slow motion slows it too): a 20 ms crossfade in, hold, then fade and grow */
function placeMark() {
  if (!mark) return;
  const d = DUR[markKind],
    k = markT / d,
    s = SCALE[markKind] * feedbackScale();
  if (k >= 1) {
    if (mark.style.opacity !== "0") mark.style.opacity = "0";
    return;
  }
  proj.copy(markAt).project(G.stage.camera);
  const x = (proj.x * 0.5 + 0.5) * innerWidth,
    y = (-proj.y * 0.5 + 0.5) * innerHeight,
    inK = Math.min(1, markT / 0.02);
  const a = k < 0.55 ? inK : 1 - (k - 0.55) / 0.45,
    sc = markT < 0.02 ? s * (1.5 - 0.5 * inK) : s * (1 + 0.12 * Math.max(0, (k - 0.1) / 0.9));
  mark.style.opacity = a.toFixed(3);
  mark.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) scale(${sc.toFixed(3)})`;
}

/** per render frame: move the numbers, keep the marker on the crosshair */
export function updateFeedback(dt: number) {
  if (!built) return;
  for (const k of nums) {
    if (!k.live) continue;
    k.t += dt;
    if (k.t >= LIFE) {
      k.live = false;
      k.el.style.display = "none";
      releaseLabel(k.box);
      continue;
    }
    k.v.y += GRAV * dt;
    k.p.addScaledVector(k.v, dt);
    place(k, dt);
  }
  if (markT < 2) {
    markT += dt;
    placeMark();
  }
}
/** raid end / scene change: hide everything */
export function clearFeedback() {
  for (const k of nums) {
    k.live = false;
    k.el.style.display = "none";
    releaseLabel(k.box);
  }
  markT = 9;
  if (mark) mark.style.opacity = "0";
}
