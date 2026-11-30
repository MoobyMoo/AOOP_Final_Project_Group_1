// Rolling the slice's encounters once per raid (G1.5 population pass; SYSTEMS_PORT A05 EncounterDef). Pure: the same
// rng gives the same raid, and nothing here re-rolls when a map or a screen opens. The result is kept in G.encounters
// so the active population is observable (fps log, bot report).
import type { Spawn } from "../world/map/types";
import { START } from "../world/map/grove";
import { FIXED_SPAWNS } from "../world/map/wildlife";
import { BOSS_ENCOUNTER } from "../world/map/boss-encounter";
import { ENCOUNTERS, type EncounterDef } from "../world/map/encounters";
import { armedChance, rollRaidVisitors, WILD_GUNS } from "./factions";

// Regions own their factions (LORE.md "Regions own their factions"; G1.5 row 55). Duckov's first map, Ground Zero, is
// the plain starter map (research/duckov-re/FINDINGS.md 2.4, 3.2: enemy HP median 60, multipliers 1.00, 28 spawners
// against Storm Zone's 102), and every later map brings its own enemy types. Ours: the demo map (Exile Beach to the Old
// Plantation) is our Ground Zero, and each faction lives in its own region. These are per-map switches; the code they
// turn off stays, because the later regions reuse it.
export type MapId = "ground-zero" | "smugglers-reef" | "crash-site";
export type RegionRoster = {
  name: string;
  /** the Rum Runners' longboat raid event (ai/raid-events.ts): a 55% roll, landing 110-210 s in */
  pirateLanding: boolean;
  /** the lone Hired Gun sniper at Lookout Bend (35% of raids). The office pair always stands: it's the foreman's
   *  turf */
  hiredLookout: boolean;
  /** the crashed saucer: "teaser" = always there, smoking, its pod holding the voucher and salvage, no Zapper;
   *  "zapper" = the old rare (8%) find with the Zapper and plasma cells in the pod */
  saucer: "off" | "teaser" | "zapper";
  /** the Rum Runners' ship anchored offshore, seen from the cove and the beach (a teaser, no fight) */
  pirateShip: boolean;
};
export const REGION_ROSTERS: Record<MapId, RegionRoster> = {
  // the demo: wild monkeys (a few armed), the Peel Gang, the fauna; Hired Guns only at the office safe and the
  // foreman's call-in
  "ground-zero": {
    name: "Exile Beach to the Old Plantation",
    pirateLanding: false,
    hiredLookout: false,
    saucer: "teaser",
    pirateShip: true,
  },
  // after the demo (no map yet): the switches the later regions flip
  "smugglers-reef": {
    name: "Smuggler's Reef",
    pirateLanding: true,
    hiredLookout: false,
    saucer: "off",
    pirateShip: true,
  },
  "crash-site": {
    name: "The Crash Site",
    pirateLanding: false,
    hiredLookout: false,
    saucer: "zapper",
    pirateShip: false,
  },
};
/** the demo's three destinations are all on Ground Zero (core/deployment.ts DestinationDef.map) */
export const DEMO_MAP: MapId = "ground-zero";
let raidMap: MapId = DEMO_MAP;
/** core/raid.ts sets this as a raid starts, from the destination's map */
export const setRaidMap = (id: MapId | undefined) => {
  raidMap = id && id in REGION_ROSTERS ? id : DEMO_MAP;
};
export const raidMapId = () => raidMap;
const raidRoster = () => REGION_ROSTERS[raidMap];
/** a raid's visitors under a region's roster. The roll is the same either way (its own seeded stream), so switching a
 *  faction off never shifts another raid's rolls; the roster only masks what the region doesn't have. */
export function regionVisitors(rng: () => number, roster: RegionRoster = raidRoster()) {
  const rolled = rollRaidVisitors(rng);
  return {
    pirateAt: roster.pirateLanding ? rolled.pirateAt : null,
    pirates: rolled.pirates,
    alien: roster.saucer === "teaser" || (roster.saucer === "zapper" && rolled.alien),
    zapper: roster.saucer === "zapper" && rolled.alien,
    ship: roster.pirateShip,
  };
}

export type RolledEncounter = { id: string; count: number; spawns: (Spawn & { wake: number })[] };
function role(e: EncounterDef, rng: () => number) {
  const total = e.weightedRoles.reduce((a, [, w]) => a + w, 0);
  let r = rng() * total;
  for (const [k, w] of e.weightedRoles) {
    r -= w;
    if (r < 0) return k;
  }
  return e.weightedRoles[e.weightedRoles.length - 1][0];
}
export function rollEncounters(rng: () => number, from: { x: number; z: number } = START): RolledEncounter[] {
  const out: RolledEncounter[] = [];
  ENCOUNTERS.forEach((e, gi) => {
    if (e.conditions.some((c) => c.chance !== undefined && rng() >= c.chance)) {
      out.push({ id: e.id, count: 0, spawns: [] });
      return;
    }
    const want = e.min + Math.floor(rng() * (e.max - e.min + 1));
    const pts = e.points
      .filter(([x, z]) => Math.hypot(x - from.x, z - from.z) >= e.exclusionRadius)
      .map((p) => [...p] as [number, number]);
    for (let i = pts.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [pts[i], pts[j]] = [pts[j], pts[i]];
    }
    const picked: [number, number][] = [];
    for (const p of pts) {
      if (picked.length >= want) break;
      if (picked.every((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) >= 3)) picked.push(p);
    }
    // staggered activation: groups wake 0.35 s apart, members 0.15 s apart, so a raid never wakes everyone in one frame
    out.push({
      id: e.id,
      count: picked.length,
      spawns: picked.map(([x, z], i) => {
        const kind = role(e, rng),
          armed = (kind === "wild" || kind === "bandit") && rng() < armedChance(e.id);
        return {
          kind,
          x,
          z,
          group: e.id,
          wake: gi * 0.35 + i * 0.15,
          ...(armed ? { faction: "wild" as const, gun: WILD_GUNS[Math.floor(rng() * WILD_GUNS.length)] } : {}),
        };
      }),
    });
  });
  return out;
}
/** the demo's whole population for a raid: the boss yard, the fixed camp member, the rolled encounters */
export function demoSpawns(
  rng: () => number,
  roster: RegionRoster = raidRoster(),
): { spawns: (Spawn & { wake: number })[]; rolled: RolledEncounter[] } {
  const rolled = rollEncounters(rng);
  const hired: (Spawn & { wake: number })[] = [
    { kind: "bandit", faction: "hired", gun: "cash_flow", group: "hired-office", x: -6.6, z: 17.2, wake: 1 },
    {
      kind: "bandit",
      faction: "hired",
      gun: "contraband_carbine",
      group: "hired-office",
      x: -10.2,
      z: 18.2,
      wake: 1.15,
    },
  ];
  // the lookout roll is always drawn, so a region without the sniper keeps every later roll the same
  if (rng() < 0.35 && roster.hiredLookout)
    hired.push({
      kind: "bandit",
      faction: "hired",
      gun: "bean_counter",
      group: "hired-lookout",
      x: -37.4,
      z: 62.4,
      wake: 1.3,
    });
  rolled.push(
    { id: "hired-office", count: 2, spawns: hired.filter((spawn) => spawn.group === "hired-office") },
    { id: "hired-lookout", count: hired.length - 2, spawns: hired.filter((spawn) => spawn.group === "hired-lookout") },
  );
  return {
    rolled,
    spawns: [
      ...BOSS_ENCOUNTER.spawns.map((s) => ({ ...s, wake: 0 })),
      ...FIXED_SPAWNS.map((s) => ({ ...s, wake: 0.3 })),
      ...rolled.flatMap((r) => r.spawns),
    ],
  };
}
