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

// Cached bubble dimensions and reserved-HUD rects (invalidated on text/element/moved/resize/layout change)
let cachedEl: HTMLDivElement | null = null,
  cachedHtml = "",
  cachedMoved = false,
  cachedVW = -1,
  cachedVH = -1,
  cachedW = 0,
  cachedH = 0,
  lastTransform = "",
  lastMoved: boolean | null = null;
let reserveKeep: DOMRect[] | null = null,
  reserveVW = -1,
  reserveVH = -1,
  layoutDirtyAt = 0,
  observerReady = false;

function markLayoutDirty() {
  reserveKeep = null;
  layoutDirtyAt = performance.now();
}

function invalidateBubbleCache() {
  cachedEl = null;
  lastTransform = "";
  lastMoved = null;
  markLayoutDirty();
}

function ensureLayoutObserver() {
  if (observerReady || typeof window === "undefined") return;
  observerReady = true;
  addEventListener("resize", () => {
    cachedEl = null;
    markLayoutDirty();
  });
  if (typeof MutationObserver !== "undefined") {
    const obs = new MutationObserver((records) => {
      // ignore transform/class updates on the bark bubble itself so placing it never invalidates RESERVE
      for (let i = 0; i < records.length; i++) {
        if (records[i].target !== vs.bubble) {
          markLayoutDirty();
          return;
        }
      }
    });
    const ui = document.getElementById("ui");
    if (ui) obs.observe(ui, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style"] });
    obs.observe(document.body, { childList: true });
  }
}

function readReserveRects(vw: number, vh: number): DOMRect[] {
  const now = performance.now();
  if (
    reserveKeep &&
    reserveVW === vw &&
    reserveVH === vh &&
    now - layoutDirtyAt > 500 &&
    !document.querySelector(".floater")
  ) {
    return reserveKeep;
  }
  const keep: DOMRect[] = [];
  for (const el of document.querySelectorAll<HTMLElement>(RESERVE)) {
    const r = el.getBoundingClientRect();
    if (r.width && r.height && getComputedStyle(el).opacity !== "0") keep.push(r);
  }
  reserveKeep = keep;
  reserveVW = vw;
  reserveVH = vh;
  return keep;
}

export function placeBubble() {
  if (!vs.bubble || !vs.bubbleFor) return;
  ensureLayoutObserver();
  vs.bubbleFor.rig.sockets.head.getWorldPosition(proj);
  proj.y += 0.75;
  proj.project(G.stage.camera);
  const vw = innerWidth,
    vh = innerHeight,
    ax = (proj.x * 0.5 + 0.5) * vw,
    ay = (-proj.y * 0.5 + 0.5) * vh;
  const html = vs.bubble.innerHTML,
    isMoved = vs.bubble.classList.contains("moved");
  if (cachedEl !== vs.bubble || cachedHtml !== html || cachedMoved !== isMoved || cachedVW !== vw || cachedVH !== vh) {
    cachedEl = vs.bubble;
    cachedHtml = html;
    cachedMoved = isMoved;
    cachedVW = vw;
    cachedVH = vh;
    cachedW = vs.bubble.offsetWidth;
    cachedH = vs.bubble.offsetHeight + 10; // + the tail
  }
  const w = cachedW,
    h = cachedH;
  const keep = readReserveRects(vw, vh);
  const clampX = (x: number) => Math.min(Math.max(x, MARGIN), vw - w - MARGIN),
    clampY = (y: number) => Math.min(Math.max(y, MARGIN), vh - h - MARGIN);
  const cover = (x: number, y: number) => {
    let o = 0;
    for (let i = 0; i < keep.length; i++) {
      const r = keep[i];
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
  for (let i = 0; i < keep.length; i++) {
    const r = keep[i];
    tries.push(
      [x0, r.bottom + MARGIN],
      [r.left - MARGIN - w, y0],
      [r.right + MARGIN, y0],
      [x0, r.top - MARGIN - h],
      [r.left - MARGIN - w, r.bottom + MARGIN],
    );
  }
  let best = tries[0],
    bestO = Infinity;
  for (let i = 0; i < tries.length; i++) {
    const [tx, ty] = tries[i];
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
  if (t !== lastTransform) {
    lastTransform = t;
    vs.bubble.style.transform = t;
    vs.bubble.style.setProperty("--t", t);
  }
  // the tail only points when it sits over the speaker
  const moved = Math.hypot(best[0] - (ax - w / 2), best[1] - (ay - h)) > 24;
  if (moved !== lastMoved) {
    lastMoved = moved;
    vs.bubble.classList.toggle("moved", moved);
  }
}
export function bark(p: Placed, text: string) {
  vs.bubble?.remove();
  vs.bubble = document.createElement("div");
  vs.bubble.className = "npc3-bark";
  vs.bubble.innerHTML = `<b>${esc(NPCS[p.id].name)}</b>${esc(text)}`;
  document.getElementById("ui")?.appendChild(vs.bubble);
  vs.bubbleFor = p;
  vs.bubbleT = 4;
  invalidateBubbleCache();
  placeBubble();
  speak(NPCS[p.id].voice, text);
}
export const clearBarks = () => {
  vs.bubble?.remove();
  vs.bubble = null;
  vs.bubbleFor = null;
  invalidateBubbleCache();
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
