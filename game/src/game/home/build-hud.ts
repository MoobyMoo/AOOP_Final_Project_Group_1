// Build mode's card list and its actions (code-health D, split from home/basebuild.ts): the catalogue cards by
// tab, what is selected, pin and level-up, picking a facility to place, moving or packing a placed one, and the
// flash line.
import * as THREE from "three";
import { G } from "../core/state";
import { sfx } from "../core/audio";
import { save } from "../core/save";
import { burst, floatText, squash } from "../../fx";
import { canBuild, centreOf, packUp, canLevel, levelOf, levelUp, togglePin, type FacilityDef } from "./facilities";
import { defOf } from "./facilities-place";
import { matsHtml } from "./econ-line";
import { catalogHtml } from "./build-catalog";
import { facilityModel } from "./vault-models";
import { bm } from "./build-state";
import { backCap, cap, confirmCap, padButton } from "../ui/glyphs";

export function cancelPick() {
  if (bm.moving) {
    const o = bm.host?.objects.get(bm.moving.uid);
    if (o) o.visible = true;
  }
  bm.moving = null;
  bm.pick = null;
  setGhost(null);
}
export function setGhost(id: string | null) {
  if (bm.ghostId === id) return;
  bm.ghost?.removeFromParent();
  bm.ghost = null;
  bm.ghostId = id ?? "";
  if (!id || !bm.host) return;
  bm.ghost = facilityModel(id);
  bm.ghost.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.material = GHOST;
      m.castShadow = false;
      m.receiveShadow = false;
      m.renderOrder = 3;
    }
  });
  bm.host.scene.add(bm.ghost);
}
export const GHOST = new THREE.MeshBasicMaterial({
  color: "#7dff8a",
  transparent: true,
  opacity: 0.42,
  depthWrite: false,
});
/** start placing a catalog entry (a card click or the test hook) */
export function choose(id: string) {
  if (!bm.host || bm.mode === "off") return false;
  const def = defOf(id);
  if (!def) return false;
  const can = canBuild(G.save, id);
  if (!can.ok) {
    sfx("nope");
    flash(can.reason);
    return false;
  }
  cancelPick();
  bm.selected = null;
  bm.pick = def;
  bm.mode = "place";
  bm.rot = 0;
  setGhost(id);
  sfx("ui");
  render();
  return true;
}
export function startMove(uid = bm.selected?.uid) {
  const it = G.save.base.items.find((i) => i.uid === uid);
  if (!it || !bm.host) return false;
  cancelPick();
  bm.moving = it;
  bm.pick = defOf(it.def)!;
  bm.rot = it.r;
  bm.mode = "move";
  bm.selected = null;
  bm.host.objects.get(it.uid)!.visible = false;
  setGhost(it.def);
  sfx("ui");
  render();
  return true;
}
export function packSelected(uid = bm.selected?.uid) {
  const it = G.save.base.items.find((i) => i.uid === uid);
  if (!it || !bm.host) return false;
  const name = defOf(it.def)!.name,
    at = centreOf(defOf(it.def)!, it.x, it.z, it.r);
  if (!packUp(G.save, it.uid).ok) return false;
  save(G.save);
  bm.host.sync();
  bm.selected = null;
  bm.mode = "browse";
  sfx("pick");
  burst(new THREE.Vector3(at.x, 0.6, at.z), 16, "#e2bf82", 0.8);
  floatText(`${name}: packed into storage`, new THREE.Vector3(at.x, 2.4, at.z), "#fff3c4", 22);
  render();
  return true;
}
/** pay the selected facility's next level (bananas and materials at once) */
function levelSelected(uid = bm.selected?.uid) {
  const it = G.save.base.items.find((i) => i.uid === uid);
  if (!it || !bm.host) return false;
  if (!levelUp(G.save, it.def)) {
    sfx("nope");
    flash(canLevel(G.save, it.def).reason);
    return false;
  }
  save(G.save);
  bm.host.sync();
  bm.host.money();
  const o = bm.host.objects.get(it.uid);
  if (o) squash(o, 0.16, 0.3);
  const def = defOf(it.def)!,
    at = centreOf(def, it.x, it.z, it.r);
  burst(new THREE.Vector3(at.x, 0.8, at.z), 22, "#ffd84a", 1);
  sfx("buy");
  floatText(`${def.name}: level ${levelOf(G.save, it.def)}!`, new THREE.Vector3(at.x, 2.6, at.z), "#fff3c4", 24);
  render();
  return true;
}
// ---------------------------------------------------------------- the build UI (UI v6 phase 3)
/** a keyboard-only key that is not a binding (the mouse, and build mode's own M and X) */
const kb = (label: string) => `<kbd class="kc kbonly">${label}</kbd>`;
/** the keys bar: what each input does right now, on the device in use (ui/glyphs.ts) */
function keysHtml(sel: boolean) {
  if (bm.mode === "place" || bm.mode === "move") {
    const here = bm.mode === "move" ? "Move here" : "Build here";
    return `<span>${kb("Click")}${confirmCap()}${here}</span><span>${cap("reload")}Rotate</span><span>${backCap()}Cancel</span>`;
  }
  const look = `${cap("up")}${cap("left")}${cap("down")}${cap("right")}${cap("move")}`;
  const own = sel ? `<span class="kbonly">${kb("M")}Move</span><span class="kbonly">${kb("X")}Pack up</span>` : "";
  const pick = `<span>${kb("Click")}${padButton(4)}${padButton(5)}Select</span>`;
  return `${pick}${own}<span>${look}Look around</span><span>${cap("build")}Done</span>`;
}
/** the focused control's key, so a redraw can give the focus back (the pad would lose its place) */
function focusKey(): string | null {
  const el = document.activeElement as HTMLElement | null;
  if (!el || !bm.ui?.contains(el)) return null;
  const d = el.dataset;
  return d.b
    ? `[data-b="${d.b}"]`
    : d.pin
      ? `[data-pin="${d.pin}"]`
      : d.h
        ? `[data-h="${d.h}"]`
        : el.matches("summary")
          ? "summary"
          : null;
}
export function render() {
  if (!bm.ui) return;
  const keep = focusKey();
  const sel = bm.selected && defOf(bm.selected.def);
  const cards = catalogHtml({ picked: bm.pick?.id ?? null, focus: bm.focusId, moreOpen: bm.moreOpen });
  const head = `<div class="v6-strip">Blueprints<small class="num">🍌 ${G.save.money}</small></div>`;
  const idle = bm.mode === "browse" && !sel ? " idle" : "";
  bm.ui.innerHTML =
    `<div class="ui-ref v6"><div class="v6-panel bld3-cat">${head}${cards}</div>` +
    `<div class="v6-panel bld3-hud${idle}"></div><div class="bld3-keys">${keysHtml(!!sel)}</div></div>`;
  bm.ui.querySelectorAll<HTMLButtonElement>("[data-b]").forEach((b) => (b.onclick = () => cardClick(b.dataset.b!)));
  bm.ui.querySelectorAll<HTMLButtonElement>("[data-pin]").forEach((b) => (b.onclick = () => pinCard(b.dataset.pin!)));
  bm.ui.querySelector<HTMLDetailsElement>(".bmore")?.addEventListener("toggle", (e) => {
    bm.moreOpen = (e.currentTarget as HTMLDetailsElement).open;
  });
  hud();
  if (keep) bm.ui.querySelector<HTMLElement>(keep)?.focus({ preventScroll: true });
}
/** a card click: build it if you can; otherwise bring its card (what it does, its bill, its pin) to the top */
function cardClick(id: string) {
  if (choose(id)) return;
  bm.focusId = id;
  render();
}
/** pin or unpin a card's plan (one at a time; never pinned for you) */
function pinCard(id: string) {
  togglePin(G.save, id);
  save(G.save);
  sfx("ui");
  render();
}
export function flash(msg: string) {
  bm.flashMsg = msg;
  bm.flashT = performance.now();
  hud();
}
/** the selected facility's plate: what it does, its next level's bill, and Move / Pack up / Level up */
function selectedHtml(sel: FacilityDef) {
  const lv = canLevel(G.save, sel.id),
    nx = lv.next,
    level = levelOf(G.save, sel.id);
  const title = `<b>${sel.name}${sel.levels ? ` · level ${level}` : ""}</b><span>${sel.does}</span>`;
  const next = nx ? `<span class="blv">Level ${level + 1}: ${nx.does}${matsHtml(nx.mats)}</span>` : "";
  const up = nx ? `<button data-h="level" ${lv.ok ? "" : "disabled"}>Level up · 🍌 ${nx.cost}</button>` : "";
  const buttons =
    `<button class="v6-btn" data-h="move">Move</button><button class="v6-btn" data-h="pack">Pack up</button>` +
    up.replace("<button ", '<button class="v6-btn pri" ');
  const acts = `<span class="bact">${buttons}</span>`;
  const note = `<em class="dim">Moving is free. Packed things wait in storage, no refund.</em>`;
  return title + next + acts + note;
}
export function hud() {
  const el = bm.ui?.querySelector<HTMLDivElement>(".bld3-hud");
  if (!el) return;
  const recent = performance.now() - bm.flashT < 1800 ? bm.flashMsg : "";
  const sel = bm.selected && defOf(bm.selected.def);
  let html: string;
  if ((bm.mode === "place" || bm.mode === "move") && bm.pick) {
    const can = canBuild(G.save, bm.pick.id);
    const bill = `Costs 🍌 ${bm.pick.cost}${matsHtml(bm.pick.mats)}`;
    const cost = bm.mode === "move" ? "Moving is free" : can.free ? "From storage: free" : bill;
    html = `<b>${bm.pick.name}</b><span class="num">${cost}</span><em class="${bm.cursor.ok ? "ok" : "bad"}">${bm.cursor.ok ? "Fits" : bm.cursor.reason || "Point at the floor"}</em>`;
  } else if (sel && bm.selected) html = selectedHtml(sel);
  else html = `<span>Pick a blueprint, then place it.</span>`;
  if (recent) html += `<em class="bad flash">${recent}</em>`;
  if (el.dataset.h === html) return;
  el.dataset.h = html;
  const keep = focusKey();
  el.innerHTML = html;
  const on = (h: string, f: () => void) => {
    el.querySelector<HTMLButtonElement>(`[data-h="${h}"]`)?.addEventListener("click", f);
  };
  on("move", () => startMove());
  on("pack", () => packSelected());
  on("level", () => levelSelected());
  if (keep) bm.ui?.querySelector<HTMLElement>(keep)?.focus({ preventScroll: true });
}
