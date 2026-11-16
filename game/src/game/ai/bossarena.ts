// The foreman's yard during his fight (ai/bossfight.ts runs it): the per-raid props he can break (two sandbag runs,
// three molasses drums, the crates he throws), the crate he hoists for a toss and the crates in flight with their soft
// shadows. Static scenery can't break, so the breakable props are per-raid meshes with per-raid blockers
// (world/grid.ts block/unblock). Positions: world/map/grove.ts BOSS_PROPS.
import * as THREE from "three";
import { G, V, flat, type Enemy } from "../core/state";
import { BOSS, type BossPoint } from "./bossdata";
import { asset, buildReady } from "../world/kit_build";
import { mergePieces } from "../world/kitutil";
import { block, unblock, type Blocker } from "../world/grid";
import { CRATE_RULES, placeCrate } from "./bossyard";
import { standHeight } from "../world/terrain";
import { BOSS_PROPS } from "../world/map/grove";
import { sfx } from "../core/audio";
import { floatText, burst } from "../../fx";
import { hurtPlayer } from "../actors/player";
import { addPuddle } from "../world/hazards";
import { impactRing } from "./telegraph";

/** what a breakable leaves behind when it goes (colour, text); the thrown-crate rules are ai/bossyard.ts */
const ARENA = {
  bits: {
    drum: { color: "#b8681c", word: "SPLORT", wordColor: "#9a5414", n: 22, power: 1.6, wordSize: 22 },
    sandbag: { color: "#d8c08a", word: "FWUMP", wordColor: "#8a6a3a", n: 26, power: 1.8, wordSize: 20 },
    crate: { color: "#b88a52", word: "CRUNCH", wordColor: "#8a5a34", n: 18, power: 1.4, wordSize: 20 },
  },
  drumRadius: 0.55,
  /** the toss arc's peak height (u) and the crate's tumble (rad/s) */
  arc: 4.2,
  tumble: { x: 7, z: 4 },
} as const;

export type BreakableKind = "sandbag" | "drum" | "crate";
export type Breakable = {
  kind: BreakableKind;
  obj: THREE.Object3D;
  blockers: Blocker[];
  x: number;
  z: number;
  r: number;
  puddle?: { x: number; z: number; r: number };
};
export type Flying = { obj: THREE.Object3D; shadow: THREE.Mesh; from: THREE.Vector3; to: BossPoint; t: number };
export type Arena = { breakables: Breakable[]; flying: Flying[]; held: THREE.Object3D | null };

const shadowTex = makeShadowTexture();
const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const scratch = new THREE.Vector3();

function makeShadowTexture() {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const x = c.getContext("2d")!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(0,0,0,0.85)");
  g.addColorStop(0.6, "rgba(0,0,0,0.45)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
/** a flying crate's ground shadow, pooled: made once, reused by every later throw (no material per throw) */
const shadowSpare: THREE.Mesh[] = [];
function makeShadow() {
  const m = shadowSpare.pop() ?? newShadow();
  (m.material as THREE.MeshBasicMaterial).opacity = 0;
  G.stage.scene.add(m);
  return m;
}
function newShadow() {
  const mat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0, depthWrite: false });
  const m = new THREE.Mesh(shadowGeo, mat);
  m.renderOrder = 2;
  return m;
}
/** stage.warm's stand-in for the crate shadow (core/raid.ts): it joins the pool afterwards */
export function arenaWarmKit(): THREE.Object3D[] {
  const m = newShadow();
  shadowSpare.push(m);
  return [m];
}
function dropShadow(m: THREE.Mesh) {
  m.removeFromParent();
  shadowSpare.push(m);
}

/** a separate mesh for one kit asset (a stand-in box until the kit has loaded); it goes with the raid */
export function prop(name: string, x: number, z: number, yaw: number, scale = 1) {
  let obj: THREE.Object3D;
  if (buildReady()) {
    const b = asset(name);
    obj = mergePieces(b.pieces);
    obj.add(b.parts.root);
  } else obj = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: "#8a6a3a" }));
  obj.position.set(x, standHeight(x, z), z);
  obj.rotation.y = yaw;
  obj.scale.setScalar(scale);
  obj.userData.perRaid = true;
  G.stage.scene.add(obj);
  return obj;
}
/** circles along a box footprint: the per-raid blockers a long prop needs (block() only knows circles) */
function footprintBlockers(obj: THREE.Object3D, shots: boolean) {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  const c = box.getCenter(new THREE.Vector3());
  const alongX = size.x >= size.z;
  const length = Math.max(size.x, size.z);
  const r = Math.max(0.3, Math.min(size.x, size.z) / 2);
  const n = Math.max(1, Math.round(length / (r * 1.6)));
  const blockers: Blocker[] = [];
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0 : (i / (n - 1) - 0.5) * (length - 2 * r);
    blockers.push(block(c.x + (alongX ? t : 0), c.z + (alongX ? 0 : t), r, shots, true, "boss-prop"));
  }
  return { blockers, x: c.x, z: c.z, r: Math.max(length, r * 2) / 2 };
}
/** the yard's per-raid props: two sandbag runs (waist-high: shots pass) and three molasses drums */
export function spawnArena(): Arena {
  const breakables: Breakable[] = [];
  for (const s of BOSS_PROPS.sandbags) {
    const obj = prop("sandbags", s.x, s.z, s.yaw);
    breakables.push({ kind: "sandbag", obj, ...footprintBlockers(obj, false) });
  }
  for (const d of BOSS_PROPS.drums) {
    const obj = prop("barrel_rust", d.x, d.z, d.x * 1.7, 1.15);
    obj.name = "molasses-drum";
    const blockers = [block(d.x, d.z, ARENA.drumRadius, true, true, "boss-prop")];
    breakables.push({ kind: "drum", obj, blockers, x: d.x, z: d.z, r: ARENA.drumRadius, puddle: { ...d } });
  }
  return { breakables, flying: [], held: null };
}
/** a prop he smashed: its blockers go, its bits fly, and a drum leaves a molasses puddle */
export function breakProp(arena: Arena, b: Breakable) {
  const i = arena.breakables.indexOf(b);
  if (i < 0) return;
  arena.breakables.splice(i, 1);
  for (const k of b.blockers) unblock(k);
  b.obj.removeFromParent();
  const bits = ARENA.bits[b.kind];
  const at = V(b.x, b.z, standHeight(b.x, b.z) + 0.6);
  burst(at, bits.n, bits.color, bits.power, bits.power);
  floatText(bits.word, at.setY(at.y + 1.4), bits.wordColor, bits.wordSize);
  if (b.puddle) addPuddle(b.puddle.x, b.puddle.z, b.puddle.r);
  sfx("thunk");
}
/** the phase-3 smash: every drum left bursts */
export function burstDrums(arena: Arena) {
  for (let i = arena.breakables.length - 1; i >= 0; i--) {
    if (arena.breakables[i].kind === "drum") breakProp(arena, arena.breakables[i]);
  }
}
/** his pound flattens sandbags and crates within reach (phase 2 on: the arena wears down) */
export function flattenAround(arena: Arena, at: BossPoint, reach: number) {
  for (let i = arena.breakables.length - 1; i >= 0; i--) {
    const b = arena.breakables[i];
    if (b.kind !== "drum" && Math.hypot(b.x - at.x, b.z - at.z) < reach + b.r) breakProp(arena, b);
  }
}
/** what his charge runs into at (x, z): a breakable within reach, or null */
export function breakableAt(arena: Arena, x: number, z: number): Breakable | null {
  for (const b of arena.breakables) if (Math.hypot(b.x - x, b.z - z) < b.r + 0.35) return b;
  return null;
}

// ---------------------------------------------------------------- crates
/** the toss tell: he hoists a crate over his head and holds it there until it flies */
export function hoistCrate(arena: Arena, e: Enemy) {
  if (!arena.held) arena.held = prop("crate_wood", e.p.x, e.p.z, 0);
}
export function holdCrate(arena: Arena, e: Enemy, lift: number) {
  if (!arena.held) return;
  arena.held.position.set(e.p.x, e.p.y + e.rig.bounds.height * (0.95 + 0.25 * lift), e.p.z);
  arena.held.rotation.set(0.2, e.face, 0);
}
export function dropHeld(arena: Arena) {
  if (!arena.held) return;
  arena.held.removeFromParent();
  arena.held = null;
}
/** the crate he has been holding overhead flies at where you stood when he grabbed it */
export function throwCrate(arena: Arena, e: Enemy, target: BossPoint) {
  const obj = arena.held ?? prop("crate_wood", e.p.x, e.p.z, 0);
  arena.held = null;
  const overhead = obj.position.y > e.p.y + 1;
  const hand = V(Math.sin(e.face) * 0.8, Math.cos(e.face) * 0.8, 2.6);
  const from = overhead ? obj.position.clone() : e.p.clone().add(hand);
  obj.position.copy(from);
  arena.flying.push({ obj, shadow: makeShadow(), from, to: { ...target }, t: 0 });
  sfx("throw");
}
/** crates in flight; returns true when one landed on you */
export function updateFlying(arena: Arena, dt: number): boolean {
  let hit = false;
  for (let i = arena.flying.length - 1; i >= 0; i--) {
    const c = arena.flying[i];
    c.t += dt;
    const k = Math.min(1, c.t / BOSS.toss.flight);
    const ground = standHeight(c.to.x, c.to.z);
    const x = c.from.x + (c.to.x - c.from.x) * k;
    const z = c.from.z + (c.to.z - c.from.z) * k;
    const y = c.from.y + (ground - c.from.y) * k + Math.sin(k * Math.PI) * ARENA.arc;
    c.obj.position.set(x, y, z);
    c.obj.rotation.x += dt * ARENA.tumble.x;
    c.obj.rotation.z += dt * ARENA.tumble.z;
    // its own soft shadow, under the crate as it flies: darker and tighter as it comes down
    const h = y - ground;
    c.shadow.position.set(x, ground + 0.05, z);
    c.shadow.scale.setScalar(1.2 + h * 0.18);
    (c.shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.15, 0.7 - h * 0.08);
    if (k < 1) continue;
    arena.flying.splice(i, 1);
    dropShadow(c.shadow);
    if (crateLands(arena, c)) hit = true;
  }
  return hit;
}
function crateLands(arena: Arena, c: Flying): boolean {
  const at = scratch.set(c.to.x, standHeight(c.to.x, c.to.z), c.to.z);
  burst(V(at.x, at.z, at.y + 0.5), 18, ARENA.bits.crate.color, 1.4, 1.5);
  impactRing(at, BOSS.toss.radius, ARENA.bits.crate.color);
  sfx("thunk");
  G.stage.trauma = Math.min(1, G.stage.trauma + 0.25);
  const inRing = flat(at, G.pp) <= BOSS.toss.radius;
  const hit = inRing && hurtPlayer(at, "foreman crate", BOSS.toss.damage, undefined, BOSS.blunt) > 0;
  if (keepCrate(arena, c, at)) return hit;
  c.obj.removeFromParent();
  burst(V(at.x, at.z, at.y + 0.6), 12, ARENA.bits.crate.color, 1.2);
  return hit;
}
/** it stays where it landed (new cover, new bait for his charge) when the yard rules allow (ai/bossyard.ts) */
function keepCrate(arena: Arena, c: Flying, at: THREE.Vector3): boolean {
  let standing = 0;
  for (const b of arena.breakables) if (b.kind === "crate") standing++;
  const blocker = placeCrate(at, standing, G.pp);
  if (!blocker) return false;
  c.obj.position.copy(at);
  c.obj.rotation.set(0, c.obj.rotation.y, 0);
  const r = CRATE_RULES.radius;
  arena.breakables.push({ kind: "crate", obj: c.obj, blockers: [blocker], x: at.x, z: at.z, r });
  return true;
}
/** a phase change or the KO clears the air: no crate in flight, none held */
export function clearCrates(arena: Arena) {
  dropHeld(arena);
  for (const c of arena.flying) {
    dropShadow(c.shadow);
    c.obj.removeFromParent();
  }
  arena.flying.length = 0;
}
