// Glitch check 1, ground contact: props whose bottom floats (> 0.06 u) or is buried (> 0.25 u) against the rendered
// ground or a floor.
import { isNature, isEdge } from "./kinds";
import { type Own, NO_GROUND, surf, add, r2, houseAt, label, FLOOR_TOP, meshH } from "./core";
import { houses } from "../../world/buildings-live";

const BURY_OK = { test: (k: string) => isNature(k) || /:edge$|^edge$/.test(k) };
export function grounding(list: Own[]) {
  for (const w of list) {
    if (
      w.o.src === "house" ||
      NO_GROUND.test(w.o.k) ||
      (w.o.p?.o && ("y" in w.o.p.o || "deck" in w.o.p.o || "water" in w.o.p.o))
    )
      continue;
    const all = [w.hard, w.leaf];
    let minY = 1e9;
    for (const a of all) for (let i = 1; i < a.length; i += 3) minY = Math.min(minY, a[i]);
    let lo = 1e9,
      hi = -1e9,
      n = 0,
      lx = 0,
      lz = 0,
      hxp = 0,
      hzp = 0;
    for (const a of all)
      for (let i = 0; i < a.length; i += 3) {
        if (a[i + 1] > minY + 0.05) continue;
        const g = a[i + 1] - surf(a[i], a[i + 2]);
        n++;
        if (g < lo) {
          lo = g;
          lx = a[i];
          lz = a[i + 2];
        }
        if (g > hi) {
          hi = g;
          hxp = a[i];
          hzp = a[i + 2];
        }
      }
    if (!n) continue;
    const edge = isEdge(w),
      hard = w.hard.length > 0 && !edge,
      foot = Math.max(w.bb[3] - w.bb[0], w.bb[5] - w.bb[2]);
    // a thing on a slope rests on its lowest corner: floating = even the lowest foot is above the ground
    if (lo > 0.06)
      add(
        "ground",
        edge ? "minor" : lo > 0.15 ? "visible" : "minor",
        w.o.x,
        w.o.z,
        w.o.k,
        `floats ${r2(lo)} u above the ${houseAt(w.o.x, w.o.z) ? "floor" : "ground"} (${label(w)})`,
        lo,
        { src: w.o.src, id: w.o.id },
      );
    else if (hard && !isNature(w.o.k) && hi > 0.12 && foot > 0.5)
      add(
        "ground",
        hi > 0.25 ? "visible" : "minor",
        hxp,
        hzp,
        w.o.k,
        `one side lifts ${r2(hi)} u off the slope (${label(w)})`,
        hi,
        { src: w.o.src, id: w.o.id },
      );
    if (!BURY_OK.test(w.o.k) && !edge && !isNature(w.o.k)) {
      if (hi < -0.25)
        add("ground", "visible", w.o.x, w.o.z, w.o.k, `whole base buried ${r2(-hi)} u (${label(w)})`, -hi, {
          src: w.o.src,
          id: w.o.id,
        });
      else if (hard && lo < -0.25)
        add(
          "ground",
          lo < -0.4 ? "visible" : "minor",
          lx,
          lz,
          w.o.k,
          `uphill side buried ${r2(-lo)} u (${label(w)})`,
          -lo,
          { src: w.o.src, id: w.o.id },
        );
    }
  }
  // building floors against the terrain mesh: the ground must stay under the floor everywhere in the footprint
  for (const h of houses) {
    const top = h.y + FLOOR_TOP,
      c = Math.cos(h.p.yaw ?? 0),
      s = Math.sin(h.p.yaw ?? 0);
    let worst = -1,
      wx = 0,
      wz = 0,
      gapMax = 0,
      gx = 0,
      gz = 0;
    for (let lz = -h.hz; lz <= h.hz; lz += 0.25)
      for (let lx = -h.hx; lx <= h.hx; lx += 0.25) {
        const ax = lx + h.cx,
          az = lz + h.cz,
          x = h.p.x + ax * c + az * s,
          z = h.p.z - ax * s + az * c,
          d = meshH(x, z) - top;
        if (d > worst) {
          worst = d;
          wx = x;
          wz = z;
        }
        if ((Math.abs(lx) > h.hx - 0.3 || Math.abs(lz) > h.hz - 0.3) && -d > gapMax) {
          gapMax = -d;
          gx = x;
          gz = z;
        }
      }
    if (worst > -0.01)
      add(
        "zfight",
        worst > 0.01 ? "bug" : "visible",
        wx,
        wz,
        h.p.k,
        `terrain reaches the floor top of ${h.id} (${r2(worst)} u over)`,
        worst,
        { src: "house", id: h.id },
      );
    if (gapMax > 0.2)
      add(
        "ground",
        gapMax > 0.35 ? "visible" : "minor",
        gx,
        gz,
        h.p.k,
        `floor edge of ${h.id} stands ${r2(gapMax)} u above the terrain`,
        gapMax,
        { src: "house", id: h.id },
      );
  }
}
