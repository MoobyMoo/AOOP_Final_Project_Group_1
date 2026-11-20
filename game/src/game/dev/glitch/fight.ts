// Glitch check 8, characters inside characters, over a scripted fight (tools/glitchcheck.mjs drives it).
import { G } from "../../core/state";
import { playerGap } from "../../ai/enemies";
import { out, add, r2 } from "./core";
import { localPlayer } from "../../core/players";

// ---------------------------------------------------------------- 8. characters inside characters (a scripted fight)
/** tools/glitchcheck.mjs drives a fight with real keys (the hero walks into the foreman and his escorts); this samples
 *  every frame: the player against every awake enemy (ai/enemies.ts playerGap, the gap separate() keeps) and enemies
 *  against each other. Over 0.25 u inside is drawn inside: visible */
const fightProbe = {
  on: false,
  worst: new Map<string, { pen: number; x: number; z: number; what: string }>(),
  frames: 0,
};
export function fightStart() {
  const me = localPlayer();
  fightProbe.on = true;
  fightProbe.worst.clear();
  fightProbe.frames = 0;
  const tick = () => {
    if (!fightProbe.on) return;
    fightProbe.frames++;
    const live = G.enemies.filter((e) => e.active && !e.down),
      keep = (k: string, pen: number, x: number, z: number, what: string) => {
        const w = fightProbe.worst.get(k);
        if (pen > 0.05 && (!w || pen > w.pen)) fightProbe.worst.set(k, { pen, x, z, what });
      };
    for (let i = 0; i < live.length; i++) {
      const a = live[i],
        ra = a.rig.bounds.radius * 0.8,
        name = (e: typeof a) => e.tag ?? e.fauna ?? e.kind;
      if (me.alive && !me.zipping && !(a.kind === "sleeper" && a.state === "charge"))
        keep(
          `player|${name(a)}`,
          playerGap(a) - Math.hypot(a.p.x - me.pp.x, a.p.z - me.pp.z),
          me.pp.x,
          me.pp.z,
          `the hero is drawn inside ${name(a)}`,
        );
      for (let j = i + 1; j < live.length; j++) {
        const b = live[j];
        keep(
          `${name(a)}|${name(b)}`,
          ra + b.rig.bounds.radius * 0.8 - Math.hypot(a.p.x - b.p.x, a.p.z - b.p.z),
          (a.p.x + b.p.x) / 2,
          (a.p.z + b.p.z) / 2,
          `${name(a)} and ${name(b)} are drawn inside each other`,
        );
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
export function fightStop() {
  fightProbe.on = false;
  out.length = 0;
  for (const [k, w] of fightProbe.worst)
    add(
      "overlap",
      w.pen > 0.25 ? "visible" : "minor",
      w.x,
      w.z,
      k,
      `${w.what}: ${r2(w.pen)} u deep (fight probe, ${fightProbe.frames} frames)`,
      w.pen,
      { src: "fight" },
    );
  return { findings: out.slice(), frames: fightProbe.frames };
}
