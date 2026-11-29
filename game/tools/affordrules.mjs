// The affordance standard as rules a machine can check (research/ux/AFFORDANCE_AUDIT.md section 5).
// tools/affordance.mjs gathers the facts (every control's cursor, size and state changes, per screen) and, with
// --assert, hands them to judge() here and fails on any finding. A rule's exceptions are listed beside it with the
// reason.
//   1 a live button has a hand cursor, a hover change and a pressed change
//   2 a text button is at least 32 px on its short side at 1080p
//   3 a hint is not drawn as a button: a keycap outside a button does not sit in a capsule of its own
//   4 one primary per screen

/** in the page: every keycap hint that sits alone in a capsule of its own and is not a button (rule 3) */
export const hintCapsules = () => {
  // prompts beside a thing in the world and a timed action's Cancel are Duckov's own pills ("[F] Lift", "[R] Cancel"):
  // they are the one place a hint keeps a capsule. The tutorial card and the intro's skip line are sentences, not
  // chips.
  // A HUD slot's key sits on a small cap under the slot, as in Duckov's bar (.h3-slot, .h3-q).
  const ALLOWED =
    ".hud-prompt, #hp, .h3-prompt, .h3-act, .tut3, .intro3, .h3-slot, .h3-q, .h3-ammo, .lv, .pause6, .mv3";
  const out = [];
  for (const k of document.querySelectorAll("kbd")) {
    if (!k.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    if (k.closest(`button, summary, label, ${ALLOWED}`)) continue;
    const box = k.parentElement;
    if (!box) continue;
    const cs = getComputedStyle(box);
    const r = box.getBoundingClientRect();
    const filled = cs.backgroundColor !== "rgba(0, 0, 0, 0)" && parseFloat(cs.borderRadius) > 0;
    if (filled && r.height < 60 && r.width < 320) out.push(box.innerText.replace(/\s+/g, " ").trim().slice(0, 40));
  }
  return out;
};

/** in the page: the buttons drawn as the primary (the pale or the accent fill) that are not a chosen tab or option */
export const primaries = () => {
  const FILLS = ["rgb(255, 241, 184)", "rgb(255, 216, 74)"];
  const out = [];
  for (const b of document.querySelectorAll("button")) {
    if (b.disabled || !b.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    if (!FILLS.includes(getComputedStyle(b).backgroundColor)) continue;
    // yellow also means "chosen" (v6.css): a picked tab, pill, swatch or toggle is not an action
    const chosen =
      b.matches('.on, .sw, [aria-pressed="true"], [aria-selected="true"], [role="tab"]') || b.closest(".mb3-row");
    if (chosen) continue;
    const r = b.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (top && (top === b || b.contains(top))) out.push(b.innerText.replace(/\s+/g, " ").trim().slice(0, 30));
  }
  return out;
};

/** the rules over one run's facts; returns the findings as lines (empty = the standard holds) */
export function judge({ rows, hints, prims, height }) {
  const out = [];
  const floor = Math.round((32 * height) / 1080) - 1; // the UI scales with the window; 1 px of rounding slack
  const seen = new Set();
  const once = (key, line) => {
    if (seen.has(key)) return;
    seen.add(key);
    out.push(line);
  };
  for (const r of rows) {
    const button = r.tag === "button" || r.tag === "summary";
    if (!button || !r.reachable || r.disabled) continue;
    const kind = `${r.layer} ${r.sel.split("[")[0]}`;
    const where = `${kind} "${r.text.slice(0, 24)}" (${r.scene})`;
    // an empty equipment slot is a button only so the pad can stand on it; it has nothing to click
    const emptySlot = /\.c6\b.*\.none\b/.test(r.sel);
    if (!emptySlot && !/pointer|grab|move/.test(r.cursor)) once(`cur ${kind}`, `no hand cursor: ${where}`);
    if (!r.hover && !r.underPointer) once(`hov ${kind}`, `no hover change: ${where}`);
    if (!r.active) once(`act ${kind}`, `no pressed change: ${where}`);
    // icon tiles (item cells, swatches, the round menu tabs) have their own sizes; the floor is for words on a button
    const words = /[a-z]{3}/i.test(r.text) && !/\b(c6|sw|opt|kb)\b/.test(r.sel) && r.layer !== "tabs";
    if (words && Math.min(r.w, r.h) < floor) once(`size ${kind}`, `under ${floor + 1} px: ${where} ${r.w}x${r.h}`);
  }
  for (const [scene, list] of Object.entries(hints)) {
    for (const h of list) once(`hint ${h}`, `a hint drawn as a button: "${h}" (${scene})`);
  }
  for (const [scene, list] of Object.entries(prims)) {
    if (list.length > 1) out.push(`${list.length} primaries on one screen: ${list.join(" | ")} (${scene})`);
  }
  return out;
}
