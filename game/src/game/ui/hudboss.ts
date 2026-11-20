// The boss's HUD pieces on the UI v6 raid HUD: the boss bar (top centre) with its status line, his bark bubble, and
// his face on the screen edge while he hunts you off screen. ai/bossfight.ts feeds them through hud.boss() and
// hud.bark(); styles in hud6.css. Positions are 1920x1080 reference px inside the .ui-ref layer (ui/scale.ts).
// The status line, the edge badge, the edge-pinned bark and the floater floor are Fable's hunt and wiring review
// fixes 5, 6 and 11 (2026-11-20, research/look/boss/fixes/NOTES.md), ported from the pre-v6 HUD.
import * as THREE from "three";
import { labelFloor } from "./labelstack";
import { toRef } from "./scale";

/** the part of an enemy the boss HUD reads (core/state.ts Enemy fits it). Kept structural so this module stays out of
 *  the core/state.ts import cycle */
type BossBody = { p: THREE.Vector3; down: boolean; top?: (out: THREE.Vector3) => THREE.Vector3 };
export type BossBar = {
  name: string;
  title: string;
  hp: number;
  max: number;
  phase: number;
  stagger: number;
  stunned: boolean;
  down: boolean;
  marks: readonly number[];
  guarded?: boolean;
  guardWhy?: "hired" | "rage";
  /** who the bar is for (his edge badge and pinned bark follow him) and whether he is hunting you */
  enemy?: BossBody | null;
  hunting?: boolean;
};
/** the boss bar's markup: name and title, three phase pips, HP with a lag ghost and two phase marks, the stagger
 *  meter with the status line under it, and the KO stamp */
const BOSS_BAR_HTML =
  `<div class="hd"><b class="nm"></b><span class="tt"></span>` +
  `<span class="pips"><i></i><i></i><i></i></span></div>` +
  `<div class="bar"><i class="lag"></i><i class="fill"></i><u class="mk"></u><u class="mk"></u></div>` +
  `<div class="stg"><i></i></div><span class="st"></span><em class="stamp">Bonked</em>`;
/** what the status line says: the counter to his current state. It carries phases 2 and 3's teaching */
const BOSS_STATUS = {
  stagger: "Stagger",
  stunned: "Stunned · plates off",
  hired: "Guarded · Hired Guns first",
  rage: "Raging · bait him into a wall",
};
/** his face for the edge badge (no words): the dark gorilla head with the yellow brows */
const BOSS_FACE =
  `<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="18" fill="#2a2233" stroke="#ffd84a"` +
  ` stroke-width="3"/><circle cx="9" cy="19" r="4.2" fill="#4a3d5a"/><circle cx="31" cy="19" r="4.2" fill="#4a3d5a"/>` +
  `<ellipse cx="20" cy="21" rx="10.5" ry="11.5" fill="#4a3d5a"/>` +
  `<ellipse cx="20" cy="26.5" rx="7" ry="5" fill="#b9a7c4"/>` +
  `<path d="M12 14.5l6.5 3.6M28 14.5l-6.5 3.6" stroke="#ffd84a" stroke-width="2.6" stroke-linecap="round"/>` +
  `<circle cx="16.2" cy="20.4" r="1.8" fill="#fff"/><circle cx="23.8" cy="20.4" r="1.8" fill="#fff"/>` +
  `<path d="M16.6 29.2q3.4-2.6 6.8 0" stroke="#2a2233" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>`;
/** how long a bark bubble stays up (s) */
const BARK_SECONDS = 2.4;
/** edge placement in reference px: how far in from the screen edge the badge sits, its half size, and the gap
 *  between the badge and a bark pinned beside it */
const EDGE = { inset: 34, marker: 30, gap: 12 };
/** the bubble's tail: hud6.css .h3-bark lifts it this far over its anchor (margin-top) */
const BARK_TAIL = 14;
/** screen px between the boss bar's bottom and the floating labels kept under it */
const LABEL_GAP = 6;

const els = { bar: null as HTMLElement | null, bark: null as HTMLElement | null, edge: null as HTMLElement | null };
/** what the bar last showed (compared field by field, so an unchanged frame allocates nothing) */
const shown = { on: false, name: "", hp: -1, max: 0, phase: 0, stagger: -1, stunned: false, down: false, guard: "" };
/** the bar last fed (null when hidden): the edge badge and the generic arrows read who it is for */
let fed: BossBar | null = null;
const bark = { t: 0, at: null as (() => THREE.Vector3) | null, w: 0, h: 0 };
/** the boss bar's box, and the boxes his edge badge keeps out of (the minimap and the raid's quest tracker under
 *  it), in reference px, measured once as the bar appears (one layout read each) */
const barBox = { bottom: 0, width: 0 };
const KEEP_OUT = [".mm3", ".q3-track.raid"];
const keepOut = KEEP_OUT.map(() => ({ l: 0, t: 0, r: 0, b: 0 }));
let edgeKey = "";
const scr = { x: 0, y: 0, on: false, behind: false };
const edgeAt = { x: 0, y: 0, ang: 0 };
/** the raid camera, handed over by hud.ts at build */
const view = { camera: new THREE.Camera() };
const proj = new THREE.Vector3();
const bossAt = new THREE.Vector3();

/** a world point in reference px; `behind` = behind the camera (it projects mirrored) */
function project(p: THREE.Vector3) {
  proj.copy(p).project(view.camera);
  scr.x = toRef((proj.x * 0.5 + 0.5) * innerWidth);
  scr.y = toRef((-proj.y * 0.5 + 0.5) * innerHeight);
  scr.on = Math.abs(proj.x) < 1 && Math.abs(proj.y) < 1 && proj.z < 1;
  scr.behind = proj.z > 1;
  return scr;
}
const setText = (el: HTMLElement, t: string) => {
  if (el.textContent !== t) el.textContent = t;
};

function statusText(b: BossBar) {
  if (b.stunned) return BOSS_STATUS.stunned;
  if (!b.guarded) return BOSS_STATUS.stagger;
  return b.guardWhy === "rage" ? BOSS_STATUS.rage : BOSS_STATUS.hired;
}
function barChanged(b: BossBar | null) {
  const s = shown;
  const guard = b ? statusText(b) : "";
  const same = b
    ? s.on &&
      s.name === b.name &&
      s.hp === Math.ceil(b.hp) &&
      s.max === b.max &&
      s.phase === b.phase &&
      Math.abs(s.stagger - b.stagger) < 0.005 &&
      s.stunned === b.stunned &&
      s.down === b.down &&
      s.guard === guard
    : !s.on;
  if (same) return false;
  s.on = !!b;
  if (!b) return true;
  s.name = b.name;
  s.hp = Math.ceil(b.hp);
  s.max = b.max;
  s.phase = b.phase;
  s.stagger = b.stagger;
  s.stunned = b.stunned;
  s.down = b.down;
  s.guard = guard;
  return true;
}
function drawBar(el: HTMLElement, b: BossBar) {
  setText(el.querySelector(".nm") as HTMLElement, b.name);
  setText(el.querySelector(".tt") as HTMLElement, b.title);
  el.classList.remove("p1", "p2", "p3");
  el.classList.add(`p${b.phase}`);
  el.classList.toggle("stun", b.stunned);
  el.classList.toggle("down", b.down);
  el.classList.toggle("guard", !!b.guarded);
  const width = `${(Math.max(0, Math.min(1, b.hp / b.max)) * 100).toFixed(2)}%`;
  (el.querySelector(".fill") as HTMLElement).style.width = width;
  (el.querySelector(".lag") as HTMLElement).style.width = width;
  el.querySelectorAll<HTMLElement>(".mk").forEach((m, i) => {
    m.style.left = `${(b.marks[i] * 100).toFixed(1)}%`;
    m.classList.toggle("past", b.phase > i + 1);
  });
  el.querySelectorAll<HTMLElement>(".pips i").forEach((p, i) => {
    p.classList.toggle("on", i < b.phase);
    p.classList.toggle("now", i === b.phase - 1);
  });
  (el.querySelector(".stg i") as HTMLElement).style.width = `${(Math.min(1, b.stagger) * 100).toFixed(1)}%`;
  statusLine(el, b);
}
/** the status line reads at a glance: 18 px at full brightness, steel while his Hired Guns guard him, red while he
 *  rages, one short pulse when it changes (Fable's hunt review: 13 px dim grey was nearly unreadable) */
function statusLine(el: HTMLElement, b: BossBar) {
  const span = el.querySelector(".st") as HTMLElement;
  const text = statusText(b);
  el.classList.toggle("rage", !!b.guarded && b.guardWhy === "rage" && !b.stunned);
  if (span.textContent === text) return;
  const first = !span.textContent;
  span.textContent = text;
  if (first) return;
  span.classList.remove("say");
  void span.offsetWidth; // restart the pulse
  span.classList.add("say");
}
function measureKeepOut() {
  KEEP_OUT.forEach((sel, i) => {
    const r = document.querySelector(sel)?.getBoundingClientRect();
    const on = !!r && r.width > 0;
    const box = keepOut[i];
    box.l = on ? toRef(r.left) : 0;
    box.t = on ? toRef(r.top) : 0;
    box.r = on ? toRef(r.right) : 0;
    box.b = on ? toRef(r.bottom) : 0;
  });
}
/** inside one of the keep-out boxes, with the badge's half size as margin */
function keptOut(x: number, y: number) {
  const m = EDGE.marker;
  for (const k of keepOut) if (k.r > 0 && x > k.l - m && x < k.r + m && y > k.t - m && y < k.b + m) return true;
  return false;
}
/** where a ray from the screen's middle toward an off-screen point leaves the screen, `inset` reference px in. It
 *  stops under the boss bar (the badge sat on his name) and walks in until clear of the minimap and the tracker */
function edgePoint(p: typeof scr, inset: number) {
  const cx = toRef(innerWidth) / 2;
  const cy = toRef(innerHeight) / 2;
  const flip = p.behind ? -1 : 1;
  const dx = (p.x - cx) * flip;
  const dy = (p.y - cy) * flip;
  const kx = (cx - inset) / Math.max(1e-3, Math.abs(dx));
  let k = Math.min(kx, (cy - inset) / Math.max(1e-3, Math.abs(dy)));
  if (barBox.bottom && dy < 0 && Math.abs(dx * k) < barBox.width / 2 + EDGE.marker) {
    k = Math.min(kx, (cy - barBox.bottom - inset) / Math.max(1e-3, -dy));
  }
  for (let i = 0; i < 30 && keptOut(cx + dx * k, cy + dy * k); i++) k *= 0.95;
  edgeAt.x = cx + dx * k;
  edgeAt.y = cy + dy * k;
  edgeAt.ang = Math.atan2(dy, dx);
  return edgeAt;
}
/** an off-screen speaker's bubble (w x h, anchored at its bottom middle) pinned just inside his edge badge: "NO
 *  CLOCKING OUT!" never showed because the bubble hid off screen (Fable's hunt review) */
function edgePin(p: typeof scr, w: number, h: number): [number, number] {
  const e = edgePoint(p, EDGE.inset);
  const pull = EDGE.marker + EDGE.gap;
  const x = e.x - Math.cos(e.ang) * (pull + w / 2);
  const y = e.y - Math.sin(e.ang) * pull + (Math.sin(e.ang) < 0 ? h : 0);
  const m = EDGE.inset;
  const sw = toRef(innerWidth);
  const sh = toRef(innerHeight);
  return [Math.min(sw - m - w / 2, Math.max(m + w / 2, x)), Math.min(sh - m, Math.max(barBox.bottom + m + h, y))];
}
/** the bubble rides over the speaker's head until it times out; off screen it pins to the edge toward him */
function followBark(el: HTMLElement, dt: number) {
  bark.t -= dt;
  if (bark.t <= 0 || !bark.at) {
    el.classList.remove("on", "edge");
    return;
  }
  const p = project(bark.at());
  let x = p.x;
  let y = p.y;
  el.classList.toggle("edge", !p.on);
  if (!p.on) [x, y] = edgePin(p, bark.w, bark.h);
  // near the top of the frame his bubble stays under the boss bar (it covered his name and the status line)
  else if (barBox.bottom) y = Math.max(y, barBox.bottom + BARK_TAIL + EDGE.gap + bark.h);
  el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`;
}
/** his face on the edge toward him while he hunts you off screen, a pointer on its outer side */
function followEdge(el: HTMLElement) {
  const e = fed?.enemy;
  let key = "";
  if (e && fed?.hunting && !e.down) {
    const p = project(e.top ? e.top(bossAt) : bossAt.copy(e.p).setY(e.p.y + 1.6));
    if (!p.on) {
      const at = edgePoint(p, EDGE.inset);
      key = `${at.x.toFixed(0)},${at.y.toFixed(0)},${at.ang.toFixed(2)}`;
    }
  }
  if (key === edgeKey) return;
  edgeKey = key;
  el.classList.toggle("on", !!key);
  if (!key) return;
  el.style.transform = `translate(${edgeAt.x.toFixed(0)}px,${edgeAt.y.toFixed(0)}px)`;
  (el.firstElementChild as HTMLElement).style.transform = `rotate(${edgeAt.ang.toFixed(2)}rad)`;
}

export const bossHud = {
  /** a new raid HUD: make the bar, the bubble and the edge badge in the reference layer */
  build(make: (cls: string, html?: string) => HTMLElement, camera: THREE.Camera) {
    view.camera = camera;
    els.bar = make("h3-boss", BOSS_BAR_HTML);
    els.bark = make("h3-bark", "");
    els.edge = make("h3-bossedge", `<i class="ptr"></i>${BOSS_FACE}`);
    shown.on = false;
    shown.name = "";
    fed = null;
    bark.t = 0;
    bark.at = null;
    edgeKey = "";
    barBox.bottom = 0;
    labelFloor.top = 0;
  },
  /** the boss bar (null hides it) */
  feed(b: BossBar | null) {
    fed = b;
    const el = els.bar;
    if (!el || !barChanged(b)) return;
    const appearing = !!b && !el.classList.contains("on");
    el.classList.toggle("on", !!b);
    if (b) drawBar(el, b);
    if (appearing) {
      barBox.bottom = el.offsetTop + el.offsetHeight;
      barBox.width = el.offsetWidth;
      measureKeepOut();
    }
    if (!b) barBox.bottom = 0;
    // floating words and damage numbers keep clear of the bar: they live in screen px (ui/labelstack.ts)
    labelFloor.top = b ? (barBox.bottom / toRef(innerWidth)) * innerWidth + LABEL_GAP : 0;
  },
  /** a short line in a speech bubble over a speaker; at() gives the anchor each frame */
  bark(t: string, at: () => THREE.Vector3) {
    const el = els.bark;
    if (!el) return;
    el.textContent = t;
    el.classList.remove("on", "edge");
    bark.w = el.offsetWidth; // (this read restarts the pop-in; the edge pin uses the size, read once per line)
    bark.h = el.offsetHeight;
    el.classList.add("on");
    bark.t = BARK_SECONDS;
    bark.at = at;
  },
  update(dt: number) {
    if (bark.t > 0 && els.bark) followBark(els.bark, dt);
    if (els.edge) followEdge(els.edge);
  },
  /** his own badge shows him while he hunts: the generic off-screen arrow skips him */
  marks: (e: BossBody) => fed?.enemy === e && !!fed.hunting,
};
