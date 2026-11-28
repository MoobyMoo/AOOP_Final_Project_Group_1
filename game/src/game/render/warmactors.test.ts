import * as THREE from "three";
import { ActorWarmup } from "./warmactors";
import { seeThroughActor } from "./capsules";

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const scene = new THREE.Scene();
const material = new THREE.MeshStandardMaterial();
material.onBeforeCompile = (shader) => {
  shader.uniforms.uOriginalHook = { value: 17 };
};
const originalHook = material.onBeforeCompile;
material.customProgramCacheKey = () => "actor-base";
const first = new THREE.SkinnedMesh(new THREE.BufferGeometry(), material);
const second = new THREE.SkinnedMesh(new THREE.BufferGeometry(), [material]);
const prop = new THREE.Mesh(new THREE.BufferGeometry(), material);
scene.add(first, second, prop);
const originalArray = second.material;

const warmer = new ActorWarmup();
let warmed: THREE.Material | undefined;
warmer.run(scene, () => {
  warmed = first.material;
  check(warmed !== material, "warm-up must use a clone");
  check(second.material[0] === warmed, "shared materials must reuse the warm variant");
  check(prop.material === material, "non-skinned props must retain their material");
  check(warmed.customProgramCacheKey() === "actor-basehcap1", "warm the actor cutout variant");
  check(material.userData.hcap === undefined, "do not patch original userData");
  check(material.onBeforeCompile === originalHook, "do not replace original hooks");
  const shader = {
    uniforms: {},
    vertexShader: "#include <common>\n#include <skinning_vertex>",
    fragmentShader: "#include <common>\nvoid main() {\n}",
  } as Parameters<THREE.Material["onBeforeCompile"]>[0];
  warmed.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  check(shader.uniforms.uOriginalHook.value === 17, "preserve the custom shader hook when cloning");
  check(shader.fragmentShader.includes("cut_hcaps"), "compile the actual actor cutout shader");
});
check(first.material === material, "restore original material");
check(second.material === originalArray, "restore original array identity");
check(material.customProgramCacheKey() === "actor-base", "restore original shader key");

warmer.run(scene, () => check(first.material === warmed, "reuse the cached variant"));
let failure: unknown;
try {
  warmer.run(scene, () => {
    throw new Error("render failed");
  });
} catch (error) {
  failure = error;
}
check(failure instanceof Error && failure.message === "render failed", "propagate render failures");
check(first.material === material, "restore original material after failure");
check(second.material === originalArray, "restore original array after failure");

seeThroughActor(first);
warmer.run(scene, () => {
  check(first.material.customProgramCacheKey() === "actor-basehcap1", "do not double-patch actor shaders");
  check(first.material === warmed, "reuse variant after original actor becomes patched");
});
check(first.material === material, "restore patched original material");
check(material.customProgramCacheKey() === "actor-basehcap1", "retain the original actor patch");

new ActorWarmup().run(scene, () => {
  check(first.material.customProgramCacheKey() === "actor-basehcap1", "retain an already-patched source variant");
});

console.log("Actor warm-up: shared variants cached, original materials restored, failure cleanup verified");
