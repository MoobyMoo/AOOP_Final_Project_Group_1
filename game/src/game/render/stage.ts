// Renderer, post, telephoto follow camera, shadow box that follows the focus.
// Settings come from the L1 look target (research/look FINDINGS; council R3): the camera's numbers live in
// render/camera-data.ts GAME_CAMERA (45 deg pitch since Moo's 2026-11-28 playtest, -30 deg yaw, FOV 24, distance 40),
// warm low sun, cool hemisphere fill, PCF soft shadows, bloom + SMAA and the Neutral highlight roll-off.
// Look v2 (Moo, 2026-11-28: "maybe our game is too vibrant ... duckov has better textures better lighting"; this
// reverses L1's "bright style"): muted scenery and ground, deeper cool shade (FILL 0.9 -> 0.62, BOUNCE 0.75 -> 0.45),
// colour and an edge light kept for characters, animals and loot (render/shading.ts GRADE and EDGE; the ground's values
// are world/terrain-shader.ts GROUND_LOOK). Sheets and measurements: research/look/look_v2/NOTES.md. Screen-space AO
// (render/ao.ts) stays off: +53% GPU time on High against a 10% budget; ?ao=1 to look at it.
// The graphics presets (render/graphics.ts) set the pixel ratio, shadow map, shadow box and post pass; ?gfx, ?shm,
// ?dpr, ?post and ?fixdpr still override them for captures and tests.
import * as THREE from "three";
import {
  EffectComposer,
  RenderPass,
  EffectPass,
  BloomEffect,
  SMAAEffect,
  VignetteEffect,
  ToneMappingEffect,
  ToneMappingMode,
} from "postprocessing";
import { U } from "./shading";
import { gpu, PERF_ON } from "../core/perf";
import { preCull, postCull } from "./cull";
import { gfx, onGfx } from "./graphics";
import type { GfxSettings } from "./gfx_presets";
import { shadowRadius } from "./shadowfilter";
import { fitShadowBox } from "./shadowfit";
import { DynRes, pixelRatioRange } from "./dynres";
import { ActorWarmup } from "./warmactors";
import { GAME_CAMERA } from "./camera-data";
import { aoPass, type AoPass } from "./ao";

const QS = new URLSearchParams(location.search);
const DPR_OVERRIDE = QS.has("dpr") ? Number(QS.get("dpr")) : null;
/** key and camera-side fill (?sun= and ?bounce= override). The fill came down from 1.6 so props keep a shaded side; the
 *  sun went 6.0 -> 6.3 to hold the ground where it was (lumastats: colony p50 145, camp clip 0.3%, same as before).
 *  Ground tune (after track C): the canopy cookie that track C replaced with clouds had been taking about a quarter off
 *  the direct sun on average, so without it the open ground read milky (Palm Edge p50 106 -> 137). Sun 6.3 -> 5.2 and
 *  the bounce 1.1 -> 0.75 put the light back near master's average and give actors and props a firmer shaded side;
 *  world/terrain.ts GROUND_LOOK does the rest on the ground itself.
 *  Look v2: sun 5.2 -> 5.0 and the bounce 0.75 -> 0.45, with the sky fill below, for deeper shade. */
export const SUN = 5.0;
export const BOUNCE = 0.45;
/** the sky fill (?fill= overrides); the vault and the intro restore the raid to it */
export const FILL = 0.62;
/** the fixed shadow box's half width (u); its half height is sized for the sun's elevation (constructor) */
const BOX_HALF = 24;
const SUN_BACK = 45;
const deg = THREE.MathUtils.degToRad;

/** highlight roll-off merged into the existing effect pass (no extra pass): G1 council found sunlit dirt clipping on
 *  13-40% of the frame (Duckov 0.1-0.2%). Khronos PBR Neutral keeps hue and midtones and only compresses the top end.
 *  ?tm=none restores the old look; ?tm=agx to compare. */
function toneMap() {
  const m = QS.get("tm") ?? "neutral";
  if (m === "none") return [];
  return [new ToneMappingEffect({ mode: m === "agx" ? ToneMappingMode.AGX : ToneMappingMode.NEUTRAL })];
}
/** the single post pass: bloom (graphics setting), the tone map, the vignette and SMAA (graphics setting) */
function effectPass(camera: THREE.Camera, g: GfxSettings) {
  const effects = [
    ...(g.bloom ? [new BloomEffect({ mipmapBlur: true, luminanceThreshold: 0.95, intensity: 0.4 })] : []),
    ...toneMap(),
    new VignetteEffect({ offset: 0.42, darkness: 0.28 }),
    ...(g.smaa ? [new SMAAEffect()] : []),
  ];
  const fx = new EffectPass(camera, ...effects);
  if (PERF_ON) {
    const draw = fx.render.bind(fx);
    fx.render = (...a: Parameters<typeof fx.render>) => {
      gpu.seg("post");
      draw(...a);
    };
  }
  return fx;
}
/** GPU segments (core/perf.ts): the shadow map renders inside the scene pass, so it splits that segment. The post
 *  passes also call shadowMap.render, with no lights: those don't count */
function timeShadowPass(r: THREE.WebGLRenderer) {
  gpu.init(r.getContext() as WebGL2RenderingContext);
  const sm = r.shadowMap;
  const draw = sm.render.bind(sm);
  sm.render = (...a: Parameters<typeof sm.render>) => {
    if (!a[0].length) return draw(...a);
    gpu.seg("shadow");
    draw(...a);
    gpu.seg("scene");
  };
}

/** stand-ins for things made on first use mid-raid, so warm() compiles their programs too. A program depends on the
 *  material's parameters, not on the instance: textured sprites at a fixed screen size (the enemies' wind-up, alert and
 *  claw cues, ai/enemies.ts and ai/telegraph.ts) and in the world, a plain basic mesh (the spark and dust bursts,
 *  src/fx.ts) and an instanced basic mesh with a colour per instance (the bullets, combat/combat.ts), each opaque and
 *  see-through (hit flashes fade) */
let kitGroup: THREE.Group | null = null;
function warmKit() {
  if (kitGroup) return kitGroup;
  kitGroup = new THREE.Group();
  kitGroup.name = "warm-kit";
  const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  tex.needsUpdate = true;
  const geo = new THREE.SphereGeometry(1, 6, 4);
  kitGroup.add(new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false })));
  kitGroup.add(new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, sizeAttenuation: false })));
  kitGroup.add(
    new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    ),
  );
  for (const transparent of [false, true]) {
    kitGroup.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: "#ffffff", transparent })));
    const bullets = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: "#ffffff", transparent }), 1);
    bullets.setColorAt(0, new THREE.Color("#ffffff"));
    kitGroup.add(bullets);
  }
  return kitGroup;
}

export class Stage {
  private actorWarmup = new ActorWarmup();
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(GAME_CAMERA.fov, 1, 1, 220);
  composer: EffectComposer;
  renderPass: RenderPass;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  bounce: THREE.DirectionalLight;
  sunDir: THREE.Vector3;
  focus = new THREE.Vector3();
  cam = {
    pitch: deg(Number(QS.get("pitch") ?? GAME_CAMERA.pitch)),
    yaw: deg(Number(QS.get("yaw") ?? GAME_CAMERA.yaw)),
    dist: Number(QS.get("dist") ?? GAME_CAMERA.dist),
  };
  post = QS.get("post") !== "0";
  /** camera kick (u, decays) and trauma shake (0..1) — feedback channels, separate from hit-stop */
  kick = new THREE.Vector3();
  trauma = 0;
  /** base FOV (landscape / portrait) times a scale (the raid's ADS zoom); the projection is rebuilt only on a change */
  fovLand: number = GAME_CAMERA.fov;
  fovPortrait: number = GAME_CAMERA.fovPortrait;
  fovScale = 1;
  /** dynamic resolution (render/dynres.ts). High starts at 1.5 of 2 on a HiDPI screen, as it always did */
  dyn = new DynRes(gfx.dprCap >= 2 && devicePixelRatio >= 2 && DPR_OVERRIDE === null ? 0.75 : 1);
  private shake = new THREE.Vector3();
  private ao: AoPass | null = null;
  private fxPass: EffectPass;
  private fxKey = "";
  /** the fixed box (High), and the box this frame */
  private boxFull = { x: BOX_HALF, y: BOX_HALF };
  private boxNow = { x: BOX_HALF, y: BOX_HALF };
  private shadowTick = 0;
  private shadowScene: THREE.Scene | null = null;
  private lastFrame = performance.now();
  // per-frame scratch: no allocation in place() or pick()
  private offV = new THREE.Vector3();
  private fV = new THREE.Vector3();
  private spV = new THREE.Vector3();
  private ray = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  constructor(canvas: HTMLCanvasElement, haze = "#d9cfa8") {
    const power = "high-performance" as const;
    const opts = { canvas, antialias: false, powerPreference: power, stencil: false, depth: true };
    const r = (this.renderer = new THREE.WebGLRenderer(opts));
    r.setPixelRatio(this.pixelRatio());
    r.info.autoReset = false;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NoToneMapping;
    r.toneMappingExposure = Number(QS.get("exp") ?? 1.3);
    const s = this.scene;
    s.background = new THREE.Color(haze);
    s.fog = new THREE.Fog(haze, 52, 110);
    this.sun = new THREE.DirectionalLight("#" + (QS.get("suncol") ?? "ffe6c6"), Number(QS.get("sun") ?? SUN));
    const el = Number(QS.get("sunel") ?? 42);
    this.sunDir = new THREE.Vector3().setFromSphericalCoords(1, deg(90 - el), deg(Number(QS.get("sunaz") ?? 160)));
    this.setupSunShadow(el);
    const sky = "#" + (QS.get("sky") ?? "9fb8ff");
    const gnd = "#" + (QS.get("gnd") ?? "4a3e2e");
    this.hemi = new THREE.HemisphereLight(sky, gnd, Number(QS.get("fill") ?? FILL));
    // warm bounce from the camera side: the sun sits behind the scene (long shadows toward the camera), so every
    // camera-facing wall was lit by the hemisphere alone (~0.3 sRGB; flagged by the structures and house kits).
    // No shadows; Duckov-style soft "plastic" fill rather than a second sun.
    // BOUNCE down from 1.6 (G1 council fix 2/3): at 1.6 it lit every face the sun misses, so props had no shaded side.
    this.bounce = new THREE.DirectionalLight("#ffd8b0", Number(QS.get("bounce") ?? BOUNCE));
    this.bounce.position.setFromSphericalCoords(1, deg(90 - 28), deg(Number(QS.get("sunaz") ?? 160) - 180));
    s.add(this.sun, this.sun.target, this.hemi, this.bounce);
    this.composer = new EffectComposer(r, { frameBufferType: THREE.HalfFloatType });
    this.renderPass = new RenderPass(s, this.camera);
    this.composer.addPass(this.renderPass);
    if (PERF_ON) timeShadowPass(r);
    if (QS.has("ao")) this.composer.addPass((this.ao = aoPass(s, this.camera)));
    this.fxPass = this.newEffectPass();
    this.composer.addPass(this.fxPass);
    addEventListener("resize", () => this.resize());
    this.resize();
    onGfx((g) => this.applyGfx(g));
  }
  private setupSunShadow(elevation: number) {
    const sh = this.sun.shadow;
    this.sun.castShadow = true;
    sh.mapSize.setScalar(Number(QS.get("shm") ?? gfx.shadowMap));
    sh.radius = shadowRadius(gfx.shadowSoft);
    sh.bias = -0.0004;
    sh.normalBias = 0.03;
    // the box's up axis lies along the sun's ground direction, where its footprint stretches by 1/sin(elevation): sized
    // so the ground it covers (and its texel size there) stay what they were at 50 deg. At 48 u across a 42 deg sun it
    // took in 14% more ground, and +5 to +24 shadow-pass draw calls (track C fps check)
    const tb = (BOX_HALF * Math.sin(deg(elevation))) / Math.sin(deg(50));
    Object.assign(sh.camera, { left: -BOX_HALF, right: BOX_HALF, top: tb, bottom: -tb, near: 1, far: 100 });
    this.boxFull.y = tb;
  }
  private newEffectPass() {
    this.fxKey = `${gfx.bloom}|${gfx.smaa}`;
    return effectPass(this.camera, gfx);
  }
  private ratioRange() {
    return pixelRatioRange(devicePixelRatio, gfx, DPR_OVERRIDE);
  }
  pixelRatio() {
    const { min, max } = this.ratioRange();
    return Math.max(min, max * this.dyn.scale);
  }
  applyGfx(g: GfxSettings) {
    const sh = this.sun.shadow;
    const size = Number(QS.get("shm") ?? g.shadowMap);
    if (sh.mapSize.x !== size) {
      sh.mapSize.setScalar(size);
      sh.map?.dispose();
      sh.map = null;
    }
    sh.radius = shadowRadius(g.shadowSoft);
    if (this.fxKey !== `${g.bloom}|${g.smaa}`) {
      this.composer.removePass(this.fxPass);
      this.fxPass.dispose();
      this.fxPass = this.newEffectPass();
      this.composer.addPass(this.fxPass);
    }
    this.resize();
  }
  /** switch the rendered scene; the sun and fill move with it */
  setScene(s: THREE.Scene, fog = true) {
    s.add(this.sun, this.sun.target, this.hemi, this.bounce);
    if (!s.background) s.background = (this.scene.background as THREE.Color)?.clone() ?? new THREE.Color("#d9cfa8");
    if (fog && !s.fog && this.scene.fog) s.fog = (this.scene.fog as THREE.Fog).clone();
    this.scene = s;
    this.renderPass.mainScene = s;
    if (this.ao) this.ao.scene = s;
  }
  resize() {
    this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.composer.setSize(innerWidth, innerHeight);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.fov = 0;
    this.setFov(this.fovLand, this.fovPortrait, this.fovScale);
  }
  setFov(land: number = GAME_CAMERA.fov, portrait: number = GAME_CAMERA.fovPortrait, scale = 1) {
    this.fovLand = land;
    this.fovPortrait = portrait;
    this.fovScale = scale;
    const f = (this.camera.aspect < 1 ? portrait : land) * scale;
    if (Math.abs(f - this.camera.fov) <= 1e-4) return;
    this.camera.fov = f;
    this.camera.updateProjectionMatrix();
  }
  /** move the camera to look at `target` (smoothed by caller); applies kick + shake */
  place(target: THREE.Vector3, dt: number, t: number) {
    this.focus.copy(target);
    this.kick.multiplyScalar(Math.exp(-dt * 14));
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    const k = this.trauma * this.trauma * 0.35;
    this.shake.set(Math.sin(t * 61) * k, 0, Math.cos(t * 53) * k);
    const off = this.offV.setFromSphericalCoords(this.cam.dist, Math.PI / 2 - this.cam.pitch, this.cam.yaw);
    const f = this.fV.copy(this.focus).add(this.kick).add(this.shake);
    this.camera.position.copy(f).add(off);
    this.camera.lookAt(f);
    this.placeSunBox();
    U.uRimDir.value.set(-0.55, 0.65, 0.35).normalize();
  }
  /** the shadow box follows the focus, snapped to whole shadow texels so edges don't crawl; fitted to the view when
   *  the graphics setting asks (render/shadowfit.ts) */
  private placeSunBox() {
    const sc = this.sun.shadow.camera;
    const want = this.boxNow;
    want.x = this.boxFull.x;
    want.y = this.boxFull.y;
    if (gfx.shadowFit && !QS.has("shm")) fitShadowBox(this.camera, this.focus, this.sunDir, this.boxFull, want);
    if (sc.right !== want.x || sc.top !== want.y) {
      sc.left = -want.x;
      sc.right = want.x;
      sc.top = want.y;
      sc.bottom = -want.y;
      sc.updateProjectionMatrix();
    }
    const texel = (sc.right - sc.left) / this.sun.shadow.mapSize.x;
    const sp = this.spV.copy(this.focus);
    sp.x = Math.round(sp.x / texel) * texel;
    sp.z = Math.round(sp.z / texel) * texel;
    this.sun.position.copy(sp).addScaledVector(this.sunDir, SUN_BACK);
    this.sun.target.position.copy(sp);
  }
  /** dynamic resolution, per frame: the interval and this frame's JS (render/dynres.ts decides) */
  private adapt(js: number) {
    const now = performance.now();
    const frame = now - this.lastFrame;
    this.lastFrame = now;
    if (QS.has("fixdpr") || !gfx.dynRes) return;
    const { min, max } = this.ratioRange();
    if (this.dyn.push(frame, js, min / Math.max(1e-3, max))) this.resize();
  }
  /** the shadow map's refresh this frame (graphics shadowHalfRate, Low): always on a scene switch */
  private shadowRefresh() {
    const due = !gfx.shadowHalfRate || this.scene !== this.shadowScene || (++this.shadowTick & 1) === 0;
    this.shadowScene = this.scene;
    return due;
  }
  /** js = the frame's JS before this call (sim + prep), for the dynamic resolution's CPU-or-GPU test */
  render(dt: number, js = 0) {
    const t0 = performance.now();
    this.renderer.info.reset();
    gpu.seg("scene");
    const sm = this.renderer.shadowMap;
    sm.autoUpdate = false;
    sm.needsUpdate = this.shadowRefresh();
    preCull(this.scene, this.camera, this.sun, sm.needsUpdate);
    if (this.post) {
      this.composer.render(dt);
    } else {
      this.renderer.render(this.scene, this.camera);
      gpu.seg("post");
    }
    postCull();
    sm.autoUpdate = true; // other render calls (the map bake, portraits) update shadows as before
    gpu.endFrame();
    this.adapt(js + performance.now() - t0);
  }
  /** first-time shader cost, paid behind the loading curtain (DUCKOV_PLAYER_PAIN.md F10; PERF_PLAN.md section 8). One
   *  full frame with every object shown and nothing culled: every main, shadow-depth and post program is created for
   *  the target it really draws into (the composer's buffer, not the canvas) and linked by its first draw. A
   *  renderer.compile() alone made the canvas variants and left the link to the first visible frame: a 1 s freeze as
   *  the curtain lifted, then a compile hitch for each material first seen in the raid */
  warm(scene: THREE.Scene) {
    const kit = warmKit();
    scene.add(kit);
    const hidden: THREE.Object3D[] = [];
    const culled: THREE.Object3D[] = [];
    scene.traverse((o) => {
      if (!o.visible) hidden.push(o);
      if (o.frustumCulled) culled.push(o);
      o.visible = true;
      o.frustumCulled = false;
    });
    const prev = this.scene;
    this.setScene(scene);
    const render = () => {
      this.renderer.shadowMap.needsUpdate = true;
      if (this.post) this.composer.render(0);
      else this.renderer.render(scene, this.camera);
    };
    try {
      render();
      this.actorWarmup.run(scene, render);
    } finally {
      this.setScene(prev);
      for (const object of hidden) object.visible = false;
      for (const object of culled) object.frustumCulled = true;
      scene.remove(kit);
    }
  }
  /** world point under the mouse on the plane y = h */
  pick(ndcX: number, ndcY: number, h = 0.9) {
    this.ray.setFromCamera(this.ndc.set(ndcX, ndcY), this.camera);
    this.plane.constant = -h;
    const p = new THREE.Vector3();
    this.ray.ray.intersectPlane(this.plane, p);
    return p;
  }
}
