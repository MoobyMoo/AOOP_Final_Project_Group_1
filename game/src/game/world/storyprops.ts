// The story bible's island plants (research/story/STORY_BIBLE.md section 8; research/story/PLANT_MODELS.md rows 1, 2
// and 7). The models are Fable's: tools/blender/build/g_story.py -> public/models/build/story.glb.
//   story_brass_plate    the registered-office plate, on a steel angle on the hatch's collar, facing the beach
//   story_paperweight    the Thrift & Trust brass monkey on the plantation office table
//   landmark_ferris      Bananaville's Ferris wheel, never opened, on its own rock in the sea east of the ferry
//   landmark_billboard   the park's OPENING SOON hoarding beside it (its paint is baked; billboard_label, a quad over
//                        the face for a canvas, stays hidden)
// The reads that go with the first two are in world/props.ts (STORY_READS).
import * as THREE from "three";
import { patch } from "../render/shading";
import { POI, PLACED } from "./map/grove";
import { SEA_Z } from "./map/outline";
import { toWorld } from "./map/types";
import { groundHeight } from "./terrain-height";
import { placedParts } from "./dress";
import { addPieces } from "./dress-pieces";
import { kitMaterial } from "./kitutil";
import { houses } from "./buildings-live";
import * as K from "./kit_build";
import type { MatId } from "../contracts";

/** where they stand. The plate: 0.97 in front (south) of the hatch's centre, on its collar. The paperweight: on the
 *  farmhouse table (0.78 over the floor, which is 0.08 over the building's origin), in the building's space, by the
 *  edge you read it from. The landmark: the wheel on its own rock out in the sea south of the beach, east of the ferry
 *  (y is the sea's level), the hoarding in the shallows nearer in; yaw turns their faces to the camera, which looks
 *  north-east. The arrival's first shot opens on them (story/intro.ts); in a raid the hoarding reads from the beach and
 *  the wheel stays below the frame */
const STORY_PROPS = {
  plate: { dz: 0.97 },
  paperweight: { house: "farmhouse", x: -2.96, z: -0.66, up: 0.08 + 0.78 + 0.004, yaw: -0.5 },
  ferris: { x: 90, z: SEA_Z + 14, y: -0.32, yaw: -0.45 },
  billboard: { x: 80, z: SEA_Z + 0.4, y: -0.2, yaw: -0.3 },
};
let BRASS: THREE.Material | null = null;
/** polished brass: the vault kit's "gloss", under the island's light */
const brass = () =>
  (BRASS ??= patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.12 }), {
    rim: 0.4,
  }));
/** a small prop as its own object: its part nodes, and one mesh per static piece */
function model(name: string): THREE.Group {
  const b = K.asset(name),
    g = b.parts.root as THREE.Group;
  for (const p of b.pieces) {
    const m = new THREE.Mesh(p.geo, (p.mat as string) === "gloss" ? brass() : kitMaterial(p.mat as MatId));
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  }
  return g;
}
export function buildStoryProps(scene: THREE.Scene) {
  try {
    const hatch = placedParts.get("hatch")?.root,
      plate = model("story_brass_plate");
    plate.position.set(
      POI.hatch.x,
      hatch?.position.y ?? groundHeight(POI.hatch.x, POI.hatch.z) - 0.04,
      POI.hatch.z + STORY_PROPS.plate.dz,
    );
    scene.add(plate);
    const q = STORY_PROPS.paperweight,
      house = PLACED.find((p) => p.id === q.house);
    if (house) {
      const [x, z] = toWorld(house, q.x, q.z),
        y = houses.find((h) => h.id === q.house)?.y ?? groundHeight(house.x, house.z) - 0.05,
        pw = model("story_paperweight");
      pw.position.set(x, y + q.up, z);
      pw.rotation.y = (house.yaw ?? 0) + q.yaw;
      scene.add(pw);
    }
    // the landmark is scenery like any other: into the chunk store, so it takes the world's light, haze and see-through
    const f = STORY_PROPS.ferris,
      bb = STORY_PROPS.billboard;
    addPieces(K.asset("landmark_ferris").pieces, f.x, f.z, f.yaw, 1, f.y);
    const board = K.asset("landmark_billboard");
    addPieces(board.pieces, bb.x, bb.z, bb.yaw, 1, bb.y);
    board.parts.root.position.set(bb.x, bb.y, bb.z);
    board.parts.root.rotation.y = bb.yaw;
    if (board.parts.billboard_label) board.parts.billboard_label.visible = false;
    scene.add(board.parts.root);
  } catch (e) {
    console.warn("story props: story kit missing", e);
  }
}
