// The placement check's census (tools/placecheck.mjs; Moo, 2026-11-28: "we set the characters to stand on places that
// make sense like in the base too right they shouldnt be put into the walls"). Every body the game places, read from
// the game itself: the vault's cast where story/vault.ts stood them, the hero's vault spawn and the pod's pad, and in a
// raid the Grove Keeper, every entry point a destination can drop you at and the co-op guest's spot beside it. Each
// is judged by dev/placement-geo.ts against the scene's own triangles. Loaded on demand by window.__g.placement().
import * as THREE from "three";
import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { vs } from "../story/vault-cast";
import { openQuestLog } from "../story/vault";
import { storyRun } from "../story/raid-state";
import { SPAWN } from "../home/catalog";
import { POD_PAD } from "../home/dispatch";
import { pp, room } from "../home/bunker-state";
import { facObj } from "../home/vault-room";
import { checkPlace, defOf } from "../home/facilities-place";
import { TALK_GAP, VAULT_BODY_R, collide } from "../home/vault-walk";
import { ENTRY_POINTS } from "../core/deployment";
import { PLAYER } from "../combat/weapons";
import { walkable } from "../world/grid-core";
import { clearance, collide as worldCollide } from "../world/grid-collide";
import { standHeight } from "../world/terrain-height";
import { guestSpotNear } from "../net/host";
import { type Body, clipDepth, isGround, judge, solids } from "./placement-geo";
import { podExtent } from "../home/pod-send";

/** the station each vault NPC belongs to: its counter, desk or chair (story/vault.ts AT, home/vault-layout.ts) */
const STATION: Record<string, string> = { fence: "fence", sal: "sal", radio: "radio" };
/** the whole cast's rigs and marks: bodies, not walls */
function castSkip() {
  const roots: THREE.Object3D[] = [localPlayer().rig.root];
  for (const p of vs.placed) roots.push(p.rig.root);
  if (storyRun.keeper) roots.push(storyRun.keeper.rig.root);
  return (o: THREE.Object3D) => {
    for (let q: THREE.Object3D | null = o; q; q = q.parent) {
      if (roots.includes(q) || q.name.startsWith("mark_")) return true;
      if (/^(chunk|grass|terrain|water|decals|backdrop|contactShades|glitch-cols)/.test(q.name)) return true;
    }
    return false;
  };
}
function vaultBodies(): Body[] {
  const out: Body[] = vs.placed.map((p) => ({
    who: `vault:${p.id}${p.free ? " (free-standing)" : ""}`,
    x: p.at.x,
    z: p.at.z,
    y: 0,
    yaw: p.yaw,
    r: VAULT_BODY_R,
    own: p.id === "barney" ? (p.free ? null : armchair()) : facObj(STATION[p.id]),
  }));
  out.push({ who: "vault:hero spawn", x: SPAWN.x, z: SPAWN.z, y: 0, yaw: 0, r: VAULT_BODY_R });
  out.push({
    who: "vault:hero on the pod's pad",
    x: POD_PAD.x,
    z: POD_PAD.z,
    y: POD_PAD.y,
    yaw: 0,
    r: VAULT_BODY_R,
    own: room.pod?.root ?? null,
  });
  return out;
}
const armchair = () => {
  let o: THREE.Object3D | null = null;
  G.stage.scene.traverse((q) => {
    if (q.userData.starter && q.name.includes("armchair")) o = q;
  });
  return o;
};
/** a raid's bodies, plus each placement's nav verdict (walkable, clear by the hero's radius) */
function raidBodies() {
  const out: (Body & { nav: string[] })[] = [];
  const k = storyRun.keeper;
  if (k)
    out.push({
      who: "raid:the Grove Keeper",
      x: k.x,
      z: k.z,
      y: k.rig.root.position.y,
      yaw: k.yaw,
      r: VAULT_BODY_R,
      own: k.camp,
      nav: [],
    });
  for (const e of ENTRY_POINTS) {
    const guest = guestSpotNear(e.x, e.z, e.facing);
    for (const [who, x, z] of [
      [`raid:entry ${e.id}`, e.x, e.z],
      [`raid:co-op guest beside ${e.id}`, guest.x, guest.z],
    ] as const) {
      const nav: string[] = [];
      if (!walkable(x, z)) nav.push("not walkable on the nav grid");
      else if (clearance(x, z) < PLAYER.radius - 0.02)
        nav.push(`only ${clearance(x, z).toFixed(2)} u from a collider (the hero needs ${PLAYER.radius})`);
      if (Math.hypot(x - e.x, z - e.z) < 0.01 && who.includes("guest")) nav.push("on top of the host");
      out.push({ who, x, z, y: standHeight(x, z), yaw: e.facing, r: PLAYER.radius, nav });
    }
  }
  return out;
}
/** build mode must refuse the cell a vault body stands on (a Potted Palm, the smallest thing you can build) */
function buildable(b: Body) {
  const palm = defOf("plant")!,
    cx = Math.round(b.x),
    cz = Math.round(b.z);
  return checkPlace(G.save.base, palm, cx, cz, 0).ok
    ? [`build mode lets a Potted Palm go on its cell ${cx},${cz}`]
    : [];
}
export type Verdict = { who: string; x: number; z: number; bad: string[] };
/** every placed body in the current scene (the vault or a raid) and what is wrong with where it stands */
export function report(): Verdict[] {
  const skip = castSkip(),
    meshes = solids(G.stage.scene, skip),
    ground = solids(G.stage.scene, (o) => !isGround(o)),
    root = G.stage.scene;
  const bodies: (Body & { nav?: string[] })[] = G.scene === "bunker" ? vaultBodies() : raidBodies();
  return bodies.map((b) => ({
    who: b.who,
    x: Math.round(b.x * 100) / 100,
    z: Math.round(b.z * 100) / 100,
    bad: [...(b.nav ?? []), ...(G.scene === "bunker" ? buildable(b) : []), ...judge(b, meshes, ground, root)],
  }));
}

// ---------------------------------------------------------------- bodies never inside each other (Moo's Barney shot)
/** the station E opens for each vault NPC (home/vault-stations.ts open) */
const TALK_STATION: Record<string, string> = { fence: "sell", sal: "sal", radio: "radio", barney: "barney" };
/** two bodies' centres no closer than this in the vault: the hero's circle and the NPC's, less a hair */
const APART = 2 * VAULT_BODY_R - 0.02;
/** one walker: where it stands, its body's radius, and the game's own push-out for it (the vault's or the raid's) */
type Walker = { p: { x: number; z: number }; r: number; push: () => void };
/** the closest the walker's centre comes to (x, z) walking straight at it from 16 directions at walking pace, through
 *  the game's own collision, and the bearing it came from. Starts that collide() moves away are behind a wall */
function closest(w: Walker, x: number, z: number) {
  let worst = { d: Infinity, from: "" };
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    w.p.x = x + Math.sin(a) * 2.8;
    w.p.z = z + Math.cos(a) * 2.8;
    w.push();
    if (Math.hypot(w.p.x - x, w.p.z - z) < 2.0) continue;
    for (let f = 0; f < 140; f++) {
      const tx = x - w.p.x,
        tz = z - w.p.z,
        l = Math.hypot(tx, tz) || 1;
      w.p.x += (tx / l) * PLAYER.speed * (1 / 60);
      w.p.z += (tz / l) * PLAYER.speed * (1 / 60);
      w.push();
      const d = Math.hypot(w.p.x - x, w.p.z - z);
      if (d < worst.d) worst = { d, from: `${Math.round(a * 57.3)} deg` };
    }
  }
  return worst;
}
/** walk the hero straight into every NPC of the scene: the vault's cast through the vault's collide(), the raid's
 *  Grove Keeper through the raid's. The two bodies must stay apart. The hero is put back after */
export function walkInto() {
  const out: Verdict[] = [],
    me = localPlayer();
  const raid = G.scene !== "bunker",
    keep = (raid ? me.pp : pp).clone(),
    w: Walker = raid
      ? { p: me.pp, r: PLAYER.radius, push: () => worldCollide(me.pp, PLAYER.radius, true) }
      : { p: pp, r: VAULT_BODY_R, push: collide };
  const npcs = raid
    ? storyRun.keeper
      ? [{ id: "the Grove Keeper", x: storyRun.keeper.x, z: storyRun.keeper.z }]
      : []
    : vs.placed.map((q) => ({ id: q.id as string, x: q.at.x, z: q.at.z }));
  for (const n of npcs) {
    const worst = closest(w, n.x, n.z),
      apart = w.r + VAULT_BODY_R - 0.02;
    const bad =
      worst.d < apart ? [`the hero walked ${(apart - worst.d).toFixed(2)} u into it (from ${worst.from})`] : [];
    out.push({ who: `${raid ? "raid" : "vault"}:${n.id}`, x: n.x, z: n.z, bad });
  }
  (raid ? me.pp : pp).copy(keep);
  return out;
}
/** put the hero `d` from an NPC at bearing `a` (radians, 0 = +z) through collide(), facing away: the talk test starts
 *  here */
export function standBy(id: string, a: number, d: number) {
  const p = vs.placed.find((q) => q.id === id)!;
  pp.set(p.at.x + Math.sin(a) * d, 0, p.at.z + Math.cos(a) * d);
  collide();
  room.face = a;
  return TALK_STATION[id] ?? "talk";
}
/** once a talk has opened: the two a talking distance apart, the hero turned to face the NPC */
export function talkVerdict(id: string): Verdict {
  const p = vs.placed.find((q) => q.id === id)!,
    d = Math.hypot(pp.x - p.at.x, pp.z - p.at.z),
    want = Math.atan2(p.at.x - pp.x, p.at.z - pp.z),
    off = Math.abs(Math.atan2(Math.sin(want - room.face), Math.cos(want - room.face))),
    bad: string[] = [];
  if (d < APART) bad.push(`the hero stands ${(APART - d).toFixed(2)} u inside it`);
  else if (id === "barney" && d < TALK_GAP - 0.05) bad.push(`the hero talks from ${d.toFixed(2)} u, not ${TALK_GAP}`);
  if (off > 0.6) bad.push(`the hero faces ${Math.round(off * 57.3)} deg away from it`);
  return { who: `vault:talk to ${id}`, x: Math.round(pp.x * 100) / 100, z: Math.round(pp.z * 100) / 100, bad };
}

// ---------------------------------------------------------------- the Banana Express never passes through its pod
/** one frame of a send (tools/launchcheck.mjs samples every frame): how deep the hero's body goes into the pod's own
 *  meshes, how high he stands, and how far out and up the motes reach. The pod's meshes are read once per send */
let podMeshes: THREE.Mesh[] | null = null;
export function podSample() {
  const pod = room.pod?.root;
  if (!pod) return null;
  podMeshes ??= solids(G.stage.scene, (o) => {
    for (let q: THREE.Object3D | null = o; q; q = q.parent) if (q === pod) return false;
    return true;
  });
  const body = { who: "hero", x: pp.x, z: pp.z, y: room.lift, yaw: room.face, r: VAULT_BODY_R - 0.05 },
    clip = clipDepth(body, podMeshes, G.stage.scene),
    e = podExtent();
  return {
    launching: room.launching,
    clip: Math.round(clip.d * 100) / 100,
    into: clip.owner,
    lift: Math.round(room.lift * 100) / 100,
    shown: localPlayer().rig.root.visible,
    motesR: Math.round(e.motesR * 100) / 100,
    motesY: Math.round(e.motesY * 100) / 100,
  };
}
/** the local hero drawn whole: shown, and no material of his still dissolving (after an arrival, after a reset) */
export function heroWhole() {
  const root = localPlayer().rig.root;
  let dis = 0;
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    for (const q of Array.isArray(m) ? m : m ? [m] : [])
      dis = Math.max(dis, (q.userData.dissolve as { uDis: { value: number } } | undefined)?.uDis.value ?? 0);
  });
  return { shown: root.visible, dis };
}
/** the vault's Notes page (tools/placecheck.mjs reads the moved builds in it) */
export const openNotes = () => openQuestLog("notes");
/** each placed NPC's head socket height and the top of its drawn body (hat included), as posed (marks' lift) */
export function npcTops() {
  const box = new THREE.Box3(),
    at = new THREE.Vector3();
  return vs.placed.map((p) => {
    p.rig.root.updateMatrixWorld(true);
    box.setFromObject(p.rig.root, true);
    p.rig.sockets.head.getWorldPosition(at);
    return { id: p.id, head: Math.round(at.y * 100) / 100, top: Math.round(box.max.y * 100) / 100 };
  });
}
