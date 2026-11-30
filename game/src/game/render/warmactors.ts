import * as THREE from "three";
import { seeThroughActor } from "./capsules";

export class ActorWarmup {
  private variants = new WeakMap<THREE.Material, THREE.Material>();

  private variant(material: THREE.Material): THREE.Material {
    const cached = this.variants.get(material);
    if (cached) return cached;
    const variant = material.clone();
    const key = material.customProgramCacheKey();
    variant.onBeforeCompile = material.onBeforeCompile;
    variant.customProgramCacheKey = () => key;
    this.variants.set(material, variant);
    return variant;
  }

  run(scene: THREE.Scene, render: () => void): void {
    const originals = new Map<THREE.SkinnedMesh, THREE.Material | THREE.Material[]>();
    try {
      scene.traverse((object) => {
        const mesh = object as THREE.SkinnedMesh;
        if (!mesh.isSkinnedMesh) return;
        originals.set(mesh, mesh.material);
        mesh.material = Array.isArray(mesh.material)
          ? mesh.material.map((material) => this.variant(material))
          : this.variant(mesh.material);
      });
      seeThroughActor(scene);
      render();
    } finally {
      for (const [mesh, material] of originals) mesh.material = material;
    }
  }
}
