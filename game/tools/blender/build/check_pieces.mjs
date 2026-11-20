// three.js load check for the demo landmarks, the Rum Runners' ship and the Foreman's props (the same GLTFLoader the
// game uses, run in node).
//
//   node tools/blender/build/check_pieces.mjs [landmarks|factions|boss ...]
//
// Per piece: the root is there with its kit extras, every node the game is told to look for resolves by the name the
// kit loader gives it (world/kit_build.ts ingest(): a direct child is renamed to its `part`), each sits on the right
// material, the triangles are inside the budget and match the manifest, the size is what the spec asked for, and the
// origin is where the spec puts it. Exits non-zero on a failure.
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

globalThis.self ??= globalThis;
globalThis.createImageBitmap ??= async () => ({ width: 32, height: 32, close() {} });

const BUILD = fileURLToPath(new URL("../../../public/models/build/", import.meta.url));
const MANIFEST = (g) =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`./manifest/${g}.json`, import.meta.url)), "utf8")).assets;
const load = (file) =>
  new Promise((ok, bad) => {
    const b = readFileSync(BUILD + file);
    new GLTFLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), "", ok, bad);
  });
let bad = 0;
const fail = (msg) => {
  console.error("FAIL", msg);
  bad++;
};
const tris = (o) => {
  let n = 0;
  o.traverse((m) => {
    if (m.isMesh) n += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
  });
  return n;
};

// size: [min, max] per axis in three.js axes (x, y up, z); y0: the lowest point allowed (the origin is on the ground or
// the waterline, footings and keels go under it); nodes: part -> material ("point" for an empty); circles: the level's
// collider (x, z, r ...) that the `col` point must carry, and that everything under 1.8 u must stay inside
const PIECES = {
  landmarks: {
    lighthouse: {
      max: 2500,
      size: { x: [3.0, 3.4], y: [11, 12.4], z: [3.0, 3.4] },
      top: [11, 12],
      nodes: { lamp: "emissive", col: "point" },
      circles: [0, 0, 1.68],
    },
    beacon_tower: {
      max: 2000,
      size: { x: [2.9, 3.6], y: [9, 10], z: [2.9, 3.3] },
      top: [9, 9.7],
      nodes: { fire: "emissive", flag: "matte", col: "point" },
      circles: [-1.35, 1.35, 0.3, -1.35, -1.35, 0.3, 1.35, 1.35, 0.3, 1.35, -1.35, 0.3],
    },
    water_tower: {
      max: 2500,
      size: { x: [4, 4.9], y: [10.8, 11.4], z: [4, 4.9] },
      top: [10.8, 11.1],
      nodes: { col: "point" },
      circles: [-2, 2, 0.32, -2, -2, 0.32, 2, 2, 0.32, 2, -2, 0.32, 1.95, 0, 0.34, -1.55, 0.6, 0.26],
    },
    sos_mast: {
      max: 900,
      size: { x: [1, 5], y: [8, 8.5], z: [1, 3.2] },
      top: [7.8, 8.1],
      nodes: { flag: "matte", col: "point" },
      circles: [0, 0, 0.28],
      flatUnder: 0.25,
    },
  },
  factions: {
    prop_rum_ship: {
      max: 3500,
      size: { x: [4, 5], y: [8, 10.2], z: [14, 16] },
      top: [8, 9],
      nodes: { flag: "matte", sail: "matte", anchor_line: "matte", lantern: "emissive" },
      noCollider: true,
    },
  },
  boss: {
    molasses_drum: { max: 1000, size: { x: [0.8, 1.0], y: [0.95, 1.15], z: [0.8, 1.0] }, nodes: { lid: "matte" } },
    // flat: he stands in it, no collider
    molasses_drum_burst: { max: 1000, size: { x: [1.6, 3.0], y: [0.15, 0.4], z: [1.6, 3.0] }, nodes: {} },
    crate_thrown: { max: 800, size: { x: [1.1, 1.4], y: [0.8, 1.0], z: [0.9, 1.1] }, nodes: { center: "point" } },
    crate_thrown_cracked: {
      max: 1000,
      size: { x: [1.1, 1.6], y: [0.7, 1.05], z: [0.9, 1.3] },
      nodes: { center: "point" },
    },
    crate_debris: { max: 600, size: { x: [1.5, 3.2], y: [0.1, 0.6], z: [1.5, 3.2] }, nodes: {} },
    sandbags_burst: { max: 1400, size: { x: [2.4, 3.4], y: [0.2, 0.55], z: [0.8, 2.0] }, nodes: {} },
    walkie_talkie: { max: 400, size: { x: [0.15, 0.3], y: [0.5, 0.8], z: [0.08, 0.2] }, nodes: {}, y0: -0.25 },
    foreman_ledger: { max: 400, size: { x: [0.3, 0.5], y: [0.05, 0.16], z: [0.4, 0.62] }, nodes: {} },
  },
};

const want = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(PIECES);
for (const group of want) {
  if (!existsSync(BUILD + group + ".glb")) {
    fail(`${group}.glb is missing`);
    continue;
  }
  const g = await load(group + ".glb"),
    man = MANIFEST(group);
  g.scene.updateMatrixWorld(true);
  for (const [id, spec] of Object.entries(PIECES[group])) {
    const root = g.scene.children.find((o) => o.userData.asset === id);
    if (!root) {
      fail(`${group}.glb: no asset "${id}"`);
      continue;
    }
    if (root.position.length() > 1e-6 || Math.abs(root.quaternion.w) < 0.99999)
      fail(`${id}: the root is not at the identity`);
    const n = tris(root);
    if (n > spec.max) fail(`${id}: ${n} triangles, budget ${spec.max}`);
    if (!man[id] || man[id].tris !== n) fail(`${id}: ${n} triangles, the manifest says ${man[id]?.tris}`);
    const box = new THREE.Box3().setFromObject(root),
      size = box.getSize(new THREE.Vector3());
    for (const ax of ["x", "y", "z"])
      if (size[ax] < spec.size[ax][0] || size[ax] > spec.size[ax][1])
        fail(`${id}: ${ax} size ${size[ax].toFixed(2)}, wanted ${spec.size[ax]}`);
    if (spec.top && (box.max.y < spec.top[0] || box.max.y > spec.top[1]))
      fail(`${id}: top at ${box.max.y.toFixed(2)}, wanted ${spec.top}`);
    // every child follows the kit's node contract
    const names = new Map();
    for (const ch of root.children) {
      const kind = ch.userData.kind;
      if (!["static", "part", "point"].includes(kind)) fail(`${id}: child ${ch.name} has kind ${kind}`);
      if (kind === "static") continue;
      names.set(ch.userData.part, ch);
    }
    root.traverse((m) => {
      if (!m.isMesh) return;
      if (!m.geometry.attributes.color) fail(`${id}: ${m.name} has no COLOR_0`);
      if (!m.geometry.attributes.normal) fail(`${id}: ${m.name} has no normals`);
      const mat = m.userData.mat ?? m.parent.userData.mat;
      if (!["matte", "emissive"].includes(mat)) fail(`${id}: ${m.name} is on material ${mat}`);
      if (m.material.transparent || m.material.opacity < 1) fail(`${id}: ${m.name} is transparent`);
    });
    for (const [part, mat] of Object.entries(spec.nodes)) {
      const o = names.get(part);
      if (!o) {
        fail(`${id}: no node "${id}__${part}"`);
        continue;
      }
      if (mat === "point") {
        if (o.userData.kind !== "point") fail(`${id}__${part}: should be an empty`);
        continue;
      }
      let found = false;
      o.traverse((m) => {
        if (m.isMesh && (m.userData.mat ?? "matte") === mat) found = true;
      });
      if (!found) fail(`${id}__${part}: no mesh on ${mat}`);
      if (Math.abs(o.quaternion.w) < 0.99999)
        fail(`${id}__${part}: the node is rotated (the game turns it from the identity)`);
    }
    // the collider: the `col` point carries the level's circles, and nothing under 1.8 u stands outside them
    if (spec.circles) {
      const col = names.get("col"),
        c = col?.userData.circles;
      if (!c || c.length !== spec.circles.length || spec.circles.some((v, i) => Math.abs(v - c[i]) > 1e-3))
        fail(`${id}: col.circles is ${JSON.stringify(c)}`);
      let out = 0,
        worst = 0;
      const v = new THREE.Vector3();
      root.traverse((m) => {
        if (!m.isMesh) return;
        const p = m.geometry.attributes.position;
        for (let i = 0; i < p.count; i++) {
          v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
          // walk-under height; the SOS stones are walk-over
          if (v.y > 1.8 || (spec.flatUnder && v.y < spec.flatUnder)) continue;
          let d = Infinity;
          for (let k = 0; k < spec.circles.length; k += 3)
            d = Math.min(d, Math.hypot(v.x - spec.circles[k], v.z - spec.circles[k + 1]) - spec.circles[k + 2]);
          if (d > 0.012) {
            out++;
            worst = Math.max(worst, d);
          }
        }
      });
      if (out) fail(`${id}: ${out} vertices under 1.8 u stand outside the collider (by up to ${worst.toFixed(3)})`);
    }
    if (box.min.y < (spec.y0 ?? -1.2)) fail(`${id}: lowest point ${box.min.y.toFixed(2)}`);
    console.log(
      `ok   ${id.padEnd(22)} ${String(n).padStart(5)} tris  ${size.x.toFixed(2)} x ${size.z.toFixed(2)} footprint, ${size.y.toFixed(2)} high (y ${box.min.y.toFixed(2)} to ${box.max.y.toFixed(2)})  nodes: ${[...names.keys()].join(", ") || "-"}`,
    );
  }
}
console.log(bad ? `check_pieces: ${bad} FAILED` : "check_pieces: all good");
process.exit(bad ? 1 : 0);
