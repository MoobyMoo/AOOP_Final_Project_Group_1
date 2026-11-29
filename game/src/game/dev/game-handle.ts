// The test tools' handle on the running game (window.__g): the state, the nav grid and lint, the level's hooks, the
// fauna, the sea, the boss fixtures and a teleport. Installed once by main.ts at boot, where it always was in the
// order (code-health D, split from main.ts).
import * as THREE from "three";
import { G } from "../core/state";
import { lastSpawn } from "../core/raid";
import { exitStatus } from "../world/props";
import { exits } from "../world/props-live";
import { localPlayer } from "../core/players";
import { legacyG } from "../dev/legacy-g";
import { los, areaAt, placeAt, setGate } from "../world/grid";
import { clearance, collide } from "../world/grid-collide";
import { lintReport } from "../world/grid-lint";
import { exactReach, areaStats } from "../world/grid-reach";
import { path, pathLength } from "../world/grid-path";
import { walkable, gates } from "../world/grid-core";
import { worldStats, countVisible, scattered } from "../world/world";
import { blockoutSvg } from "../world/map/dump";
import { houseFootprints } from "../world/buildings";
import { houses } from "../world/buildings-live";
import { faunaStats, faunaList } from "../ai/fauna";
import { groundHeight } from "../world/terrain-height";
import { CONTAINER_SOCKETS } from "../world/map/grove";
import { homeApi } from "../home/bunker";
import { vs } from "../story/vault-cast";
import { dropItem } from "../loot/loot-search";
import { placeItem } from "../loot/crates";
import { levelHooks } from "../dev/levelhooks";
import { setBot } from "../core/botdrive";
import { bossFights, bossThreats } from "../ai/bossfight";
import { bossDebug } from "../ai/bossfight-show";
import { BOSS, inAttackArea } from "../ai/boss";
import { headCenter } from "../combat/headshot";
import type { Enemy } from "../core/state";
import { puddleList } from "../world/hazards";
import { canBeAt, shipDist } from "../actors/swim";
import { tintNow } from "../actors/swimfx";

/** set window.__g (tools/*.mjs read it) */
export function installGameHandle() {
  (window as unknown as { __g: unknown }).__g = {
    G: legacyG(),
    path,
    walkable,
    los,
    collide,
    home: homeApi,
    /** where every placed body stands and what is wrong with it (dev/placement.ts; tools/placecheck.mjs) */
    placement: () => import("./placement"),
    /** each vault NPC's walk blend, 0 = standing (tools/talkpose.mjs) */
    npcMoves: () => vs.placed.map((n) => (n.rig as unknown as { gait?: { wMove: number } }).gait?.wMove ?? 0),
    /** where each vault NPC stands (tools/talkpose.mjs: a talk turns the hero to the person, home/vault-walk.ts) */
    npcAt: () => vs.placed.map((n) => ({ id: n.id, x: n.at.x, z: n.at.z })),
    info: () => ({ calls: G.stage.renderer.info.render.calls, tris: G.stage.renderer.info.render.triangles }),
    // map v3 checks: lint report, world build stats, objects in the current frame (G1-21), teleport, gates
    level: levelHooks,
    lint: lintReport,
    exactReach,
    clearance,
    sockets: CONTAINER_SOCKETS,
    fauna: faunaStats,
    faunaList,
    areas: () => areaStats(houseFootprints()),
    areaAt,
    placeAt,
    feet: () => houseFootprints(),
    loot: {
      dropItem: (item: string, from: THREE.Vector3, aim: number, n?: number) =>
        dropItem(localPlayer(), item, from, aim, n),
      placeItem,
    },
    world: () => worldStats,
    density: () =>
      countVisible(G.stage.camera, [
        ...G.crates,
        ...G.enemies.filter((e) => !e.down).map((e) => ({ x: e.p.x, z: e.p.z })),
      ]),
    tp: (x: number, z: number) => {
      localPlayer().pp.set(x, groundHeight(x, z), z);
      localPlayer().vel.set(0, 0, 0);
    },
    gates,
    setGate,
    pathLength,
    houses,
    svg: () => blockoutSvg(scattered),
    exits: () => exits.map((e) => ({ id: e.id, kind: e.kind, x: e.x, z: e.z, ...exitStatus(e) })),
    spawn: () => lastSpawn,
    // the sea (tools/swimtest.mjs): where the hero is in the water and what it is doing to him
    canBe: (x: number, z: number) => canBeAt(x, z, G.bot),
    swim: () => ({
      ship: shipDist(localPlayer().pp.x, localPlayer().pp.z),
      state: localPlayer().swim.state,
      depth: localPlayer().swim.depth,
      out: localPlayer().swim.out,
      drowning: localPlayer().swim.drowning,
      hinted: localPlayer().swim.hinted,
      lost: localPlayer().swim.lost,
      stamina: localPlayer().stamina,
      hp: localPlayer().hp,
      alive: localPlayer().alive,
      gun: localPlayer().gun.root.visible,
      mag: localPlayer().mag,
      sprinting: localPlayer().sprinting,
      x: localPlayer().pp.x,
      z: localPlayer().pp.z,
      y: localPlayer().pp.y,
      tint: tintNow(),
    }),
    // the boss fight (tools/bossfight.mjs fixtures and captures): what is on screen, the puddles, a scripted controller
    boss: bossDebug,
    bossBrain: () => [...bossFights()][0] ?? null,
    head: devHead,
    /** who knocked this enemy out and with what ("<by the local player>:<weapon>"), for the co-op job credit check */
    koOf: (id: number) => {
      const ko = G.enemies.find((e) => e.id === id)?.ko;
      return ko ? `${ko.by.local}:${ko.weapon}` : null;
    },
    bossConst: BOSS,
    bossArea: inAttackArea,
    bossThreats: () => bossThreats(localPlayer()),
    puddles: puddleList,
    setBot,
  };
}
/** where a head is (dev hook for the boss fixtures: they aim there) */
function devHead(e: Enemy) {
  const v = new THREE.Vector3();
  headCenter(e, v);
  return { x: v.x, y: v.y, z: v.z };
}
