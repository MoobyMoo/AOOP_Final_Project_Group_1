// What the full map and the minimap share: their state (bigMap while the map is open, miniMap for the corner),
// the baked floor images, the trail you walked, your pins, and the small drawing helpers (your arrow, the danger
// rings, angles). Split from ui/mapview.ts (code-health C).
import { type MapImage } from "./mapbake";
import { levelOf, type Level, type Mark, type Pin } from "./mapdata";
import { ICON, pinSvg } from "./mapicons";
import { localPlayer } from "../core/players";

export const imgs: Partial<Record<Level, MapImage>> = {};
export const pins: Pin[] = JSON.parse(localStorage.getItem("bv_pins") ?? "[]");
/** the encoded image (mapbake encodes it in the background; if asked before that lands, encode now) */
export const urlOf = (m: MapImage) => m.url || (m.url = m.canvas.toDataURL("image/webp", 0.93));
export const deg = (r: number) => (r * 180) / Math.PI;
// ---------------------------------------------------------------- explored trail (research/duckov-map rule 4)
export const trail: { x: number; z: number }[] = [];
/** the full map screen while open: its element, the floor shown, the zoom and pan, the markers drawn */
export const bigMap = {
  trailKey: -1,
  // ---------------------------------------------------------------- the M map
  el: null as HTMLDivElement | null,
  raf: 0,
  level: "surface" as Level,
  zoom: 1,
  fit: 1,
  fx: 0,
  fy: 0,
  vw: 1,
  vh: 1,
  markEls: new Map<string, HTMLElement>(),
  labelEls: [] as { el: HTMLElement; x: number; z: number }[],
  lastMarks: 0,
  markList: [] as Mark[],
};
export function trailPoints(m: MapImage, l: Level) {
  const me = localPlayer();
  // split into runs per level so a portal hop does not draw a line across the map
  const runs: string[] = [];
  let cur: string[] = [];
  for (const q of trail) {
    if (levelOf(q.x) !== l) {
      if (cur.length > 1) runs.push(cur.join(" "));
      cur = [];
      continue;
    }
    cur.push(`${((q.x - m.minX) * m.ppu).toFixed(1)},${((q.z - m.minZ) * m.ppu).toFixed(1)}`);
  }
  if (cur.length) cur.push(`${((me.pp.x - m.minX) * m.ppu).toFixed(1)},${((me.pp.z - m.minZ) * m.ppu).toFixed(1)}`);
  if (cur.length > 1) runs.push(cur.join(" "));
  return runs.map((r) => `<polyline points="${r}"/>`).join("");
}
// ---------------------------------------------------------------- shared: a map plane and its markers
export const planePx = (m: MapImage, x: number, z: number) => ({ x: (x - m.minX) * m.ppu, y: (z - m.minZ) * m.ppu });
/** a key that changes when an area circle comes or goes (redraw the vector layer then) */
export const areaKey = (list: Mark[]) =>
  list.reduce((n, k) => {
    if (k.kind === "danger") return n + 100000;
    return k.kind === "job" ? n + 10000 + Math.round(k.x * 7 + k.z * 13) : n;
  }, 0);
/** the area circles: the boss's danger pocket and the tracked job's search area */
export function dangerSvg(m: MapImage, list: Mark[]) {
  const areas = list.filter((k) => (k.kind === "danger" || k.kind === "job") && k.r);
  return areas
    .map((k) => {
      const p = planePx(m, k.x, k.z);
      return `<circle class="${k.kind}${k.quiet ? " quiet" : ""}" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${(k.r! * m.ppu).toFixed(1)}"/>`;
    })
    .join("");
}
/** a marker's face: the player's markers are their own icon and colour, everything else its role's icon */
export const face = (k: Mark, size?: number) => (k.kind === "pin" ? pinSvg(k.icon, k.color, size) : ICON[k.kind]);
/** the minimap in the corner: its elements, on or off, the floor and markers it shows, its cached screen rect */
export const miniMap = {
  // ---------------------------------------------------------------- corner minimap (camera-up, like the game view)
  mini: null as HTMLDivElement | null,
  miniPlane: null as HTMLDivElement | null,
  miniVec: null as SVGSVGElement | null,
  miniIcons: null as HTMLDivElement | null,
  miniOn: localStorage.getItem("bv_minimap") !== "0",
  miniLevel: null as Level | null,
  miniMarksT: 0,
  miniMarks: [] as Mark[],
  miniTrailKey: -1,
  /** the minimap's screen rect, cached (refreshed on resize and when it is rebuilt or was hidden) */
  miniRect: null as DOMRect | null,
};

/** create or refresh one marker <em> element when its visual signature changes */
export function syncMarkEl(
  els: Map<string, HTMLElement>,
  k: Mark,
  html: string,
  mount: (el: HTMLElement) => void,
): HTMLElement {
  let e = els.get(k.id);
  const sig = k.kind + (k.kind === "pin" ? `${k.icon}${k.color}` : "") + (k.quiet ? "q" : "");
  if (!e || e.dataset.sig !== sig) {
    e?.remove();
    e = document.createElement("em");
    e.className = "mk " + k.kind + (k.quiet ? " quiet" : "");
    e.dataset.kind = k.kind;
    e.dataset.sig = sig;
    e.innerHTML = html;
    mount(e);
    els.set(k.id, e);
  }
  if (e.innerHTML !== html) e.innerHTML = html;
  e.setAttribute("role", "img");
  e.setAttribute("aria-label", `${k.name ?? k.label} · ${k.kind === "job" ? "Objective search area" : k.kind === "shelter" ? "Shelter with bed" : k.kind === "exit" || k.kind === "boat" ? "Extraction point" : k.kind}`);
  return e;
}
