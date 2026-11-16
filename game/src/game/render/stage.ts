// Renderer, bright-style post, telephoto follow camera, shadow box that follows the focus.
// Settings come from the L1 look target (research/look FINDINGS; council R3): 55 deg pitch, -30 deg yaw, FOV 24,
// warm low sun, cool hemisphere fill, PCF soft shadows, bloom + SMAA only (bright style: no tone-map pass, no AO pass).
import * as THREE from "three";
/** highlight roll-off merged into the existing effect pass (no extra pass): G1 council found sunlit dirt clipping on
 *  13-40% of the frame (Duckov 0.1-0.2%). Khronos PBR Neutral keeps hue and midtones and only compresses the top end.
 *  ?tm=none restores the old look; ?tm=agx to compare. */
function toneMap() {
  const m = new URLSearchParams(location.search).get("tm") ?? "neutral";
  return m === "none" ? [] : [new ToneMappingEffect({ mode: m === "agx" ? ToneMappingMode.AGX : ToneMappingMode.NEUTRAL })];
}
import { EffectComposer, RenderPass, EffectPass, BloomEffect, SMAAEffect, VignetteEffect, ToneMappingEffect, ToneMappingMode } from "postprocessing";
import { U, inkU } from "./shading";
import { gpu, PERF_ON } from "../core/perf";
import { preCull, postCull } from "./cull";
import { gfx, onGfx, type GfxSettings } from "./graphics";

const QS = new URLSearchParams(location.search);
// Sun shadow filter (G1.5 council fix round, track C): three's PCF takes 5 Vogel-disk taps rotated per pixel, so its
// edge is either 1-2 px (radius 3: "cut-out", "stamped" palm shadows, g01) or grain (a wider radius). A grid of
// hardware-PCF taps (each a bilinear 2 x 2) is smooth: with shadow.radius as the tap offset in texels it gives a 2-4 px
// penumbra at the default 1080p camera, and contact stays tight because the blur is the same few texels everywhere.
// 2 x 2 taps by default (cheaper than three's 5); ?pcf=9 for a 3 x 3 grid, ?pcf=vogel for three's filter.
if (QS.get("pcf") !== "vogel") {
  const src = THREE.ShaderChunk.shadowmap_pars_fragment, at = src.indexOf("vogelDiskSample( 0, 5, phi )");
  const start = src.lastIndexOf("shadow = (", at), end = src.indexOf(") * 0.2;", at) + ") * 0.2;".length;
  if (at > 0 && start > 0 && end > start) {
    const tap = (x: number, y: number) => `texture( shadowMap, vec3( shadowCoord.xy + vec2( ${x}.0, ${y}.0 ) * radius, shadowCoord.z ) )`;
    const offs = QS.get("pcf") === "9" ? [-1, 0, 1] : [-1, 1], grid = offs.flatMap((y) => offs.map((x) => tap(x, y))).join(" +\n");
    // radius 0 = the "hard" shadow setting (render/graphics.ts): one hardware PCF tap instead of the grid (a uniform branch)
    THREE.ShaderChunk.shadowmap_pars_fragment = src.slice(0, start) + `if ( shadowRadius < 0.01 ) shadow = ${tap(0, 0)}; else shadow = ( ${grid} ) * ( 1.0 / ${offs.length * offs.length}.0 );` + src.slice(end);
  }
}
/** key and camera-side fill (?sun= and ?bounce= override). The fill came down from 1.6 so props keep a shaded side; the
 *  sun went 6.0 -> 6.3 to hold the ground where it was (lumastats: colony p50 145, camp clip 0.3%, same as before).
 *  Ground tune (after track C): the canopy cookie that track C replaced with clouds had been taking about a quarter off
 *  the direct sun on average, so without it the open ground read milky (Palm Edge p50 106 -> 137). Sun 6.3 -> 5.2 and
 *  the bounce 1.1 -> 0.75 put the light back near master's average and give actors and props a firmer shaded side;
 *  world/terrain.ts GROUND_LOOK does the rest on the ground itself. */
export const SUN = 5.2, BOUNCE = 0.75;
const UPV = new THREE.Vector3(0, 1, 0);

export class Stage {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(24, 1, 1, 220);
  composer: EffectComposer;
  renderPass: RenderPass;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  bounce: THREE.DirectionalLight;
  sunDir: THREE.Vector3;
  focus = new THREE.Vector3();
  cam = { pitch: THREE.MathUtils.degToRad(Number(QS.get("pitch") ?? 55)), yaw: THREE.MathUtils.degToRad(Number(QS.get("yaw") ?? -30)), dist: Number(QS.get("dist") ?? 40) };
  post = QS.get("post") !== "0";
  /** camera kick (u, decays) and trauma shake (0..1) — feedback channels, separate from hit-stop */
  kick = new THREE.Vector3(); trauma = 0;
  private shake = new THREE.Vector3();
  constructor(canvas: HTMLCanvasElement, haze = "#d9cfa8") {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false, depth: true });
    r.setPixelRatio(this.pixelRatio());
    r.info.autoReset = false; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NoToneMapping; r.toneMappingExposure = Number(QS.get("exp") ?? 1.3);
    const s = this.scene;
    s.background = new THREE.Color(haze); s.fog = new THREE.Fog(haze, 52, 110);
    this.sun = new THREE.DirectionalLight("#" + (QS.get("suncol") ?? "ffe0b0"), Number(QS.get("sun") ?? SUN));
    const sh = this.sun.shadow; this.sun.castShadow = true; sh.mapSize.setScalar(Number(QS.get("shm") ?? gfx.shadowMap)); sh.radius = this.shadowRadius(); sh.bias = -0.0004; sh.normalBias = 0.03;
    const el = Number(QS.get("sunel") ?? 42);
    // the box's up axis lies along the sun's ground direction, where its footprint stretches by 1/sin(elevation): sized so
    // the ground it covers (and its texel size there) stay what they were at 50 deg. At 48 u across a 42 deg sun it took
    // in 14% more ground, and +5 to +24 shadow-pass draw calls (track C fps check)
    const tb = 24 * Math.sin(THREE.MathUtils.degToRad(el)) / Math.sin(THREE.MathUtils.degToRad(50));
    Object.assign(sh.camera, { left: -24, right: 24, top: tb, bottom: -tb, near: 1, far: 100 }); this.boxFull.y = tb;
    this.sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - el), THREE.MathUtils.degToRad(Number(QS.get("sunaz") ?? 160)));
    this.hemi = new THREE.HemisphereLight("#a9c4ff", "#4a3e2e", Number(QS.get("fill") ?? 0.9));
    // warm bounce from the camera side: the sun sits behind the scene (long shadows toward the camera), so every
    // camera-facing wall was lit by the hemisphere alone (~0.3 sRGB; flagged by the structures and house kits).
    // No shadows; Duckov-style soft "plastic" fill rather than a second sun.
    // BOUNCE down from 1.6 (G1 council fix 2/3): at 1.6 it lit every face the sun misses, so props had no shaded side.
    this.bounce = new THREE.DirectionalLight("#ffd8b0", Number(QS.get("bounce") ?? BOUNCE));
    this.bounce.position.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - 28), THREE.MathUtils.degToRad(Number(QS.get("sunaz") ?? 160) - 180));
    s.add(this.sun, this.sun.target, this.hemi, this.bounce);
    this.composer = new EffectComposer(r, { frameBufferType: THREE.HalfFloatType });
    this.renderPass = new RenderPass(s, this.camera); this.composer.addPass(this.renderPass);
    if (PERF_ON) { // GPU segments (core/perf.ts): the shadow map renders inside the scene pass, so it splits that segment
      gpu.init(r.getContext() as WebGL2RenderingContext);
      const sm = r.shadowMap, smRender = sm.render.bind(sm);
      sm.render = (...a: Parameters<typeof sm.render>) => { if (!a[0].length) return smRender(...a); gpu.seg("shadow"); smRender(...a); gpu.seg("scene"); }; // the post passes also call it, with no lights
    }
    this.fxPass = this.effectPass(); this.composer.addPass(this.fxPass);
    addEventListener("resize", () => this.resize()); this.resize();
    onGfx((g) => this.applyGfx(g));
  }
  private fxPass: EffectPass; private fxKey = "";
  /** the single post pass: bloom (graphics setting), the tone map, the vignette and SMAA (graphics setting) */
  private effectPass() {
    this.fxKey = `${gfx.bloom}|${gfx.smaa}`;
    const fx = new EffectPass(this.camera, ...(gfx.bloom ? [new BloomEffect({ mipmapBlur: true, luminanceThreshold: 0.95, intensity: 0.4 })] : []), ...toneMap(), new VignetteEffect({ offset: 0.42, darkness: 0.28 }), ...(gfx.smaa ? [new SMAAEffect()] : []));
    if (PERF_ON) { const fr = fx.render.bind(fx); fx.render = (...a: Parameters<typeof fx.render>) => { gpu.seg("post"); fr(...a); }; }
    return fx;
  }
  private shadowRadius() { return Number(QS.get("shr") ?? (!gfx.shadowSoft ? 0 : QS.get("pcf") === "vogel" ? 3 : QS.get("pcf") === "9" ? 1.5 : 1.1)); }
  /** the pixel ratio before dynamic resolution: ?dpr wins (tests), else the display's, capped, times the render scale */
  private prMax() { return QS.has("dpr") ? Math.min(devicePixelRatio, Number(QS.get("dpr"))) : Math.min(devicePixelRatio, gfx.dprCap) * gfx.renderScale; }
  /** the floor dynamic resolution may go down to: High never goes under 1 (what it always did), the others to resFloor */
  private prMin() { const m = this.prMax(); return QS.has("dpr") ? m : gfx.dprCap >= 2 ? Math.min(m, Math.max(1, m * gfx.resFloor)) : m * gfx.resFloor; }
  /** dynamic resolution's current scale of prMax (1 = full). High starts at 1.5 of 2 on a HiDPI screen, as before */
  dyn = gfx.dprCap >= 2 && devicePixelRatio >= 2 && !QS.has("dpr") ? 0.75 : 1;
  pixelRatio() { return Math.max(this.prMin(), this.prMax() * this.dyn); }
  applyGfx(g: GfxSettings) {
    const sh = this.sun.shadow, size = Number(QS.get("shm") ?? g.shadowMap);
    if (sh.mapSize.x !== size) { sh.mapSize.setScalar(size); sh.map?.dispose(); sh.map = null; }
    sh.radius = this.shadowRadius();
    if (this.fxKey !== `${g.bloom}|${g.smaa}`) { this.composer.removePass(this.fxPass); this.fxPass.dispose(); this.fxPass = this.effectPass(); this.composer.addPass(this.fxPass); }
    this.dyn = Math.min(1, Math.max(this.dyn, this.prMin() / Math.max(1e-3, this.prMax()))); this.resize();
  }
  /** switch the rendered scene; the sun and fill move with it */
  setScene(s: THREE.Scene, fog = true) {
    s.add(this.sun, this.sun.target, this.hemi, this.bounce);
    if (!s.background) s.background = (this.scene.background as THREE.Color)?.clone() ?? new THREE.Color("#d9cfa8");
    if (fog && !s.fog && this.scene.fog) s.fog = (this.scene.fog as THREE.Fog).clone();
    this.scene = s; this.renderPass.mainScene = s;
  }
  resize() {
    this.renderer.setPixelRatio(this.pixelRatio()); this.renderer.setSize(innerWidth, innerHeight, false); this.composer.setSize(innerWidth, innerHeight); inkU.uRes.value.set(innerWidth, innerHeight);
    this.camera.aspect = innerWidth / innerHeight; this.camera.fov = 0; this.setFov(this.fovLand, this.fovPortrait, this.fovScale);
  }
  /** base FOV (landscape / portrait) times a scale (the raid's ADS zoom); the projection is rebuilt only on a change */
  fovLand = 24; fovPortrait = 34; fovScale = 1;
  setFov(land = 24, portrait = 34, scale = 1) {
    this.fovLand = land; this.fovPortrait = portrait; this.fovScale = scale;
    const f = (this.camera.aspect < 1 ? portrait : land) * scale;
    if (Math.abs(f - this.camera.fov) > 1e-4) { this.camera.fov = f; this.camera.updateProjectionMatrix(); }
  }
  private offV = new THREE.Vector3(); private fV = new THREE.Vector3(); private spV = new THREE.Vector3(); // place() scratch: no allocation per frame
  /** move the camera to look at `target` (smoothed by caller); applies kick + shake */
  place(target: THREE.Vector3, dt: number, t: number) {
    this.focus.copy(target);
    this.kick.multiplyScalar(Math.exp(-dt * 14));
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    const k = this.trauma * this.trauma * 0.35;
    this.shake.set(Math.sin(t * 61) * k, 0, Math.cos(t * 53) * k);
    const off = this.offV.setFromSphericalCoords(this.cam.dist, Math.PI / 2 - this.cam.pitch, this.cam.yaw);
    const f = this.fV.copy(this.focus).add(this.kick).add(this.shake);
    this.camera.position.copy(f).add(off); this.camera.lookAt(f);
    // shadow box follows the focus, snapped to whole shadow texels so edges don't crawl
    this.fitShadow();
    const texel = (this.sun.shadow.camera.right - this.sun.shadow.camera.left) / this.sun.shadow.mapSize.x, sp = this.spV.copy(this.focus);
    sp.x = Math.round(sp.x / texel) * texel; sp.z = Math.round(sp.z / texel) * texel;
    this.sun.position.copy(sp).addScaledVector(this.sunDir, 45); this.sun.target.position.copy(sp);
    U.uRimDir.value.set(-0.55, 0.65, 0.35).normalize();
  }
  /** the fixed box (High): 48 u across, top/bottom sized for the sun's elevation in the constructor */
  private boxFull = { x: 24, y: 24 }; private boxNow = { x: 24, y: 24 };
  private fitV = new THREE.Vector3(); private fitD = new THREE.Vector3(); private lx = new THREE.Vector3(); private ly = new THREE.Vector3();
  /** "fitted" shadows (graphics setting shadowFit, Low and Medium): the box shrinks to the light-space bounds of what the
   *  camera sees (the ground under the four screen corners, from 1 u below to 10 u above the focus, so roofs and crowns at the edge keep theirs). A caster and the
   *  shadow it throws land on the same light-space point, so every shadow on screen still falls inside the box; fewer
   *  casters reach the shadow pass and each texel covers less ground. Rounded up to 2 u so the box doesn't breathe. */
  private fitShadow() {
    const sc = this.sun.shadow.camera, want = this.boxNow;
    want.x = this.boxFull.x; want.y = this.boxFull.y;
    if (gfx.shadowFit && !QS.has("shm")) {
      const cam = this.camera; cam.updateMatrixWorld();
      this.lx.crossVectors(UPV, this.sunDir).normalize(); this.ly.crossVectors(this.sunDir, this.lx); // the shadow camera's right and up (it looks down -sunDir)
      let mx = 0, my = 0, ok = true;
      for (const h of [-1, 10]) for (const cx of [-1, 1]) for (const cy of [-1, 1]) {
        const d = this.fitD.set(cx, cy, 0.5).unproject(cam).sub(cam.position), t = (this.focus.y + h - cam.position.y) / d.y;
        if (!(t > 0 && t < 400)) { ok = false; continue; }
        const p = this.fitV.copy(cam.position).addScaledVector(d, t).sub(this.focus);
        mx = Math.max(mx, Math.abs(p.dot(this.lx))); my = Math.max(my, Math.abs(p.dot(this.ly)));
      }
      if (ok) { want.x = Math.min(this.boxFull.x, Math.ceil((mx + 1) / 2) * 2); want.y = Math.min(this.boxFull.y, Math.ceil((my + 1) / 2) * 2); }
    }
    if (sc.right !== want.x || sc.top !== want.y) { sc.left = -want.x; sc.right = want.x; sc.top = want.y; sc.bottom = -want.y; sc.updateProjectionMatrix(); }
  }
  /** dynamic resolution (advisor 32, now per graphics preset): every 90 frames, compare the median frame interval with
   *  the 60 fps target. Over it while the frame's JS is under 60% of the interval means the GPU is the limit: step the
   *  resolution down 1/8 (to the preset's floor). Lowering it when the CPU is the limit would only blur the frame, so
   *  then it holds. Clear headroom (uncapped or a high-refresh display) steps back up; at a 60 Hz vsync cap, where the
   *  headroom can't be seen, it probes one step up after a few steady windows and backs off if that misses. */
  private ftBuf = new Float32Array(90); private jsBuf = new Float32Array(90); private sortBuf = new Float32Array(90); private fi = 0; private lastT = performance.now();
  private probe = { trying: false, steady: 0, backoff: 4 };
  private median(b: Float32Array) { this.sortBuf.set(b); this.sortBuf.sort(); return this.sortBuf[45]; }
  adapt(js: number) {
    const now = performance.now(); this.ftBuf[this.fi] = now - this.lastT; this.jsBuf[this.fi] = js; this.lastT = now;
    if (++this.fi < 90) return; this.fi = 0;
    if (QS.has("fixdpr") || !gfx.dynRes) return;
    const med = this.median(this.ftBuf), jsMed = this.median(this.jsBuf), target = 1000 / 60, step = 0.125, lo = this.prMin() / Math.max(1e-3, this.prMax()), P = this.probe;
    let next = this.dyn;
    if (P.trying) { P.trying = false; if (med > target * 1.1) { P.backoff = Math.min(32, P.backoff * 2); return this.setDyn(this.dyn - step, lo); } P.backoff = 4; }
    if (med > target * 1.1 && jsMed < med * 0.6) next = this.dyn - step;
    else if (med < target * 0.8) next = this.dyn + step;
    else if (med <= target * 1.08 && this.dyn < 1 && ++P.steady >= P.backoff) { P.steady = 0; P.trying = true; next = this.dyn + step; }
    this.setDyn(next, lo);
  }
  private setDyn(v: number, lo: number) {
    const d = Math.min(1, Math.max(lo, v)); if (Math.abs(d - this.dyn) < 1e-3) return;
    this.dyn = d; this.resize();
  }
  private shadowTick = 0; private shadowScene: THREE.Scene | null = null;
  /** js = the frame's JS before this call (sim + prep), for the dynamic resolution's CPU-or-GPU test */
  render(dt: number, js = 0) {
    const t0 = performance.now(); this.renderer.info.reset(); gpu.seg("scene");
    // the shadow map's refresh rate (graphics shadowHalfRate, Low): always on a scene switch
    const sm = this.renderer.shadowMap; sm.autoUpdate = false;
    sm.needsUpdate = !gfx.shadowHalfRate || this.scene !== this.shadowScene || (++this.shadowTick & 1) === 0; this.shadowScene = this.scene;
    preCull(this.scene, this.camera, this.sun, sm.needsUpdate); // render/cull.ts: statics outside both frusta sit out this call only
    if (this.post) this.composer.render(dt); else { this.renderer.render(this.scene, this.camera); gpu.seg("post"); }
    postCull(); sm.autoUpdate = true; // other render calls (the map bake, portraits) update shadows as before
    gpu.endFrame();
    this.adapt(js + performance.now() - t0);
  }
  /** world point under the mouse on the plane y = h */
  pick(ndcX: number, ndcY: number, h = 0.9) {
    const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const p = new THREE.Vector3(); rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -h), p); return p;
  }
}
