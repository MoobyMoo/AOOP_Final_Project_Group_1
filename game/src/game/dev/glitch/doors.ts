// Glitch check 5, doors: open leaves through walls or props, and gaps round closed leaves.
import { debugGrid } from "../../world/grid";
import { gates } from "../../world/grid-core";
import { type W, colIndex, colDist, add, r2, FLOOR_TOP } from "./core";
import * as THREE from "three";
import { houses } from "../../world/buildings-live";

// ---------------------------------------------------------------- 5. doors
export function doors() {
  const dg = debugGrid() as unknown as { cols: W[] },
    idx = colIndex(dg.cols.filter((q) => q.flags! & 1 && (q.gate === undefined || q.gate < 0)));
  const v = new THREE.Vector3();
  for (const h of houses)
    for (const d of h.doors) {
      const g = gates.find((q) => q.id === d.gateId);
      if (!g) continue;
      const leaf = d.leaf,
        r0 = leaf.rotation.y;
      const verts = (rot: number) => {
        leaf.rotation.y = rot;
        leaf.updateMatrixWorld(true);
        const pts: number[][] = [];
        leaf.traverse((c) => {
          const m = c as THREE.Mesh;
          if (!m.isMesh) return;
          const pos = m.geometry.attributes.position;
          for (let i = 0; i < pos.count; i += 1) {
            v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
            pts.push([v.x, v.y, v.z]);
          }
        });
        return pts;
      };
      const open = verts(d.open),
        closed = verts(d.closed);
      leaf.rotation.y = r0;
      leaf.updateMatrixWorld(true);
      // open: the leaf against walls and furniture (not its own frame: skip colliders within 0.25 u of the hinge line)
      let depth = 0,
        at = [0, 0, 0];
      for (const p of open) {
        if (p[1] < h.y + 0.15 || p[1] > h.y + 2.2) continue;
        for (const q of idx.near(p[0], p[2])) {
          const dd = -colDist(q, p[0], p[2]);
          if (dd > depth) {
            depth = dd;
            at = p;
          }
        }
      }
      if (depth > 0.06)
        add(
          "door",
          depth > 0.15 ? "visible" : "minor",
          at[0],
          at[2],
          h.id + ":" + d.id,
          `open leaf of ${d.gateId} goes ${r2(depth)} u into a wall or prop`,
          depth,
          { y: at[1] },
        );
      // closed: the leaf should span the doorway
      const tx = -g.nz,
        tz = g.nx;
      let lo = 1e9,
        hi = -1e9,
        yl = 1e9;
      for (const p of closed) {
        const a = (p[0] - g.x) * tx + (p[2] - g.z) * tz;
        lo = Math.min(lo, a);
        hi = Math.max(hi, a);
        yl = Math.min(yl, p[1]);
      }
      const gap = Math.max(-g.w / 2 - lo, 0) + Math.max(hi - g.w / 2, 0),
        short = g.w - (hi - lo);
      if (short > 0.2)
        add(
          "door",
          short > 0.35 ? "visible" : "minor",
          g.x,
          g.z,
          h.id + ":" + d.id,
          `closed leaf of ${d.gateId} is ${r2(short)} u narrower than its doorway`,
          short,
        );
      if (gap > 0.15)
        add(
          "door",
          "minor",
          g.x,
          g.z,
          h.id + ":" + d.id,
          `closed leaf of ${d.gateId} sticks ${r2(gap)} u past the doorway into the wall`,
          gap,
        );
      const under = yl - (h.y + FLOOR_TOP);
      if (under > 0.12)
        add("door", "minor", g.x, g.z, h.id + ":" + d.id, `${r2(under)} u gap under the leaf of ${d.gateId}`, under);
      if (under < -0.03)
        add(
          "door",
          "minor",
          g.x,
          g.z,
          h.id + ":" + d.id,
          `leaf of ${d.gateId} sinks ${r2(-under)} u into the floor`,
          -under,
        );
    }
}
