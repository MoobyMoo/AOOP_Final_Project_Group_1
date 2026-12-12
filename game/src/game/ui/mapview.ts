// M: the full map, and the corner minimap (map v5, G1.5 rows 07, 23 and 49).
// Duckov's mechanism (research/duckov-re/POLISH_FINDINGS 5, MAP_FINDINGS "Map UI", duckov-footage POLISH_FOOTAGE 5):
//  - one image per subscene (ours: mapbake.ts, at load): a flat, muted overhead map outdoors, a cool-blue blueprint
//    floor plan underground;
//  - the map shows the floor you are on. No floor tabs: a small floor button on the zoom rail (and L) peeks at the
//    other floor, with a line saying you are peeking;
//  - full screen: zone title top-left, the compass top-right, the zoom control on the right margin (centre on you,
//    in, the rail, out), the Map Markers bar bottom-left (a row of icons and a row of colours; right-click the map to
//    place or remove a marker; left-drag pans), the scale and keys bottom-right;
//  - camera-aligned (the map turns with the camera yaw, the needle shows north), markers stay upright and
//    screen-sized at every zoom, wheel zoom keeps the view centre, the map opens on the whole level;
//  - extracts green, the boss red (a fixed danger area until spotted, then a moving "?": ai/enemies.ts bossMarkers()),
//    level links, the route-closed locks, your markers, the explored trail and the player arrow; never regular
//    enemies or loot. No legend panel (Duckov has none): each marker names itself on hover.
// The image is baked once; per frame only CSS transforms move (the minimap) and only while the M map is open.
import "@fontsource/barlow-condensed/500.css";
import "@fontsource/barlow-condensed/600.css";
import "@fontsource/barlow-condensed/700.css";
import "./map.css";
import { planExtractionRoute, clearExtractionRoute } from "./extraction-route";
import * as THREE from "three";
import { G } from "../core/state";
import { CLEARINGS } from "../world/layout";
import { bakeMap } from "./mapbake";
import { menuOpened, menuClosed, registerMenu } from "./menubar";
import {
  SURFACE,
  UNDER,
  levelOf,
  areaLabels,
  marks,
  nearestAvailableExit,
  extractionRows,
  closedPoly,
  demoEdge,
  inDemo,
  underClosed,
  PIN_DEFAULT,
  type Level,
  type Mark,
  type MarkKind,
} from "./mapdata";
import { ICON, TIPS, PIN_GLYPHS, PIN_COLORS, pinSvg, glyphSvg } from "./mapicons";
import { localPlayer } from "../core/players";
import { fieldShelters } from "../world/shelters";
import { registerBack } from "./backout";
import { bigMap, imgs, miniMap, pins, planePx, trail } from "./map-common";
import { ZMAX, matrix, place, setLevel, update } from "./map-draw";
/** the icon and colour the markers bar has picked (Duckov: selected index 0, white) */
const pick: { i: number; c: string } = {
  i: 0,
  c: PIN_DEFAULT,
  ...JSON.parse(localStorage.getItem("bv_pin_pick") ?? "{}"),
};
const savePick = () => localStorage.setItem("bv_pin_pick", JSON.stringify(pick));
const savePins = () => localStorage.setItem("bv_pins", JSON.stringify(pins));
export function focusNearestShelter(){const p=localPlayer().pp;const target=fieldShelters.filter(s=>levelOf(s.x)===levelOf(p.x)).sort((a,b)=>Math.hypot(a.x-p.x,a.z-p.z)-Math.hypot(b.x-p.x,b.z-p.z))[0];if(target)focusMapArea({...target,r:12});return target??null;}

export function markCurrentPosition(){
  const p=localPlayer().pp,m=imgs[levelOf(p.x)];
  if(!m || m.shape.at(p.x,p.z)<=0)return false;
  const next=pins.filter(q=>Math.hypot(q.x-p.x,q.z-p.z)>=1);
  next.push({x:p.x,z:p.z,i:pick.i,c:pick.c});
  try{localStorage.setItem("bv_pins",JSON.stringify(next));}catch{return false;}
  pins.splice(0,pins.length,...next);bigMap.lastMarks=0;update();return true;
}

// ---------------------------------------------------------------- the bake (once, at load: main.ts)
export function buildMapShots(scene?: THREE.Scene) {
  crops.clear();
  const s = scene ?? G.stage.scene;
  const poly = closedPoly();
  // (map v6: no dashed demo line. The closed north dims like every other out-of-bounds place; the route-closed locks
  // and the "Closed for the demo" caption say where and why)
  imgs.surface = bakeMap(s, "surface", SURFACE, 2560, poly ? { closed: { edge: demoEdge(), poly } } : {});
  // the blueprint: rooms shut for the demo stay dark
  imgs.under = bakeMap(s, "under", UNDER, 1024, { lit: (x, z) => !underClosed && inDemo(x, z) });
  if (new URLSearchParams(location.search).has("dev"))
    (window as unknown as { __map: unknown }).__map = {
      imgs,
      open: (l?: Level) => {
        if (!bigMap.el) open(l);
      },
      setLevel: (l: Level) => setLevel(l),
    };
}

/** a north-up square crop of the surface map around (x, z), radius r u, with a landing pin at the centre: the
 *  destination cards in the vault (home/dispatch.ts). Cached per call site; null before the bake ran. */
const crops = new Map<string, string>();
let cropCanvas: HTMLCanvasElement | null = null;
export function mapCrop(x: number, z: number, r: number, px = 240): string | null {
  const m = imgs.surface,
    k = `${x},${z},${r},${px}`;
  if (!m) return null;
  if (crops.has(k)) return crops.get(k)!;
  const c = (cropCanvas ??= document.createElement("canvas"));
  if (c.width !== px || c.height !== px) {
    c.width = px;
    c.height = px;
  }
  const g = c.getContext("2d")!;
  g.fillStyle = "#24302e";
  g.fillRect(0, 0, px, px);
  g.drawImage(m.canvas, (x - r - m.minX) * m.ppu, (z - r - m.minZ) * m.ppu, 2 * r * m.ppu, 2 * r * m.ppu, 0, 0, px, px);
  const h = px / 2;
  g.fillStyle = "rgba(20,14,10,.45)";
  g.beginPath();
  g.ellipse(h, h + 3, 9, 4, 0, 0, 7);
  g.fill();
  g.fillStyle = "#f46a10";
  g.strokeStyle = "#1c120b";
  g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(h, h + 2);
  g.bezierCurveTo(h - 12, h - 12, h - 9, h - 26, h, h - 26);
  g.bezierCurveTo(h + 9, h - 26, h + 12, h - 12, h, h + 2);
  g.fill();
  g.stroke();
  g.fillStyle = "#f3ead6";
  g.beginPath();
  g.arc(h, h - 16, 4, 0, 7);
  g.fill();
  const url = c.toDataURL("image/webp", 0.9);
  crops.set(k, url);
  return url;
}
export function resetTrail() {
  trail.length = 0;
  bigMap.trailKey = -1;
}
export function recordTrail() {
  const me = localPlayer();
  const l = trail[trail.length - 1];
  if (!l || Math.hypot(l.x - me.pp.x, l.z - me.pp.z) > 3) trail.push({ x: me.pp.x, z: me.pp.z });
} // the deepest zoom, times the fitted view (Duckov's display scale runs 1 to 13 from a small start)
export const mapOpen = () => !!bigMap.el;
export function toggleMap() {
  if (bigMap.el) close();
  else open();
}
/** Open a task's authored search area without exposing the exact item position. */
export function focusMapArea(area?: { x: number; z: number; r?: number } | null) {
  if (!bigMap.el) open(area ? levelOf(area.x) : undefined);
  if (!bigMap.el || !area) return;
  const level = levelOf(area.x);
  if (bigMap.level !== level) setLevel(level);
  const m = imgs[level]!, p = planePx(m, area.x, area.z);
  bigMap.fx = p.x;
  bigMap.fy = p.y;
  // Keep context around the search ring and leave room for labels and map controls.
  bigMap.zoom = THREE.MathUtils.clamp(
    Math.min(bigMap.vw, bigMap.vh) / (Math.max(12, area.r ?? 0) * 6 * m.ppu),
    bigMap.fit, bigMap.fit * ZMAX,
  );
  clampFocus();
  bigMap.lastMarks = 0;
  update();
}
export function focusNearestExtraction() {
  const exit = planExtractionRoute();
  if(!bigMap.el)open();
  if (!exit) return false;
  focusMapArea(exit);
  return true;
}
function close() {
  if (!bigMap.el) return;
  cancelAnimationFrame(bigMap.raf);
  bigMap.el.remove();
  bigMap.el = null;
  removeEventListener("keydown", onKey, true);
  menuClosed("map");
}
function onKey(e: KeyboardEvent) {
  if (e.code === "KeyL" || e.code === "PageUp" || e.code === "PageDown") {
    setLevel(bigMap.level === "surface" ? "under" : "surface");
    e.preventDefault();
  }
}

function trackedMapArea() {
  const here = levelOf(localPlayer().pp.x);
  return marks(here, []).find(mark => mark.kind === "job" && !mark.quiet)
    ?? marks(here === "surface" ? "under" : "surface", []).find(mark => mark.kind === "job" && !mark.quiet);
}

function open(start?: Level) {
  const me = localPlayer();
  if (!imgs.surface || !imgs.under) return;
  const here = levelOf(me.pp.x);
  bigMap.el = document.createElement("div");
  bigMap.el.className = "mv3";
  const found = [...me.discovered].filter((id) => {
    const c = CLEARINGS.find((q) => q.id === id);
    return c && inDemo(c.x, c.z);
  }).length;
  bigMap.el.innerHTML = `
  <div class="mv3-view"><div class="mv3-plane"><img alt=""><svg class="mv3-vec"></svg></div><div class="mv3-over"></div></div>
  <header class="mv3-title">
    <h1>Banana Grove</h1><p class="sub"></p>
    <div class="mv3-where"><b class="floor"></b><span class="area"></span><small class="found">Areas found <b class="num">${found} / ${areaLabels("surface").length + areaLabels("under").length}</b></small></div>
  </header>
  <div class="mv3-needle" title="North">${COMPASS}</div>
  <div class="mv3-zoom" role="group" aria-label="Zoom">
    <div class="rail" title="Zoom: drag, or use the wheel"><i class="thumb">${MAGNIFIER}</i></div>
    <div class="mv3-zoom-steps"><button type="button" data-map-zoom="in" aria-label="Zoom in">+</button><button type="button" data-map-zoom="out" aria-label="Zoom out">−</button></div>
    <button class="overview" aria-label="Show whole floor" title="Show whole floor">↔</button><button class="ctr" title="Centre on you">${CENTRE}</button>
    <button class="obj" aria-label="Focus tracked objective" title="Focus tracked objective" disabled>${ICON.job}</button>
    <button class="ext" aria-label="Focus nearest available extraction" title="Focus nearest available extraction" disabled>${ICON.exit}</button>
    <button class="shelter" aria-label="Focus nearest shelter" title="Focus nearest shelter" ${fieldShelters.some(s=>levelOf(s.x)===levelOf(me.pp.x))?"":"disabled"}>${ICON.shelter}</button>
    <button class="flr" title="Peek at the other floor (L)"></button>
  </div>
  <div class="mv3-peek"></div><aside class="mv3-route-summary" hidden><p data-route-summary role="status"></p><button type="button" data-route-clear>Clear route</button></aside>
  <details class="mv3-legend"><summary>Map guide &amp; extraction</summary><ul>
    <li>${ICON.job}<span>Main story / accepted job search area</span></li>
    <li>${ICON.exit}<span>Extraction point · check its requirements</span></li>
    <li>${ICON.lock}<span>Closed route</span></li>
    <li>${ICON.pin}<span>Your custom marker</span></li>
    <li>${ICON.body}<span>Lost gear recovery</span></li>
    <li>${ICON.shelter}<span>Shelter with a bed</span></li>
  </ul><p>Deliver main story supplies to the named NPC at the vault after extracting. Search circles show an area, not an exact item position.</p><h4>Extraction on this floor</h4><div data-map-exits></div></details>
  <section class="mv3-mk" aria-label="Map markers">
    <h3>Map markers</h3><p>Right-click to place or remove · Click an existing pin to track it</p>
    <div class="mv3-mk-icons">${PIN_GLYPHS.map((g, i) => `<button data-i="${i}" title="${g[0]}">${glyphSvg(i)}</button>`).join("")}</div>
    <div class="mv3-mk-cols">${PIN_COLORS.map((c) => `<button data-c="${c}" style="--c:${c}" title="Marker colour"></button>`).join("")}</div>
    <button type="button" data-mark-current>Mark my position</button><button type="button" data-clear-floor-pins>Clear markers on this floor</button><small data-pin-status role="status"></small><details class="mv3-pin-list"><summary>Saved markers on this floor</summary><div data-saved-pins></div></details>
  </section>
  <footer class="mv3-foot">
    <div class="mv3-scale"><i></i><span>25 m</span></div>
    <div class="mv3-keys"><span><b class="a-kbd">Wheel</b>Zoom</span><span><b class="a-kbd">Drag</b>Pan</span><span><b class="a-kbd">Right-click</b>Marker</span><span><b class="a-kbd">L</b>Floor</span></div>
  </footer>
  <div class="mv3-tip"><b></b><span></span></div>`;
  document.body.appendChild(bigMap.el);
  bigMap.el.querySelector<HTMLButtonElement>("[data-mark-current]")!.onclick=()=>{const ok=markCurrentPosition();bigMap.el!.querySelector("[data-pin-status]")!.textContent=ok?"Current position marked on your floor.":"Could not save a marker here.";};
  bigMap.el.querySelector<HTMLButtonElement>(".mv3-zoom .shelter")!.onclick=()=>{focusNearestShelter();};
  bigMap.el.querySelector<HTMLButtonElement>("[data-clear-floor-pins]")!.onclick=event=>{
    const b=event.currentTarget as HTMLButtonElement,status=bigMap.el!.querySelector("[data-pin-status]")!;
    if(b.dataset.confirmFloor!==bigMap.level){b.dataset.confirmFloor=bigMap.level;b.textContent="Confirm clearing this floor";return;}
    const kept=pins.filter(p=>levelOf(p.x)!==bigMap.level);
    try{localStorage.setItem("bv_pins",JSON.stringify(kept));}catch{status.textContent="Could not save markers. Nothing cleared.";return;}
    pins.splice(0,pins.length,...kept);delete b.dataset.confirmFloor;b.textContent="Clear markers on this floor";status.textContent="This floor's custom markers cleared.";bigMap.lastMarks=0;update();
  };
  bigMap.el.querySelector("[data-saved-pins]")!.addEventListener("click",event=>{
    const button=(event.target as Element).closest<HTMLButtonElement>("[data-focus-pin]");
    const index=Number(button?.dataset.focusPin),selected=pins[index];
    if(!button||!selected||levelOf(selected.x)!==bigMap.level)return;
    const next=pins.filter((_,i)=>i!==index);next.push(selected);
    try{localStorage.setItem("bv_pins",JSON.stringify(next));}catch{bigMap.el!.querySelector("[data-pin-status]")!.textContent="Could not save tracked marker.";return;}
    pins.splice(0,pins.length,...next);focusMapArea({...selected,r:12});
  });
  bigMap.el.querySelector("[data-map-exits]")!.addEventListener("click", event => {
    const button = (event.target as Element).closest<HTMLButtonElement>("[data-exit-x]");
    if (button) {
      const x=Number(button.dataset.exitX),z=Number(button.dataset.exitZ);
      const exit=extractionRows(bigMap.level,me.pp.x,me.pp.z).find(e=>e.x===x&&e.z===z);
      if(exit){planExtractionRoute(exit.id);focusMapArea({x,z});}
    }
  });
  bigMap.el.querySelector("[data-route-clear]")!.addEventListener("click",()=>{clearExtractionRoute();bigMap.trailKey=-1;update();});
  addEventListener("keydown", onKey, true);
  menuOpened("map"); // the menu bar across the top (Pack, Jobs, Map, Notes); closes the Tab screen or a page
  // the markers bar: the picked icon and colour (kept between raids)
  const paint = () => {
    bigMap.el!.querySelectorAll<HTMLButtonElement>(".mv3-mk-icons button").forEach((b) => {
      b.classList.toggle("on", +b.dataset.i! === pick.i);
    });
    bigMap
      .el!.querySelectorAll<HTMLButtonElement>(".mv3-mk-cols button")
      .forEach((b) => b.classList.toggle("on", b.dataset.c === pick.c));
  };
  bigMap.el.querySelectorAll<HTMLButtonElement>(".mv3-mk-icons button").forEach(
    (b) =>
      (b.onclick = () => {
        pick.i = +b.dataset.i!;
        savePick();
        paint();
      }),
  );
  bigMap.el.querySelectorAll<HTMLButtonElement>(".mv3-mk-cols button").forEach(
    (b) =>
      (b.onclick = () => {
        pick.c = b.dataset.c!;
        savePick();
        paint();
      }),
  );
  paint();
  // the zoom slider (drag the magnifier along the rail, or click the rail), centre on you; the floor button peeks
  bigMap.el.querySelector<HTMLButtonElement>(".mv3-zoom .overview")!.onclick=()=>setLevel(bigMap.level);
  const zoomTo = (z: number) => {
    bigMap.zoom = THREE.MathUtils.clamp(z, bigMap.fit, bigMap.fit * ZMAX);
    clampFocus();
    place();
  };
  bigMap.el.querySelectorAll<HTMLButtonElement>("[data-map-zoom]").forEach(b=>{b.onclick=()=>zoomTo(bigMap.zoom*(b.dataset.mapZoom==="in"?1.25:1/1.25));});
  (bigMap.el.querySelector(".mv3-zoom .ctr") as HTMLElement).onclick = () => {
    const m = imgs[bigMap.level]!;
    if (levelOf(me.pp.x) === bigMap.level) {
      const p = planePx(m, me.pp.x, me.pp.z);
      bigMap.fx = p.x;
      bigMap.fy = p.y;
      zoomTo(Math.max(bigMap.zoom, bigMap.fit * 2.5));
    } else setLevel(bigMap.level);
  };
  (bigMap.el.querySelector(".mv3-zoom .flr") as HTMLElement).onclick = () =>
    setLevel(bigMap.level === "surface" ? "under" : "surface");
  const objective = bigMap.el.querySelector<HTMLButtonElement>(".mv3-zoom .obj")!;
  objective.onclick = () => {
    const area = trackedMapArea();
    if (area) focusMapArea(area);
  };
  const extraction = bigMap.el.querySelector<HTMLButtonElement>(".mv3-zoom .ext")!;
  extraction.onclick = () => { focusNearestExtraction(); };
  const rail = bigMap.el.querySelector(".mv3-zoom .rail") as HTMLElement;
  const railAt = (y: number) => {
    const r = rail.getBoundingClientRect(),
      t = THREE.MathUtils.clamp(1 - (y - r.top) / r.height, 0, 1);
    zoomTo(bigMap.fit * Math.pow(ZMAX, t));
  };
  rail.onpointerdown = (e) => {
    rail.setPointerCapture(e.pointerId);
    railAt(e.clientY);
    rail.onpointermove = (q) => railAt(q.clientY);
  };
  rail.onpointerup = () => {
    rail.onpointermove = null;
  };
  const view = bigMap.el.querySelector(".mv3-view") as HTMLDivElement,
    tip = bigMap.el.querySelector(".mv3-tip") as HTMLElement;
  view.onwheel = (e) => {
    e.preventDefault();
    zoomTo(bigMap.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
  };
  let down: { x: number; y: number; fx: number; fy: number; moved: boolean } | null = null;
  view.onpointerdown = (e) => {
    if (e.button !== 0) return;
    const el = (e.target as Element).closest<HTMLElement>('.mk[data-kind="pin"]');
    const mark = el && bigMap.markList.find(mark => bigMap.markEls.get(mark.id) === el);
    if (mark) {
      const index = Number(mark.id.slice(4)), selected = pins[index];
      if (selected) { pins.splice(index, 1); pins.push(selected); savePins(); bigMap.lastMarks = 0; update(); }
      return;
    }
    down = { x: e.clientX, y: e.clientY, fx: bigMap.fx, fy: bigMap.fy, moved: false };
    view.setPointerCapture(e.pointerId);
    tip.classList.remove("on");
  };
  view.onpointermove = (e) => {
    if (!down) {
      hover(e);
      return;
    }
    const dx = e.clientX - down.x,
      dy = e.clientY - down.y;
    if (!down.moved && Math.hypot(dx, dy) < 5) return;
    down.moved = true;
    view.classList.add("drag");
    const a = -G.stage.cam.yaw,
      c = Math.cos(a),
      s = Math.sin(a); // screen delta -> plane delta: undo the rotation and the zoom
    bigMap.fx = down.fx - (dx * c - dy * s) / bigMap.zoom;
    bigMap.fy = down.fy - (dx * s + dy * c) / bigMap.zoom;
    clampFocus();
    place();
  };
  view.onpointerup = () => {
    view.classList.remove("drag");
    down = null;
  };
  view.onpointerleave = () => tip.classList.remove("on");
  // right-click: place a marker, or take off the one under the cursor (Duckov's Map Markers)
  view.oncontextmenu = (e) => {
    e.preventDefault();
    const p = matrix().inverse().transformPoint(new DOMPoint(e.clientX, e.clientY)),
      m = imgs[bigMap.level]!;
    const x = m.minX + p.x / m.ppu,
      z = m.minZ + p.y / m.ppu;
    const k = pins.findIndex(
      (q) => levelOf(q.x) === bigMap.level && Math.hypot(q.x - x, q.z - z) < 18 / (bigMap.zoom * m.ppu) + 1,
    );
    if (k >= 0) pins.splice(k, 1);
    else {
      if (m.shape.at(x, z) <= 0) return;
      pins.push({ x, z, i: pick.i, c: pick.c });
    } // the board is not the map
    savePins();
    bigMap.lastMarks = 0;
    tip.classList.remove("on");
    update();
  };
  /** the hover tag: what a marker is (the legend's job, on the marker itself) */
  function hover(e: PointerEvent) {
    const t = (e.target as HTMLElement).closest<HTMLElement>(".mk, .me");
    if (!t) {
      tip.classList.remove("on");
      return;
    }
    const kind = (t.classList.contains("me") ? "me" : t.dataset.kind) as MarkKind | "me",
      k = bigMap.markList.find((q) => bigMap.markEls.get(q.id) === t);
    const [name, legend] = TIPS[kind] ?? ["", ""];
    const what = k?.kind === "job" && k.quiet ? "A job you took: track it in Jobs" : legend;
    (tip.querySelector("b") as HTMLElement).textContent = k?.name ?? (kind === "danger" ? name : k?.label ?? name);
    const detail = k?.name && k.name !== k.label ? k.label : kind === "danger" && k ? `${k.label}: ${what.toLowerCase()}` : what;
    const distance = k ? Math.max(0, Math.hypot(k.x - me.pp.x, k.z - me.pp.z) - (k.kind === "job" ? k.r ?? 0 : 0)) : null;
    const range = k?.kind === "job" && k.r ? `Search area · ${Math.round(k.r)} m radius` : "";
    (tip.querySelector("span") as HTMLElement).textContent = [detail, range,
      distance === null ? "" : `${Math.round(distance)} m ${range ? "to area" : "away"} · straight-line distance`,
    ].filter(Boolean).join("\n");
    tip.style.transform = "";
    tip.classList.add("on");
    const box = tip.getBoundingClientRect();
    tip.style.transform = `translate(${Math.max(8, Math.min(e.clientX + 16, innerWidth - box.width - 8))}px,${Math.max(8, Math.min(e.clientY + 14, innerHeight - box.height - 8))}px)`;
  }
  setLevel(start ?? here, true);
  let objectiveAt = -Infinity;
  const tick = () => {
    if (!bigMap.el) return;
    update();
    if (performance.now() - objectiveAt > 250) {
      objectiveAt = performance.now();
      const pinList=bigMap.el.querySelector<HTMLElement>("[data-saved-pins]")!;
      const pinHtml=pins.map((p,i)=>({p,i})).filter(({p})=>levelOf(p.x)===bigMap.level).map(({p,i})=>
        `<button type="button" data-focus-pin="${i}">${glyphSvg(p.i??0)} ${PIN_GLYPHS[p.i??0]?.[0]??"Marker"} · ${levelOf(me.pp.x)===bigMap.level?Math.round(Math.hypot(p.x-me.pp.x,p.z-me.pp.z))+" m straight line":"Other floor"}${i===pins.length-1?" · Tracked":""}</button>`).join("")||"<p>No custom markers on this floor.</p>";
      if(pinList.innerHTML!==pinHtml)pinList.innerHTML=pinHtml;
      const exitList = bigMap.el.querySelector<HTMLElement>("[data-map-exits]")!;
      const exitHtml = extractionRows(bigMap.level, me.pp.x, me.pp.z).map(exit => `<button data-exit-x="${exit.x}" data-exit-z="${exit.z}"><b>${exit.open ? "✓" : "🔒"} ${exit.label}</b><small>${exit.distance} m straight line · ${exit.open ? "Available" : exit.reason}</small><small>${exit.brief}</small></button>`).join("") || "<p>No extraction points on this floor.</p>";
      if (exitList.innerHTML !== exitHtml) exitList.innerHTML = exitHtml;
      const area = trackedMapArea();
      objective.disabled = !area;
      objective.title = area ? `Focus objective: ${area.name ?? area.label}` : "Your current objective has no map search area";
      const exit = nearestAvailableExit(me.pp.x, me.pp.z);
      extraction.disabled = !exit;
      extraction.title = exit ? `Nearest usable extract: ${exit.label} · straight-line distance` : "No usable extraction on your current floor";
    }
    bigMap.raf = requestAnimationFrame(tick);
  };
  bigMap.raf = requestAnimationFrame(tick);
}
const MAGNIFIER = `<svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6.2" fill="none" stroke="currentColor" stroke-width="2.6"/><path d="M14.6 14.6l6 6" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/></svg>`;
/** the compass: a ring, a dot, a red pointer on the rim and "North" curving round outside it; turned by the map's
 *  yaw */
const COMPASS = `<svg viewBox="0 0 140 140" aria-hidden="true"><defs><path id="mv3-arc" d="M 20 70 A 50 50 0 0 1 120 70"/></defs><text><textPath href="#mv3-arc" startOffset="50%" text-anchor="middle">North</textPath></text><circle class="ring" cx="70" cy="70" r="38"/><circle class="dot" cx="70" cy="70" r="4.5"/><path class="ptr" d="M70 36.5 78 49 70 46 62 49z"/></svg>`;
const CENTRE = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="5.5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="10" cy="10" r="1.8" fill="currentColor"/><path d="M10 1v3.4M10 15.6V19M1 10h3.4M15.6 10H19" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
function clampFocus() {
  const b = imgs[bigMap.level]!.shape.box;
  bigMap.fx = THREE.MathUtils.clamp(bigMap.fx, b.l, b.r);
  bigMap.fy = THREE.MathUtils.clamp(bigMap.fy, b.t, b.b);
}

/** the HUD's waypoint table (Duckov's bottom-right map/waypoint distance): your newest marker on this floor, else the
 *  nearest open extract. Distances in metres (1 u = 1 m) */
export function waypoint(): {
  svg: string;
  label: string;
  d: number;
  kind: "pin" | "exit";
  inArea?: boolean;
  x?: number;
  z?: number;
} | null {
  const me = localPlayer();
  const l = levelOf(me.pp.x);
  for (let i = pins.length - 1; i >= 0; i--) {
    const p = pins[i];
    if (levelOf(p.x) === l)
      return {
        svg: pinSvg(p.i ?? 0, p.c ?? PIN_DEFAULT, 26),
        label: "Your marker",
        d: Math.hypot(p.x - me.pp.x, p.z - me.pp.z),
        kind: "pin",
        x: p.x, z: p.z,
      };
  }
  // no marker of yours: the tracked job's area, measured to its edge (an offscreen cue for the selected task, G7)
  const job = marks(l, []).find((k) => k.kind === "job" && !k.quiet);
  if (job) {
    const d = Math.max(0, Math.hypot(job.x - me.pp.x, job.z - me.pp.z) - (job.r ?? 0));
    return { svg: ICON.job, label: d === 0 ? `${job.name ?? job.label} · ${job.id === "final-objective" ? "Objective area reached" : "Search this area"}` : job.label,
      d, kind: "pin", inArea: d === 0, x: job.x, z: job.z };
  }
  const best = nearestAvailableExit(me.pp.x, me.pp.z);
  return best ? { svg: ICON[best.kind], label: best.label, d: Math.hypot(best.x - me.pp.x, best.z - me.pp.z), kind: "exit", x: best.x, z: best.z } : null;
}

/** The menu bar's Map tab, and the minimap's cached rect dropped on resize. Called once by main.ts at boot, in its
 *  fixed order (it used to run when this module loaded) */
export function initMapView() {
  registerBack("map", mapOpen, toggleMap);
  registerMenu("map", {
    open: () => {
      if (!bigMap.el) open();
    },
    close,
    isOpen: () => !!bigMap.el,
  });
  addEventListener("resize", () => (miniMap.miniRect = null));
}
