// Pause > Settings > Controls (mockup scene "Pause: Controls"; STATUS 2026-11-19: no key list on the HUD, a Controls
// panel with live rebinding instead). Two tabs, Keyboard and Controller. Pick a slot, then press the key, mouse button
// or pad button you want. If another action already uses it in an overlapping scene, the row offers Swap keys or
// Cancel; Esc cancels listening; Reset to defaults puts the tab's device back. A dot marks a slot that differs from its
// default. The Controller tab also holds the stick dead zones, aim sensitivity and aim assist.
// Bindings and stick settings save with the settings (core/prefs.ts) the moment they change.
import { G } from "../core/state";
import { sfx } from "../core/audio";
import { ACTIONS, type ActionDef, type Group } from "../core/bindings-data";
import {
  actionDef,
  binding,
  conflictFor,
  glyphs,
  isDefault,
  resetBinds,
  setBind,
  swapBind,
  type Conflict,
  type Slot,
} from "../core/bindings";
import { PAD_DEFAULTS, prefs, savePrefs } from "../core/prefs";
import { keyInner, keyName, padCap, padName } from "./glyphs";
import "./controls-tools.css";

type Tab = "keys" | "pad";
const st = {
  tab: "keys" as Tab,
  act: null as string | null,
  slot: null as Slot | null,
  conflict: null as (Conflict & { code: string }) | null,
  msg: "",
  /** Reset was clicked once: the next click on it resets. A destructive button takes two steps
   *  (research/ux/AFFORDANCE_AUDIT.md 5.1) */
  armed: false,
  query: "",
  changedOnly: false,
  unboundOnly: false,
};
let host: HTMLElement | null = null;

const HINT: Record<Tab, string> = {
  keys: "Click a key to change it. Keys marked with a dot differ from the defaults.",
  pad: "Pick an action, then press a button. A dot marks a changed button.",
};
/** the three columns of groups (mockup: Movement and Interface, Combat, Inventory) */
const COLUMNS: Group[][] = [["Movement", "Interface"], ["Combat"], ["Inventory"]];
/** the quick slots and fixed rows have no alternate key (mockup) */
const noAlt = (d: ActionDef) => !!d.lock || d.id.startsWith("q");
const shows = (d: ActionDef, tab: Tab) => (tab === "keys" ? !d.padOnly : !d.kbOnly);
const matches = (d: ActionDef) => shows(d, st.tab) &&
  (!st.unboundOnly || (!d.lock && (st.tab==="pad" ? !binding(d.id).pad : !binding(d.id).key&&!binding(d.id).alt))) &&
  `${d.label} ${d.group} ${d.id} ${(st.tab==="pad"?[binding(d.id).pad]:[binding(d.id).key,binding(d.id).alt]).map(c=>`${c??""} ${codeName(c)}`).join(" ")}`.toLowerCase().includes(st.query.toLowerCase().trim()) &&
  (!st.changedOnly || (st.tab === "pad"
    ? !isDefault(d.id, "pad")
    : !isDefault(d.id, "key") || !isDefault(d.id, "alt")));
const escapeAttr = (s: string) => s.replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export const controlsListening = () => !!st.act && !st.conflict;
const isPad = (code: string) => code[0] === "b" || code === "LS" || code === "RS";
const codeName = (code: string | null) => (!code ? "no key" : isPad(code) ? padName(code) : keyName(code));

function capInner(code: string | null): [string, string] {
  if (!code) return ["none", "Set"];
  if (st.tab === "pad") {
    const [cls, inner] = padCap(code);
    return [cls.replace("kc", "").trim(), inner];
  }
  return ["", keyInner(code)];
}
function capBtn(d: ActionDef, slot: Slot) {
  const code = binding(d.id)[slot],
    what = `${d.label}, ${slot === "alt" ? "alternate" : "key"}`;
  const listen = st.act === d.id && st.slot === slot && !st.conflict;
  const chg = isDefault(d.id, slot) ? "" : " chg";
  if (d.lock) {
    const [cls, inner] = capInner(code);
    return `<span class="kb lock ${cls}" aria-label="${what}: ${codeName(code)}, fixed">${inner}</span>`;
  }
  if (listen) {
    const ask = st.tab === "pad" ? "Press a button" : "Press a key";
    return (
      `<button type="button" class="kb listen" data-rebind="${d.id}" data-slot="${slot}" ` +
      `aria-label="${what}: ${ask}">${ask}</button>`
    );
  }
  const [cls, inner] = capInner(code);
  const label = code ? codeName(code) : "not set";
  return (
    `<button type="button" class="kb ${cls}${chg}" data-rebind="${d.id}" data-slot="${slot}" ` +
    `aria-label="${what}: ${label}">` +
    `${inner}</button>`
  );
}
function row(d: ActionDef) {
  const c = st.conflict && st.act === d.id ? st.conflict : null;
  const conf = c
    ? `<div class="conf" role="alert"><span>${codeName(c.code)} is already ${actionDef(c.id)!.label}.` +
      `</span><button type="button" class="pri" data-swap>Swap keys</button>` +
      `<button type="button" class="sec" data-cancel>Cancel</button></div>`
    : "";
  const alt = noAlt(d) ? "<span></span>" : capBtn(d, "alt");
  const slots = st.tab === "pad" ? capBtn(d, "pad") : `${capBtn(d, "key")}${alt}`;
  return `<div class="krow${st.tab === "pad" ? " one" : ""}"><b>${d.label}</b>${slots}${conf}</div>`;
}
function group(name: Group) {
  const rows = ACTIONS.filter((d) => d.group === name && matches(d));
  if (!rows.length) return "";
  const head = st.tab === "pad" ? "Button" : "Key, alternate";
  return `<div class="grp"><h6>${name}<small>${head}</small></h6>${rows.map(row).join("")}</div>`;
}
function slider(k: "deadL" | "deadR" | "aimSens", label: string, min: number, max: number, step: number) {
  const v = Math.round(prefs.stick[k] * 100);
  return (
    `<label class="srow"><b>${label}</b>` +
    `<input type="range" min="${min}" max="${max}" step="${step}" value="${v}" ` +
    `data-stick="${k}" aria-label="${label}"><span class="num" data-sv="${k}">${v}%</span></label>`
  );
}
function stickBlock() {
  const on = prefs.stick.assist;
  return (
    `<div class="grp sticks"><h6>Sticks<small>Saved</small></h6>${slider("deadL", "Move dead zone", 0, 40, 1)}` +
    `${slider("deadR", "Aim dead zone", 0, 40, 1)}${slider("aimSens", "Aim sensitivity", 50, 200, 5)}` +
    `<div class="srow"><b>Aim assist</b><button type="button" class="tgl" data-assist aria-pressed="${on}">` +
    `${on ? "On" : "Off"}</button></div>` +
    `<button type="button" class="ghost" data-stick-reset>Reset sticks</button></div>`
  );
}
function html() {
  const tabs = (["keys", "pad"] as Tab[])
    .map(
      (t) =>
        `<button type="button" role="tab" data-ctab="${t}" ` +
        `aria-selected="${st.tab === t}" ` +
        `class="${st.tab === t ? "on" : ""}">${t === "keys" ? "Keyboard" : "Controller"}</button>`,
    )
    .join("");
  const column = (c: Group[], i: number) =>
    `<div>${c.map(group).join("")}${st.tab === "pad" && i === 2 ? stickBlock() : ""}</div>`;
  const cols = COLUMNS.map(column).join("");
  const reset = st.tab === "pad" ? "Reset buttons" : "Reset to defaults";
  const tools = `<div class="controls-tools"><label>Find an action<input type="search" data-controls-search ` +
    `value="${escapeAttr(st.query)}" maxlength="60" placeholder="Search actions, groups or assigned keys"></label>` +
    `<button type="button" data-changed-only aria-pressed="${st.changedOnly}">` +
    `Changed only: ${st.changedOnly ? "On" : "Off"}</button>` +
    `<button type="button" data-unbound-only aria-pressed="${st.unboundOnly}">Unassigned only: ${st.unboundOnly?"On":"Off"}</button>` +
    `<span>${ACTIONS.filter(matches).length} actions shown</span></div>`;
  const selected = st.act && !st.conflict
    ? `<div class="controls-tools controls-selected"><span>${actionDef(st.act)!.label}</span>` +
      `<button type="button" data-clear-bind>Clear binding</button>` +
      `<button type="button" data-default-bind>Use default key</button>` +
      `<button type="button" data-cancel>Cancel</button></div>`
    : "";
  return (
    `<div class="ctabs" role="tablist" aria-label="Device">${tabs}</div>${tools}${selected}` +
    (ACTIONS.some(matches) ? `<div class="cols">${cols}</div>` : `<p>No actions match. Clear the search or turn off the filters.</p>`) +
    `<div class="sfoot"><span class="msg" role="status" aria-live="polite">${st.msg || HINT[st.tab]}</span>` +
    `<button type="button" data-reset class="${st.armed ? "armed" : ""}">${st.armed ? "Sure? Reset" : reset}</button></div>`
  );
}

function render(focus?: string) {
  if (!host) return;
  host.innerHTML = html();
  wire();
  (focus ? host.querySelector<HTMLElement>(focus) : null)?.focus({ preventScroll: true });
}
function stopListening() {
  st.act = st.slot = null;
  G.input.capture = null;
}
/** a slot was picked: the next input goes to it */
function listen(id: string, slot: Slot) {
  st.armed = false;
  st.act = id;
  st.slot = slot;
  st.conflict = null;
  st.msg = st.tab === "pad" ? "Press a button. Start or Esc cancels." : "Press a key or mouse button. Esc cancels.";
  G.input.capture = (code, target) => capture(code, target);
  render(".kb.listen");
  sfx("ui");
}
function capture(code: string, target: EventTarget | null) {
  const pad = code[0] === "b";
  // a click on another key button picks that one instead
  if (code === "Mouse0" && target instanceof Element &&
    target.closest("[data-rebind], [data-clear-bind], [data-default-bind], [data-cancel]")) return false;
  if (st.tab === "pad" ? !pad : pad) return false;
  if (st.tab === "pad" && code === "b9") {
    cancelListening();
    return true;
  }
  take(code);
  return true;
}
function take(code: string | null) {
  const id = st.act!,
    slot = st.slot!,
    d = actionDef(id)!;
  stopListening();
  if (binding(id)[slot] === code) {
    st.msg = "No change.";
    render(`[data-rebind="${id}"][data-slot="${slot}"]`);
    return;
  }
  const hit = code ? conflictFor(id, slot, code) : null;
  if (hit && code) {
    st.act = id;
    st.slot = slot;
    st.conflict = { ...hit, code };
    st.msg = "";
    render("[data-swap]");
    sfx("nope");
    return;
  }
  setBind(id, slot, code);
  st.msg = `${d.label} is now ${codeName(code)}.`;
  render(`[data-rebind="${id}"][data-slot="${slot}"]`);
  sfx("ui");
}
/** Esc (or Start) while listening: nothing changes */
export function cancelListening() {
  if (!st.act) return false;
  const id = st.act,
    slot = st.slot;
  stopListening();
  st.conflict = null;
  st.msg = "No change.";
  render(`[data-rebind="${id}"][data-slot="${slot}"]`);
  return true;
}
function swap() {
  const c = st.conflict!,
    id = st.act!,
    slot = st.slot!,
    d = actionDef(id)!;
  const mine = binding(id)[slot];
  swapBind(id, slot, c.code, c);
  st.msg = `${d.label} is now ${codeName(c.code)}. ${actionDef(c.id)!.label} moved to ${codeName(mine)}.`;
  st.act = st.slot = null;
  st.conflict = null;
  render("[data-reset]");
  sfx("ui");
}
function wireSticks() {
  host!.querySelectorAll<HTMLInputElement>("input[data-stick]").forEach((r) => {
    const k = r.dataset.stick as "deadL" | "deadR" | "aimSens";
    r.oninput = () => {
      prefs.stick[k] = Number(r.value) / 100;
      host!.querySelector(`[data-sv="${k}"]`)!.textContent = `${r.value}%`;
    };
    r.onchange = () => {
      savePrefs();
      sfx("ui");
    };
  });
  host!.querySelector<HTMLButtonElement>("[data-assist]")?.addEventListener("click", () => {
    prefs.stick.assist = !prefs.stick.assist;
    savePrefs();
    render("[data-assist]");
    sfx("ui");
  });
  host!.querySelector<HTMLButtonElement>("[data-stick-reset]")?.addEventListener("click", () => {
    Object.assign(prefs.stick, PAD_DEFAULTS);
    savePrefs();
    st.msg = "The sticks are back to their defaults.";
    render("[data-stick-reset]");
    sfx("ui");
  });
}
function wire() {
  const h = host!;
  h.querySelector("[data-unbound-only]")?.addEventListener("click",()=>{stopListening();st.conflict=null;st.unboundOnly=!st.unboundOnly;render("[data-unbound-only]");});
  const search = h.querySelector<HTMLInputElement>("[data-controls-search]")!;
  search.oninput = () => {
    const caret = search.selectionStart;
    stopListening();
    st.conflict = null;
    st.query = search.value;
    render("[data-controls-search]");
    if (caret !== null) host?.querySelector<HTMLInputElement>("[data-controls-search]")?.setSelectionRange(caret, caret);
  };
  h.querySelector("[data-changed-only]")?.addEventListener("click", () => {
    stopListening();
    st.conflict = null;
    st.changedOnly = !st.changedOnly;
    render("[data-changed-only]");
  });
  h.querySelector("[data-clear-bind]")?.addEventListener("click", () => take(null));
  h.querySelector("[data-default-bind]")?.addEventListener("click", () => {
    if (st.act && st.slot) take(actionDef(st.act)![st.slot]);
  });
  h.querySelectorAll<HTMLButtonElement>("[data-ctab]").forEach((b) =>
    b.addEventListener("click", () => {
      stopListening();
      st.conflict = null;
      st.msg = "";
      st.armed = false;
      st.tab = b.dataset.ctab as Tab;
      render(`[data-ctab="${st.tab}"]`);
      sfx("ui");
    }),
  );
  h.querySelectorAll<HTMLButtonElement>("[data-rebind]").forEach((b) =>
    b.addEventListener("click", () => {
      if (b.classList.contains("listen")) return;
      listen(b.dataset.rebind!, b.dataset.slot as Slot);
    }),
  );
  h.querySelector("[data-swap]")?.addEventListener("click", swap);
  h.querySelector("[data-cancel]")?.addEventListener("click", cancelListening);
  h.querySelector("[data-reset]")?.addEventListener("click", () => {
    stopListening();
    st.conflict = null;
    if (!st.armed) {
      st.armed = true;
      st.msg = st.tab === "pad" ? "Click again to put every button back." : "Click again to put every key back.";
      render("[data-reset]");
      sfx("ui");
      return;
    }
    st.armed = false;
    resetBinds(st.tab);
    st.msg = st.tab === "pad" ? "Every button is back to its default." : "Every key is back to its default.";
    render("[data-reset]");
    sfx("ui");
  });
  wireSticks();
}

/** draw the panel into `el` (the pause screen's Controls tab); opens on the device you used last */
export function mountControls(el: HTMLElement) {
  host = el;
  st.tab = glyphs.device === "pad" ? "pad" : "keys";
  st.msg = "";
  st.query = "";
  st.changedOnly = false;
  st.armed = false;
  st.conflict = null;
  stopListening();
  render();
}
export function unmountControls() {
  stopListening();
  st.conflict = null;
  host = null;
}
