// Drawing the full map: one floor fitted to the screen (setLevel), the pan and zoom matrix, every marker, label and
// your arrow placed each frame (place, update). Split from ui/mapview.ts (code-health C).
import { G } from "../core/state";
import { refreshExtractionRoute, extractionRoute, extractionRouteSvg } from "./extraction-route";
import { CLEARINGS } from "../world/layout";
import { levelOf, areaLabels, marks, demoEdge, underClosed, routeLocks, type Level } from "./mapdata";
import { ME_FACE, ME_NOTCH } from "./mapicons";
import { localPlayer } from "../core/players";
import { areaKey, bigMap, dangerSvg, deg, face, imgs, pins, syncMarkEl, trail, trailPoints, urlOf } from "./map-common";

export const ZMAX = 8;
const FLOOR: Record<Level, string> = { surface: "Surface", under: "Grotto · B1" };
const SUB: Record<Level, string> = {
  surface: "Exile Beach to the Old Plantation",
  under: "The smugglers' cave, one floor under the cove",
};
const TITLE: Record<Level, string> = { surface: "Banana Grove", under: "The Grotto" };
/** show one floor: its image, its labels, its markers, fitted whole */
export function setLevel(l: Level, opening = false) {
  const you = localPlayer();
  if (!bigMap.el) return;
  bigMap.level = l;
  const m = imgs[l]!,
    here = levelOf(you.pp.x);
  bigMap.el.classList.toggle("under", l === "under");
  bigMap.el.classList.toggle("peek", l !== here);
  (bigMap.el.querySelector(".mv3-where .floor") as HTMLElement).textContent = FLOOR[l];
  (bigMap.el.querySelector(".mv3-title .sub") as HTMLElement).textContent = SUB[l];
  (bigMap.el.querySelector(".mv3-title h1") as HTMLElement).textContent = TITLE[l];
  const area = CLEARINGS.find((c) => c.id === you.area);
  (bigMap.el.querySelector(".mv3-where .area") as HTMLElement).textContent =
    l === here ? (area?.name ?? "") : `You're on the ${here === "under" ? "grotto floor" : "surface"}`;
  const flr = bigMap.el.querySelector(".mv3-zoom .flr") as HTMLElement;
  flr.textContent = l === "surface" ? "B1" : "1F";
  flr.title = l === "surface" ? "Peek at the grotto, one floor down (L)" : "Back up to the surface (L)";
  flr.classList.toggle("on", l !== here);
  (bigMap.el.querySelector(".mv3-peek") as HTMLElement).innerHTML =
    l !== here
      ? `Showing the ${l === "under" ? "grotto" : "surface"}: you're ${here === "under" ? "underground" : "on the surface"} <b class="a-kbd">L</b>`
      : "";
  const view = bigMap.el.querySelector(".mv3-view") as HTMLDivElement,
    r = view.getBoundingClientRect();
  bigMap.vw = r.width;
  bigMap.vh = r.height;
  const plane = bigMap.el.querySelector(".mv3-plane") as HTMLDivElement;
  plane.style.width = m.w + "px";
  plane.style.height = m.h + "px";
  (plane.querySelector("img") as HTMLImageElement).src = urlOf(m);
  const vec = plane.querySelector(".mv3-vec") as SVGSVGElement;
  vec.setAttribute("viewBox", `0 0 ${m.w} ${m.h}`);
  vec.setAttribute("width", String(m.w));
  vec.setAttribute("height", String(m.h));
  // fit: the piece's own outline, turned by the camera yaw, inside the open middle of the screen (clear of the title,
  // the markers bar and the zoom rail), not the rotated image rectangle
  const yaw = G.stage.cam.yaw,
    co = Math.cos(yaw),
    si = Math.sin(yaw),
    o = m.shape.outline;
  let x0 = 1e9,
    y0 = 1e9,
    x1 = -1e9,
    y1 = -1e9;
  for (let i = 0; i < o.length; i += 2) {
    const sx = o[i] * co - o[i + 1] * si,
      sy = o[i] * si + o[i + 1] * co;
    x0 = Math.min(x0, sx);
    x1 = Math.max(x1, sx);
    y0 = Math.min(y0, sy);
    y1 = Math.max(y1, sy);
  }
  // clear of the bar and title above, the markers bar below, the zoom slider right
  const pad = { l: bigMap.vw * 0.06, r: bigMap.vw * 0.1, t: bigMap.vh * 0.2, b: bigMap.vh * 0.15 };
  bigMap.fit = Math.min((bigMap.vw - pad.l - pad.r) / (x1 - x0), (bigMap.vh - pad.t - pad.b) / (y1 - y0));
  // focus: the turned box's centre, shifted by the padding difference, back in image px
  const cx = (x0 + x1) / 2 - (pad.l - pad.r) / 2 / bigMap.fit,
    cy = (y0 + y1) / 2 - (pad.t - pad.b) / 2 / bigMap.fit;
  bigMap.zoom = bigMap.fit;
  bigMap.fx = cx * co + cy * si;
  bigMap.fy = -cx * si + cy * co;
  // labels: upright, screen-sized, placed each frame from the matrix
  const over = bigMap.el.querySelector(".mv3-over") as HTMLDivElement;
  over.innerHTML = "";
  bigMap.markEls = new Map();
  bigMap.labelEls = [];
  for (const a of areaLabels(l)) {
    const d = document.createElement("span");
    d.className = "lab" + (a.id === you.area ? " cur" : "") + (you.discovered.has(a.id) ? "" : " new");
    d.textContent = a.name;
    over.appendChild(d);
    bigMap.labelEls.push({ el: d, x: a.x, z: a.z });
  }
  const edge = demoEdge();
  if (l === "surface" && edge.length > 3) {
    // the closed north names itself (the legend row it had in v4)
    const mid = edge[Math.floor(edge.length / 2)],
      d = document.createElement("span");
    d.className = "lab shut";
    d.innerHTML = `Closed for the demo<small>Opens in the full game</small>`;
    over.appendChild(d);
    bigMap.labelEls.push({ el: d, x: mid[0], z: mid[1] - 7 });
  }
  if (l === "under" && underClosed) {
    // the grotto is shut for the demo: one caption over it instead of its area names (the cave-in lock sits at its
    // mouth)
    const d = document.createElement("span"),
      k = routeLocks("under")[0];
    d.className = "lab closed";
    d.innerHTML = `Grotto closed<small>${k?.note ?? "Opens after the demo"}</small>`;
    over.appendChild(d);
    bigMap.labelEls.push({ el: d, x: 168, z: 26 });
  }
  const me = document.createElement("b");
  me.className = "me";
  me.innerHTML = `<i class="nt">${ME_NOTCH}</i>${ME_FACE}<span>You</span>`;
  over.appendChild(me);
  bigMap.markEls.set("me", me);
  bigMap.lastMarks = 0;
  bigMap.trailKey = -1;
  update();
  void opening;
}
export const matrix = () =>
  new DOMMatrix()
    .translate(bigMap.vw / 2, bigMap.vh / 2)
    .rotate(deg(G.stage.cam.yaw))
    .scale(bigMap.zoom)
    .translate(-bigMap.fx, -bigMap.fy);
export function place() {
  const you = localPlayer();
  if (!bigMap.el) return;
  const M = matrix();
  (bigMap.el.querySelector(".mv3-plane") as HTMLElement).style.transform = M.toString();
  (bigMap.el.querySelector(".mv3-needle") as HTMLElement).style.transform = `rotate(${deg(G.stage.cam.yaw)}deg)`;
  (bigMap.el.querySelector(".mv3-zoom .thumb") as HTMLElement).style.top =
    `${(1 - Math.log(bigMap.zoom / bigMap.fit) / Math.log(ZMAX)) * 100}%`;
  const m = imgs[bigMap.level]!,
    sc = bigMap.el.querySelector(".mv3-scale") as HTMLElement;
  (sc.querySelector("i") as HTMLElement).style.width = (25 * m.ppu * bigMap.zoom).toFixed(1) + "px";
  const put = (e: HTMLElement, x: number, z: number) => {
    const p = M.transformPoint(new DOMPoint((x - m.minX) * m.ppu, (z - m.minZ) * m.ppu));
    const out = p.x < -40 || p.y < -40 || p.x > bigMap.vw + 40 || p.y > bigMap.vh + 40;
    e.style.display = out ? "none" : "";
    e.style.transform =
      `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) translate(-50%,-50%)` +
      (e.dataset.rot ? ` rotate(${e.dataset.rot}deg)` : "");
  };
  // markers first, then the labels, each pushed up or down off any marker or earlier label it would cover (screen
  // space)
  const boxes: { l: number; t: number; r: number; b: number }[] = [];
  // the title, the compass, the zoom rail, the markers bar and the footer sit over the view: labels step off them too
  for (const q of document.querySelectorAll<HTMLElement>(
    ".mv3-title h1, .mv3-title .sub, .mv3-where, .mv3-needle, .mv3-zoom, .mv3-mk, .mv3-foot, .mv3-peek, .mv3-legend, .mb3-row",
  )) {
    const r = q.getBoundingClientRect();
    if (r.width) boxes.push({ l: r.left - 4, t: r.top - 4, r: r.right + 4, b: r.bottom + 4 });
  }
  const toScreen = (x: number, z: number) => M.transformPoint(new DOMPoint((x - m.minX) * m.ppu, (z - m.minZ) * m.ppu));
  for (const [id, e] of bigMap.markEls) {
    if (id === "me") continue;
    const x = Number(e.dataset.x),
      z = Number(e.dataset.z);
    put(e, x, z);
    const p = toScreen(x, z),
      hw = (e.offsetWidth || 28) / 2,
      hh = (e.offsetHeight || 28) / 2,
      sp = e.querySelector("span") as HTMLElement | null;
    boxes.push({ l: p.x - hw, t: p.y - hh, r: p.x + hw, b: p.y + hh });
    if (sp && sp.offsetWidth)
      boxes.push({
        l: p.x - sp.offsetWidth / 2,
        t: p.y + hh,
        r: p.x + sp.offsetWidth / 2,
        b: p.y + hh + sp.offsetHeight + 2,
      });
  }
  if (levelOf(you.pp.x) === bigMap.level) {
    // "You": the whole badge (its heading notch included) and the word under it
    const p = toScreen(you.pp.x, you.pp.z),
      e = bigMap.markEls.get("me")!,
      hs = (e.offsetWidth || 34) / 2 + 2,
      sp = e.querySelector("span") as HTMLElement | null;
    const sw = (sp?.offsetWidth ?? 24) / 2,
      sh = sp?.offsetHeight ?? 16;
    boxes.push({ l: p.x - Math.max(hs, sw), t: p.y - hs, r: p.x + Math.max(hs, sw), b: p.y + hs + sh + 2 });
  }
  // Labels, by priority (council fix round B, u05: "You" sat on "Palm Edge"): markers and the player came first and
  // are fixed; then the area you are in, then the rest. Each label keeps GAP px clear of every rectangle placed before
  // it. On its spot if clear; else offset 20-32 px with a short leader back to the place; else, if it is not the area
  // you are in, hidden (it comes back as you zoom in and the map spreads out).
  const GAP = 8 * (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--s")) || 1);
  const hit = (l: number, t: number, r: number, b: number) => {
    let o = 0;
    for (const q of boxes) {
      const ox = Math.min(r + GAP, q.r) - Math.max(l - GAP, q.l),
        oy = Math.min(b + GAP, q.b) - Math.max(t - GAP, q.t);
      if (ox > 0 && oy > 0) o += ox * oy;
    }
    return o;
  };
  const order = [...bigMap.labelEls].sort(
    (a, b) => Number(b.el.classList.contains("cur")) - Number(a.el.classList.contains("cur")),
  );
  for (const q of order) {
    const p = toScreen(q.x, q.z),
      w = q.el.offsetWidth / 2,
      h = q.el.offsetHeight / 2;
    let best = { dx: 0, dy: 0 },
      bestO = hit(p.x - w, p.y - h, p.x + w, p.y + h);
    if (bestO > 0)
      for (const k of [24, 32])
        for (const [ux, uy] of [
          [0, -1],
          [0, 1],
          [1, 0],
          [-1, 0],
          [0.7, -0.7],
          [-0.7, -0.7],
          [0.7, 0.7],
          [-0.7, 0.7],
        ]) {
          // offset the label's near edge k px from its place
          const dx = ux * (k + (ux ? w : 0) * Math.abs(ux)),
            dy = uy * (k + (uy ? h : 0) * Math.abs(uy));
          const o = hit(p.x + dx - w, p.y + dy - h, p.x + dx + w, p.y + dy + h);
          if (o < bestO) {
            bestO = o;
            best = { dx, dy };
          }
          if (o === 0) break;
        }
    const x = p.x + best.dx,
      y = p.y + best.dy,
      cur = q.el.classList.contains("cur") || q.el.classList.contains("closed");
    const out = x < -80 || y < -40 || x > bigMap.vw + 80 || y > bigMap.vh + 40,
      hide = out || (bestO > 0 && !cur);
    q.el.style.display = hide ? "none" : "";
    q.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%)`;
    // the leader: from the label's edge back toward its place, when it moved
    let ld = q.el.querySelector<HTMLElement>(".ld");
    if (!hide && (best.dx || best.dy)) {
      if (!ld) {
        ld = document.createElement("i");
        ld.className = "ld";
        q.el.appendChild(ld);
      }
      const L = Math.hypot(best.dx, best.dy),
        ux = -best.dx / L,
        uy = -best.dy / L,
        e = Math.min(ux ? w / Math.abs(ux) : 1e9, uy ? h / Math.abs(uy) : 1e9);
      ld.style.width = `${Math.max(4, L - e - 6).toFixed(1)}px`;
      ld.style.transform = `rotate(${Math.atan2(uy, ux).toFixed(3)}rad) translateX(${(e + 2).toFixed(1)}px)`;
      ld.style.display = "";
    } else if (ld) ld.style.display = "none";
    if (!hide) boxes.push({ l: x - w, t: y - h, r: x + w, b: y + h }); // later labels step off this one
  }
  const me = bigMap.markEls.get("me")!;
  me.style.visibility = levelOf(you.pp.x) === bigMap.level ? "visible" : "hidden";
  (me.firstElementChild as HTMLElement).style.transform =
    `rotate(${deg(G.stage.cam.yaw - you.moveYaw + Math.PI).toFixed(1)}deg)`;
  put(me, you.pp.x, you.pp.z);
}
/** per frame while open: the boss and pins refresh 4 times a second, positions every frame (the sim keeps running) */
export function update() {
  if (!bigMap.el) return;
  refreshExtractionRoute();
  const summary=bigMap.el.querySelector<HTMLElement>(".mv3-route-summary");
  if(summary){summary.hidden=!extractionRoute.active;const text=summary.querySelector("p")!;if(text.textContent!==extractionRoute.text)text.textContent=extractionRoute.text;}
  const now = performance.now(),
    m = imgs[bigMap.level]!;
  if (now - bigMap.lastMarks > 250) {
    bigMap.lastMarks = now;
    const list = marks(bigMap.level, pins),
      over = bigMap.el.querySelector(".mv3-over") as HTMLDivElement,
      keep = new Set(["me"]);
    bigMap.markList = list;
    for (const k of list) {
      keep.add(k.id);
      const e = syncMarkEl(bigMap.markEls, k, face(k) + `<span>${k.name ?? k.label}</span>`, (el) =>
        over.insertBefore(el, bigMap.markEls.get("me")!),
      );
      e.dataset.x = String(k.x);
      e.dataset.z = String(k.z);
    }
    for (const [id, e] of bigMap.markEls)
      if (!keep.has(id)) {
        e.remove();
        bigMap.markEls.delete(id);
      }
    const key = trail.length * 7 + (bigMap.level === "under" ? 1 : 0) + areaKey(list) + extractionRoute.revision*100000;
    if (key !== bigMap.trailKey) {
      bigMap.trailKey = key;
      (bigMap.el.querySelector(".mv3-vec") as SVGSVGElement).innerHTML =
        dangerSvg(m, list) + `<g class="trail">${trailPoints(m, bigMap.level)}</g>` + extractionRouteSvg(m,bigMap.level);
    }
  }
  place();
}
