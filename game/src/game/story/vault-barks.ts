// The vault cast's speech bubbles (code-health D, split from story/vault.ts): one bubble at a time over the speaker,
// kept on screen and clear of the HUD's reserved corners, gone after four seconds.
import * as THREE from "three";
import { G } from "../core/state";
import { save } from "../core/save";
import { qs, type NpcId } from "../core/quests";
import { NPCS } from "./npcs";
import { BARKS } from "./npc-lines";
import { speak } from "./typewriter";
import { esc } from "./dialogue";
import { Placed, vs } from "./vault-cast";

const proj = new THREE.Vector3();
/** what a bark must never cover (council fix round B, v04: Sal's bark sat on the stash and banana count): the vault
 *  HUD, the job tracker, build mode's panels, the tutorial card and the income and build floaters, each grown by 16
 *  px */
const RESERVE =
  ".home-top .place, .home-chips, .q3-track.home, .bld3-cat, .bld3-hud, .bld3-keys, .home-hint, .home-tip, .tut3.on, .floater, .curtain3";
const MARGIN = 16;
export function placeBubble() {
  if (!vs.bubble || !vs.bubbleFor) return;
  vs.bubbleFor.rig.sockets.head.getWorldPosition(proj);
  proj.y += 0.75;
  proj.project(G.stage.camera);
  const ax = (proj.x * 0.5 + 0.5) * innerWidth,
    ay = (-proj.y * 0.5 + 0.5) * innerHeight,
    w = vs.bubble.offsetWidth,
    h = vs.bubble.offsetHeight + 10; // + the tail
  const keep: DOMRect[] = [];
  for (const el of document.querySelectorAll<HTMLElement>(RESERVE)) {
    const r = el.getBoundingClientRect();
    if (r.width && r.height && getComputedStyle(el).opacity !== "0") keep.push(r);
  }
  const clampX = (x: number) => Math.min(Math.max(x, MARGIN), innerWidth - w - MARGIN),
    clampY = (y: number) => Math.min(Math.max(y, MARGIN), innerHeight - h - MARGIN);
  const cover = (x: number, y: number) => {
    let o = 0;
    for (const r of keep) {
      const ox = Math.min(x + w, r.right + MARGIN) - Math.max(x, r.left - MARGIN),
        oy = Math.min(y + h, r.bottom + MARGIN) - Math.max(y, r.top - MARGIN);
      if (ox > 0 && oy > 0) o += ox * oy;
    }
    return o;
  };
  // over the speaker if that is clear; else stepped away from whatever it would cover: below it first (away from the
  // top HUD), then beside it, then above; the clearest spot wins
  const x0 = clampX(ax - w / 2),
    y0 = clampY(ay - h),
    tries: [number, number][] = [[x0, y0]];
  for (const r of keep)
    tries.push(
      [x0, r.bottom + MARGIN],
      [r.left - MARGIN - w, y0],
      [r.right + MARGIN, y0],
      [x0, r.top - MARGIN - h],
      [r.left - MARGIN - w, r.bottom + MARGIN],
    );
  let best = tries[0],
    bestO = Infinity;
  for (const [tx, ty] of tries) {
    const x = clampX(tx),
      y = clampY(ty),
      o = cover(x, y);
    if (o < bestO - 1) {
      bestO = o;
      best = [x, y];
    }
    if (o === 0) break;
  }
  const t = `translate(${best[0].toFixed(0)}px,${best[1].toFixed(0)}px)`;
  vs.bubble.style.transform = t;
  vs.bubble.style.setProperty("--t", t);
  // the tail only points when it sits over the speaker
  vs.bubble.classList.toggle("moved", Math.hypot(best[0] - (ax - w / 2), best[1] - (ay - h)) > 24);
}
export function bark(p: Placed, text: string) {
  vs.bubble?.remove();
  vs.bubble = document.createElement("div");
  vs.bubble.className = "npc3-bark";
  vs.bubble.innerHTML = `<b>${esc(NPCS[p.id].name)}</b>${esc(text)}`;
  document.getElementById("ui")?.appendChild(vs.bubble);
  vs.bubbleFor = p;
  vs.bubbleT = 4;
  placeBubble();
  speak(NPCS[p.id].voice, text);
}
export const clearBarks = () => {
  vs.bubble?.remove();
  vs.bubble = null;
  vs.bubbleFor = null;
};
export function barkById(id: NpcId, bid: string) {
  const s = qs(G.save),
    b = BARKS[id].find((l) => l.id === bid),
    p = vs.placed.find((q) => q.id === id);
  if (!b || !p || s.seen.includes(`bark:${bid}`)) return;
  s.seen.push(`bark:${bid}`);
  save(G.save);
  bark(p, b.text);
}
