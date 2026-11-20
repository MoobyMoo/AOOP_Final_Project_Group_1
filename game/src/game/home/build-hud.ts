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
// ---------------------------------------------------------------- the build UI (ui3)
const BRK = `<i class="brk tl"></i><i class="brk tr"></i><i class="brk bl"></i><i class="brk br"></i>`;
export function render() {
  if (!bm.ui) return;
  const sel = bm.selected && defOf(bm.selected.def);
  const cards = catalogHtml({ picked: bm.pick?.id ?? null, focus: bm.focusId, moreOpen: bm.moreOpen });
  bm.ui.innerHTML = `<div class="bld3-cat">${BRK}<header><h2>Blueprints</h2><small class="num">🍌 ${G.save.money}</small></header><div class="tie"></div>
      ${cards}</div>
    <div class="bld3-hud${bm.mode === "browse" && !sel ? " idle" : ""}"></div>
    <div class="bld3-keys">${bm.mode === "place" || bm.mode === "move" ? `<span><kbd>Click</kbd>${bm.mode === "move" ? "Move here (free)" : "Build here"}</span><span><kbd>R</kbd>Rotate</span><span><kbd>Esc</kbd>Cancel</span>` : `<span><kbd>Click</kbd>a card, or a built facility</span>${sel ? `<span><kbd>M</kbd>Move</span><span><kbd>X</kbd>Pack up</span>` : ""}<span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>Look around</span><span><kbd>B</kbd> or <kbd>Esc</kbd>Done</span>`}</div>`;
  bm.ui.querySelectorAll<HTMLButtonElement>("[data-b]").forEach((b) => (b.onclick = () => cardClick(b.dataset.b!)));
  bm.ui.querySelectorAll<HTMLButtonElement>("[data-pin]").forEach((b) => (b.onclick = () => pinCard(b.dataset.pin!)));
  bm.ui.querySelector<HTMLDetailsElement>(".bmore")?.addEventListener("toggle", (e) => {
    bm.moreOpen = (e.currentTarget as HTMLDetailsElement).open;
  });
  hud();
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
  const buttons = `<button data-h="move">Move</button><button data-h="pack" class="ghost">Pack up</button>${up}`;
  const acts = `<span class="bact">${buttons}</span>`;
  const note = `<em class="dim">Moving is free. Packing up keeps it, and its level, in storage; placing it again is
    free; nothing is refunded.</em>`;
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
  else html = `<span>Pick a blueprint, then click the floor. Built things can be moved or packed up.</span>`;
  if (recent) html += `<em class="bad flash">${recent}</em>`;
  if (el.dataset.h === html) return;
  el.dataset.h = html;
  el.innerHTML = BRK + html;
  const on = (h: string, f: () => void) => {
    el.querySelector<HTMLButtonElement>(`[data-h="${h}"]`)?.addEventListener("click", f);
  };
  on("move", () => startMove());
  on("pack", () => packSelected());
  on("level", () => levelSelected());
}
