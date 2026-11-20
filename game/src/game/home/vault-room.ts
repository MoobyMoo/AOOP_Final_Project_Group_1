// The vault's room (code-health D, split from home/bunker.ts): the starters, the alcoves of who has moved in, the built
// facilities, the stations and the walk-blocked cells (sync), their contact shadows, and the fixtures that show
// progress (the bench's upgrades, Sal's neon, the trophies, the factory trays, the generator's lamps).
import { blob, dynamicDecals, setDecalSurface } from "../world/decals";
import * as THREE from "three";
import { G, V } from "../core/state";
import { save } from "../core/save";
import { itemDef } from "../loot/items";
import { STARTERS, SPAWN, ALCOVES, centreOf, walkBlocked, openAlcoves, powered } from "./facilities";
import { defOf, rotFoot } from "./facilities-place";
import { buildVault, facilityModel, LAMPS } from "./vault-models";
import { makePod, makeBoard } from "./dispatch";
import { grantArrivals } from "../core/quests";
import { syncNpcs } from "../story/vault";
import { stationWaiting } from "../story/vault-arrival";
import { isLine, lineOf, lineState, trayBatches } from "./factory";
import { showTray } from "./factory-models";
import { syncPlants } from "../story/plants";
import { alcoveObjs, bunkerScene, objects, room, stations, trophies } from "./bunker-state";

const rectOf = (def: { w: number; d: number }, x: number, z: number, r: number) => {
  const c = centreOf(def, x, z, r),
    f = rotFoot(def.w, def.d, r);
  return { x0: c.x - f.w / 2, x1: c.x + f.w / 2, z0: c.z - f.d / 2, z1: c.z + f.d / 2 };
};
function placeObj(o: THREE.Object3D, def: { w: number; d: number }, x: number, z: number, r: number) {
  const c = centreOf(def, x, z, r);
  o.position.set(c.x, 0, c.z);
  o.rotation.y = (r * Math.PI) / 2;
}
export function buildRoom() {
  if (room.built) return;
  room.built = true;
  buildVault(bunkerScene);
  bunkerScene.add(trophies);
  for (const s of STARTERS) {
    let o: THREE.Object3D;
    if (s.id === "pod") {
      room.pod = makePod();
      o = room.pod.root;
    } else if (s.id === "board") {
      room.board = makeBoard();
      o = room.board.root;
    } else o = facilityModel(s.id);
    placeObj(o, s, s.x, s.z, s.r);
    o.userData.starter = true;
    bunkerScene.add(o);
  }
}
/** the alcoves' stations: there for who has moved in, hidden until its owner walks up to it */
function syncAlcoves(open: readonly (typeof ALCOVES)[number][]) {
  for (const a of ALCOVES) {
    let o = alcoveObjs.get(a.id);
    if (!open.includes(a)) {
      o?.removeFromParent();
      continue;
    }
    if (!o) {
      o = facilityModel(a.id);
      o.userData.alcove = a.id;
      alcoveObjs.set(a.id, o);
    }
    if (!o.parent) bunkerScene.add(o);
    placeObj(o, a, a.x, a.z, a.r);
    o.visible = !stationWaiting(a.id);
  }
}
/** rebuild the facility objects, the alcoves of who has moved in, stations, collision cells and fixtures */
export function sync() {
  if (grantArrivals(G.save).length) save(G.save); // someone is due to move in (core/quests.ts): their scene plays next
  const open = openAlcoves(G.save);
  syncAlcoves(open);
  const items = G.save.base.items,
    live = new Set(items.map((i) => i.uid));
  for (const [uid, o] of objects)
    if (!live.has(uid)) {
      o.removeFromParent();
      objects.delete(uid);
    }
  for (const it of items) {
    const def = defOf(it.def)!;
    let o = objects.get(it.uid);
    if (!o || o.userData.def !== it.def) {
      o?.removeFromParent();
      o = facilityModel(it.def);
      o.userData.def = it.def;
      objects.set(it.uid, o);
      bunkerScene.add(o);
    }
    placeObj(o, def, it.x, it.z, it.r);
  }
  stations.length = 0;
  for (const s of STARTERS) {
    const c = centreOf(s, s.x, s.z, s.r);
    stations.push({ id: s.station, x: c.x, z: c.z, label: s.label, rect: rectOf(s, s.x, s.z, s.r) });
  }
  for (const a of open) {
    if (stationWaiting(a.id)) continue;
    const c = centreOf(a, a.x, a.z, a.r);
    stations.push({ id: a.station, x: c.x, z: c.z, label: a.label, rect: rectOf(a, a.x, a.z, a.r), npc: a.npc });
  }
  for (const it of items) {
    const d = defOf(it.def)!;
    if (!d.station) continue;
    const c = centreOf(d, it.x, it.z, it.r);
    stations.push({ id: d.station, x: c.x, z: c.z, label: d.label!, rect: rectOf(d, it.x, it.z, it.r), uid: it.uid });
  }
  room.blocked = walkBlocked(G.save);
  refreshFixtures();
  room.board?.refresh(G.save);
  // the cast (story/vault.ts): at their facilities, or free-standing with a talk station
  syncNpcs(bunkerScene, facObj, stations);
  // the story bible's vault plants (story/plants.ts): the panel, hooks, paper, rack
  syncPlants(bunkerScene, facObj, stations);
  contactShades();
}
/** the vault's key and fill (G1.5 council track C: "a modest directional-to-fill contrast"; was 2.2 and 1.2-1.35, which
 *  lit the room evenly so stations sat flat on the tiles). ?vsun= and ?vfill= override */
const VQ = new URLSearchParams(location.search);
export const VAULT_SUN = Number(VQ.get("vsun") ?? 2.8);
export const VAULT_FILL = Number(VQ.get("vfill") ?? 1.0);
const box = new THREE.Box3();
function contactShades() {
  room.shades?.removeFromParent();
  room.shades?.geometry.dispose();
  const list: THREE.Object3D[] = [...objects.values(), ...[...alcoveObjs.values()].filter((o) => o.parent)];
  for (const o of bunkerScene.children) if (o.userData.starter) list.push(o);
  setDecalSurface(() => 0);
  room.shades = dynamicDecals(() => {
    for (const o of list) {
      if (!o.visible) continue;
      box.setFromObject(o);
      if (box.isEmpty() || box.max.y < 0.15) continue;
      const hx = (box.max.x - box.min.x) / 2,
        hz = (box.max.z - box.min.z) / 2;
      if (hx > 6 || hz > 6) continue;
      const cx = (box.max.x + box.min.x) / 2,
        cz = (box.max.z + box.min.z) / 2,
        m = 0.25;
      blob(cx, cz, {
        rx: hx + m,
        rz: hz + m,
        pow: 4,
        k: 0.24,
        core: Math.min(0.9, Math.min(hx / (hx + m), hz / (hz + m))),
      });
    }
  });
  if (room.shades) {
    room.shades.name = "contactShades";
    bunkerScene.add(room.shades);
  }
}
/** a station's scene object: an alcove's (someone moved in) or a built facility's */
export function facObj(id: string) {
  const al = alcoveObjs.get(id);
  if (al?.parent) return al;
  const it = G.save.base.items.find((i) => i.def === id);
  return it ? (objects.get(it.uid) ?? null) : null;
}
export function refreshFixtures() {
  const s = G.save,
    bench = facObj("bench"),
    sal = facObj("sal");
  const show = (o: THREE.Object3D | null, name: string, on: boolean) => {
    const f = o?.getObjectByName(name);
    if (f) f.visible = on;
  };
  show(bench, "fx_mag", s.upgrades.mag > 0);
  show(bench, "fx_pack", s.upgrades.pack > 0);
  show(bench, "fx_heart", s.upgrades.heart > 0);
  show(sal, "neon", s.salMovedIn);
  // the radio desk's lamp glows once the Radio Operator is in (story/vault.ts places him)
  const radio = facObj("radio")?.getObjectByName("radio_lamp");
  if (radio) radio.visible = true;
  // trophies on the wall's shelf slots
  trophies.clear();
  const wall = facObj("trophy");
  if (wall) {
    wall.updateMatrixWorld(true);
    const slots: THREE.Vector3[] = [];
    wall.traverse((o) => {
      if (/^slot\d$/.test(o.name)) slots.push(o.getWorldPosition(new THREE.Vector3()));
    });
    // a hair in front of the shelf back
    const fwd = new THREE.Vector3(Math.sin(wall.rotation.y), 0, Math.cos(wall.rotation.y)).multiplyScalar(0.12);
    s.trophies.forEach((t, i) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: iconTex(itemDef(t).icon) }));
      sp.scale.setScalar(0.55);
      const at = slots[i % Math.max(1, slots.length)] ?? wall.position.clone().setY(1.2);
      sp.position
        .copy(at)
        .add(fwd)
        .setY(at.y + 0.3);
      trophies.add(sp);
    });
  }
  // factory lines: the output tray fills with what's waiting (home/factory-models.ts tray_slot0..5)
  for (const it of s.base.items)
    if (isLine(it.def)) {
      const o = objects.get(it.uid),
        def = lineOf(it.def)!;
      if (o) showTray(o, trayBatches(def, lineState(s, it.def)));
    }
  // the generator switches on the second bank of ceiling lamps
  const on = powered(s);
  for (const l of LAMPS) {
    const live = l.userData.bank === 0 || on;
    l.visible = live;
    (l.userData.bulb as THREE.Mesh).visible = live;
  }
  G.stage.hemi.intensity = on ? VAULT_FILL * 1.12 : VAULT_FILL;
}
function iconTex(icon: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 96;
  const x = c.getContext("2d")!;
  x.font = "72px serif";
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(icon, 48, 52);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** where floating text rises for a facility (its object, or the spawn if it isn't built) */
export const atFac = (id: string, up = 2.4) => {
  const o = facObj(id);
  return o ? o.position.clone().setY(up) : V(SPAWN.x, SPAWN.z, up);
};
