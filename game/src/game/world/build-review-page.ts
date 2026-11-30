// The structures review page's scene and self-test (code-health D, split from world/build_review.ts): the stage and
// the URL's options the views share, and the check that every kit builder builds, names its parts and puts its pieces
// on the ground.
import * as THREE from "three";
import { Stage } from "../render/stage";
import { mat } from "../render/shading";
import * as K from "./kit_build";

export const QS = new URLSearchParams(location.search);
export const view = QS.get("view") ?? "lineup";
export const stage = new Stage(
  document.getElementById("game") as HTMLCanvasElement,
  view === "bunker" ? "#2a2420" : "#d9cfa8",
);
export const scene = stage.scene;
export function ground(color: string, size = 160) {
  const g = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat(color, { rough: 0.95, rim: 0 }));
  g.rotation.x = -Math.PI / 2;
  g.receiveShadow = true;
  scene.add(g);
  return g;
}
/** The review page's state: the current view's label. */
export const reviewPage = {
  label: "",
};
/** call every builder once and report what came back (window.selftest; used by the scripted check) */
export function selftest() {
  ground("#c9b384");
  const out: Record<string, { pieces: number; tris: number; parts: string[]; bad: number }> = {};
  const run = (name: string, f: () => K.Built) => {
    const b = f();
    let tris = 0,
      bad = 0;
    for (const p of b.pieces) {
      const a = p.geo.attributes;
      tris += a.position.count / 3;
      if (!a.normal || !a.color || a.color.itemSize !== 3 || p.geo.index) bad++;
      for (let i = 0; i < a.position.array.length; i++)
        if (!Number.isFinite(a.position.array[i])) {
          bad++;
          break;
        }
    }
    out[name] = { pieces: b.pieces.length, tris, parts: Object.keys(b.parts).filter((k) => k !== "root"), bad };
  };
  for (const t of ["wood", "green", "gold"] as const) run(`crate(${t})`, () => K.crate(t, { open: true }));
  for (const [n, f] of Object.entries({
    barrel: K.barrel,
    sack: K.sack,
    bananaStash: K.bananaStash,
    ammoBox: K.ammoBox,
    satchel: K.satchel,
    tent: K.tent,
    tarp: K.tarp,
    bedroll: K.bedroll,
    campfire: K.campfire,
    lantern: K.lantern,
    fence: K.fence,
    gate: K.gate,
    watchtower: K.watchtower,
    well: K.well,
    logBench: K.logBench,
    signpost: K.signpost,
    rubblePile: K.rubblePile,
    ruinFloor: K.ruinFloor,
    ruinSteps: K.ruinSteps,
    pillar: K.pillar,
    brokenWall: K.brokenWall,
    arch: K.arch,
    door: K.door,
    vault: K.vault,
    plinth: K.plinth,
    fusebox: K.fusebox,
    statue: K.statue,
    ferry: K.ferry,
    bomber: K.bomber,
    vat: K.vat,
    tractor: K.tractor,
    audit: K.audit,
    falls: K.falls,
    bottle: K.bottle,
    lemon: K.lemonStand,
    boardwalk: K.boardwalk,
    bridge: K.bridge,
    raft: K.raft,
    hatch: K.hatch,
    supplyDrop: K.supplyDrop,
    bunkerRoom: K.bunkerRoom,
  }))
    run(n, f as () => K.Built);
  for (const t of K.CONTAINER_TYPES) run(`container(${t})`, () => K.container(t, { open: true }));
  run("boomerang", K.boomerang);
  for (const k of ["palisade", "stone", "hull", "rock", "fence"] as const) {
    run(`wallSection(${k})`, () => K.wallSection(k, { length: 6 }));
    if (k !== "fence") run(`wallSection(${k}, breakable)`, () => K.wallSection(k, { length: 6, breakable: true }));
  }
  for (const k of ["camp-well", "cove-cave", "hollow-roots", "back"]) run(`portal(${k})`, () => K.portal(k));
  run("zipline", () => K.zipline(new THREE.Vector3(9, 0, 6), new THREE.Vector3(15, 0, 61)));
  (window as unknown as { selftest: unknown }).selftest = {
    builders: Object.keys(out).length,
    assets: K.buildAssetNames().length,
    bad: Object.entries(out)
      .filter(([, v]) => v.bad || (!v.pieces && !v.parts.length))
      .map(([k]) => k),
    out,
  };
  reviewPage.label = `selftest: ${Object.keys(out).length} builders`;
}
