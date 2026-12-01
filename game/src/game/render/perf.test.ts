// Self-test for the graphics presets and the render cost cuts (research/perf/PERF_PLAN.md): npm run test:perf.
// Covers the preset data, the store (choice survives a reload, Custom, URL override not saved), first-launch
// classification, dynamic resolution, the pixel-ratio range, the fitted shadow box, the particle cap, grass density
// and the three.js patches (matrix cache, depth variants, small casters, frozen statics, pre-cull).
import * as THREE from "three";
import "./warmactors.test";
import { PRESETS, PRESET_NAMES, type GfxSettings } from "./gfx_presets";
import { createGfxStore, matchPreset, GFX_KEY } from "./graphics";
import { classify } from "./gfxdetect";
import { DynRes, DYNRES, pixelRatioRange } from "./dynres";
import { fitShadowBox } from "./shadowfit";
import { depthVariant, castsShadow, shadowCut } from "./three_patches";
import { freezeStatics, preCull, postCull, checkFrozen, cullStats } from "./cull";
import { cappedBurst } from "../../fx";
import { grassCount } from "./gfxworld";

let checks = 0;
function ok(cond: unknown, what: string) {
  checks++;
  if (!cond) throw new Error(`FAIL ${what}`);
}
function memoryStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}

function presetData() {
  const keys = Object.keys(PRESETS.high);
  for (const p of ["low", "medium", "high"] as const) {
    ok(Object.keys(PRESETS[p]).join() === keys.join(), `${p} has every setting`);
    ok(PRESET_NAMES[p], `${p} has a name`);
    ok(PRESETS[p].resFloor > 0 && PRESETS[p].resFloor <= 1, `${p} resolution floor in (0, 1]`);
    ok(PRESETS[p].grass >= 0.25 && PRESETS[p].grass <= 1, `${p} grass in [0.25, 1]`);
  }
  ok(PRESETS.high.shadowMap === 4096 && PRESETS.high.shadowSoft && !PRESETS.high.shadowFit, "High is the old look");
  ok(PRESETS.high.bloom && PRESETS.high.clouds && PRESETS.high.grass === 1, "High keeps bloom, clouds, all grass");
  ok(PRESETS.low.shadowMap <= PRESETS.medium.shadowMap, "Low's shadow map is no bigger than Medium's");
  ok(PRESETS.low.vfx < PRESETS.medium.vfx && PRESETS.medium.vfx < PRESETS.high.vfx, "particle caps rise by tier");
}

function storePersists() {
  const disk = memoryStorage();
  const first = createGfxStore(disk, "");
  ok(first.state.firstRun && first.state.preset === "high", "a first launch starts at High, flagged first run");
  first.setPreset("low");
  ok(JSON.parse(disk.m.get(GFX_KEY)!).preset === "low", "a preset is written to bv_gfx");
  const reload = createGfxStore(disk, "");
  ok(reload.state.preset === "low" && !reload.state.firstRun, "the preset survives a reload");
  ok(reload.gfx.shadowMap === PRESETS.low.shadowMap && !reload.gfx.bloom, "the reload applies Low's settings");
  reload.setGfx("bloom", true);
  ok(reload.state.preset === "custom", "one changed setting makes the choice Custom");
  const reload2 = createGfxStore(disk, "");
  ok(reload2.state.preset === "custom" && reload2.gfx.bloom && reload2.gfx.shadowMap === 2048, "Custom survives");
  reload2.setGfx("bloom", false);
  ok(reload2.state.preset === "low", "changing it back lands on Low again");
  const url = createGfxStore(disk, "?gfx=high");
  ok(url.state.preset === "high" && url.gfx.shadowMap === 4096, "?gfx overrides the stored choice");
  ok(JSON.parse(disk.m.get(GFX_KEY)!).preset === "low", "?gfx is not written back");
  const seen: string[] = [];
  url.onGfx((g) => seen.push(String(g.shadowMap)));
  url.setPreset("medium");
  ok(seen.join() === "4096,2048", "listeners get the current settings, then every change");
  url.adopt({ tier: "low", gpu: "x", benchMs: 1, why: "" });
  ok(createGfxStore(disk, "").state.detected?.tier === "low", "what auto-detect found is remembered");
  const broken = {
    getItem: () => "{not json",
    setItem: () => {
      throw new Error("full");
    },
  };
  const safe = createGfxStore(broken, "");
  safe.setPreset("medium");
  ok(safe.state.preset === "medium", "corrupt or full storage falls back to this session");
  ok(createGfxStore(memoryStorage(), "", true).gfx.reducedTransparency, "first launch follows the OS transparency");
  ok(matchPreset({ ...PRESETS.medium } as GfxSettings) === "medium", "matchPreset names an exact preset");
}

function malformedCustomSettings() {
  const disk = memoryStorage();
  const load = (custom: unknown) => {
    disk.setItem(GFX_KEY, JSON.stringify({ preset: "custom", custom }));
    return createGfxStore(disk, "").gfx;
  };
  for (const preset of Object.values(PRESETS)) {
    ok(JSON.stringify(load(preset)) === JSON.stringify(preset), "every valid preset survives Custom storage exactly");
  }
  for (const invalid of [null, [], "broken", 7]) {
    ok(JSON.stringify(load(invalid)) === JSON.stringify(PRESETS.high), "malformed Custom container uses safe defaults");
  }
  const bad = load({ renderScale: 0, dprCap: "2", resFloor: -1, grass: 4, vfx: -3, shadowMap: 999999, bloom: "false" });
  ok(
    JSON.stringify(bad) === JSON.stringify(PRESETS.high),
    "invalid numbers and string booleans cannot reach the renderer",
  );
  const valid = { ...PRESETS.high, renderScale: 0.65, grass: 0.7, bloom: false, shadowMap: 1024 };
  ok(JSON.stringify(load(valid)) === JSON.stringify(valid), "valid fractional settings and false values are preserved");
  disk.setItem(GFX_KEY, '{"preset":"custom","custom":{"renderScale":1e400,"bloom":false}}');
  const text = disk.getItem(GFX_KEY);
  const fixed = createGfxStore(disk, "").gfx;
  ok(fixed.renderScale === 1 && !fixed.bloom, "overflowing JSON numbers fall back without discarding valid settings");
  ok(disk.getItem(GFX_KEY) === text, "sanitizing on read does not rewrite stored preferences");
}

function detection() {
  const gpu = (name: string, ms: number | null) => classify(name, ms).tier;
  ok(gpu("ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11)", 30) === "low", "Iris Xe is Low");
  ok(gpu("ANGLE (Intel, Intel(R) UHD Graphics 620)", null) === "low", "UHD 620 is Low without a fill test");
  ok(gpu("AMD Custom GPU 0405 (radeonsi, vangogh)", 5) === "low", "a Steam Deck is Low even with a quick fill test");
  ok(gpu("ANGLE (AMD, AMD Radeon 780M Graphics)", 8) === "low", "the 780M is Low");
  ok(gpu("ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 Direct3D11)", 8) === "medium", "a GTX 1650 is Medium");
  ok(gpu("ANGLE (NVIDIA, NVIDIA GeForce GTX 1050 Ti)", 120) === "low", "a slow fill test lowers the name's tier");
  ok(gpu("ANGLE (NVIDIA, NVIDIA GeForce RTX 4070)", 3) === "high", "an RTX 4070 is High");
  ok(gpu("Unknown GPU 9000", 40) === "medium", "an unknown name follows the fill test");
  ok(gpu("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))", 300) === "low", "a software renderer is Low");
}

function dynamicResolution() {
  const run = (frame: number, js: number, start = 1, floor = 0.5, windows = 1) => {
    const d = new DynRes(start);
    for (let i = 0; i < DYNRES.window * windows; i++) d.push(frame, js, floor);
    return d.scale;
  };
  ok(run(30, 5) === 1 - DYNRES.step, "GPU-bound (slow frames, idle JS) steps down");
  ok(run(30, 28) === 1, "CPU-bound (slow frames, busy JS) holds");
  ok(run(10, 4, 0.5) === 0.5 + DYNRES.step, "clear headroom steps up");
  ok(run(30, 5, 0.55, 0.5) === 0.5, "never below the floor");
  ok(run(10, 4, 1) === 1, "never above full");
  const d = new DynRes(0.75);
  for (let i = 0; i < DYNRES.window * DYNRES.backoffStart; i++) d.push(16.7, 4, 0.5);
  ok(d.scale === 0.75 + DYNRES.step, "at a vsync cap it probes one step up after steady windows");
  for (let i = 0; i < DYNRES.window; i++) d.push(20, 4, 0.5);
  ok(d.scale === 0.75, "a missed probe steps back");
  const interrupted = new DynRes(0.75);
  const windowAt = (frame: number, js: number) => {
    for (let i = 0; i < DYNRES.window; i++) interrupted.push(frame, js, 0.5);
  };
  for (let i = 0; i < DYNRES.backoffStart * 2; i++) {
    windowAt(16.7, 4);
    windowAt(30, 28);
  }
  ok(interrupted.scale === 0.75, "interrupted steady windows never accumulate into an upward probe");
  for (let i = 0; i < DYNRES.backoffStart - 1; i++) windowAt(16.7, 4);
  ok(interrupted.scale === 0.75, "the last miss starts a fresh full steady-window wait");
  windowAt(16.7, 4);
  ok(interrupted.scale === 0.75 + DYNRES.step, "consecutive steady windows still trigger an upward probe");
  const range = pixelRatioRange(2, PRESETS.high, null);
  ok(range.max === 2 && range.min === 1, "High on a 2x screen: pixel ratio 1 to 2, as before");
  const low = pixelRatioRange(2, PRESETS.low, null);
  ok(low.max === 1 && Math.abs(low.min - 0.6) < 1e-9, "Low caps the pixel ratio at 1, floor 60%");
  ok(pixelRatioRange(2, PRESETS.low, 1.5).min === 1.5, "?dpr pins the pixel ratio");
}

function shadowFit() {
  const cam = new THREE.PerspectiveCamera(24, 16 / 9, 1, 220);
  const focus = new THREE.Vector3(10, 0, 20);
  cam.position.copy(focus).add(new THREE.Vector3().setFromSphericalCoords(40, Math.PI / 2 - 0.96, -0.52));
  cam.lookAt(focus);
  cam.updateProjectionMatrix();
  const sun = new THREE.Vector3().setFromSphericalCoords(
    1,
    THREE.MathUtils.degToRad(48),
    THREE.MathUtils.degToRad(160),
  );
  const full = { x: 24, y: 21 };
  const out = { x: 0, y: 0 };
  ok(fitShadowBox(cam, focus, sun, full, out), "the default camera's corners hit the receiver planes");
  ok(out.x <= full.x && out.y <= full.y, "the fitted box is never larger than the fixed one");
  ok(out.x % 2 === 0 || out.x === full.x, "the box is rounded to whole steps");
  // every ground point under the screen lies inside the box, in light space
  const lx = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), sun).normalize();
  const ly = new THREE.Vector3().crossVectors(sun, lx);
  for (const [nx, ny] of [
    [0, 0],
    [0.9, 0.9],
    [-0.9, -0.9],
    [0.9, -0.9],
  ]) {
    const d = new THREE.Vector3(nx, ny, 0.5).unproject(cam).sub(cam.position);
    const p = cam.position
      .clone()
      .addScaledVector(d, (focus.y - cam.position.y) / d.y)
      .sub(focus);
    ok(Math.abs(p.dot(lx)) <= out.x && Math.abs(p.dot(ly)) <= out.y, `screen point ${nx},${ny} is inside the box`);
  }
}

function capsAndDensity() {
  ok(cappedBurst(10, 0, 24) === 10, "a burst under the cap is whole");
  ok(cappedBurst(10, 20, 24) === 4, "a burst near the cap is trimmed");
  ok(cappedBurst(10, 30, 24) === 0, "over the cap nothing spawns");
  ok(grassCount(1000, 0.5) === 500 && grassCount(3, 0) === 0, "grass draws its share of tufts");
}

function matrixCache() {
  const parent = new THREE.Group();
  const child = new THREE.Object3D();
  parent.add(child);
  child.position.set(1, 2, 3);
  parent.updateMatrixWorld(true);
  ok(child.matrixWorld.elements[12] === 1, "first update composes");
  child.position.x = 5;
  parent.updateMatrixWorld();
  ok(child.matrixWorld.elements[12] === 5, "a moved object recomposes");
  parent.position.x = 10;
  parent.updateMatrixWorld();
  ok(child.matrixWorld.elements[12] === 15, "a moved parent carries its children");
  const other = new THREE.Group();
  other.position.x = 100;
  other.updateMatrixWorld();
  parent.remove(child);
  other.add(child);
  other.updateMatrixWorld();
  ok(child.matrixWorld.elements[12] === 105, "a reparented object gets a fresh world matrix");
  child.matrix.elements[12] = 999;
  child.updateMatrix();
  ok(child.matrix.elements[12] === 999, "an unchanged transform is not recomposed (cache hit)");
}

function depthAndCasters() {
  const plain = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  ok(depthVariant(plain) === undefined, "a plain caster uses three's shared depth material");
  const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 4);
  const inst2 = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 2);
  ok(depthVariant(inst) && depthVariant(inst) === depthVariant(inst2), "instanced casters share one variant");
  const cut = new THREE.MeshStandardMaterial({ alphaTest: 0.5, map: new THREE.Texture() });
  ok(depthVariant(new THREE.InstancedMesh(new THREE.BoxGeometry(), cut, 1)) === undefined, "alpha-tested: three's");
  const own = new THREE.MeshDepthMaterial();
  inst.customDepthMaterial = own;
  ok(inst.customDepthMaterial === own, "an explicit depth material wins");
  const small = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), new THREE.MeshBasicMaterial());
  const big = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial());
  small.castShadow = true;
  big.castShadow = true;
  shadowCut.small = true;
  ok(!castsShadow(small) && castsShadow(big), "with the cut on, small meshes skip the shadow pass");
  shadowCut.small = false;
  ok(castsShadow(small) && small.castShadow, "with it off, every caster casts");
}

function frozenStatics() {
  const scene = new THREE.Scene();
  const chunk = new THREE.Group();
  chunk.name = "chunk";
  chunk.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  chunk.position.set(200, 0, 0);
  const near = new THREE.Group();
  near.name = "chunk";
  near.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  scene.add(chunk, near);
  freezeStatics(scene);
  ok(cullStats.frozen === 2 && !chunk.matrixAutoUpdate, "statics are frozen and indexed");
  const cam = new THREE.PerspectiveCamera(24, 1, 1, 220);
  cam.position.set(0, 30, 30);
  cam.lookAt(0, 0, 0);
  cam.updateProjectionMatrix();
  const sun = new THREE.DirectionalLight();
  sun.castShadow = false;
  preCull(scene, cam, sun);
  ok(!chunk.visible && near.visible, "a static outside the view sits out the render call");
  postCull();
  ok(chunk.visible, "and is shown again right after");
  ok(checkFrozen().length === 0, "nothing frozen has moved");
  near.children[0].position.x = 3;
  ok(checkFrozen().length === 1, "the frozen check catches a moved static");
}

presetData();
storePersists();
malformedCustomSettings();
detection();
dynamicResolution();
shadowFit();
capsAndDensity();
matrixCache();
depthAndCasters();
frozenStatics();
console.log(`Graphics presets and render cuts: PASS (${checks} checks)`);
