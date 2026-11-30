// Glitch check 7, long lines (G1.5 council: the zipline read as a stray line).
import * as THREE from "three";
import { add, r2 } from "./core";
import * as K from "../../world/kit_build";
import { G } from "../../core/state";
import { localPlayer } from "../../core/players";

// ------------------------------------------------------ 7. long lines (G1.5 council: the zipline read as a stray line)
/** A rope, cable or any long thin piece is checked the way a player sees it: its unmarked stretches (between anchors
 *  and markers) projected through the gameplay camera aimed at each stretch. One thin unbroken line crossing most of
 *  the frame reads as a rendering error whatever made it. Sources: the kit's rope registry (K.ROPES, with its marks)
 *  and any separate scene mesh or THREE.Line more than 6 u long whose every vertex lies near its chord (a degenerate or
 *  stretched rope, a wrong endpoint) */
const LINE_VISIBLE = 0.45,
  LINE_MINOR = 0.3;
// of the frame width
function lineRuns(): { id: string; pts: THREE.Vector3[]; marks: THREE.Vector3[] }[] {
  const out: { id: string; pts: THREE.Vector3[]; marks: THREE.Vector3[] }[] = K.ROPES.map((r) => ({ ...r }));
  const box = new THREE.Box3(),
    v = new THREE.Vector3();
  G.stage.scene.traverse((o) => {
    const m = o as THREE.Mesh & THREE.Line;
    if (
      !(m.isMesh || m.isLine) ||
      !m.visible ||
      ["chunk", "terrain", "grass", "water", "decals", "glitch-cols"].includes(m.name)
    )
      return;
    const pos = m.geometry?.attributes?.position;
    // (arrays freed after upload; instances are scatter)
    if (!pos?.array || pos.count > 40000 || (m as unknown as THREE.InstancedMesh).isInstancedMesh) return;
    box.setFromObject(m);
    const size = box.getSize(v);
    if (Math.max(size.x, size.y, size.z) < 6) return;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < pos.count; i++)
      pts.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
    let a = pts[0],
      b = pts[0];
    for (const q of pts) if (q.distanceTo(pts[0]) > b.distanceTo(pts[0])) b = q;
    for (const q of pts) if (q.distanceTo(b) > a.distanceTo(b)) a = q;
    const L = a.distanceTo(b);
    if (L < 6) return;
    const ab = b.clone().sub(a).normalize(),
      tol = 0.3 + 0.02 * L;
    for (const q of pts) {
      const w = q.clone().sub(a);
      if (w.sub(ab.clone().multiplyScalar(w.dot(ab))).length() > tol) return;
    }
    out.push({
      id: m.name || m.parent?.name || "line",
      pts: pts.sort((p, q) => p.clone().sub(a).dot(ab) - q.clone().sub(a).dot(ab)),
      marks: [a, b],
    });
  });
  return out;
}
export function lines() {
  const me = localPlayer();
  const cam = G.stage.camera as THREE.PerspectiveCamera,
    off = cam.position.clone().sub(me.pp),
    c2 = cam.clone(),
    ndc = new THREE.Vector3();
  for (const r of lineRuns()) {
    // the marks' places along the path (index of the nearest path point), then each stretch between two of them
    const near = (m: THREE.Vector3) => {
      let bi = 0,
        bd = 1e9;
      r.pts.forEach((q, i) => {
        const d = q.distanceTo(m);
        if (d < bd) {
          bd = d;
          bi = i;
        }
      });
      return bd < 0.6 ? bi : -1;
    };
    const cuts = [...new Set([0, r.pts.length - 1, ...r.marks.map(near).filter((i) => i >= 0)])].sort((p, q) => p - q);
    for (let k = 0; k + 1 < cuts.length; k++) {
      const run = r.pts.slice(cuts[k], cuts[k + 1] + 1);
      if (run.length < 2) continue;
      const mid = run[Math.floor(run.length / 2)];
      c2.position.copy(mid).add(off);
      c2.quaternion.copy(cam.quaternion);
      c2.updateMatrixWorld();
      c2.matrixWorldInverse.copy(c2.matrixWorld).invert();
      // its on-screen length (pixels of a 1920 x 1080 frame), only the parts inside the frame
      let px = 0,
        prev: THREE.Vector3 | null = null;
      for (let i = 0; i < run.length; i++)
        for (let j = 0; j < 4 && (i + 1 < run.length || j === 0); j++) {
          const q = i + 1 < run.length ? run[i].clone().lerp(run[i + 1], j / 4) : run[i];
          ndc.copy(q).project(c2);
          const inF = Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1 && ndc.z < 1;
          const s = inF ? new THREE.Vector3(ndc.x * 960, ndc.y * 540, 0) : null;
          if (s && prev) px += s.distanceTo(prev);
          prev = s;
        }
      const f = px / 1920;
      if (f < LINE_MINOR) continue;
      add(
        "line",
        f > LINE_VISIBLE ? "visible" : "minor",
        mid.x,
        mid.z,
        r.id,
        `${r.id}: an unmarked ${r2(run[0].distanceTo(run[run.length - 1]))} u stretch of line crosses ${Math.round(f * 100)}% of the frame (rule: under ${LINE_VISIBLE * 100}%; break it with anchors or markers, or shorten it)`,
        f,
        { y: mid.y },
      );
    }
  }
}
