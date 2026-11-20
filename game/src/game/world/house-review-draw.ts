// The house review page's drawing helpers (code-health D, split from world/house_review.ts): the page's state, the
// stand-in monkey for scale, outlines and the collider overlay.
import * as THREE from "three";
import { Stage } from "../render/stage";
import { mat } from "../render/shading";
import type { Collider } from "../contracts";
import { createRig } from "../actors/rig";
import { DEFAULT_LOOK } from "../actors/look";

export const stage = new Stage(document.getElementById("game") as HTMLCanvasElement, "#d9cfa8");
export const scene = stage.scene;
/** The review page's state: the seeded stream for its props and the current view's label. */
export const review = {
  seed: 7,
  label: "",
};
/** a soft-edged patch of other ground (dirt road, trodden yard, water) */
export function patch(color: string, pts: [number, number][], y = 0.012, opacity = 1) {
  const sh = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const m = mat(color, { rough: 0.95, rim: 0 });
  if (opacity < 1) {
    m.transparent = true;
    m.opacity = opacity;
  }
  const g = new THREE.Mesh(new THREE.ShapeGeometry(sh), m);
  g.rotation.x = -Math.PI / 2;
  g.position.y = y;
  g.receiveShadow = true;
  scene.add(g);
}
export function monkey(x: number, z: number, yaw = 0.6) {
  try {
    const rig = createRig("monkey", DEFAULT_LOOK);
    rig.root.position.set(x, 0.08, z);
    rig.root.rotation.y = yaw;
    rig.pose({ time: 0, speed: 0, moveYaw: yaw, faceYaw: yaw, action: "idle", actionT: 0, armed: "none", flash: 0 });
    rig.root.traverse((o) => {
      o.castShadow = true;
    });
    scene.add(rig.root);
  } catch {
    const c = new THREE.Mesh(new THREE.CapsuleGeometry(0.45, 1.1, 6, 12), mat("#3f6fb0"));
    c.position.set(x, 1, z);
    c.castShadow = true;
    scene.add(c);
  }
}
// ---------------------------------------------------------------- collider + interior outlines
export const COLC = {
  wall: "#ff3b30",
  low: "#ffcc00",
  bars: "#3d8bff",
  door: "#34c759",
  brk: "#ff7ad9",
  room: "#35e0e0",
};
export function outline(pts: [number, number][], color: string, y: number, fill = 0.28) {
  const v = pts.map(([x, z]) => new THREE.Vector3(x, y, z));
  const line = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(v),
    new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true }),
  );
  line.renderOrder = 20;
  scene.add(line);
  if (fill > 0 && pts.length === 4) {
    const g = new THREE.BufferGeometry().setFromPoints([v[0], v[1], v[2], v[0], v[2], v[3]]);
    const m = new THREE.Mesh(
      g,
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: fill,
        depthTest: false,
        side: THREE.DoubleSide,
      }),
    );
    m.renderOrder = 19;
    scene.add(m);
  }
}
export function drawColliders(cols: Collider[], y = 0.2) {
  for (const c of cols) {
    const color = c.id?.startsWith("brk")
      ? COLC.brk
      : c.id
        ? COLC.door
        : c.low
          ? COLC.low
          : c.shot
            ? COLC.wall
            : COLC.bars;
    if (c.t === "seg") {
      const dx = c.bx - c.ax,
        dz = c.bz - c.az,
        l = Math.hypot(dx, dz) || 1,
        nx = ((-dz / l) * c.thick) / 2,
        nz = ((dx / l) * c.thick) / 2;
      outline(
        [
          [c.ax + nx, c.az + nz],
          [c.bx + nx, c.bz + nz],
          [c.bx - nx, c.bz - nz],
          [c.ax - nx, c.az - nz],
        ],
        color,
        y,
        0.45,
      );
    } else if (c.t === "box") {
      const k = Math.cos(c.yaw ?? 0),
        n = Math.sin(c.yaw ?? 0);
      outline(
        (
          [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
          ] as [number, number][]
        ).map(([sx, sz]) => {
          const lx = (sx * c.w) / 2,
            lz = (sz * c.d) / 2;
          return [c.x + lx * k + lz * n, c.z - lx * n + lz * k] as [number, number];
        }),
        color,
        y,
        0.3,
      );
    } else
      outline(
        Array.from(
          { length: 20 },
          (_, i) =>
            [c.x + Math.cos((i / 20) * 6.283) * c.r, c.z + Math.sin((i / 20) * 6.283) * c.r] as [number, number],
        ),
        color,
        y,
        0,
      );
  }
}
export const legend = () =>
  `<span style="font-size:12px">${Object.entries({
    "wall: move+shot": COLC.wall,
    "window / furniture: low cover": COLC.low,
    "bars: move only": COLC.bars,
    "door (id)": COLC.door,
    "breakable (id)": COLC.brk,
    "interior volume": COLC.room,
  })
    .map(
      ([k, c]) => `<i style="display:inline-block;width:10px;height:10px;background:${c};margin:0 4px 0 10px"></i>${k}`,
    )
    .join("")}</span>`;
