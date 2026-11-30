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
  syncMarkEl,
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
let miniImg: HTMLImageElement | null = null,
  miniMe: HTMLElement | null = null,
  miniNorth: HTMLElement | null = null,
  lastPlaneTf = "",
  lastMeTf = "",
  lastNorthTf = "";
export function buildMinimap() {
  miniMap.miniRect = null;
  if (!imgs.surface) return;
  miniMap.mini?.remove();
  miniEls.clear();
  miniMap.miniLevel = null;
  miniMap.miniTrailKey = -1;
  lastPlaneTf = lastMeTf = lastNorthTf = "";
  miniMap.mini = document.createElement("div");
  miniMap.mini.className = "mm3";
  miniMap.mini.innerHTML = `<div class="mm3-clip"><div class="mm3-plane"><img alt=""><svg class="mm3-vec"></svg></div><div class="mm3-icons"></div></div><b class="mm3-me">${ICON.me}</b><i class="mm3-n">N</i>`;
  document.getElementById("ui")!.appendChild(miniMap.mini);
  miniMap.miniPlane = miniMap.mini.querySelector(".mm3-plane");
  miniMap.miniVec = miniMap.mini.querySelector(".mm3-vec");
  miniMap.miniIcons = miniMap.mini.querySelector(".mm3-icons");
  miniImg = miniMap.miniPlane?.querySelector("img") ?? null;
  miniMe = miniMap.mini.querySelector(".mm3-me");
  miniNorth = miniMap.mini.querySelector(".mm3-n");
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
    if (miniImg) miniImg.src = urlOf(m);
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
    p = planePx(m, me.pp.x, me.pp.z),
    half = MINI_PX / 2,
    cos = Math.cos(yaw),
    sin = Math.sin(yaw),
    ma = z * cos,
    mb = z * sin,
    mc = -mb,
    md = ma,
    meX = half - ma * p.x - mc * p.y,
    mfY = half - mb * p.x - md * p.y;
  const planeTf = `matrix(${ma}, ${mb}, ${mc}, ${md}, ${meX}, ${mfY})`;
  if (planeTf !== lastPlaneTf) {
    lastPlaneTf = planeTf;
    miniMap.miniPlane.style.transform = planeTf;
  }
  const now = performance.now();
  if (now - miniMap.miniMarksT > 250) {
    miniMap.miniMarksT = now;
    miniMap.miniMarks = marks(l, pins).filter(
      (k) => k.kind !== "link" || Math.hypot(k.x - me.pp.x, k.z - me.pp.z) < MINI_RANGE,
    );
    const keep = new Set<string>();
    for (const k of miniMap.miniMarks) {
      keep.add(k.id);
      syncMarkEl(miniEls, k, face(k), (e) => miniMap.miniIcons!.appendChild(e));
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
  const R = half - 12;
  for (const k of miniMap.miniMarks) {
    const e = miniEls.get(k.id);
    if (!e) continue;
    const rx = (k.x - m.minX) * m.ppu - p.x,
      ry = (k.z - m.minZ) * m.ppu - p.y;
    let dx = rx * ma + ry * mc,
      dy = rx * mb + ry * md;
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
      // a job off the minimap points the way out to it (Moo, 2026-11-28: "so players actually know where to go")
      if (k.kind === "job") {
        const a = `${Math.atan2(dy, dx).toFixed(2)}rad`;
        if (e.style.getPropertyValue("--a") !== a) e.style.setProperty("--a", a);
      }
    } else e.classList.remove("rim");
    e.style.display = "";
    const tf = `translate(${(half + dx).toFixed(1)}px,${(half + dy).toFixed(1)}px) translate(-50%,-50%)`;
    if (e.style.transform !== tf) e.style.transform = tf;
  }
  const meTf = `translate(-50%,-50%) rotate(${deg(yaw - me.moveYaw + Math.PI).toFixed(1)}deg)`;
  if (miniMe && meTf !== lastMeTf) {
    lastMeTf = meTf;
    miniMe.style.transform = meTf;
  }
  const nx = Math.sin(yaw),
    ny = -Math.cos(yaw); // north (-z, image up) on screen: image-up turned by the map rotation
  const northTf = `translate(${(half + nx * (half - 2)).toFixed(1)}px,${(half + ny * (half - 2)).toFixed(1)}px) translate(-50%,-50%)`;
  if (miniNorth && northTf !== lastNorthTf) {
    lastNorthTf = northTf;
    miniNorth.style.transform = northTf;
  }
}
