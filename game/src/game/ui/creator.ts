// Character creator (Moo 2026-11-15, Duckov's creator mechanism: research/duckov-re/CUSTOMIZE_FINDINGS.md):
// swappable parts + a few placement sliders + colour swatches, presets (the Businessman first), Randomize, a
// copy/paste share code (a bad paste changes nothing), gear from your wardrobe. First launch and the bunker mirror.
import * as THREE from "three";
import { cosmeticRandom } from "../core/rngs";
import { G } from "../core/state";
import type { MonkeyLook, Gear } from "../contracts";
import { DEFAULT_LOOK, LOOK_PRESETS, randomLook, decodeLook, type MonkeyLookX } from "../actors/look";
import { sanitizeKit } from "../actors/kit";
import { creatorHtml, type Tab } from "./creator-html";
import "./creator6.css";
import { padButton } from "./glyphs";
import { glyphs } from "../core/bindings";
import { save } from "../core/save";
import { sfx } from "../core/audio";
import { U, popLift } from "../render/shading";
import { buildRoom } from "../home/vault-room";
import { localPlayer } from "../core/players";

let tab: Tab = "presets",
  el: HTMLDivElement | null = null,
  onDone: () => void = () => {},
  spin = 0.35,
  drag: number | null = null;
// drag to turn (UI v4): the drag moves a target angle and the monkey eases onto it (no stepping on a coarse mouse),
// a flick keeps turning and slows to a stop, "Front view" eases him back to face you
const FRONT = 0.35;
let goal = FRONT,
  vel = 0,
  lastX = 0,
  lastT = 0;
let look: MonkeyLook, gear: Gear;
/** the look he walked up to the mirror with: "Discard changes" puts it back */
let before: MonkeyLook;
const P = new URLSearchParams(location.search);

export function openCreator(done: () => void, scene: THREE.Scene) {
  const me = localPlayer();
  onDone = done;
  look = structuredClone(G.save.look);
  before = structuredClone(G.save.look);
  gear = { ...G.save.gear };
  buildRoom();
  G.scene = "creator";
  popLift(false);
  G.stage.setScene(scene, false);
  scene.fog = null;
  if (!me.rig.root.parent || me.rig.root.parent !== scene) scene.add(me.rig.root);
  me.gun.root.visible = false; // no gun in the mirror
  me.rig.root.position.set(1.0, 0, 1.2);
  el = document.createElement("div");
  el.className = "creator";
  document.getElementById("ui")!.innerHTML = "";
  document.getElementById("ui")!.appendChild(el);
  el.style.pointerEvents = "auto";
  el.addEventListener("click", onClick);
  el.addEventListener("input", onInput);
  render();
  const c = G.stage.renderer.domElement;
  spin = goal = FRONT;
  vel = 0;
  c.onpointerdown = (e) => {
    if (G.scene !== "creator") return;
    drag = e.clientX;
    lastX = e.clientX;
    lastT = performance.now();
    vel = 0;
    c.setPointerCapture(e.pointerId);
    c.classList.add("c-turning");
  };
  c.onpointerup = c.onpointercancel = () => {
    drag = null;
    c.classList.remove("c-turning");
    if (performance.now() - lastT > 90) vel = 0;
  };
  c.onpointermove = (e) => {
    if (G.scene !== "creator" || drag === null) return;
    const now = performance.now(),
      d = (e.clientX - lastX) * 0.011,
      dt = Math.max(1, now - lastT) / 1000;
    goal += d;
    vel = vel * 0.6 + (d / dt) * 0.4;
    lastX = e.clientX;
    lastT = now;
  };
  c.classList.add("c-canvas");
  // opened with the pad: the focus shows on the picked category at once
  if (glyphs.device === "pad") el.querySelector<HTMLElement>('.cats [aria-pressed="true"]')?.focus();
  if (P.has("bot")) setTimeout(finish, 300);
}
function apply() {
  const me = localPlayer();
  me.rig.setLook?.(look);
  me.rig.setGear?.(gear); /* raw instances: the rig strips "#dur" and dulls broken pieces */
}
/** the focused option as a selector over its data attributes, so a redraw can hand the focus back (the pad and the
 *  keyboard would lose their place on every pick) */
function focusKey(): string | null {
  const f = document.activeElement as HTMLElement | null;
  if (!f || !el?.contains(f)) return null;
  const sel = Object.entries(f.dataset)
    .map(([k, v]) => `[data-${k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())}="${v}"]`)
    .join("");
  return sel ? f.tagName.toLowerCase() + sel : null;
}
function render() {
  if (!el) return;
  const keep = focusKey(),
    scroll = el.querySelector(".cscroll")?.scrollTop ?? 0;
  el.innerHTML = creatorHtml(look, tab, !G.save.lookDone) + stageHtml();
  el.querySelector<HTMLElement>(".cscroll")!.scrollTop = scroll;
  if (keep) el.querySelector<HTMLElement>(keep)?.focus({ preventScroll: true });
}
/** under the monkey: how to turn him (the mouse drags, the pad's right stick) and Front view */
const stageHtml = () =>
  `<div class="ui-ref v6 cstage-ref"><div class="c-stage"><span class="hint"><span class="kbonly">Drag to turn him</span>` +
  `<span class="padonly"><kbd class="kc stick">R</kbd>Turn him</span></span>` +
  `<button class="v6-btn" data-view="1">${padButton(3)}${VIEW_ICON}Front view</button></div></div>`;
/** one listener for every option (the markup is redrawn on each pick: ui/creator-html.ts) */
function onClick(e: MouseEvent) {
  const b = (e.target as HTMLElement).closest<HTMLElement>("button");
  if (!b || !el?.contains(b)) return;
  const d = b.dataset;
  if (d.tab) return pickTab(d.tab as Tab);
  if (d.preset) look = structuredClone(LOOK_PRESETS[+d.preset].look);
  else if (d.rand) look = randomLook(cosmeticRandom);
  else if (d.reset) look = structuredClone(DEFAULT_LOOK);
  else if (d.go) return finish();
  else if (d.discard) {
    look = structuredClone(before);
    apply();
    return finish();
  } else if (d.view) return frontView();
  else if (d.copy) return copyCode();
  else if (d.paste) return void pasteCode();
  else if (d.k && d.v !== undefined) {
    set(d.k, d.v);
    sfx("ui");
    return render();
  } else return;
  apply();
  sfx("pop");
  render();
}
function onInput(e: Event) {
  const i = e.target as HTMLInputElement;
  if (!i.dataset.k) return;
  set(i.dataset.k, i.type === "range" ? Number(i.value) : i.value);
}
export function pickTab(t: Tab) {
  if (t === tab) return;
  tab = t;
  sfx("ui");
  render();
  el?.querySelector<HTMLElement>(".cscroll")?.scrollTo({ top: 0 });
}
export function frontView() {
  vel = 0;
  goal = FRONT + Math.round((spin - FRONT) / (Math.PI * 2)) * Math.PI * 2;
  sfx("ui");
}
async function copyCode() {
  const code = el?.querySelector<HTMLTextAreaElement>(".code");
  const msg = el?.querySelector<HTMLElement>(".msg");
  if (!code || !msg) return;
  msg.textContent = "Copying…";
  try {
    await navigator.clipboard.writeText(code.value);
    if (msg.isConnected) msg.textContent = "Copied!";
  } catch {
    if (!msg.isConnected) return;
    code.focus();
    code.select();
    msg.textContent = "Copy the selected code with your keyboard.";
  }
}
/** a pasted code, or the clipboard's when the box is empty (a pad has no keys to paste with) */
async function pasteCode() {
  const box = el?.querySelector<HTMLInputElement>(".paste");
  if (!box) return;
  const text = box.value || (await navigator.clipboard?.readText().catch(() => "")) || "";
  // A clipboard read may finish after changing tabs or leaving the mirror. The old request must not change the look.
  if (!box.isConnected) return;
  const l = decodeLook(text);
  if (!l) {
    say("That code didn't work. Nothing changed.");
    sfx("nope");
    return;
  }
  look = l;
  apply();
  sfx("pop");
  render();
}
function say(msg: string) {
  const m = el?.querySelector<HTMLElement>(".msg");
  if (m) m.textContent = msg;
}
/** the creator is open (its pad map: ui/creator-pad.ts) */
export const creatorOpen = () => !!el;
/** turn him with the pad's right stick (ui/creator-pad.ts, once a sim step) */
export function turnBy(x: number, dt: number) {
  goal += x * 3.2 * dt;
  vel = 0;
}
function set(path: string, v: string | number | boolean) {
  if (path === "x.pocketSquare") v = v === "yes";
  const parts = path.split(".");
  let o = look as unknown as Record<string, unknown>;
  // look.x and its groups are optional
  for (let i = 0; i < parts.length - 1; i++) o = (o[parts[i]] ??= {}) as Record<string, unknown>;
  o[parts[parts.length - 1]] = v;
  // a kit piece always names its style, so a colour picked first never leaves it drawn as nothing (actors/kit.ts)
  if (path.startsWith("x.kit.")) {
    const x = (look as MonkeyLookX).x!;
    x.kit = sanitizeKit(x.kit);
  }
  apply();
}
function finish() {
  G.save.look = look;
  G.save.lookDone = true;
  save(G.save);
  sfx("extract");
  el?.remove();
  el = null;
  const c = G.stage.renderer.domElement;
  c.onpointerdown = c.onpointermove = c.onpointerup = c.onpointercancel = null;
  c.classList.remove("c-canvas", "c-turning");
  onDone();
}
const VIEW_ICON = `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M4 3.5v5h5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export function renderCreator(dt: number) {
  const me = localPlayer();
  G.time += dt;
  U.uTime.value = G.time; // no auto-spin (Moo 2026-11-15): the monkey turns only when dragged
  if (drag === null && Math.abs(vel) > 0.05) {
    goal += vel * dt;
    vel *= Math.exp(-5 * dt);
  } else if (drag === null) vel = 0; // a flick coasts to a stop
  spin += (goal - spin) * (1 - Math.exp(-16 * dt)); // ease onto the dragged angle
  const r = me.rig;
  r.root.rotation.y = G.stage.cam.yaw + spin;
  r.pose({
    time: G.time,
    speed: 0,
    moveYaw: G.stage.cam.yaw + spin,
    faceYaw: G.stage.cam.yaw + spin,
    action: "idle",
    actionT: 0,
    armed: "none",
    flash: 0,
  });
  // the whole rig's world matrices, as the raid does each frame (core/raid-render.ts): from the vault's mirror the
  // body kept the matrices it had at the vault's spawn and drew there, top left behind the panel, not here
  r.root.updateMatrixWorld(true);
  // close-up: the monkey on the right third of the screen, the panel on the left
  const cam = G.stage.cam,
    saved = { ...cam };
  cam.dist = 8.5;
  cam.pitch = THREE.MathUtils.degToRad(14);
  const right = new THREE.Vector3(Math.cos(cam.yaw), 0, -Math.sin(cam.yaw)).multiplyScalar(-1.25);
  G.stage.place(
    r.root.position
      .clone()
      .add(new THREE.Vector3(0, 1.15, 0))
      .add(right),
    dt,
    G.time,
  );
  Object.assign(cam, saved);
}
