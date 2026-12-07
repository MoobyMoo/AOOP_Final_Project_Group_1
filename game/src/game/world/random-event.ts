import * as THREE from "three";
import { G, type Crate } from "../core/state";
import { localPlayer } from "../core/players";
import { raidHooks } from "../core/session";
import { mulberry32 } from "../loot/tables";
import { own } from "../loot/instances";
import { createSearch } from "../loot/search";
import { spawnFaction } from "../ai/enemy-spawn";
import { walkable } from "./grid-core";
import { standHeight } from "./terrain-height";
import { hud } from "../ui/hudport";
import { supplyCacheLoot } from "../loot/supply-cache-loot";

const NAMES = ["Supply drop", "Medical cache", "Patrol sweep"];
let kind = 0, at = 0, fired = false, warned = false, enabled = false;
let crateMesh: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial> | null = null;
export let completedRaidEvent: string | undefined;
export function startRandomEvent() {
  if (crateMesh) { crateMesh.removeFromParent(); crateMesh.geometry.dispose(); crateMesh.material.dispose(); crateMesh = null; }
  completedRaidEvent = undefined;
  const rng = mulberry32(G.seed ^ 0x13ba572);
  kind = Math.floor(rng() * NAMES.length); at = 50 + rng() * 40; fired = warned = false;
  enabled = !raidHooks.net && !G.tutorialRaid && !G.bot && !new URLSearchParams(location.search).has("peace");
}
function eventPoint(distance: number) {
  const hero = localPlayer();
  for (let ring = distance; ring <= distance + 10; ring += 2) {
    for (let i = 0; i < 16; i++) {
      const angle = G.seed % 360 * Math.PI / 180 + i * Math.PI / 8;
      const x = hero.pp.x + Math.cos(angle) * ring, z = hero.pp.z + Math.sin(angle) * ring;
      if (walkable(x, z)) return { x, z };
    }
  }
  return null;
}
export function stepRandomEvent() {
  if (!enabled || fired || !localPlayer().alive) return;
  if (!warned && G.raidT >= at - 8) {
    warned = true;
    hud.toast(`Radio: ${NAMES[kind].toLowerCase()} expected nearby.`, "radio");
  }
  if (G.raidT < at) return;
  const point = eventPoint(kind === 2 ? 18 : 8);
  if (!point) { at += 5; return; }
  fired = true; completedRaidEvent = NAMES[kind];
  if (kind === 2) {
    for (let i = 0; i < 2; i++) {
      const x = point.x + i * 1.2;
      if (walkable(x, point.z)) spawnFaction(x, point.z, "hired", "kingpin45", "event-patrol");
    }
    hud.banner("Patrol sweep", "A new patrol has entered the area. Find cover or move away.");
    return;
  }
  const items = supplyCacheLoot(kind === 0 ? "supply" : "medical", mulberry32(G.seed ^ 0x74cac4e)).map(own);
  crateMesh = new THREE.Mesh(new THREE.BoxGeometry(1.05, .65, .8),
    new THREE.MeshStandardMaterial({ color: kind === 0 ? "#be9a4a" : "#a7cfb1", roughness: .9 }));
  crateMesh.position.set(point.x, standHeight(point.x, point.z) + .325, point.z);
  crateMesh.castShadow = true;
  G.stage.scene.add(crateMesh);
  const crate: Crate = {
    id: 1000000000 + G.save.raids, x: point.x, z: point.z, tier: "green", fixed: "story", obj: crateMesh,
    opened: false, search: 0, items, kind: "crate", label: NAMES[kind], r: .8,
    session: createSearch(items, { openSeconds: .8 }),
  };
  G.crates.push(crate);
  const hero = localPlayer();
  const direction = `${point.z < hero.pp.z ? "north" : "south"}${point.x < hero.pp.x ? "west" : "east"}`;
  hud.banner(NAMES[kind], `A supply crate is about ${Math.round(Math.hypot(point.x - hero.pp.x, point.z - hero.pp.z))} m to the ${direction}.`);
}
