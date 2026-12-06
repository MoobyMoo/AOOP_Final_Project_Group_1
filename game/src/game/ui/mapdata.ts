// What the M map and the minimap show, gathered from the world (read only) in one place:
// the frames of the two levels, the demo edge and the locked routes north, labels, exits, level links and the boss.
// No regular enemies and no loot (Duckov's map never shows them: research/duckov-map FINDINGS 3).
import { ROUTE_LOCKS, BOSS_ARENA, DEMO, DEMO_BORDER, inDemo as worldInDemo, portalOpen } from "../world/map/grove";
import { CLEARINGS, PORTALS, ZIPLINES, UNDER_X } from "../world/layout";
import { exitStatus } from "../world/props";
import { exits } from "../world/props-live";
import { EXIT_SITES } from "../world/map/exit-sites";
import { type Pt } from "../world/map/types";
import { bossMarkers } from "../ai/enemies";
import type { MapFrame } from "./mapshape";
import { fieldShelters } from "../world/shelters";
/** Duckov's markers default to white (MAP_FINDINGS "Map UI"); ours is the cream of the ink */
export const PIN_DEFAULT = "#f3ead6";

export type Level = "surface" | "under";
export const levelOf = (x: number): Level => (x > UNDER_X ? "under" : "surface");

/** the demo slice (G1.5 brief, "Demo scope"): Exile Beach to the Old Plantation, with a strip of the closed north.
 *  The frame only bounds the bake: the map is cut to the island's shape (mapshape.ts), so it leaves room around the
 *  outline for the sea sliver, the torn north edge and the drop shadow */
// map v6: room for the dimmed surroundings and the vignette round the play space
export const SURFACE: MapFrame = { minX: -150, maxX: 134, minZ: -40, maxZ: 152 };
/** the grotto sub-level: its own image, never drawn beside the surface (the level toggle picks one) */
export const UNDER: MapFrame = { minX: 132, maxX: 206, minZ: -40, maxZ: 78 };
const frameOf = (l: Level) => (l === "surface" ? SURFACE : UNDER);

// ---------------------------------------------------------- the demo border and the locked routes (world/map/grove.ts)
export type RouteLock = { id: string; x: number; z: number; label: string; note: string };
/** the route locks on a level. A lock whose far side is underground (the cove cave-in) is shown on both levels: at its
 *  mouth on the surface and at the far end of the fallen-in way down, in the grotto */
export function routeLocks(l: Level): RouteLock[] {
  const out: RouteLock[] = [];
  for (const k of ROUTE_LOCKS) {
    if (levelOf(k.x) === l) out.push({ id: k.id, x: k.x, z: k.z, label: k.label, note: k.note });
    else if (levelOf(k.beyond[0]) === l)
      out.push({ id: k.id + "-far", x: k.beyond[0], z: k.beyond[1], label: k.label, note: k.note });
  }
  return out;
}
/** the demo border west to east (grove DEMO_BORDER, the line the seal and the locks sit on), run out past both sides of
 *  the island so the closed side covers the shore and the tree wall too. Empty with ?north (the whole island is
 *  open) */
export function demoEdge(): Pt[] {
  if (!DEMO || DEMO_BORDER.length < 2) return [];
  const a = DEMO_BORDER[0],
    b = DEMO_BORDER[DEMO_BORDER.length - 1];
  return [[-140, a[1]], ...DEMO_BORDER, [140, b[1]]];
}
/** the closed north as a polygon (the border, closed off over the top of the frame); null when nothing is closed */
export function closedPoly(): Pt[] | null {
  const e = demoEdge();
  return e.length ? [...e, [e[e.length - 1][0], -400], [e[0][0], -400]] : null;
}
/** inside the demo slice: the world's own test (the grotto is in; past the tunnel cave-in is out) */
export const inDemo = (x: number, z: number) => worldInDemo(x, z);
/** the grotto is open in the demo (its cove cave leads down; only the Smuggler Tunnel past the cave-in is closed) */
export const underClosed = DEMO && !worldInDemo(168, 26);

// ---------------------------------------------------------------- markers
/** job = an accepted job's area (story/job-marks.ts): an "!" and a dashed search circle; quiet unless it is tracked */
export type MarkKind = "exit" | "boat" | "link" | "zip" | "lock" | "pin" | "boss" | "danger" | "down" | "job" | "body" | "shelter";
export type Mark = {
  id: string;
  kind: MarkKind;
  x: number;
  z: number;
  label: string;
  r?: number;
  icon?: number;
  color?: string;
  /** the short name under the marker (else the label) */
  name?: string;
  /** drawn quieter: an accepted job you aren't tracking */
  quiet?: boolean;
  /** Current extraction requirements are satisfied (exit and boat markers only). */
  available?: boolean;
};
/** a map marker the player placed (M map, right-click): where, which of the twelve-ish icons, which colour */
export type Pin = { x: number; z: number; i?: number; c?: string };
/** the one-off exits' names; the hatch and the return tubes are named in world/map/exit-sites.ts */
const EXIT_NAMES: Record<string, string> = {
  ...Object.fromEntries(EXIT_SITES.map((s) => [s.id, s.name])),
  raft: "Raft",
  tunnel: "Smuggler Tunnel",
  boat: "Cove boat",
};
/** labels for the areas on a level (the closed north and the closed grotto are not labelled; the shrine is a secret) */
export function areaLabels(l: Level) {
  return CLEARINGS.filter((c) => levelOf(c.x) === l && c.id !== "shrine" && c.name !== "???" && inDemo(c.x, c.z)).map(
    (c) => ({ id: c.id, name: c.name, x: c.x, z: c.z }),
  );
}
/** markers other systems add (story/raid.ts: the secret caches a note revealed). Each returns its marks, any level */
export const extraMarks: (() => Mark[])[] = [];
/** Nearest usable extract on the player's floor, measured in a straight line. */
export function nearestAvailableExit(x: number, z: number) {
  return marks(levelOf(x), []).filter(mark => (mark.kind === "exit" || mark.kind === "boat") && mark.available)
    .sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
}
/** Includes this raid's closed exits so players can compare requirements. */
export function extractionRows(level: Level, x: number, z: number) {
  return exits.filter(exit => levelOf(exit.x) === level && inDemo(exit.x, exit.z)).map(exit => {
    const state = exitStatus(exit);
    return { id: exit.id, x: exit.x, z: exit.z, label: EXIT_NAMES[exit.id] ?? "Extraction", ...state,
      distance: Math.round(Math.hypot(exit.x - x, exit.z - z)) };
  }).sort((a, b) => Number(b.open) - Number(a.open) || a.distance - b.distance);
}
/** every marker on a level right now. Cheap: called when the map opens and a few times a second for the boss */
export function marks(l: Level, pins: Pin[]): Mark[] {
  const f = frameOf(l),
    on = (x: number, z: number) => levelOf(x) === l && x >= f.minX && x <= f.maxX && z >= f.minZ && z <= f.maxZ;
  const out: Mark[] = [];
  for (const shelter of fieldShelters) if (on(shelter.x, shelter.z)) out.push({
    id: `shelter-${shelter.id}`, kind: "shelter", x: shelter.x, z: shelter.z,
    name: shelter.temporary ? "Temporary refuge" : "Built shelter",
    label: "Bed available · Sleep at night or rest with heavy cargo beside the bed",
  });
  for (const e of exits)
    if (e.open && on(e.x, e.z) && inDemo(e.x, e.z)) {
      const state = exitStatus(e);
      out.push({
        id: "exit-" + e.id,
        kind: e.id === "boat" ? "boat" : "exit",
        x: e.x,
        z: e.z,
        label: (EXIT_NAMES[e.id] ?? "Extract") + (state.open ? "" : ` · ${state.reason}`),
        available: state.open,
      });
    }
  for (const p of PORTALS)
    for (const [q, other] of [
      [p.a, p.b],
      [p.b, p.a],
    ] as const) {
      if (
        !portalOpen(p.id) ||
        !on(q.x, q.z) ||
        !inDemo(q.x, q.z) ||
        !inDemo(other.x, other.z) ||
        (p.oneWay && q === p.b)
      )
        continue;
      out.push({
        id: "link-" + p.id + (q === p.a ? "a" : "b"),
        kind: "link",
        x: q.x,
        z: q.z,
        label: levelOf(other.x) === "under" ? "Way down" : "Way up",
      });
    }
  for (const z of ZIPLINES)
    if (on(z.from.x, z.from.z) && inDemo(z.from.x, z.from.z))
      out.push({ id: "zip-" + z.id, kind: "zip", x: z.from.x, z: z.from.z, label: "Zipline" });
  for (const k of routeLocks(l))
    if (on(k.x, k.z)) out.push({ id: "lock-" + k.id, kind: "lock", x: k.x, z: k.z, label: k.label });
  // the boss: the foreman's loading yard (BOSS_ARENA) as the danger area until he is spotted, then the moving "?"
  const live = bossMarkers();
  for (const b of live) {
    const area = b.kind === "danger-area",
      x = area ? BOSS_ARENA.x : b.x,
      z = area ? BOSS_ARENA.z : b.z;
    if (!on(x, z)) continue;
    const kind: MarkKind = b.kind === "defeated" ? "down" : b.kind === "boss" ? "boss" : "danger";
    out.push({
      id: "boss-" + b.id,
      kind,
      x,
      z,
      label: area ? BOSS_ARENA.label : b.label,
      r: area ? BOSS_ARENA.radius : undefined,
    });
  }
  if (!live.length && on(BOSS_ARENA.x, BOSS_ARENA.z))
    out.push({
      id: "boss-" + BOSS_ARENA.id,
      kind: "danger",
      x: BOSS_ARENA.x,
      z: BOSS_ARENA.z,
      label: BOSS_ARENA.label,
      r: BOSS_ARENA.radius,
    });
  for (const f of extraMarks) for (const m of f()) if (on(m.x, m.z)) out.push(m);
  pins.forEach((p, i) => {
    if (on(p.x, p.z))
      out.push({
        id: "pin-" + i,
        kind: "pin",
        x: p.x,
        z: p.z,
        label: "Your marker",
        icon: p.i ?? 0,
        color: p.c ?? PIN_DEFAULT,
      });
  });
  return out;
}
