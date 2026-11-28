// Build mode with a controller (UI v6 phase 3). The keyboard and mouse keep their map (home/basebuild.ts stepBuild);
// the pad's is here, registered with ui/menunav.ts so the menu layer hands it the pad while build mode is open.
//   browsing   d-pad: focus over the blueprint cards and the selected facility's buttons; A presses one.
//              LB / RB: select the previous or next built facility (the camera glides to it). Left stick: look around.
//              B: let go of the selection, then leave. Y (Build): leave.
//   placing    the ghost sits under the screen's centre: the left stick pans, the d-pad nudges one cell. A builds,
//              X (Reload's button) rotates, B cancels.
import type { PadNav } from "../core/input";
import { G } from "../core/state";
import { sfx } from "../core/audio";
import { defOf } from "./facilities-place";
import { centreOf } from "./facilities";
import { bm } from "./build-state";
import { cancelPick, render } from "./build-hud";
import { buildOpen, closeBuild, confirmAt } from "./basebuild";
import { focusFirst, navStep, pressFocused, registerPadScreen } from "../ui/menunav";
import { registerBack } from "../ui/backout";

/** one d-pad press moves the placing cursor one cell, along the grid axis nearest the screen direction pressed */
function nudge(n: PadNav) {
  const sx = n.right ? 1 : n.left ? -1 : 0,
    sz = n.down ? 1 : n.up ? -1 : 0;
  if (!sx && !sz) return;
  const yaw = G.stage.cam.yaw,
    c = Math.cos(yaw),
    s = Math.sin(yaw);
  const dx = sx * c + sz * s,
    dz = -sx * s + sz * c;
  if (Math.abs(dx) >= Math.abs(dz)) bm.camFocus.x = Math.round(bm.camFocus.x) + Math.sign(dx);
  else bm.camFocus.z = Math.round(bm.camFocus.z) + Math.sign(dz);
  sfx("ui", 0.4);
}
/** LB / RB: the previous or next built facility, in the order they were built */
function cycle(dir: 1 | -1) {
  const items = G.save.base.items.filter((it) => defOf(it.def));
  if (!items.length) return;
  const at = bm.selected ? items.findIndex((it) => it.uid === bm.selected!.uid) : dir > 0 ? -1 : 0;
  const it = items[(at + dir + items.length) % items.length],
    c = centreOf(defOf(it.def)!, it.x, it.z, it.r);
  bm.selected = it;
  bm.lastHover = -2;
  bm.camFocus.set(c.x, 0, c.z);
  sfx("ui");
  render();
  // the selected plate's buttons are the next thing to press
  const plate = bm.ui?.querySelector<HTMLElement>(".bld3-hud");
  if (plate) focusFirst(plate);
}
/** Esc and B (ui/backout.ts): drop the piece in hand, else the selection, else leave build mode */
function back() {
  if (bm.mode === "place" || bm.mode === "move") {
    cancelPick();
    bm.mode = "browse";
    render();
  } else if (bm.selected) {
    bm.selected = null;
    bm.lastHover = -2;
    render();
  } else closeBuild();
  sfx("ui");
}
function buildPad(n: PadNav) {
  if (!bm.ui) return;
  if (n.alt) return closeBuild(); // Y is Build: it closes what it opened
  if (bm.mode === "place" || bm.mode === "move") {
    nudge(n);
    if (n.move) {
      bm.rot = (bm.rot + 1) & 3;
      sfx("whirr");
    }
    if (n.confirm || n.drop) confirmAt(bm.cursor.x, bm.cursor.z, bm.rot);
    return;
  }
  if (n.prevTab || n.nextTab) return cycle(n.nextTab ? 1 : -1);
  navStep(bm.ui, n);
  if (n.confirm && !pressFocused(bm.ui)) focusFirst(bm.ui);
}
/** hand build mode the pad. Called once by main.ts at boot, in its fixed order */
export function initBuildPad() {
  registerPadScreen(buildOpen, buildPad);
  registerBack("build", buildOpen, back);
}
