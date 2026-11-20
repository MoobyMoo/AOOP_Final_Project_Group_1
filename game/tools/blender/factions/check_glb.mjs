// three.js load check for the Factions v0.2 assets (the same GLTFLoader the game uses, run in node).
//
//   node tools/blender/factions/check_glb.mjs
//
// Every node and material name the game code is told to look for must resolve after three.js has loaded the files:
//   public/models/wearables.glb        tricorn, pirate_bandana, pirate_coat, cutlass (+ the gorilla's pirate_bandana_g,
//                                      eyepatch_g, and the eyepatch that was already there): one node each at the
//                                      identity, region + AO in the UV channel, the gorilla fit in the node's extras
//   public/models/build/factions.glb   prop_longboat, cont_treasure, npc_robot_r1, prop_saucer, cont_alien_pod,
//                                      prop_rum_ship: the parts and points below, the named materials, and every hinge
//                                      opening the right way under the standard lid rotation (rotation.x =
//                                      CRATE_LID_OPEN). The story plants' prop_tape_strip and prop_voucher ride in the
//                                      same file
//   public/models/guns/zapper.glb      the coil on `zap_glow`, the cell `mag` (check_guns.mjs holds the rest)
// Triangle counts are held to tools/blender/build/manifest/factions.json and the budgets. Exits non-zero on a failure.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

globalThis.self ??= globalThis;
globalThis.createImageBitmap ??= async () => ({ width: 32, height: 32, close() {} }); // node has no image decoder

const MODELS = fileURLToPath(new URL("../../../public/models/", import.meta.url));
const MAN = JSON.parse(
  readFileSync(fileURLToPath(new URL("../build/manifest/factions.json", import.meta.url)), "utf8"),
).assets;
const load = (file) =>
  new Promise((ok, bad) => {
    const b = readFileSync(MODELS + file);
    new GLTFLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), "", ok, bad);
  });
let bad = 0;
const fail = (msg) => {
  console.error("FAIL", msg);
  bad++;
};
const near = (a, b, eps = 1e-5) => Math.abs(a - b) < eps;
const ident = (o) => near(o.quaternion.w, 1) && near(o.scale.x, 1) && near(o.scale.y, 1) && near(o.scale.z, 1);
const tris = (o) => {
  let n = 0;
  o.traverse((m) => {
    if (m.isMesh) n += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
  });
  return n;
};
const mats = (o) => {
  const s = new Set();
  o.traverse((m) => {
    if (m.isMesh) s.add(m.material.name);
  });
  return [...s].sort();
};
const lit = (m) => (m.emissive?.getHex() ?? 0) > 0;
const r3 = (v) => v.toArray().map((x) => +x.toFixed(3));
const CRATE_LID_OPEN = -1.9; // src/game/world/kit_build.ts

// ---------------------------------------------------------------- wearables
{
  const g = await load("wearables.glb");
  const WEAR = {
    tricorn: { slot: "head", max: 900, gorilla: { scale: 1.3 } },
    pirate_bandana: { slot: "head", max: 900, gorilla: { mesh: "pirate_bandana_g" } },
    pirate_coat: { slot: "body", max: 1500 },
    cutlass: { slot: "hand", max: 500, gorilla: { scale: 2.2, rotX: -70 } },
    pirate_bandana_g: { slot: "head", max: 900, gorilla: { rig: "gorilla" } },
    eyepatch_g: { slot: "face", max: 400, gorilla: { rig: "gorilla" } },
    eyepatch: { slot: "face", max: 400 },
  };
  for (const [id, want] of Object.entries(WEAR)) {
    const o = g.scene.getObjectByName(id);
    if (!o) {
      fail(`wearables.glb: no node "${id}"`);
      continue;
    }
    if (o.parent !== g.scene) fail(`${id}: not a root node`);
    if (!ident(o) || o.position.length() > 1e-6)
      fail(`${id}: not at the identity (a wearable is authored in socket space)`);
    const names = mats(o);
    if (!names.length || names.some((n) => !/^bv_(matte|gloss)$/.test(n)))
      fail(`${id}: materials ${names} (the rig knows bv_matte and bv_gloss)`);
    o.traverse((m) => {
      if (m.isMesh && !(m.geometry.attributes.uv && m.geometry.attributes.normal))
        fail(`${id}: a mesh has no uv (region + AO) or no normal`);
    });
    const n = tris(o);
    if (n >= want.max) fail(`${id}: ${n} tris, budget ${want.max}`);
    const fit = o.userData.gorilla;
    if (want.gorilla && JSON.stringify(fit) !== JSON.stringify(want.gorilla))
      fail(`${id}: extras.gorilla is ${JSON.stringify(fit)}, expected ${JSON.stringify(want.gorilla)}`);
    if (want.gorilla && o.userData.slot !== want.slot) fail(`${id}: extras.slot is ${o.userData.slot}`);
    const box = new THREE.Box3().setFromObject(o);
    console.log(
      `ok   ${id.padEnd(18)} ${want.slot.padEnd(5)} ${String(n).padStart(5)} tris  ${names.join("+").padEnd(18)} box ${JSON.stringify(r3(box.min))} .. ${JSON.stringify(r3(box.max))}${fit ? "  gorilla " + JSON.stringify(fit) : ""}`,
    );
  }
}

// ---------------------------------------------------------------- the kit group
{
  const g = await load("build/factions.glb");
  // asset -> parts (name: material), points, hinged part, budget
  const KIT = {
    prop_longboat: {
      parts: { flag: "matte" },
      points: ["seat0", "seat1", "seat2", "seat3", "chest", "land", "stern"],
      max: 2500,
      extras: ["pitch", "heel", "length", "beam", "draft"],
    },
    cont_treasure: { parts: { lid: "matte" }, points: ["mark"], hinge: "lid", max: 1800 },
    npc_robot_r1: {
      parts: { panel: "matte", eye: "r1_eye" },
      points: ["mark", "tape_slot"],
      hinge: "panel",
      max: 3000,
      extras: ["eyeOn"],
    },
    prop_saucer: { parts: { lights: "saucer_glow" }, points: ["pod", "smoke", "light"], max: 2500 },
    cont_alien_pod: {
      parts: { lid: "matte", glow: "pod_glow" },
      points: ["mark", "voucher_slot"],
      hinge: "lid",
      max: 1800,
    },
    // the ship at anchor (build/rum_ship.py): its size, origin and nodes are held by build/check_pieces.mjs too
    prop_rum_ship: {
      parts: { flag: "matte", sail: "matte", anchor_line: "matte", ensign: "matte", lantern: "emissive" },
      points: ["gangplank", "helm"],
      max: 3501,
      extras: ["deck", "length", "beam", "draft"],
    },
  };
  g.scene.updateMatrixWorld(true);
  for (const [name, want] of Object.entries(KIT)) {
    const root = g.scene.getObjectByName(name);
    if (!root) {
      fail(`factions.glb: no asset "${name}"`);
      continue;
    }
    const u = root.userData,
      before = bad;
    if (u.asset !== name || root.parent !== g.scene) fail(`${name}: not a root asset node`);
    if (!ident(root) || root.position.length() > 1e-6) fail(`${name}: the root is not at the identity`);
    for (const k of want.extras ?? []) if (u[k] === undefined) fail(`${name}: no extra "${k}"`);
    const byPart = {};
    for (const ch of root.children) if (ch.userData.part) byPart[ch.userData.part] = ch;
    if (!root.children.some((c) => c.userData.kind === "static" && c.isMesh)) fail(`${name}: no static mesh`);
    for (const [part, mat] of Object.entries(want.parts)) {
      const o = byPart[part];
      if (!o || o.userData.kind !== "part") {
        fail(`${name}: no part "${part}"`);
        continue;
      }
      if (o.name !== `${name}__${part}` || g.scene.getObjectByName(`${name}__${part}`) !== o)
        fail(`${name}: part node is named "${o.name}"`);
      if (!o.isMesh || o.material.name !== mat)
        fail(`${name}: part "${part}" is on material "${o.material?.name}", expected "${mat}"`);
      if (!ident(o)) fail(`${name}: part "${part}" is rotated or scaled (its axes must be the asset's)`);
      if (!o.geometry.attributes.color) fail(`${name}: part "${part}" has no COLOR_0`);
    }
    for (const p of want.points) {
      const o = byPart[p];
      if (!o || o.userData.kind !== "point" || o.isMesh) fail(`${name}: no point "${p}"`);
    }
    const names = mats(root);
    // which materials glow in the file: pod_glow and saucer_glow do, r1_eye must not (it is switched on by the game)
    root.traverse((m) => {
      if (!m.isMesh) return;
      const n = m.material.name;
      if (/_glow$/.test(n) && !(lit(m.material) && m.userData.mat === "emissive"))
        fail(`${name}: "${n}" is not emissive`);
      if (n === "r1_eye" && (lit(m.material) || m.userData.mat !== "matte"))
        fail(`${name}: r1_eye must be off in the file`);
    });
    if (name === "cont_alien_pod") {
      const kids = byPart.lid.children.filter((c) => c.isMesh && c.material.name === "pod_glow");
      if (kids.length !== 1)
        fail(`${name}: the lid should carry one pod_glow mesh (the porthole), found ${kids.length}`);
    }
    if (want.hinge) {
      // the standard lid rotation must swing the part up and out to the front (+z in three.js)
      const o = byPart[want.hinge],
        c0 = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
      o.rotation.x = CRATE_LID_OPEN;
      o.updateMatrixWorld(true);
      const c1 = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
      o.rotation.x = 0;
      o.updateMatrixWorld(true);
      if (!(c1.y > c0.y + 0.05))
        fail(`${name}: "${want.hinge}" does not rise when opened (centre ${r3(c0)} -> ${r3(c1)})`);
      // R-1 leans back, so its hatch hangs forward of the hinge already: open, it must stand up and out in front of the
      // hinge, like a bonnet
      if (name === "npc_robot_r1" && !(c1.z > o.position.z + 0.05 && c1.y > o.position.y + 0.05))
        fail(
          `${name}: the panel does not stand out in front of its hinge (${r3(c0)} -> ${r3(c1)}, hinge ${r3(o.position)})`,
        );
      if (name !== "npc_robot_r1" && !(c1.z < c0.z))
        fail(`${name}: the lid does not fall back behind its hinge (${r3(c0)} -> ${r3(c1)})`);
    }
    const n = tris(root);
    if (n !== MAN[name]?.tris || n !== u.tris)
      fail(`${name}: ${n} tris, the manifest says ${MAN[name]?.tris}, the root ${u.tris}`);
    if (n >= want.max) fail(`${name}: ${n} tris, budget ${want.max}`);
    const box = new THREE.Box3().setFromObject(root);
    console.log(
      `${bad === before ? "ok  " : "FAIL"} ${name.padEnd(15)} ${String(n).padStart(5)} tris  parts ${Object.keys(want.parts).join(",").padEnd(11)} points ${want.points.join(",").padEnd(34)} materials ${names.join(",")}  box ${JSON.stringify(r3(box.min))} .. ${JSON.stringify(r3(box.max))}`,
    );
  }
  // the story bible's two riders (tools/blender/plants/check_glb.mjs checks them)
  const STORY = ["prop_tape_strip", "prop_voucher"];
  const extra = g.scene.children.map((c) => c.name).filter((n) => !KIT[n] && !STORY.includes(n));
  if (extra.length) fail(`factions.glb: unexpected roots ${extra}`);
}

// ---------------------------------------------------------------- the Zapper
{
  const g = await load("guns/zapper.glb");
  const root = g.scene.getObjectByName("zapper"),
    coil = g.scene.getObjectByName("coil"),
    mag = g.scene.getObjectByName("mag"),
    flash = g.scene.getObjectByName("muzzle_flash");
  if (!root || !coil || !mag || !flash) fail("zapper.glb: needs zapper, coil, mag and muzzle_flash");
  else {
    if (!coil.isMesh || coil.material.name !== "zap_glow" || !lit(coil.material))
      fail(`zapper: the coil is on "${coil.material?.name}", expected the emissive zap_glow`);
    if (!mag.isMesh || mag.material.name !== "MAT_Kingpin") fail("zapper: mag is not a MAT_Kingpin mesh");
    if (
      root.userData.gunId !== "zapper" ||
      root.userData.gunClass !== "pistol" ||
      root.userData.glow !== "coil" ||
      root.userData.glowMat !== "zap_glow"
    )
      fail(`zapper: root extras ${JSON.stringify(root.userData)}`);
    console.log(
      `ok   zapper             ${tris(root)} tris  materials ${mats(root).join(",")}  extras ${JSON.stringify(root.userData)}`,
    );
  }
}
if (bad) {
  console.error(`${bad} failure(s)`);
  process.exit(1);
}
console.log("all good: the factions assets load in three.js with every name in place");
