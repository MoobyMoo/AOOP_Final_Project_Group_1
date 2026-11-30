// The Graphics section of the Esc settings plate (ui/settings.ts; research/perf/PERF_PLAN.md section 7): the preset
// row (Low, Medium, High, and Custom when a setting was changed), what auto-detect found with a "Detect" button, and
// every setting under "Custom settings". Same plate styles as the Sound rows (ui3.css .set3), so the reskin carries it.
import { sfx } from "../core/audio";
import { G } from "../core/state";
import { gfx, gfxState, setGfx, setPreset } from "../render/graphics";
import { redetect } from "../render/gfxdetect";
import { PRESET_NAMES, type GfxSettings, type Preset } from "../render/gfx_presets";

type Key = keyof GfxSettings;
type Row = { k: Key; name: string; note: string } & (
  | { kind: "toggle" }
  | { kind: "range"; min: number; max: number; step: number }
  | { kind: "pick"; values: number[]; labels: string[] }
);

/** the rows, in menu order */
const ROWS: Row[] = [
  {
    k: "renderScale",
    name: "Render scale",
    note: "3D view resolution; the HUD stays sharp",
    kind: "range",
    min: 50,
    max: 100,
    step: 5,
  },
  {
    k: "dynRes",
    name: "Dynamic resolution",
    note: "Lowers the render scale while the GPU can't hold 60 fps",
    kind: "toggle",
  },
  {
    k: "shadowMap",
    name: "Shadow detail",
    note: "Sun shadow map size",
    kind: "pick",
    values: [1024, 2048, 4096],
    labels: ["Low", "Medium", "High"],
  },
  { k: "shadowSoft", name: "Soft shadows", note: "Smooth shadow edges (4 samples instead of 1)", kind: "toggle" },
  {
    k: "shadowFit",
    name: "Fitted shadows",
    note: "Shadow area fitted to the view: faster and sharper",
    kind: "toggle",
  },
  {
    k: "shadowHalfRate",
    name: "Half-rate shadows",
    note: "Redraw shadows every other frame; moving shadows trail",
    kind: "toggle",
  },
  {
    k: "smallCasters",
    name: "Small-prop shadows",
    note: "Rocks, crates and low props cast shadows too",
    kind: "toggle",
  },
  { k: "bloom", name: "Bloom", note: "Glow around bright lights and flashes", kind: "toggle" },
  { k: "smaa", name: "Edge smoothing", note: "SMAA anti-aliasing", kind: "toggle" },
  {
    k: "grass",
    name: "Grass density",
    note: "Share of grass tufts drawn",
    kind: "range",
    min: 25,
    max: 100,
    step: 5,
  },
  {
    k: "vfx",
    name: "Particles",
    note: "Sparks and dust puffs alive at once",
    kind: "pick",
    values: [24, 64, 999],
    labels: ["Few", "More", "All"],
  },
  { k: "clouds", name: "Cloud shadows", note: "Drifting cloud shade on the ground", kind: "toggle" },
  {
    k: "reducedTransparency",
    name: "Reduced transparency",
    note: "Solid panels instead of see-through glass",
    kind: "toggle",
  },
];
const PRESET_ORDER: Preset[] = ["low", "medium", "high"];
const NO_DETECT_NOTE = "Low suits integrated graphics and handhelds, Medium a GTX 1050-1650 class card";
const GPU_NAME_MAX = 60;

const pct = (k: Key) => Math.round((gfx[k] as number) * 100);
const rowHead = (r: Row) => `<b>${r.name}</b><small>${r.note}</small>`;

function toggleRow(r: Row) {
  const on = !!gfx[r.k];
  const button = `<button class="tgl" data-g="${r.k}" aria-label="${r.name}" aria-pressed="${on}">${on ? "On" : "Off"}</button>`;
  return `<div class="srow">${rowHead(r)}${button}</div>`;
}
/** a range sits like the Sound rows: slider in the middle, value on the right, its note underneath */
function rangeRow(r: Row & { kind: "range" }) {
  const input =
    `<input type="range" min="${r.min}" max="${r.max}" step="${r.step}" value="${pct(r.k)}" ` +
    `data-g="${r.k}" aria-label="${r.name}">`;
  return (
    `<label class="srow"><b>${r.name}</b>${input}<span class="num" data-gv="${r.k}">${pct(r.k)}%</span>` +
    `<small>${r.note}</small></label>`
  );
}
function pickRow(r: Row & { kind: "pick" }) {
  const label = r.labels[Math.max(0, r.values.indexOf(gfx[r.k] as number))];
  const button = `<button class="tgl pick" data-g="${r.k}" aria-label="${r.name}: ${label}">${label}</button>`;
  return `<div class="srow">${rowHead(r)}${button}</div>`;
}
function rowHtml(r: Row) {
  if (r.kind === "range") return rangeRow(r);
  if (r.kind === "pick") return pickRow(r);
  return toggleRow(r);
}
function presetButtons() {
  const buttons = PRESET_ORDER.map((p) => {
    const on = gfxState.preset === p;
    return (
      `<button class="tgl" role="radio" data-preset="${p}" aria-checked="${on}" aria-pressed="${on}">` +
      `${PRESET_NAMES[p]}</button>`
    );
  });
  if (gfxState.preset === "custom") {
    buttons.push(`<button class="tgl" role="radio" aria-checked="true" aria-pressed="true" disabled>Custom</button>`);
  }
  return `<div class="seg" role="radiogroup" aria-label="Graphics preset">${buttons.join("")}</div>`;
}
function detectNote() {
  const d = gfxState.detected;
  if (!d) return NO_DETECT_NOTE;
  const gpu = d.gpu.replace(/^ANGLE \(|\)$/g, "").slice(0, GPU_NAME_MAX);
  return `Auto-detected ${PRESET_NAMES[d.tier]} for ${gpu}`;
}

/** the section's HTML (the plate puts it under a "Graphics" heading) */
export function gfxSectionHtml() {
  const open = gfxState.preset === "custom" ? " open" : "";
  const preset =
    `<div class="srow presets"><b>Graphics</b>${presetButtons()}<small>${detectNote()}</small>` +
    `<button class="tgl" data-a="detect">Detect</button></div>`;
  const rows = ROWS.map(rowHtml).join("");
  const custom = `<details class="gfxmore"${open}><summary>Custom settings</summary>${rows}</details>`;
  return `<div class="rows gfx">${preset}${custom}</div>`;
}

/** redraw the section in place (a preset changes every row), keep Custom open, and give focus back */
function refresh(plate: HTMLElement, focus?: string) {
  const box = plate.querySelector(".rows.gfx");
  if (!box) return;
  const open = (box.querySelector("details") as HTMLDetailsElement | null)?.open;
  box.outerHTML = gfxSectionHtml();
  const details = plate.querySelector(".rows.gfx details") as HTMLDetailsElement | null;
  if (open && details) details.open = true;
  wireGfxSection(plate);
  if (focus) (plate.querySelector(focus) as HTMLElement | null)?.focus({ preventScroll: true });
}
function cycle(r: Row & { kind: "pick" }) {
  const i = r.values.indexOf(gfx[r.k] as number);
  return r.values[(i + 1) % r.values.length];
}
function onRowButton(plate: HTMLElement, b: HTMLButtonElement) {
  const r = ROWS.find((x) => x.k === b.dataset.g)!;
  if (r.kind === "toggle") setGfx(r.k, !gfx[r.k] as never);
  if (r.kind === "pick") setGfx(r.k, cycle(r) as never);
  sfx("ui");
  refresh(plate, `.rows.gfx button[data-g="${r.k}"]`);
}
function wireRange(plate: HTMLElement, input: HTMLInputElement) {
  const k = input.dataset.g as Key;
  input.oninput = () => {
    (plate.querySelector(`[data-gv="${k}"]`) as HTMLElement).textContent = `${input.value}%`;
  };
  input.onchange = () => {
    setGfx(k, (Number(input.value) / 100) as never);
    sfx("ui");
    refresh(plate, `.rows.gfx input[data-g="${k}"]`);
  };
}
function wireDetect(plate: HTMLElement) {
  const det = plate.querySelector<HTMLButtonElement>('.rows.gfx button[data-a="detect"]');
  if (!det) return;
  det.onclick = () => {
    det.textContent = "…";
    requestAnimationFrame(() => {
      redetect(G.stage.renderer);
      sfx("ui");
      refresh(plate, '.rows.gfx button[data-a="detect"]');
    });
  };
}

/** hook the section's controls up (after the plate is in the page) */
export function wireGfxSection(plate: HTMLElement) {
  plate.querySelectorAll<HTMLButtonElement>(".rows.gfx button[data-preset]").forEach((b) => {
    b.onclick = () => {
      setPreset(b.dataset.preset as Preset);
      sfx("ui");
      refresh(plate, `.rows.gfx button[data-preset="${b.dataset.preset}"]`);
    };
  });
  plate.querySelectorAll<HTMLButtonElement>(".rows.gfx button[data-g]").forEach((b) => {
    b.onclick = () => onRowButton(plate, b);
  });
  plate.querySelectorAll<HTMLInputElement>(".rows.gfx input[data-g]").forEach((input) => wireRange(plate, input));
  wireDetect(plate);
}
