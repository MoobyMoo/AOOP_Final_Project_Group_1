// The placement check's census (tools/placecheck.mjs; Moo, 2026-11-28: "we set the characters to stand on places that
// make sense like in the base too right they shouldnt be put into the walls"). Every body the game places, read from
// the game itself: the vault's cast where story/vault.ts stood them, the hero's vault spawn and the pod's pad, and in a
// raid the Grove Keeper, every entry point a destination can drop you at and the co-op guest's spot beside it. Each
// is judged by dev/placement-geo.ts against the scene's own triangles. Loaded on demand by window.__g.placement().
import * as THREE from "three";
import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { vs } from "../story/vault-cast";
import { storyRun } from "../story/raid-state";
import { SPAWN } from "../home/catalog";
import { POD_PAD } from "../home/dispatch";
import { room } from "../home/bunker-state";
import { facObj } from "../home/vault-room";
import { checkPlace, defOf } from "../home/facilities-place";
import { VAULT_BODY_R } from "../home/vault-walk";
import { ENTRY_POINTS } from "../core/deployment";
import { PLAYER } from "../combat/weapons";
import { walkable } from "../world/grid-core";
import { clearance } from "../world/grid-collide";
import { standHeight } from "../world/terrain-height";
import { guestSpotNear } from "../net/host";
import { type Body, cut, isGround, judge, solids } from "./placement-geo";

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
/** a named object's world box, skinned bodies as posed (console probes while fixing a placement) */
export function boxOf(name: string) {
  const o = G.stage.scene.getObjectByName(name);
  if (!o) return null;
  o.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(o, true),
    r = (v: number) => Math.round(v * 100) / 100;
  return { min: [r(b.min.x), r(b.min.y), r(b.min.z)], max: [r(b.max.x), r(b.max.y), r(b.max.z)] };
}
/** the outline of everything solid at height h within `reach` of (x, z), rounded (console probes while fixing) */
export function outlineAt(x: number, z: number, h: number, reach = 1) {
  const r = (v: number) => Math.round(v * 100) / 100;
  return cut(solids(G.stage.scene, castSkip()), G.stage.scene, { who: "", x, z, y: 0, yaw: 0, r: 0 }, h, reach).map(
    (s) => `${s.owner} ${r(s.x0)},${r(s.z0)} -> ${r(s.x1)},${r(s.z1)}`,
  );
}
