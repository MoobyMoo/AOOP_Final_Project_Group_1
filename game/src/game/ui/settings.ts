// Esc settings plate (UI v3 "Corner office": the bunker ledger plate with brass brackets and the tie stripe). Opens with
// Esc in a raid or the bunker when nothing else owns Esc: the loot screen, the map and the bunker station panels close
// first (this listener runs in the capture phase before theirs and stands aside while any of them is open). The raid
// pauses while it is open. Sound: the four buses (core/audio.ts setVolume, persisted). Screen: "show controls" keeps
// the raid's key help on screen. Quit to bunker (raid only) counts as a bonk-out, after a second click: quitting must
// never be a free extract, so it keeps the pouch and leaves the rest, the same as being bonked.
// There is no mouse sensitivity setting: the cursor is the OS pointer itself (no virtual cursor to scale).
import { G } from "../core/state";
import { VOLUME, setVolume, sfx } from "../core/audio";
import { qs, skipTutorial } from "../core/quests";
import { save } from "../core/save";
import { gfx, gfxState, setPreset, setGfx, redetect, PRESET_NAMES, type GfxSettings, type Preset } from "../render/graphics";

const LS = "bv_settings";
/** player preferences outside the audio buses */
export const prefs = { controls: false, ...(() => { try { return JSON.parse(localStorage.getItem(LS) ?? "{}") as { controls?: boolean }; } catch { return {}; } })() };
const savePrefs = () => localStorage.setItem(LS, JSON.stringify(prefs));
const BRK = `<i class="brk tl"></i><i class="brk tr"></i><i class="brk bl"></i><i class="brk br"></i>`;
const BUSES: [keyof typeof VOLUME, string][] = [["master", "Master"], ["sfx", "Effects"], ["ui", "Interface"], ["music", "Music"]];

/** Graphics (render/graphics.ts): a preset row, the auto-detect note, and every setting under "Custom settings" */
type Opt = { k: keyof GfxSettings; name: string; note: string } & ({ kind: "toggle" } | { kind: "range"; min: number; max: number; step: number } | { kind: "pick"; values: number[]; labels: string[] });
const GFX_OPTS: Opt[] = [
  { k: "renderScale", name: "Render scale", note: "3D view resolution; the HUD stays sharp", kind: "range", min: 50, max: 100, step: 5 },
  { k: "dynRes", name: "Dynamic resolution", note: "Lowers the render scale while the GPU can't hold 60 fps", kind: "toggle" },
  { k: "shadowMap", name: "Shadow detail", note: "Sun shadow map size", kind: "pick", values: [1024, 2048, 4096], labels: ["Low", "Medium", "High"] },
  { k: "shadowSoft", name: "Soft shadows", note: "Smooth shadow edges (4 samples instead of 1)", kind: "toggle" },
  { k: "shadowFit", name: "Fitted shadows", note: "Shadow area fitted to the view: faster and sharper", kind: "toggle" },
  { k: "shadowHalfRate", name: "Half-rate shadows", note: "Redraw shadows every other frame; moving shadows trail slightly", kind: "toggle" },
  { k: "smallCasters", name: "Small-prop shadows", note: "Rocks, crates and low props cast shadows too", kind: "toggle" },
  { k: "bloom", name: "Bloom", note: "Glow around bright lights and flashes", kind: "toggle" },
  { k: "smaa", name: "Edge smoothing", note: "SMAA anti-aliasing", kind: "toggle" },
  { k: "grass", name: "Grass density", note: "Share of grass tufts drawn", kind: "range", min: 25, max: 100, step: 5 },
  { k: "vfx", name: "Particles", note: "Sparks and dust puffs alive at once", kind: "pick", values: [24, 64, 999], labels: ["Few", "More", "All"] },
  { k: "clouds", name: "Cloud shadows", note: "Drifting cloud shade on the ground", kind: "toggle" },
  { k: "reducedTransparency", name: "Reduced transparency", note: "Solid panels instead of see-through glass", kind: "toggle" },
];
const pct = (k: keyof GfxSettings) => Math.round((gfx[k] as number) * 100);
function gfxRow(o: Opt) {
  const head = `<b>${o.name}</b><small>${o.note}</small>`;
  if (o.kind === "toggle") return `<div class="srow">${head}<button class="tgl" data-g="${o.k}" aria-pressed="${!!gfx[o.k]}">${gfx[o.k] ? "On" : "Off"}</button></div>`;
  // a range sits like the Sound rows (slider in the middle, value on the right) with its note underneath
  if (o.kind === "range") return `<label class="srow"><b>${o.name}</b><input type="range" min="${o.min}" max="${o.max}" step="${o.step}" value="${pct(o.k)}" data-g="${o.k}" aria-label="${o.name}"><span class="num" data-gv="${o.k}">${pct(o.k)}%</span><small>${o.note}</small></label>`;
  const i = Math.max(0, o.values.indexOf(gfx[o.k] as number));
  return `<div class="srow">${head}<button class="tgl pick" data-g="${o.k}" aria-label="${o.name}: ${o.labels[i]}">${o.labels[i]}</button></div>`;
}
function gfxHtml() {
  const d = gfxState.detected;
  return `<div class="rows gfx">
    <div class="srow presets"><b>Graphics</b><div class="seg" role="radiogroup" aria-label="Graphics preset">${(["low", "medium", "high"] as Preset[]).map((p) => `<button class="tgl" role="radio" data-preset="${p}" aria-checked="${gfxState.preset === p}" aria-pressed="${gfxState.preset === p}">${PRESET_NAMES[p]}</button>`).join("")}${gfxState.preset === "custom" ? `<button class="tgl" role="radio" aria-checked="true" aria-pressed="true" disabled>Custom</button>` : ""}</div>
      <small>${d ? `Auto-detected ${PRESET_NAMES[d.tier]} for ${d.gpu.replace(/^ANGLE \(|\)$/g, "").slice(0, 60)}` : "Low suits integrated graphics and handhelds, Medium a GTX 1050-1650 class card"}</small><button class="tgl" data-a="detect">Detect</button></div>
    <details class="gfxmore"${gfxState.preset === "custom" ? " open" : ""}><summary>Custom settings</summary>${GFX_OPTS.map(gfxRow).join("")}</details></div>`;
}
/** redraw the Graphics block in place (a preset changes every row) */
function refreshGfx() {
  const box = el?.querySelector(".rows.gfx"); if (!box) return;
  const open = (box.querySelector("details") as HTMLDetailsElement | null)?.open;
  box.outerHTML = gfxHtml(); if (open) (el!.querySelector(".rows.gfx details") as HTMLDetailsElement).open = true;
  wireGfx();
}
function wireGfx() {
  if (!el) return;
  el.querySelectorAll<HTMLButtonElement>(".rows.gfx button[data-preset]").forEach((b) => b.onclick = () => { setPreset(b.dataset.preset as Preset); sfx("ui"); refreshGfx(); });
  el.querySelectorAll<HTMLButtonElement>(".rows.gfx button[data-g]").forEach((b) => b.onclick = () => {
    const o = GFX_OPTS.find((x) => x.k === b.dataset.g)!;
    if (o.kind === "toggle") setGfx(o.k, !gfx[o.k] as never);
    else if (o.kind === "pick") { const i = o.values.indexOf(gfx[o.k] as number); setGfx(o.k, o.values[(i + 1) % o.values.length] as never); }
    sfx("ui"); refreshGfx(); (el!.querySelector(`.rows.gfx button[data-g="${o.k}"]`) as HTMLButtonElement | null)?.focus({ preventScroll: true });
  });
  el.querySelectorAll<HTMLInputElement>(".rows.gfx input[data-g]").forEach((r) => {
    const k = r.dataset.g as keyof GfxSettings;
    r.oninput = () => { (el!.querySelector(`[data-gv="${k}"]`) as HTMLElement).textContent = `${r.value}%`; };
    r.onchange = () => { setGfx(k, (Number(r.value) / 100) as never); sfx("ui"); refreshGfx(); (el!.querySelector(`.rows.gfx input[data-g="${k}"]`) as HTMLInputElement | null)?.focus({ preventScroll: true }); };
  });
  const det = el.querySelector<HTMLButtonElement>('.rows.gfx button[data-a="detect"]');
  if (det) det.onclick = () => { det.textContent = "…"; requestAnimationFrame(() => { redetect(G.stage.renderer); sfx("ui"); refreshGfx(); }); };
}

let el: HTMLDivElement | null = null, quitArmed = false;
let hooks: { blocked: () => boolean; quit: () => void } = { blocked: () => false, quit: () => {} };
export const settingsOpen = () => !!el;

/** main.ts wires this once: `blocked` = something else owns Esc right now; `quit` = leave the raid */
export function initSettings(h: typeof hooks) {
  hooks = h;
  addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.repeat) return;
    if (el) { e.preventDefault(); closeSettings(); return; }
    if ((G.scene !== "raid" && G.scene !== "bunker") || hooks.blocked() || (G.scene === "raid" && !G.alive) || G.bot) return;
    e.preventDefault(); openSettings();
  }, true);
}
export function openSettings() {
  if (el) return;
  const raid = G.scene === "raid"; quitArmed = false;
  el = document.createElement("div"); el.className = "panel set3"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Settings");
  el.innerHTML = `${BRK}<header><h2>Settings</h2><small>${raid ? "Raid paused" : "Bunker"}</small></header><div class="tie"></div>
    <h4>Sound</h4>
    <div class="rows">${BUSES.map(([k, name]) => `<label class="srow"><b>${name}</b><input type="range" min="0" max="100" step="1" value="${Math.round(VOLUME[k] * 100)}" data-bus="${k}" aria-label="${name} volume"><span class="num" data-v="${k}">${Math.round(VOLUME[k] * 100)}%</span></label>`).join("")}</div>
    <h4>Graphics</h4>
    ${gfxHtml()}
    <h4>Screen</h4>
    <div class="rows"><div class="srow"><b>Show controls</b><small>Keep the key list on screen in a raid</small><button class="tgl" data-a="controls" aria-pressed="${prefs.controls}">${prefs.controls ? "On" : "Off"}</button></div></div>
    ${qs(G.save).tutorial === "on" ? `<h4>Uncle Barney's tutorial</h4><div class="rows"><div class="srow"><b>Skip the tutorial</b><small>Barney's lessons stop; Sal's work opens and his ledger goes in your Notes</small><button class="tgl" data-a="skiptut">Skip</button></div></div>` : ""}
    <div class="actions"><button data-a="resume">Resume</button>${raid ? `<button class="ghost" data-a="quit">Quit to bunker</button>` : ""}</div>
    ${raid ? `<p class="dim quitnote">Quitting counts as a bonk-out: your pouch comes home, the rest of your pack and worn gear stay behind.</p>` : ""}
    <div class="foot"><kbd>Esc</kbd> to resume</div>`;
  (document.getElementById("ui") ?? document.body).appendChild(el);
  el.querySelectorAll<HTMLInputElement>("input[data-bus]").forEach((r) => {
    r.oninput = () => { const k = r.dataset.bus as keyof typeof VOLUME; setVolume(k, Number(r.value) / 100); (el!.querySelector(`[data-v="${k}"]`) as HTMLElement).textContent = `${r.value}%`; };
    r.onchange = () => sfx(r.dataset.bus === "sfx" ? "shell" : "ui"); // a blip on the bus you just set
  });
  el.querySelectorAll<HTMLButtonElement>("button[data-a]:not([data-a=detect])").forEach((b) => b.onclick = () => act(b.dataset.a!, b));
  wireGfx();
  (el.querySelector('button[data-a="resume"]') as HTMLButtonElement).focus({ preventScroll: true });
  sfx("ui");
}
function act(a: string, b: HTMLButtonElement) {
  if (a === "resume") closeSettings();
  else if (a === "skiptut") { if (skipTutorial(G.save)) { save(G.save); dispatchEvent(new Event("bv:tutorial")); } b.textContent = "Skipped"; b.disabled = true; sfx("ui"); }
  else if (a === "controls") { prefs.controls = !prefs.controls; savePrefs(); b.setAttribute("aria-pressed", String(prefs.controls)); b.textContent = prefs.controls ? "On" : "Off"; sfx("ui"); }
  else if (a === "quit") {
    if (!quitArmed) { quitArmed = true; b.textContent = "Leave the pack? Click again"; b.classList.add("armed"); sfx("nope"); return; }
    closeSettings(); hooks.quit();
  }
}
export function closeSettings() { if (!el) return; el.remove(); el = null; quitArmed = false; sfx("ui"); }
