import * as THREE from "three";
import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { finalMission, FINAL_SITES, FINAL_TIME_LIMIT, advanceFinalMission } from "../core/final-evacuation";
import { qs } from "../core/quests";
import { noteFeat } from "../core/raid-journal";
import { raidHooks } from "../core/session";
import { isSleeping } from "../core/shelter-state";
import { standHeight } from "./terrain-height";
import { hud } from "../ui/hudport";
import { FINAL_GROUP, stepFinalReinforcements } from "../ai/final-reinforcements";

let props: THREE.Group | null = null, cargo: THREE.Mesh | null = null, carried: THREE.Mesh | null = null;
export function startFinalMission(destination: string) {
  props?.removeFromParent(); carried?.removeFromParent();
  props?.traverse(object => { if (object instanceof THREE.Mesh) { object.geometry.dispose(); (object.material as THREE.Material).dispose(); } });
  if (carried) { carried.geometry.dispose(); (carried.material as THREE.Material).dispose(); }
  props = null; cargo = null; carried = null; finalMission.run = null;
  if (destination !== "final-evacuation" || raidHooks.net || !G.save.activeRaid || !qs(G.save).done.includes("escape_ready")) return;
  finalMission.run = { raid: G.save.activeRaid.id, phase: "activate", elapsed: 0, defended: 0 };
  noteFeat("final:deployment");
  props = new THREE.Group(); props.userData.perRaid = true;
  const box = (at: { x: number; z: number }, w: number, h: number, d: number, color: string) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: .8 }));
    mesh.position.set(at.x, standHeight(at.x, at.z) + h / 2, at.z); mesh.castShadow = true; props!.add(mesh); return mesh;
  };
  box(FINAL_SITES.activate, .7, .85, .5, "#ddba5b");
  cargo = box(FINAL_SITES.pickup, .7, .6, .65, "#92a57a");
  box({ x: FINAL_SITES.dock.x - 2.5, z: FINAL_SITES.dock.z + 3 }, 1.8, .5, 3.3, "#587987");
  for (const at of Object.values(FINAL_SITES)) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.2, .035, 6, 32), new THREE.MeshBasicMaterial({ color: "#f7d766" }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(at.x, standHeight(at.x, at.z) + .07, at.z); props.add(ring);
  }
  G.stage.scene.add(props);
  carried = new THREE.Mesh(new THREE.BoxGeometry(.45, .4, .35), new THREE.MeshStandardMaterial({ color: "#92a57a" }));
  carried.position.set(0, .8, .3); carried.visible = false; localPlayer().rig.root.add(carried);
}
const ACTIONS = { activate: "Activate launch systems", pickup: "Pick up evacuation supplies", deliver: "Load supplies at the dock", board: "Board and leave the island" } as const;
const missionScreenOpen = () => !!document.querySelector(".lv,.pause6,.mb3-page,.camp-panel,.mv3");
export function claimFinalInteraction() {
  const run = finalMission.run, hero = localPlayer();
  if (!run || run.raid !== G.save.activeRaid?.id || !(run.phase in ACTIONS) || !hero.alive || !hero.intent.interact || missionScreenOpen()) return false;
  const target = run.phase === "activate" ? FINAL_SITES.activate : run.phase === "pickup" ? FINAL_SITES.pickup : FINAL_SITES.dock;
  if (Math.hypot(hero.pp.x - target.x, hero.pp.z - target.z) > 2.8) return false;
  hero.intent.interact = false; hero.intent.interactHeld = false;
  return true;
}
export function stepFinalMission(dt: number, finish: () => void) {
  const run = finalMission.run, hero = localPlayer();
  if (!run || run.raid !== G.save.activeRaid?.id || raidHooks.net) return;
  stepFinalReinforcements();
  const threats = G.enemies.filter(enemy => !enemy.down &&
    ((run.phase === "board" && enemy.group === FINAL_GROUP) || Math.hypot(enemy.p.x - FINAL_SITES.dock.x, enemy.p.z - FINAL_SITES.dock.z) < 14)).length +
    (run.phase === "board" && (run.waves ?? 0) < 3 ? 1 : 0);
  if (run.phase === "board" && threats === 0) noteFeat("final:waves-cleared");
  const phase = advanceFinalMission(run, dt, { x: hero.pp.x, z: hero.pp.z, alive: hero.alive, interact: hero.intent.interact, threats, canAct: !isSleeping() && !missionScreenOpen() });
  if (carried) carried.visible = run.phase === "deliver";
  if (cargo) cargo.visible = run.phase === "activate" || run.phase === "pickup";
  if (phase) {
    const feat = { pickup: "final:activated", deliver: "final:picked-up", defend: "final:loaded", board: "final:defended", complete: "final:completed", failed: "final:failed" } as const;
    if (phase !== "activate") noteFeat(feat[phase]);
    if (phase === "failed") noteFeat(run.elapsed >= FINAL_TIME_LIMIT ? "final:timeout" : "final:defeated");
    if (phase === "complete") { finish(); return; }
  }
  stepFinalReinforcements();
  if (run.phase in ACTIONS) {
    const target = run.phase === "activate" ? FINAL_SITES.activate : run.phase === "pickup" ? FINAL_SITES.pickup : FINAL_SITES.dock;
    if (Math.hypot(hero.pp.x - target.x, hero.pp.z - target.z) <= 2.8) hud.prompt(`E · ${ACTIONS[run.phase as keyof typeof ACTIONS]}`);
  }
}
