// Review page for the house kit: house.html?view=prefab|all|modules|plantation|colony|landing|selftest
// Same Stage as the game (pitch 55, yaw -30, FOV 24, dist 40; sun elevation 50).
//   id=<prefab>   roof=0 (hide roof + upper: the faded state)   fade=smart (hide roof + only the camera-side uppers)
//   open=1 (doors open)   col=1 (collider + interior outlines)   lights=0 (no lamp lights)   ry=<deg> (turn the
//                         building)   broken=1   merge=1 (mergeUpper)
//   dist=N  fx/fz = focus   t=<cookie time>   names=a,b (modules)   page=N cols=N rows=N cell=N
import * as THREE from "three";
import { U } from "../render/shading";
import { mergePieces } from "./kitutil";
import type { Collider } from "../contracts";
import { preloadCharacters } from "../actors/rig";
import * as H from "./kit_house";
import * as K from "./kit_build";
import { preloadNature } from "./kit_nature";
import { drawColliders, legend, monkey, patch, review, scene, stage } from "./house-review-draw";
import {
  COL,
  OPEN,
  QS,
  ROOF,
  SMART,
  away,
  blob,
  colony,
  focus,
  ground,
  house,
  landing,
  pieces,
  plantation,
  put,
  right,
} from "./house-review-sites";
const view = QS.get("view") ?? "prefab";
if (QS.has("nofog")) scene.fog = null;
stage.sunDir.setFromSphericalCoords(
  1,
  THREE.MathUtils.degToRad(90 - Number(QS.get("sunel") ?? 50)),
  THREE.MathUtils.degToRad(Number(QS.get("sunaz") ?? 160)),
);
U.uTime.value = Number(QS.get("t") ?? -400);
const cam = (r: number, a: number) => right.clone().multiplyScalar(r).addScaledVector(away, a);

function prefab() {
  const id = QS.get("id") ?? "guard_hut",
    yaw = THREE.MathUtils.degToRad(Number(QS.get("ry") ?? 0));
  ground(QS.get("ground") ?? "#a8a565");
  patch("#c2a476", blob(0, 0, 12, 9), 0.01);
  const b = house(id, 0, 0, yaw);
  if (!QS.has("dist")) stage.cam.dist = Math.max(30, Math.min(52, 22 + Math.max(b.size.w, b.size.d) * 1.9));
  if (!QS.has("nomonkey")) {
    monkey(b.size.x - b.size.w / 2 - 1.6, b.size.z + b.size.d / 2 + 1.4, 2.4);
    if (!ROOF || SMART) monkey(b.interiors[0].x + 0.3, b.interiors[0].z + 0.6, 0.6);
  }
  if (!QS.has("fx")) focus.set(b.size.x, 0.8, b.size.z);
  review.label =
    `${b.name} · ${b.tris} tris · ${b.doors.length} doors · ${b.colliders.length} colliders · ${b.lights.length} lights` +
    (COL ? "<br>" + legend() : "");
}
/** the same prefab four ways in one frame: roof on, faded, doors open, colliders */
function states() {
  const id = QS.get("id") ?? "guard_hut";
  ground("#a8a565");
  scene.fog = null;
  const probe = H.building(id),
    w = Math.max(probe.size.w, 6) + 5.5,
    d = Math.max(probe.size.d, 6) + 5.5;
  const at = [cam(-w / 2, d * 0.62), cam(w / 2, d * 0.62), cam(-w / 2, -d * 0.62), cam(w / 2, -d * 0.62)];
  house(id, at[0].x, at[0].z, 0, { roof: true, open: false, col: false });
  house(id, at[1].x, at[1].z, 0, { roof: false, open: false, col: false });
  house(id, at[2].x, at[2].z, 0, { roof: false, open: true, col: false, smart: true });
  house(id, at[3].x, at[3].z, 0, { roof: false, open: true, col: true });
  for (const p of at) monkey(p.x - probe.size.w / 2 - 1.3, p.z + probe.size.d / 2 + 1.2, 2.4);
  if (!QS.has("dist")) stage.cam.dist = 40 + Math.max(w, d) * 2.6;
  review.label = `${probe.name}: roof on · roof + upper hidden · smart fade + doors open · colliders<br>` + legend();
}
function all() {
  ground("#a8a565");
  scene.fog = null;
  const spots: [string, number, number][] = [
    ["guard_hut", -17, 9],
    ["radio_shack", -8, 13],
    ["boathouse", 2, 13],
    ["farmhouse", -9, -4],
    ["barn", 9, -3],
    ["cellblock", 21, 13],
  ];
  for (const [id, r, a] of spots) {
    const p = cam(r, a);
    house(id, p.x, p.z, 0);
    monkey(p.x - 1, p.z + 6.5, 2.6);
  }
  if (!QS.has("dist")) stage.cam.dist = 96;
  review.label = "all six prefabs";
}
function modules() {
  ground("#c9b384");
  let names = H.houseModuleNames();
  const only = QS.get("names"),
    grp = QS.get("group");
  if (only) names = only.split(",");
  else if (grp) names = names.filter((n) => n.startsWith(grp));
  const cell = Number(QS.get("cell") ?? 3.6),
    cols = Number(QS.get("cols") ?? 8),
    rows = Number(QS.get("rows") ?? 4),
    page = Number(QS.get("page") ?? 0);
  const slice = names.slice(page * cols * rows, (page + 1) * cols * rows);
  slice.forEach((n, i) => {
    const c = i % cols,
      r = Math.floor(i / cols),
      p = cam((c - (cols - 1) / 2) * cell, ((rows - 1) / 2 - r) * cell * 1.25);
    const b = H.houseModule(n, { open: OPEN });
    put(b, p.x, p.z);
    if (!ROOF) {
      if (b.parts.roof) b.parts.roof.visible = false;
      if (b.parts.upper) b.parts.upper.visible = false;
    }
    if (COL) drawColliders(H.placeColliders(b.colliders, p.x, p.z));
  });
  monkey(cam((-(cols - 1) / 2 - 0.8) * cell, 0).x, cam((-(cols - 1) / 2 - 0.8) * cell, 0).z);
  review.label = `modules · page ${page} · ${slice.length}/${names.length}: ${slice.join(", ")}`;
}
/** call every builder once and report what came back (window.selftest; used by the scripted check) */
function selftest() {
  ground("#c9b384");
  const out: Record<string, { pieces: number; tris: number; parts: string[]; colliders: number; bad: string[] }> = {};
  const check = (name: string, b: H.Built, cols: Collider[], extra: string[] = []) => {
    let tris = 0;
    const bad = [...extra];
    for (const p of b.pieces) {
      const a = p.geo.attributes;
      tris += a.position.count / 3;
      if (!a.normal || !a.color || a.color.itemSize !== 3 || p.geo.index) bad.push("piece attributes");
      for (let i = 0; i < a.position.array.length; i++)
        if (!Number.isFinite(a.position.array[i])) {
          bad.push("NaN");
          break;
        }
    }
    b.parts.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
    });
    for (const c of cols) {
      const v =
        c.t === "seg" ? [c.ax, c.az, c.bx, c.bz, c.thick] : c.t === "box" ? [c.x, c.z, c.w, c.d] : [c.x, c.z, c.r];
      if (v.some((n) => !Number.isFinite(n)) || typeof c.move !== "boolean" || typeof c.shot !== "boolean")
        bad.push("collider");
    }
    out[name] = {
      pieces: b.pieces.length,
      tris: Math.round(tris),
      parts: Object.keys(b.parts).filter((k) => k !== "root"),
      colliders: cols.length,
      bad,
    };
  };
  for (const id of H.HOUSE_IDS) {
    const b = H.building(id, { open: true }),
      bad: string[] = [];
    if (!b.parts.roof) bad.push("no roof");
    if (!b.parts.upper) bad.push("no upper");
    if (!b.interiors.length) bad.push("no interior");
    if (!b.lights.length) bad.push("no lights");
    for (const d of b.doors) {
      if (!b.parts[d.leaf]) bad.push(`door ${d.id}: no leaf`);
      if (!b.colliders.some((c) => c.id === d.id)) bad.push(`door ${d.id}: no collider`);
    }
    for (const l of b.lights) if (!b.parts[l]) bad.push(`light ${l}`);
    for (const br of b.breakables) {
      if (!b.parts[br.intact] || !b.parts[br.debris] || !b.parts[br.remains]) bad.push(`breakable ${br.id}`);
      if (!b.colliders.some((c) => c.id === br.id)) bad.push(`breakable ${br.id}: no collider`);
    }
    if (H.collidersFor(`building:${id}`).length !== b.colliders.length) bad.push("collidersFor");
    check(`building(${id})`, b, b.colliders, bad);
  }
  for (const n of H.houseModuleNames()) {
    const m = H.houseModule(n, { open: true });
    check(
      `houseModule(${n})`,
      m,
      m.colliders,
      H.collidersFor(`house:${n}`).length !== m.colliders.length ? ["collidersFor"] : [],
    );
  }
  const defs = Object.fromEntries(
    H.HOUSE_IDS.map((id) => {
      const b = H.building(id);
      return [
        id,
        {
          tris: b.tris,
          doors: b.doors.map(
            (d) => `${d.id}${d.breakable ? " (breakable)" : ""}${d.locked ? ` (locked: ${d.locked})` : ""}`,
          ),
          breakables: b.breakables.map((x) => x.id),
          lights: b.lights.length,
          interiors: b.interiors.length,
          colliders: b.colliders.length,
          size: b.size,
        },
      ];
    }),
  );
  (window as unknown as { selftest: unknown }).selftest = {
    builders: Object.keys(out).length,
    assets: H.houseAssetNames().length,
    bad: Object.entries(out)
      .filter(([, v]) => v.bad.length || (!v.pieces && !v.parts.length))
      .map(([k, v]) => `${k}: ${v.bad.join(", ")}`),
    defs,
    out,
  };
  review.label = `selftest: ${Object.keys(out).length} builders`;
}

async function main() {
  await Promise.all([H.preloadHouse(), K.preloadBuild(), preloadNature(), preloadCharacters().catch(() => undefined)]);
  (({ prefab, states, all, modules, plantation, colony, landing, selftest }) as Record<string, () => void>)[view]?.();
  scene.add(mergePieces(pieces));
  let tris = 0;
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.geometry && o.visible)
      tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
  });
  document.getElementById("tag")!.innerHTML = `<b>${view}</b> ${review.label}`;
  document.getElementById("nav")!.innerHTML = [
    ...H.HOUSE_IDS.map((id) => `<a href="?view=states&id=${id}">${id}</a>`),
    ...["all", "modules", "plantation", "colony", "landing"].map((v) => `<a href="?view=${v}">${v}</a>`),
  ].join("");
  void tris;
  let t = 0;
  const loop = () => {
    t += 1 / 60;
    stage.place(focus, 1 / 60, t);
    stage.render(1 / 60);
    (window as unknown as { calls: number }).calls = stage.renderer.info.render.calls;
    requestAnimationFrame(loop);
  };
  loop();
}
main();
