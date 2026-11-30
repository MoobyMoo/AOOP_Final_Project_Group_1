// Screen-space ambient occlusion between the scene pass and the effect pass (look v2; FINDINGS must-have "Ambient
// Occlusion + Ground Contact Shadows", Duckov's HBAO). Prototype behind ?ao=1: ?aoi= intensity, ?aor= radius (u),
// ?aof= falloff, ?aoh=0 full resolution, ?aoq= quality mode, ?aot=1 transparency-aware.
import * as THREE from "three";
import { N8AOPostPass } from "n8ao";

const QS = new URLSearchParams(location.search);
export type AoPass = N8AOPostPass;

export function aoPass(scene: THREE.Scene, camera: THREE.Camera): AoPass {
  const ao = new N8AOPostPass(scene, camera, innerWidth, innerHeight);
  const c = ao.configuration;
  c.aoRadius = Number(QS.get("aor") ?? 1.2);
  c.distanceFalloff = Number(QS.get("aof") ?? 1);
  c.intensity = Number(QS.get("aoi") ?? 2.5);
  c.halfRes = QS.get("aoh") !== "0";
  c.transparencyAware = QS.get("aot") === "1";
  ao.setQualityMode(QS.get("aoq") ?? "Medium");
  return ao;
}
