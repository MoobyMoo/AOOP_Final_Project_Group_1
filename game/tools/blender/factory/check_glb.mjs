// three.js load check for the factory floor and the Fence's props in public/models/build/vault.glb (the same
// GLTFLoader the game uses, run in node). The contract is src/game/home/factory-models.md.
//
//   node tools/blender/factory/check_glb.mjs
//
// Per line (fac_ripen, fac_bottler, fac_scrappress, fac_coupon): every part the game drives is a direct child of the
// asset, unrotated, named <asset>__<part>, with the kit's materials; rollers lie along z with their origin on their
// axle (so rotation.z spins them in place), printing rollers along x; the filler nozzle and the press ram, moved down
// their whole travel, still reach into what they hang from; six tray slots sit inside the tray; the model stays inside
// its footprint and under 2.45 m and under 2,500 triangles. fence_roulette: the rotor's 37 pockets are 18 red, 18
// black and one green. fence_coin: 0.24 across, 0.05 thick, origin at its centre. Plus the eight item GLBs.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

globalThis.self ??= globalThis;
const MODELS = fileURLToPath(new URL("../../../public/models/", import.meta.url));
const MAN = JSON.parse(
  readFileSync(fileURLToPath(new URL("../build/manifest/vault.json", import.meta.url)), "utf8"),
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
const near = (a, b, eps = 1e-4) => Math.abs(a - b) < eps;
const ident = (o) => near(o.quaternion.w, 1) && near(o.scale.x, 1) && near(o.scale.y, 1) && near(o.scale.z, 1);
const tris = (o) => {
  let n = 0;
  o.traverse((m) => {
    if (m.isMesh) n += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
  });
  return n;
};
const box = (o) => new THREE.Box3().setFromObject(o);
const r3 = (v) => v.toArray().map((x) => +x.toFixed(3));
const MATS = new Set(["matte", "gloss", "glass", "emissive"]);

const g = await load("build/vault.glb");
g.scene.updateMatrixWorld(true);
const COMMON = [
  "hopper",
  "conveyor",
  "output_tray",
  "machine",
  "tray_slot0",
  "tray_slot1",
  "tray_slot2",
  "tray_slot3",
  "tray_slot4",
  "tray_slot5",
];
const LINES = {
  fac_ripen: { w: 3, rollers: 6, parts: ["ripening_racks", "heat_lamp"], emissive: ["heat_lamp"] },
  fac_bottler: {
    w: 4,
    rollers: 9,
    parts: ["bottle_line", "filler_nozzle"],
    bob: ["filler_nozzle", 0.08, "bottle_line"],
  },
  fac_scrappress: { w: 3, rollers: 6, parts: ["press_bed", "press_ram"], bob: ["press_ram", 0.22, null] },
  fac_coupon: { w: 3, rollers: 6, parts: ["printer_roller_0", "printer_roller_1", "coupon_stack", "ink_tank"] },
};
for (const [name, want] of Object.entries(LINES)) {
  const root = g.scene.getObjectByName(name),
    before = bad;
  if (!root) {
    fail(`vault.glb: no asset "${name}"`);
    continue;
  }
  const part = {};
  for (const ch of root.children) if (ch.userData.kind === "part") part[ch.userData.part] = ch;
  const names = [...COMMON, ...want.parts, ...Array.from({ length: want.rollers }, (_, i) => `roller_${i}`)];
  for (const n of names) {
    const o = part[n];
    if (!o) {
      fail(`${name}: no part "${n}" as a direct child`);
      continue;
    }
    if (o.name !== `${name}__${n}`) fail(`${name}: part "${n}" is named "${o.name}"`);
    if (!ident(o)) fail(`${name}: part "${n}" is rotated or scaled`);
    o.traverse((m) => {
      if (m.isMesh && (!MATS.has(m.material.name) || !m.geometry.attributes.color))
        fail(`${name}: "${m.name}" has material "${m.material.name}" or no COLOR_0`);
    });
  }
  if (part[`roller_${want.rollers}`]) fail(`${name}: more rollers than the ${want.rollers} expected`);
  for (const n of want.emissive ?? [])
    if (part[n] && part[n].material.name !== "emissive") fail(`${name}: "${n}" is not on the emissive material`);
  // an axle: the part's origin is the centre of its box across the axis, and its long side lies along the axis
  const axle = (n, axis) => {
    const o = part[n];
    if (!o) return;
    const b = box(o),
      c = b.getCenter(new THREE.Vector3()),
      s = b.getSize(new THREE.Vector3()),
      p = o.getWorldPosition(new THREE.Vector3());
    const [u, v] = axis === "z" ? ["x", "y"] : ["y", "z"];
    if (!(near(c[u], p[u], 2e-3) && near(c[v], p[v], 2e-3)))
      fail(`${name}: "${n}" does not turn on its own axle (origin ${r3(p)}, centre ${r3(c)})`);
    if (!(s[axis] > 2.5 * s[u] && Math.abs(s[u] - s[v]) < 0.08 * s[u]))
      fail(`${name}: "${n}" is not a roller along ${axis} (size ${r3(s)})`);
  };
  for (let i = 0; i < want.rollers; i++) axle(`roller_${i}`, "z");
  if (name === "fac_coupon") {
    axle("printer_roller_0", "x");
    axle("printer_roller_1", "x");
  }
  if (want.bob) {
    // at the bottom of its travel the part must still overlap its housing, and not sink into what is under it
    const [n, amp, under] = want.bob,
      o = part[n];
    if (o) {
      const rest = box(o),
        y0 = o.position.y;
      const housing = new THREE.Box3();
      for (const ch of root.children) if (ch.userData.kind === "static") housing.union(box(ch));
      if (under && part[under]) housing.union(box(part[under]));
      if (!(rest.max.y - amp > rest.min.y && rest.max.y - amp > 1.2))
        fail(`${name}: "${n}" travel ${amp} is longer than the part`);
      o.position.y = y0 - amp;
      o.updateMatrixWorld(true);
      const low = box(o);
      o.position.y = y0;
      o.updateMatrixWorld(true);
      if (!low.intersectsBox(housing)) fail(`${name}: "${n}" leaves its housing at the bottom of its travel`);
      if (low.min.y < 0.6) fail(`${name}: "${n}" comes down to y ${low.min.y.toFixed(3)}`);
    }
  }
  const tray = part.output_tray ? box(part.output_tray).expandByScalar(0.02) : null;
  for (let i = 0; i < 6 && tray; i++) {
    const o = part[`tray_slot${i}`];
    if (!o) continue;
    const b = box(o),
      c = b.getCenter(new THREE.Vector3());
    if (!(c.x > tray.min.x && c.x < tray.max.x && c.z > tray.min.z && c.z < tray.max.z && b.min.y > tray.max.y - 0.14))
      fail(`${name}: tray_slot${i} is not in the tray (${r3(c)})`);
  }
  const all = box(root),
    n = tris(root);
  if (all.min.x < -want.w / 2 || all.max.x > want.w / 2 || all.min.z < -1 || all.max.z > 1)
    fail(`${name}: outside its ${want.w} x 2 footprint (${r3(all.min)} .. ${r3(all.max)})`);
  if (all.max.y > 2.45 || all.min.y < -1e-4)
    fail(`${name}: y ${all.min.y.toFixed(3)} .. ${all.max.y.toFixed(3)} (floor 0, under 2.45)`);
  if (n !== MAN[name]?.tris || n >= 2500) fail(`${name}: ${n} tris (manifest ${MAN[name]?.tris}, budget 2,500)`);
  console.log(
    `${bad === before ? "ok  " : "FAIL"} ${name.padEnd(15)} ${String(n).padStart(5)} tris  ${names.length} named parts, ${want.rollers} rollers  box ${JSON.stringify(r3(all.min))} .. ${JSON.stringify(r3(all.max))}`,
  );
}
{
  // the wheel: count the rotor's pocket colours by facet
  const root = g.scene.getObjectByName("fence_roulette"),
    top = root?.children.find((c) => c.userData.part === "roulette_top");
  if (!root || !top) fail("vault.glb: fence_roulette needs the part roulette_top");
  else {
    if (top.name !== "roulette_top" || !ident(top) || !near(top.position.x, 0) || !near(top.position.z, 0))
      fail(
        `fence_roulette: roulette_top must be a bare, unrotated node on the wheel's axis (${top.name}, ${r3(top.position)})`,
      );
    const pos = top.geometry.attributes.position,
      col = top.geometry.attributes.color,
      idx = top.geometry.index,
      seen = new Map();
    for (let t = 0; t < idx.count; t += 3) {
      // pocket floors: level faces between r 0.118 and 0.176
      const v = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(pos, idx.getX(t + k)));
      const c = v[0].clone().add(v[1]).add(v[2]).divideScalar(3),
        r = Math.hypot(c.x, c.z);
      const nrm = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])).normalize();
      if (nrm.y < 0.99 || r < 0.12 || r > 0.175) continue;
      // the rotor's facets are turned half a pocket, so the frets fall on the lines between them
      const k =
          Math.floor((((Math.atan2(-c.z, c.x) - Math.PI / 37 + Math.PI * 4) % (Math.PI * 2)) / (Math.PI * 2)) * 37) %
          37,
        i = idx.getX(t);
      const rgb = [col.getX(i), col.getY(i), col.getZ(i)];
      seen.set(k, rgb[1] > rgb[0] * 1.5 ? "green" : rgb[0] > rgb[1] * 2 ? "red" : "black");
    }
    const count = (c) => [...seen.values()].filter((x) => x === c).length;
    if (seen.size !== 37 || count("red") !== 18 || count("black") !== 18 || count("green") !== 1)
      fail(
        `fence_roulette: pockets ${seen.size}: ${count("red")} red, ${count("black")} black, ${count("green")} green`,
      );
    const b = box(root),
      s = b.getSize(new THREE.Vector3());
    if (!near(b.min.y, 0, 1e-3) || s.x < 0.5 || s.x > 0.62)
      fail(`fence_roulette: stands on y ${b.min.y.toFixed(3)}, ${s.x.toFixed(3)} across`);
    console.log(
      `ok   fence_roulette  ${String(tris(root)).padStart(5)} tris  ${seen.size} pockets: ${count("red")} red, ${count("black")} black, ${count("green")} green; ${s.x.toFixed(2)} m across, rotor node roulette_top at ${JSON.stringify(r3(top.position))}`,
    );
  }
}
{
  const root = g.scene.getObjectByName("fence_coin");
  if (!root) fail("vault.glb: no fence_coin");
  else {
    const b = box(root),
      s = b.getSize(new THREE.Vector3()),
      c = b.getCenter(new THREE.Vector3());
    if (!near(s.x, 0.24, 5e-3) || !near(s.z, 0.24, 5e-3) || s.y < 0.045 || s.y > 0.062)
      fail(`fence_coin: size ${r3(s)} (0.24 across, 0.05 thick)`);
    if (c.length() > 4e-3) fail(`fence_coin: the origin is not its centre (${r3(c)})`);
    if (root.children.some((ch) => ch.userData.kind === "part")) fail("fence_coin: no parts expected");
    console.log(
      `ok   fence_coin      ${String(tris(root)).padStart(5)} tris  ${s.x.toFixed(2)} across, ${s.y.toFixed(3)} thick (ratio ${(s.y / s.x).toFixed(2)}), origin at its centre`,
    );
  }
}
for (const id of [
  "lockbox_fine",
  "lockbox_uncommon",
  "lockbox_rare",
  "lockbox_epic",
  "paper",
  "ink",
  "premium_bunch",
  "machine_parts",
]) {
  try {
    const it = await load(`items/${id}.glb`),
      b = box(it.scene),
      n = tris(it.scene);
    let ok = true;
    it.scene.traverse((m) => {
      if (m.isMesh && !m.geometry.attributes.color) ok = false;
    });
    if (!ok || n > 1500 || !near(b.min.y, 0, 1e-3))
      fail(`items/${id}.glb: ${n} tris, base y ${b.min.y.toFixed(3)}, colour ${ok}`);
    else
      console.log(
        `ok   items/${(id + ".glb").padEnd(22)} ${String(n).padStart(5)} tris  ${JSON.stringify(r3(b.getSize(new THREE.Vector3())))}`,
      );
  } catch (e) {
    fail(`items/${id}.glb: ${e.message}`);
  }
}
if (bad) {
  console.error(`${bad} failure(s)`);
  process.exit(1);
}
console.log("all good: the factory models load in three.js with every name, axle and travel in place");
