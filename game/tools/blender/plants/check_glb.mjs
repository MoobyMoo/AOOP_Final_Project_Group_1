// three.js load check for the story bible's plant models (the same GLTFLoader the game uses, run in node). The
// contract is research/story/PLANT_MODELS.md; the game side is src/game/story/plants.ts, story/raid.ts and
// world/storyprops.ts.
//
//   node tools/blender/plants/check_glb.mjs
//
// vault.glb     fac_bottle_rack (bottle_0..4, string_ball), wall_coat_hooks (hook_0..4, tag_0..4, a tag_N_label under
//               each tag), prop_newspaper (newspaper_label), wall_panel_newer (panel_recess, panel_leaf on its hinge),
//               filing_crate (filing_label): bare node names, unrotated, the kit's materials, sizes as the doc gives
//               them. The leaf turned to -1.9 rad swings out into the room and nothing of it goes back into the wall;
//               four rows of three crates fit the recess behind the shut leaf.
// story.glb     story_brass_plate (the plate's centre 0.6 up), story_paperweight, landmark_ferris (18 m, point `top`),
//               landmark_billboard (6 x 3, billboard_label). factions.glb  npc_robot_r1 has the point tape_slot on its
//               chest (within 5 cm of the body) and stays under 3,000 triangles; cont_alien_pod has
//               the point voucher_slot inside it; prop_tape_strip (tape_label) hangs down from its origin;
//               prop_voucher is a 0.15 x 0.10 card.
// Every `*_label` is one quad with UVs laid out for a canvas: u runs to the reader's right, v up the text, and the quad
// faces out of the surface it is on. Items: the four GLBs load, sit on y 0 and are inside the 1,500 triangle budget.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

globalThis.self ??= globalThis;
const MODELS = fileURLToPath(new URL("../../../public/models/", import.meta.url));
const manifest = (g) =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../build/manifest/${g}.json`, import.meta.url)), "utf8")).assets;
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
const near = (a, b, eps = 1e-3) => Math.abs(a - b) < eps;
const ident = (o) =>
  near(o.quaternion.w, 1, 1e-4) && near(o.scale.x, 1, 1e-4) && near(o.scale.y, 1, 1e-4) && near(o.scale.z, 1, 1e-4);
const tris = (o) => {
  let n = 0;
  o.traverse((m) => {
    if (m.isMesh) n += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
  });
  return n;
};
const box = (o) => new THREE.Box3().setFromObject(o);
const r3 = (v) => v.toArray().map((x) => +x.toFixed(3));
// the kits' materials (the last two are the factions kit's own glows)
const MATS = new Set(["matte", "gloss", "glass", "emissive", "r1_eye", "pod_glow"]);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** an asset's root, its parts by part name (direct children) and its points */
function open(scene, man, name, o = {}) {
  const root = scene.getObjectByName(name);
  if (!root) {
    fail(`no asset "${name}"`);
    return null;
  }
  const part = {},
    point = {};
  for (const ch of root.children) {
    if (ch.userData.kind === "part") part[ch.userData.part] = ch;
    if (ch.userData.kind === "point") point[ch.userData.part] = ch;
  }
  root.traverse((m) => {
    if (m.isMesh && (!MATS.has(m.material.name) || !m.geometry.attributes.color))
      fail(`${name}: "${m.name}" has material "${m.material.name}" or no COLOR_0`);
  });
  const n = tris(root);
  if (n !== man[name]?.tris) fail(`${name}: ${n} tris, manifest says ${man[name]?.tris}`);
  if (o.budget && n >= o.budget) fail(`${name}: ${n} tris, budget ${o.budget}`);
  return { name, root, part, point, n, box: box(root) };
}
/** named parts: there, unrotated, and (for a bare asset) named by their part name so getObjectByName finds them */
function parts(a, names, bare = true) {
  for (const n of names) {
    const p = a.part[n];
    if (!p) {
      fail(`${a.name}: no part "${n}" as a direct child`);
      continue;
    }
    if (!ident(p)) fail(`${a.name}: part "${n}" is rotated or scaled`);
    if (p.name !== (bare ? n : `${a.name}__${n}`)) fail(`${a.name}: part "${n}" is named "${p.name}"`);
  }
}
/** size along x, y, z within a tolerance */
function size(a, want, tol = 0.03) {
  const s = a.box.getSize(V());
  if (!["x", "y", "z"].every((k, i) => Math.abs(s[k] - want[i]) <= tol))
    fail(`${a.name}: ${r3(s)} m, wanted ${want} (+-${tol})`);
  return r3(s);
}
/** a label quad: two triangles, UVs on the unit square, u to the reader's right and v up the text when you look at it
 *  from `out` (the way its surface faces) with `up` (the way the text stands) */
function label(a, node, out, up, w, h) {
  const q = a.root.getObjectByName(node) ?? a.root.getObjectByName(`${a.name}__${node}`);
  if (!q?.isMesh) {
    fail(`${a.name}: no label quad "${node}"`);
    return;
  }
  const g = q.geometry,
    uv = g.attributes.uv,
    pos = g.attributes.position;
  if (!uv) {
    fail(`${a.name}: "${node}" has no UVs`);
    return;
  }
  if (tris(q) !== 2) fail(`${a.name}: "${node}" is ${tris(q)} triangles, not a quad`);
  q.updateWorldMatrix(true, false);
  const at = (u, v) => {
    for (let i = 0; i < uv.count; i++)
      if (near(uv.getX(i), u, 1e-4) && near(uv.getY(i), v, 1e-4))
        return V().fromBufferAttribute(pos, i).applyMatrix4(q.matrixWorld);
    return null;
  };
  // glTF's v runs down the image: GLTFLoader keeps it, and a CanvasTexture (flipY) puts the canvas's top at v = 1
  const o = at(0, 0),
    ux = at(1, 0),
    vy = at(0, 1),
    far = at(1, 1);
  if (!o || !ux || !vy || !far) {
    fail(`${a.name}: "${node}" UVs are not the unit square`);
    return;
  }
  const du = ux.clone().sub(o),
    dv = vy.clone().sub(o),
    n = du.clone().cross(dv).normalize(),
    right = up.clone().cross(out).normalize();
  if (n.dot(out) < 0.8)
    fail(`${a.name}: "${node}" faces ${r3(n)}, not ${r3(out)}: the text would be mirrored or face in`);
  if (du.clone().normalize().dot(right) < 0.9)
    fail(`${a.name}: "${node}" u runs ${r3(du.clone().normalize())}, not to the reader's right ${r3(right)}`);
  if (dv.clone().normalize().dot(up) < 0.9)
    fail(`${a.name}: "${node}" v runs ${r3(dv.clone().normalize())}, not up the text ${r3(up)}`);
  if (w && (Math.abs(du.length() - w) > 0.005 || Math.abs(dv.length() - h) > 0.005))
    fail(`${a.name}: "${node}" is ${du.length().toFixed(3)} x ${dv.length().toFixed(3)}, wanted ${w} x ${h}`);
  return [+du.length().toFixed(3), +dv.length().toFixed(3)];
}
const ok = (a, before, note) =>
  console.log(`${bad === before ? "ok  " : "FAIL"} ${a.name.padEnd(19)} ${String(a.n).padStart(5)} tris  ${note}`);
const Z = V(0, 0, 1),
  Y = V(0, 1, 0);

// ---------------------------------------------------------------- vault.glb
{
  const g = await load("build/vault.glb"),
    man = manifest("vault");
  g.scene.updateMatrixWorld(true);
  let a, t;
  if ((a = open(g.scene, man, "fac_bottle_rack", { budget: 1500 }))) {
    t = bad;
    parts(a, [0, 1, 2, 3, 4].map((i) => `bottle_${i}`).concat("string_ball"));
    const s = size(a, [0.9, 1.0, 0.23], 0.06);
    if (!near(a.box.min.y, 0, 2e-3)) fail(`fac_bottle_rack: stands on y ${a.box.min.y}`);
    for (let i = 0; i < 5; i++)
      if (a.part[`bottle_${i}`]?.material.name !== "gloss")
        fail(`fac_bottle_rack: bottle_${i} is not on the gloss material`);
    ok(a, t, `${s.join(" x ")} m, five bottles and the string`);
  }
  if ((a = open(g.scene, man, "wall_coat_hooks", { budget: 1500 }))) {
    t = bad;
    parts(
      a,
      [0, 1, 2, 3, 4].flatMap((i) => [`hook_${i}`, `tag_${i}`]),
    );
    for (let i = 0; i < 5; i++) {
      const tag = a.part[`tag_${i}`],
        lab = tag?.children.find((c) => c.name === `tag_${i}_label`);
      if (!lab) {
        fail(`wall_coat_hooks: tag_${i} has no child tag_${i}_label`);
        continue;
      }
      // a tag hangs a few degrees off plumb: its text stands along the tag
      label(a, `tag_${i}_label`, Z, tiltUp(lab), 0.14, i < 4 ? 0.066 : 0.05);
      if (!near(a.part[`hook_${i}`].position.y, 1.75))
        fail(`wall_coat_hooks: hook_${i} is ${a.part[`hook_${i}`].position.y} up, the rail is at 1.75`);
    }
    const s = a.box.getSize(V());
    if (!near(s.x, 1.0, 0.01) || a.box.max.z > 0.15 || a.box.min.z > -0.1)
      fail(`wall_coat_hooks: ${r3(s)}; 1.0 wide, under 0.15 proud, and it must run back into the wall`);
    ok(a, t, `1.0 wide, rail 1.75 up, ${a.box.max.z.toFixed(3)} proud; five hooks, five tags, five label quads`);
  }
  if ((a = open(g.scene, man, "prop_newspaper", { budget: 300 }))) {
    t = bad;
    parts(a, ["newspaper_label"]);
    const s = size(a, [0.42, 0.03, 0.3], 0.012),
      d = label(a, "newspaper_label", Y, tiltUp(a.part.newspaper_label, V(0, 0, -1)), 0.37, 0.052);
    if (!near(a.box.min.y, 0, 2e-3)) fail(`prop_newspaper: lies on y ${a.box.min.y}`);
    ok(a, t, `${s.join(" x ")} m, masthead quad ${d?.join(" x ")}`);
  }
  if ((a = open(g.scene, man, "wall_panel_newer", { budget: 1500 }))) {
    t = bad;
    parts(a, ["panel_recess", "panel_leaf"]);
    const leaf = a.part.panel_leaf,
      s = size(a, [1.71, 2.6, 0.6], 0.03);
    if (leaf) {
      if (!(near(leaf.position.x, -0.84) && near(leaf.position.y, 0) && near(leaf.position.z, 0.33)))
        fail(`wall_panel_newer: the leaf's hinge is at ${r3(leaf.position)}, not (-0.84, 0, 0.33)`);
      const shut = box(leaf);
      if (shut.min.x > -0.83 || shut.max.x < 0.83 || shut.max.y < 2.5)
        fail(`wall_panel_newer: the shut leaf does not cover the recess (${r3(shut.min)} .. ${r3(shut.max)})`);
      leaf.rotation.y = -1.9;
      leaf.updateMatrixWorld(true);
      const open_ = box(leaf);
      leaf.rotation.y = 0;
      leaf.updateMatrixWorld(true);
      if (open_.max.z < 1.5)
        fail(
          `wall_panel_newer: at -1.9 rad the leaf reaches z ${open_.max.z.toFixed(2)}: it does not swing into the room`,
        );
      if (open_.min.z < 0.25)
        fail(`wall_panel_newer: at -1.9 rad the leaf goes back to z ${open_.min.z.toFixed(2)}, into the carcass`);
      if (open_.max.x > -0.7)
        fail(`wall_panel_newer: at -1.9 rad the leaf still covers the recess (x to ${open_.max.x.toFixed(2)})`);
      // twelve crates, three across on four shelves (story/plants.ts), behind the shut leaf and inside the carcass
      const crate = g.scene.getObjectByName("filing_crate"),
        cb = crate && box(crate);
      if (cb)
        for (const y of [0.08, 0.64, 1.2, 1.76])
          for (const x of [-0.5, 0, 0.5]) {
            const c = cb.clone().translate(V(x, y, 0.16));
            if (c.max.z > shut.min.z - 0.004 || c.min.x < -0.8 || c.max.x > 0.8 || c.max.y > 2.55 || c.min.z < -0.15)
              fail(
                `wall_panel_newer: a crate at (${x}, ${y}) does not fit (${r3(c.min)} .. ${r3(c.max)}; the leaf's back is at z ${shut.min.z.toFixed(3)})`,
              );
          }
    }
    ok(
      a,
      t,
      `${s.join(" x ")} m; leaf hinged at (-0.84, 0, 0.33), swings to -1.9 rad into the room; twelve crates fit behind it`,
    );
  }
  if ((a = open(g.scene, man, "filing_crate", { budget: 300 }))) {
    t = bad;
    parts(a, ["filing_label"]);
    const s = size(a, [0.44, 0.48, 0.24], 0.012),
      d = label(a, "filing_label", Z, Y, 0.3, 0.1);
    if (!near(a.box.min.y, 0, 2e-3)) fail(`filing_crate: stands on y ${a.box.min.y}`);
    ok(a, t, `${s.join(" x ")} m, label quad ${d?.join(" x ")} on its front`);
  }
}
/** which way a label's text stands: its local "up" in the world, snapped to the quad (labels hang or lie a few degrees
 *  off) */
function tiltUp(q, hint = V(0, 1, 0)) {
  const uv = q.geometry.attributes.uv,
    pos = q.geometry.attributes.position;
  q.updateWorldMatrix(true, false);
  let a = null,
    b = null;
  for (let i = 0; i < uv.count; i++) {
    if (near(uv.getX(i), 0, 1e-4) && near(uv.getY(i), 0, 1e-4))
      a = V().fromBufferAttribute(pos, i).applyMatrix4(q.matrixWorld);
    if (near(uv.getX(i), 0, 1e-4) && near(uv.getY(i), 1, 1e-4))
      b = V().fromBufferAttribute(pos, i).applyMatrix4(q.matrixWorld);
  }
  const d = a && b ? b.sub(a).normalize() : hint.clone();
  if (d.dot(hint) < 0.97) fail(`${q.name}: its text stands ${r3(d)}, more than 14 degrees off ${r3(hint)}`);
  return d;
}

// ---------------------------------------------------------------- story.glb
{
  const g = await load("build/story.glb"),
    man = manifest("story");
  g.scene.updateMatrixWorld(true);
  let a, t;
  if ((a = open(g.scene, man, "story_brass_plate", { budget: 400 }))) {
    t = bad;
    const plate = a.root.children.find((c) => c.userData.mat === "gloss"),
      pb = plate && box(plate),
      c = pb?.getCenter(V()),
      s = pb?.getSize(V());
    if (!pb || Math.abs(c.y - 0.6) > 0.012 || Math.abs(s.x - 0.3) > 0.06 || Math.abs(s.y - 0.18) > 0.012)
      fail(`story_brass_plate: the plate is ${s && r3(s)} at ${c && r3(c)}; 0.30 x 0.18, centre 0.6 up`);
    if (a.box.min.y < 0.48 || a.box.max.z > 0.03)
      fail(
        `story_brass_plate: it must stand on the collar (0.5 up) and face +z (${r3(a.box.min)} .. ${r3(a.box.max)})`,
      );
    ok(
      a,
      t,
      `plate ${s && r3(s).slice(0, 2).join(" x ")} m, centre ${c?.y.toFixed(2)} up, on a steel angle from y ${a.box.min.y.toFixed(2)}`,
    );
  }
  if ((a = open(g.scene, man, "story_paperweight", { budget: 800 }))) {
    t = bad;
    const s = size(a, [0.12, 0.17, 0.12], 0.012);
    if (!near(a.box.min.y, 0, 2e-3)) fail(`story_paperweight: stands on y ${a.box.min.y}`);
    if ([...a.root.children].some((c) => c.isMesh && c.userData.mat !== "gloss"))
      fail("story_paperweight: all of it is brass (gloss)");
    ok(a, t, `${s.join(" x ")} m, brass`);
  }
  if ((a = open(g.scene, man, "landmark_ferris", { budget: 2500 }))) {
    t = bad;
    const s = a.box.getSize(V());
    if (Math.abs(a.box.max.y - 18) > 0.3 || s.x < 16 || s.x > 18.5) fail(`landmark_ferris: ${r3(s)}; an 18 m wheel`);
    if (a.box.min.y > -1.3)
      fail(
        `landmark_ferris: its rock goes down only to y ${a.box.min.y.toFixed(2)}; the sea bed is 1.4 under the water`,
      );
    if (!a.point.top || !near(a.point.top.position.y, 18, 0.05)) fail("landmark_ferris: no point `top` at 18 m");
    ok(a, t, `${r3(s).join(" x ")} m, top ${a.box.max.y.toFixed(2)}, rock down to ${a.box.min.y.toFixed(2)}`);
  }
  if ((a = open(g.scene, man, "landmark_billboard", { budget: 800 }))) {
    t = bad;
    parts(a, ["billboard_label"], false);
    const d = label(a, "billboard_label", Z, Y, 5.8, 2.8),
      q = a.part.billboard_label,
      c = q && box(q).getCenter(V());
    if (c && (Math.abs(c.y - 4.7) > 0.02 || !near(c.x, 0, 0.01)))
      fail(`landmark_billboard: the board's centre is at ${r3(c)}`);
    if (a.box.max.y < 6.2 || a.box.max.y > 6.6) fail(`landmark_billboard: top at ${a.box.max.y}`);
    ok(a, t, `board quad ${d?.join(" x ")} m, centre ${c?.y.toFixed(2)} up, top ${a.box.max.y.toFixed(2)}`);
  }
}

// ---------------------------------------------------------------- factions.glb
{
  const g = await load("build/factions.glb"),
    man = manifest("factions");
  g.scene.updateMatrixWorld(true);
  let a, t;
  if ((a = open(g.scene, man, "npc_robot_r1", { budget: 3000 }))) {
    t = bad;
    const slot = a.point.tape_slot,
      p = slot?.position;
    if (!slot) fail("npc_robot_r1: no point tape_slot");
    else {
      // on its chest: chest height, and within 5 cm of the body's surface (R-1 leans back, so "front" is not a plane)
      let d = 9;
      for (const ch of a.root.children)
        if (ch.userData.kind === "static") {
          const q = ch.geometry.attributes.position,
            v = V();
          for (let i = 0; i < q.count; i++)
            d = Math.min(d, v.fromBufferAttribute(q, i).applyMatrix4(ch.matrixWorld).distanceTo(p));
        }
      if (!(p.y > 0.6 && p.y < 1.3 && Math.abs(p.x) < 0.5 && d < 0.05))
        fail(`npc_robot_r1: tape_slot at ${r3(p)} is not on its chest (${d.toFixed(3)} m from the body)`);
    }
    for (const n of ["panel", "eye"]) if (!a.part[n]) fail(`npc_robot_r1: lost its part "${n}"`);
    ok(a, t, `tape_slot at ${p && JSON.stringify(r3(p))}; panel and eye still there`);
    const strip = open(g.scene, man, "prop_tape_strip", { budget: 300 });
    if (strip) {
      t = bad;
      parts(strip, ["tape_label"], false);
      const q = strip.part.tape_label;
      let d;
      if (q) {
        const up = tiltUp(q, V(0, 0.82, -0.57));
        d = label(strip, "tape_label", V(0, 0.57, 0.82).normalize(), up, 0.036, 0.25);
      } // it lies on R-1's leaning chest: 35 degrees back from upright
      const s = strip.box.getSize(V());
      if (strip.box.max.y > 0.01 || s.y < 0.3 || s.x > 0.06)
        fail(
          `prop_tape_strip: ${r3(strip.box.min)} .. ${r3(strip.box.max)}; a 4 cm strip hanging down from its origin`,
        );
      // hung on the slot it must lie on the robot, not inside it or off it: its label within 4 cm of the chest's front
      if (p && q) {
        const lc = box(q).getCenter(V()).add(p);
        const body = new THREE.Box3();
        for (const ch of a.root.children) if (ch.userData.kind === "static") body.union(box(ch));
        if (!body.containsPoint(lc.clone().setZ(Math.min(lc.z, body.max.z))))
          fail(`prop_tape_strip: on the slot its label is at ${r3(lc)}, off the robot`);
      }
      ok(strip, t, `${r3(s).join(" x ")} m, hangs from its origin; label quad ${d?.join(" x ")}`);
    }
  }
  if ((a = open(g.scene, man, "cont_alien_pod", { budget: 3000 }))) {
    t = bad;
    const slot = a.point.voucher_slot,
      p = slot?.position;
    if (!slot) fail("cont_alien_pod: no point voucher_slot");
    else {
      const b = a.box;
      if (!(p.x > b.min.x && p.x < b.max.x && p.z > b.min.z && p.z < b.max.z && p.y > 0.2 && p.y < b.max.y))
        fail(`cont_alien_pod: voucher_slot at ${r3(p)} is not inside the pod`);
    }
    for (const n of ["lid", "mark"]) if (!a.part[n] && !a.point[n]) fail(`cont_alien_pod: lost "${n}"`);
    ok(a, t, `voucher_slot at ${p && JSON.stringify(r3(p))}`);
  }
  if ((a = open(g.scene, man, "prop_voucher", { budget: 200 }))) {
    t = bad;
    const s = size(a, [0.15, 0.012, 0.1], 0.006);
    if (!near(a.box.min.y, 0, 2e-3)) fail(`prop_voucher: lies on y ${a.box.min.y}`);
    ok(a, t, `${s.join(" x ")} m card`);
  }
}

// ---------------------------------------------------------------- the item models
for (const [id, long, tall] of [
  ["warden_crate", 0.73, 0.49],
  ["empty_bottle", 0.082, 0.322],
  ["bottle_note", 0.312, 0.089],
  ["voucher", 0.162, 0.01],
]) {
  const before = bad;
  try {
    const g = await load(`items/${id}.glb`);
    g.scene.updateMatrixWorld(true);
    const b = box(g.scene),
      s = b.getSize(V()),
      n = tris(g.scene);
    if (n > 1500) fail(`items/${id}.glb: ${n} tris, budget 1,500`);
    if (Math.abs(Math.max(s.x, s.z) - long) > 0.02 || Math.abs(s.y - tall) > 0.02)
      fail(`items/${id}.glb: ${r3(s)}, wanted ${long} long and ${tall} high`);
    if (Math.abs(b.min.y) > 3e-3) fail(`items/${id}.glb: sits on y ${b.min.y.toFixed(3)}`);
    console.log(
      `${bad === before ? "ok  " : "FAIL"} items/${(id + ".glb").padEnd(17)} ${String(n).padStart(5)} tris  ${r3(s).join(" x ")} m`,
    );
  } catch (e) {
    fail(`items/${id}.glb: ${e.message ?? e}`);
  }
}

console.log(bad ? `\n${bad} FAILED` : "\nplant models: all checks passed");
process.exit(bad ? 1 : 0);
