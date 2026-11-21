// The vault you build in (G1.5 row 17): the room shell and a 3D model per facility, both from the vault kit
// (home/vaultkit.ts, public/models/build/vault.glb), and build mode: catalog cards, a ghost that snaps to the 1 m grid
// (green fits, red blocked, the cells shown under it), R rotates, a click pays and places; click a built facility to
// move it (free) or pack it up into storage (Duckov's return: placing it again is free). Rules live in facilities.ts.
import * as THREE from "three";
import { G } from "../core/state";
import { sfx } from "../core/audio";
import { save } from "../core/save";
import { burst, floatText, popIn, squash } from "../../fx";
import { AREA, anchorAt, build, centreOf, move, reservedCells } from "./facilities";
import { cellsOf, checkPlace, defOf, frontRow } from "./facilities-place";
import "./vault6.css";
import { localPlayer } from "../core/players";
import { glyphs } from "../core/bindings";
import { Host, bm } from "./build-state";
import { GHOST, cancelPick, flash, hud, packSelected, render, setGhost, startMove } from "./build-hud";

const ray = new THREE.Raycaster(),
  plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
  hit = new THREE.Vector3();
export const buildOpen = () => bm.mode !== "off";
export const buildState = () => ({
  mode: bm.mode,
  pick: bm.pick?.id ?? null,
  rot: bm.rot,
  selected: bm.selected?.uid ?? null,
  moving: bm.moving?.uid ?? null,
  cursor: { ...bm.cursor },
});

export function openBuild(h: Host) {
  bm.reserved = reservedCells(G.save).map(({ x, z }) => ({ x, z, c: C_RES }));
  bm.host = h;
  bm.mode = "browse";
  bm.pick = null;
  bm.moving = null;
  bm.selected = null;
  bm.rot = 0;
  bm.lastHover = -1;
  bm.focusId = null;
  bm.moreOpen = false;
  // centre the floor in the part of the screen right of the blueprint cards: shift the focus 4 u to screen-left
  const yaw = G.stage.cam.yaw;
  bm.camFocus.set(-4 * Math.cos(yaw), 0, -1 + 4 * Math.sin(yaw));
  bm.grid ??= gridLines();
  if (!bm.grid.parent) h.scene.add(bm.grid);
  bm.grid.visible = true;
  bm.tiles ??= tileMesh();
  if (!bm.tiles.parent) h.scene.add(bm.tiles);
  bm.tiles.count = 0;
  bm.ui?.remove();
  bm.ui = document.createElement("div");
  bm.ui.className = "bld3";
  document.getElementById("ui")!.appendChild(bm.ui);
  render();
  sfx("ui");
}
export function closeBuild() {
  if (bm.mode === "off") return;
  cancelPick();
  bm.mode = "off";
  bm.selected = null;
  if (bm.grid) bm.grid.visible = false;
  if (bm.tiles) bm.tiles.count = 0;
  bm.ui?.remove();
  bm.ui = null;
  bm.host?.exit();
  sfx("ui");
}
function gridLines() {
  const pts: number[] = [],
    x0 = AREA.minX - 0.5,
    x1 = AREA.maxX + 0.5,
    z0 = AREA.minZ - 0.5,
    z1 = AREA.maxZ + 0.5;
  for (let x = x0; x <= x1 + 1e-6; x++) pts.push(x, 0.02, z0, x, 0.02, z1);
  for (let z = z0; z <= z1 + 1e-6; z++) pts.push(x0, 0.02, z, x1, 0.02, z);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  const l = new THREE.LineSegments(
    g,
    new THREE.LineBasicMaterial({ color: "#e2bf82", transparent: true, opacity: 0.45, depthWrite: false }),
  );
  l.renderOrder = 1;
  return l;
}
function tileMesh() {
  const flat = new THREE.PlaneGeometry(0.9, 0.9).rotateX(-Math.PI / 2);
  const paint = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false });
  const t = new THREE.InstancedMesh(flat, paint, TILE_SLOTS);
  t.renderOrder = 2;
  t.frustumCulled = false;
  t.count = 0;
  return t;
}
const C_OK = new THREE.Color("#55d16a"),
  C_BAD = new THREE.Color("#ff5b4a"),
  C_FRONT = new THREE.Color("#ffd27a"),
  C_SEL = new THREE.Color("#45a8e6");
const C_RES = new THREE.Color("#8a7a64");

/** tile slots: a 4 x 2 ghost, its front row and every reserved alcove cell (16) fit with room to spare */
const TILE_SLOTS = 96;
function paintTiles(list: { x: number; z: number; c: THREE.Color }[]) {
  if (!bm.tiles) return;
  const m = new THREE.Matrix4();
  bm.tiles.count = Math.min(TILE_SLOTS, list.length);
  for (let i = 0; i < bm.tiles.count; i++) {
    m.makeTranslation(list[i].x, 0.03, list[i].z);
    bm.tiles.setMatrixAt(i, m);
    bm.tiles.setColorAt(i, list[i].c);
  }
  bm.tiles.instanceMatrix.needsUpdate = true;
  if (bm.tiles.instanceColor) bm.tiles.instanceColor.needsUpdate = true;
}
/** the cell under the mouse; with a pad, the floor under the screen's centre (the camera's focus: home/build-pad.ts) */
function aim(): { x: number; z: number } | null {
  if (glyphs.device === "pad") return { x: bm.camFocus.x, z: bm.camFocus.z };
  const m = G.input.mouse;
  ray.setFromCamera(new THREE.Vector2(m.x, m.y), G.stage.camera);
  return ray.ray.intersectPlane(plane, hit) ? { x: hit.x, z: hit.z } : null;
}
function uidAt(x: number, z: number) {
  const cx = Math.round(x),
    cz = Math.round(z);
  return G.save.base.items.find((it) => {
    const d = defOf(it.def);
    return d && cellsOf(d, it.x, it.z, it.r).some(([a, b]) => a === cx && b === cz);
  });
}

export function stepBuild(dt: number) {
  const me = localPlayer();
  if (!bm.host || bm.mode === "off") return;
  const i = me.intent;
  // camera: WASD pans over the floor (Duckov BuilderView camera speed 10)
  const mv = new THREE.Vector3(i.move.x, 0, i.move.z).applyAxisAngle(new THREE.Vector3(0, 1, 0), G.stage.cam.yaw);
  bm.camFocus.addScaledVector(mv, dt * 10);
  bm.camFocus.x = THREE.MathUtils.clamp(bm.camFocus.x, AREA.minX, AREA.maxX);
  bm.camFocus.z = THREE.MathUtils.clamp(bm.camFocus.z, AREA.minZ, AREA.maxZ);
  if (i.esc) {
    if (bm.mode === "place" || bm.mode === "move") {
      cancelPick();
      bm.mode = "browse";
      render();
      sfx("ui");
    } else if (bm.selected) {
      bm.selected = null;
      render();
    } else closeBuild();
    return;
  }
  const p = aim();
  if (bm.mode === "place" || bm.mode === "move") {
    if (i.reload) {
      bm.rot = (bm.rot + 1) & 3;
      sfx("whirr");
    }
    if (!p || !bm.pick) {
      if (bm.ghost) bm.ghost.visible = false;
      paintTiles([]);
      return;
    }
    const a = anchorAt(bm.pick, bm.rot, p.x, p.z),
      chk = checkPlace(G.save.base, bm.pick, a.x, a.z, bm.rot, bm.moving?.uid),
      c = centreOf(bm.pick, a.x, a.z, bm.rot);
    bm.cursor = { x: a.x, z: a.z, ok: chk.ok, reason: chk.reason };
    if (bm.ghost) {
      bm.ghost.visible = true;
      bm.ghost.position.set(c.x, 0.02, c.z);
      bm.ghost.rotation.y = (bm.rot * Math.PI) / 2;
      GHOST.color.copy(chk.ok ? C_OK : C_BAD);
    }
    const cells = chk.cells.map((q) => ({ x: q.x, z: q.z, c: q.ok ? C_OK : C_BAD }));
    const inside = ([x, z]: [number, number]) =>
      !bm.pick!.decor && x >= AREA.minX && x <= AREA.maxX && z >= AREA.minZ && z <= AREA.maxZ;
    const front = frontRow(bm.pick, a.x, a.z, bm.rot)
      .filter(inside)
      .map(([x, z]) => ({ x, z, c: C_FRONT }));
    paintTiles([...bm.reserved, ...cells, ...front]);
    hud();
    if (i.firePressed) confirmAt(a.x, a.z, bm.rot);
    return;
  }
  // browse: hover a built facility, click to select it. The alcoves of people who haven't moved in yet are shaded
  const over = p ? uidAt(p.x, p.z) : undefined,
    sel = bm.selected ?? over;
  if ((sel?.uid ?? -1) !== bm.lastHover) {
    bm.lastHover = sel?.uid ?? -1;
    const d = sel && defOf(sel.def);
    const own = d && sel ? cellsOf(d, sel.x, sel.z, sel.r).map(([x, z]) => ({ x, z, c: C_SEL })) : [];
    paintTiles([...bm.reserved, ...own]);
  }
  if (i.firePressed) {
    bm.selected = over ?? null;
    bm.lastHover = -2;
    if (over) sfx("ui");
    render();
  }
}
/** place the picked entry (or the moved facility) with its min-corner cell at (x, z) */
export function confirmAt(x: number, z: number, r = bm.rot) {
  if (!bm.host || !bm.pick) return false;
  const def = bm.pick,
    at = centreOf(def, x, z, r);
  if (bm.mode === "move" && bm.moving) {
    const res = move(G.save, bm.moving.uid, x, z, r);
    if (!res.ok) {
      sfx("nope");
      flash(res.reason);
      return false;
    }
    const uid = bm.moving.uid;
    bm.moving = null;
    save(G.save);
    bm.host.sync();
    const o = bm.host.objects.get(uid);
    if (o) squash(o, 0.18, 0.28);
    sfx("thunk");
    bm.pick = null;
    setGhost(null);
    bm.mode = "browse";
    bm.selected = null;
    bm.lastHover = -2;
    render();
    return true;
  }
  const res = build(G.save, def.id, x, z, r);
  if (!res.ok) {
    sfx("nope");
    flash(res.reason);
    return false;
  }
  save(G.save);
  bm.host.sync();
  bm.host.money();
  const o = bm.host.objects.get(res.item.uid);
  if (o) popIn(o);
  burst(new THREE.Vector3(at.x, 0.4, at.z), 22, "#ffd84a", 1);
  G.stage.trauma = 0.15;
  sfx(res.paid ? "buy" : "thunk");
  const used = res.used.length ? ` and ${res.used.length} materials` : "";
  const said = res.usedToken ? `${def.name}: from storage` : `${def.name}: −🍌 ${res.paid}${used}`;
  floatText(said, new THREE.Vector3(at.x, 2.6, at.z), "#fff3c4", 24);
  bm.pick = null;
  setGhost(null);
  bm.mode = "browse";
  bm.lastHover = -2;
  render();
  return true;
}
/** the build camera: Duckov's builder view sits high over the lot (ours: the whole vault in frame) */
export function placeBuildCamera(dt: number) {
  const d = G.stage.cam.dist;
  G.stage.cam.dist = 50;
  G.stage.setFov();
  G.stage.place(bm.camFocus, dt, G.time);
  G.stage.cam.dist = d;
}

/** M moves and X / Delete packs up the selected facility (keys the shared Intent doesn't carry). Called once by main.ts
 *  at boot, in its fixed order (it used to run when this module loaded) */
export function initBaseBuild() {
  // M moves and X / Delete packs up the selected facility (keys the shared Intent doesn't carry)
  addEventListener("keydown", (e) => {
    if (bm.mode !== "browse" || !bm.selected || G.scene !== "bunker") return;
    const k = e.key.toLowerCase();
    if (k === "m") startMove();
    else if (k === "x" || k === "delete") packSelected();
  });
}
