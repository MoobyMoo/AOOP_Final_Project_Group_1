// The minimap in the corner: built from the baked floor, turned with the camera, your arrow, marks and trail in
// range, on or off with its key. Split from ui/mapview.ts (code-health C).
import * as THREE from "three";
import { G } from "../core/state";
import { levelOf, marks } from "./mapdata";
import { ICON } from "./mapicons";
import { localPlayer } from "../core/players";
import {
  areaKey,
  bigMap,
  dangerSvg,
  deg,
  face,
  imgs,
  miniMap,
  pins,
  planePx,
  trail,
  trailPoints,
  urlOf,
} from "./map-common";

const miniEls = new Map<string, HTMLElement>();
const MINI_PX = 180,
  MINI_RANGE = 40;
// world units across the circle
export function toggleMinimap() {
  miniMap.miniOn = !miniMap.miniOn;
  localStorage.setItem("bv_minimap", miniMap.miniOn ? "1" : "0");
  if (miniMap.mini) miniMap.mini.style.display = miniMap.miniOn ? "" : "none";
}
const miniAim = new THREE.Vector3();
export function buildMinimap() {
  miniMap.miniRect = null;
  if (!imgs.surface) return;
  miniMap.mini?.remove();
  miniEls.clear();
  miniMap.miniLevel = null;
  miniMap.miniTrailKey = -1;
  miniMap.mini = document.createElement("div");
  miniMap.mini.className = "mm3";
  miniMap.mini.innerHTML = `<div class="mm3-clip"><div class="mm3-plane"><img alt=""><svg class="mm3-vec"></svg></div><div class="mm3-icons"></div></div><b class="mm3-me">${ICON.me}</b><i class="mm3-n">N</i>`;
  document.getElementById("ui")!.appendChild(miniMap.mini);
  miniMap.miniPlane = miniMap.mini.querySelector(".mm3-plane");
  miniMap.miniVec = miniMap.mini.querySelector(".mm3-vec");
  miniMap.miniIcons = miniMap.mini.querySelector(".mm3-icons");
}
export function updateMinimap() {
  const me = localPlayer();
  if (!miniMap.mini || !miniMap.miniPlane || !miniMap.miniVec || !miniMap.miniIcons) return;
  if (!miniMap.miniOn || bigMap.el) {
    miniMap.mini.style.display = "none";
    miniMap.miniRect = null;
    return;
  }
  miniMap.mini.style.display = "";
  // fade to 30% when the aim point is over it (ZoinkCN's mod fix, research/duckov-map rule 5)
  {
    // the rect is cached (PERF_PLAN follow-up 1): read every frame after the HUD's style writes it forced a full
    // layout, 10% of the boss fight's frame time. It refreshes on resize and whenever the minimap was hidden
    const r = (miniMap.miniRect ??= miniMap.mini.getBoundingClientRect());
    const a = miniAim.copy(me.aimPoint).project(G.stage.camera);
    const ax = (a.x * 0.5 + 0.5) * innerWidth;
    const ay = (-a.y * 0.5 + 0.5) * innerHeight;
    miniMap.mini.classList.toggle(
      "faded",
      ax > r.left - 20 && ax < r.right + 20 && ay > r.top - 20 && ay < r.bottom + 20,
    );
  }
  const l = levelOf(me.pp.x),
    m = imgs[l];
  if (!m) return;
  if (l !== miniMap.miniLevel) {
    miniMap.miniLevel = l;
    (miniMap.miniPlane.querySelector("img") as HTMLImageElement).src = urlOf(m);
    miniMap.miniPlane.style.width = m.w + "px";
    miniMap.miniPlane.style.height = m.h + "px";
    miniMap.miniVec.setAttribute("viewBox", `0 0 ${m.w} ${m.h}`);
    miniMap.miniVec.setAttribute("width", String(m.w));
    miniMap.miniVec.setAttribute("height", String(m.h));
    miniMap.miniTrailKey = -1;
    miniMap.miniMarksT = 0;
    miniMap.mini.classList.toggle("under", l === "under");
  }
  const z = MINI_PX / MINI_RANGE / m.ppu,
    yaw = G.stage.cam.yaw,
    p = planePx(m, me.pp.x, me.pp.z);
  const M = new DOMMatrix()
    .translate(MINI_PX / 2, MINI_PX / 2)
    .rotate(deg(yaw))
    .scale(z)
    .translate(-p.x, -p.y);
  miniMap.miniPlane.style.transform = M.toString();
  const now = performance.now();
  if (now - miniMap.miniMarksT > 250) {
    miniMap.miniMarksT = now;
    miniMap.miniMarks = marks(l, pins).filter(
      (k) => k.kind !== "link" || Math.hypot(k.x - me.pp.x, k.z - me.pp.z) < MINI_RANGE,
    );
    const keep = new Set<string>();
    for (const k of miniMap.miniMarks) {
      let e = miniEls.get(k.id);
      keep.add(k.id);
      const sig = k.kind + (k.kind === "pin" ? `${k.icon}${k.color}` : "");
      if (!e || e.dataset.sig !== sig) {
        e?.remove();
        e = document.createElement("em");
        e.className = "mk " + k.kind;
        e.dataset.kind = k.kind;
        e.dataset.sig = sig;
        e.innerHTML = face(k);
        miniMap.miniIcons.appendChild(e);
        miniEls.set(k.id, e);
      }
    }
    for (const [id, e] of miniEls)
      if (!keep.has(id)) {
        e.remove();
        miniEls.delete(id);
      }
    const key = trail.length * 7 + areaKey(miniMap.miniMarks);
    if (key !== miniMap.miniTrailKey) {
      miniMap.miniTrailKey = key;
      miniMap.miniVec.innerHTML = dangerSvg(m, miniMap.miniMarks) + `<g class="trail">${trailPoints(m, l)}</g>`;
    }
  }
  // icons: inside the ring they sit on their spot; exits, locks and the boss further out pin to the rim as bearings
  const R = MINI_PX / 2 - 12;
  for (const k of miniMap.miniMarks) {
    const e = miniEls.get(k.id);
    if (!e) continue;
    const q = M.transformPoint(new DOMPoint((k.x - m.minX) * m.ppu, (k.z - m.minZ) * m.ppu));
    let dx = q.x - MINI_PX / 2,
      dy = q.y - MINI_PX / 2;
    const d = Math.hypot(dx, dy);
    // a bearing when out of range
    const rim = k.kind === "exit" || k.kind === "boat" || k.kind === "boss" || k.kind === "job";
    if (d > R) {
      if (!rim) {
        e.style.display = "none";
        continue;
      }
      dx *= R / d;
      dy *= R / d;
      e.classList.add("rim");
    } else e.classList.remove("rim");
    e.style.display = "";
    e.style.transform = `translate(${(MINI_PX / 2 + dx).toFixed(1)}px,${(MINI_PX / 2 + dy).toFixed(1)}px) translate(-50%,-50%)`;
  }
  (miniMap.mini.querySelector(".mm3-me") as HTMLElement).style.transform =
    `translate(-50%,-50%) rotate(${deg(yaw - me.moveYaw + Math.PI).toFixed(1)}deg)`;
  const nx = Math.sin(yaw),
    ny = -Math.cos(yaw); // north (-z, image up) on screen: image-up turned by the map rotation
  (miniMap.mini.querySelector(".mm3-n") as HTMLElement).style.transform =
    `translate(${(MINI_PX / 2 + nx * (MINI_PX / 2 - 2)).toFixed(1)}px,${(MINI_PX / 2 + ny * (MINI_PX / 2 - 2)).toFixed(1)}px) translate(-50%,-50%)`;
}
