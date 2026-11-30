// The creator's markup in UI v6 (phase 3; mockup scenes "Creator: Face" and "Creator: Your suit"): the category list
// on the left, the picked category's options in one panel beside it (strips, picture cards, swatch rows, pills,
// sliders), the monkey on the right, one big confirm. Every option is a button, so the d-pad reaches all of them
// (ui/creator-pad.ts). Data and markup only; ui/creator.ts owns the state and the clicks.
import * as THREE from "three";
import type { MonkeyLook } from "../contracts";
import { LOOK_PRESETS, encodeLook, lookExt } from "../actors/look";
import { kitOf, type Kit } from "../actors/kit";
import { regionDefault, type Region } from "../actors/charmat";

export type Tab = "presets" | "head" | "face" | "outfit" | "code";
const FUR = [
  "#e07a32",
  "#c8682c",
  "#a0582a",
  "#7a4e2e",
  "#4a3a30",
  "#d9a441",
  "#e8d0a0",
  "#9a9aa0",
  "#f0f0ea",
  "#b8452a",
];
const SKIN = ["#f6c896", "#f2d2b0", "#e6b483", "#d9a070", "#ffe0c8", "#c99a7a", "#f4c0b0"];
const SUIT = [
  "#4d4848",
  "#3c5a8c",
  "#2a2a34",
  "#5a2a3a",
  "#2f5a3e",
  "#8a6a3e",
  "#e8e2d4",
  "#6a3a8a",
  "#c9302c",
  "#3a8a9a",
];
const EYE = ["#1c1416", "#3a2a22", "#2f5a8c", "#2a7a4a", "#6a3a8a", "#8a2a2a"];
const SHIRT = ["#f6f2ea", "#dfe8f2", "#f3e0b0", "#f2c8c8", "#c8e0c8", "#3a3640", "#1e1b24"];
const METAL = ["#e8b84a", "#c9ccd6", "#b87333", "#1e1b24", "#f3ead6"];
const ACCENT = ["#ff8a2a", "#c9302c", "#ffd84a", "#2f6ad1", "#2a9a5a", "#e84a9a", "#f3ead6", "#1e1b24"];
const BROWS = ["#3a2420", "#1e1b24", "#7a4e2e", "#c9c2b8", "#e8b84a"];
/** the mockup's frame and lens colours (.lavish/ui-v6/index.html FRAMES, LENSES; the clear lens needs an opaque hex) */
const FRAMES = ["#1e1b24", "#8a5a34", "#e8b84a", "#c9ccd6", "#c9302c", "#f3ead6", "#ffd84a", "#2a9a9a"];
const LENSES = ["#15131a", "#3f8a4a", "#e0a040", "#3a78c8", "#e48aa8", "#c9d4dc", "#bfe6f2"];
const GEAR = [
  "#343036",
  "#2a2a30",
  "#f46a10",
  "#c9302c",
  "#e8b84a",
  "#2f6ad1",
  "#2a9a5a",
  "#e84a9a",
  "#f3ead6",
  "#8a6a3e",
];
const GLASSES: [NonNullable<Kit["glasses"]>["style"], string][] = [
  ["none", "None"],
  ["shades", "Classic shades"],
  ["round", "Round"],
  ["wide", "Wide visor"],
  ["halfrim", "Half-rim"],
];
const CUTS: [string, string][] = [
  ["two", "Two-button"],
  ["double", "Double-breasted"],
  ["vest", "Vest"],
  ["open", "Open"],
  ["tux", "Tuxedo"],
];
export const TABS: [Tab, string, string][] = [
  [
    "presets",
    "Presets",
    `<path d="M12 3l9 5-9 5-9-5zM3 13l9 5 9-5M3 17l9 5 9-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>`,
  ],
  [
    "head",
    "Head",
    `<circle cx="12" cy="12" r="7" fill="currentColor"/><circle cx="4.5" cy="11" r="2.6" fill="currentColor"/><circle cx="19.5" cy="11" r="2.6" fill="currentColor"/>`,
  ],
  [
    "face",
    "Face",
    `<circle cx="7.5" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="16.5" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M11.5 11.5h1" stroke="currentColor" stroke-width="2.4"/>`,
  ],
  [
    "outfit",
    "Your suit",
    `<path d="M8 3l4 5 4-5 5 3v15H3V6z" fill="currentColor"/><path d="M12 8v13" stroke="rgba(0,0,0,.4)" stroke-width="1.6"/>`,
  ],
  [
    "code",
    "Share",
    `<circle cx="6" cy="12" r="3" fill="currentColor"/><circle cx="18" cy="6" r="3" fill="currentColor"/><circle cx="18" cy="18" r="3" fill="currentColor"/><path d="M8.5 10.7l7-3.4M8.5 13.3l7 3.4" stroke="currentColor" stroke-width="2"/>`,
  ],
];

const hexOf = (c: THREE.Color | string) => "#" + new THREE.Color(c).getHexString();
const title = (s: string) => s[0].toUpperCase() + s.slice(1);
/** a strip (Duckov's darker section header) */
const strip = (t: string) => `<div class="v6-strip">${t}</div>`;
/** a labelled row of colour swatches; the last one opens the system's colour picker (keyboard and mouse) */
function swatches(label: string, cols: string[], cur: string, key: string, off = false) {
  const on = cur.toLowerCase();
  const sw = cols
    .map(
      (c) =>
        `<button class="sw" data-k="${key}" data-v="${c}" style="background:${c}" aria-label="${c}"` +
        ` aria-pressed="${c.toLowerCase() === on}"${off ? " disabled" : ""}></button>`,
    )
    .join("");
  const pick = off
    ? ""
    : `<label class="cpick" title="Any colour"><input type="color" data-k="${key}" value="${on}"></label>`;
  return `<div class="swr"><b>${label}</b><span class="sws">${sw}${pick}</span></div>`;
}
/** a labelled row of pills */
function pills(label: string, opts: [string, string][], cur: string, key: string) {
  const b = opts.map(
    ([v, n]) => `<button class="pill" data-k="${key}" data-v="${v}" aria-pressed="${v === cur}">${n}</button>`,
  );
  return `<div class="swr"><b>${label}</b><span class="pills">${b.join("")}</span></div>`;
}
const named = (opts: string[]) => opts.map((o): [string, string] => [o, o === "bowtie" ? "Bow tie" : title(o)]);
function slider(label: string, key: string, v: number, min: number, max: number) {
  return (
    `<div class="sl"><span>${label}</span><input type="range" data-k="${key}" min="${min}" max="${max}" step="0.01"` +
    ` value="${v}" aria-label="${label}"></div>`
  );
}
/** a row of picture cards with a name band (the glasses, the jacket cuts) */
function cards(opts: [string, string][], cur: string, key: string, svg: (v: string) => string) {
  const c = opts.map(
    ([v, n]) =>
      `<button class="opt" data-k="${key}" data-v="${v}" aria-pressed="${v === cur}" aria-label="${n}">${svg(v)}` +
      `<span class="band">${n}</span></button>`,
  );
  return `<div class="opts">${c.join("")}</div>`;
}

// ---- the pictures on the cards: our own drawings (the mockup's)
function glassesSvg(kind: string, f: string, l: string) {
  const arms = `<path d="M8 22h8M104 22h8" stroke="${f}" stroke-width="4" stroke-linecap="round"/>`;
  const box = (inner: string) => `<svg viewBox="0 0 120 60" aria-hidden="true">${inner}</svg>`;
  if (kind === "none")
    return box(
      `<circle cx="60" cy="30" r="20" fill="none" stroke="#c9d3d6" stroke-width="4"/>` +
        `<path d="M46 44l28-28" stroke="#c9d3d6" stroke-width="4" stroke-linecap="round"/>`,
    );
  if (kind === "shades")
    return box(
      `${arms}<rect x="14" y="16" width="40" height="26" rx="6" fill="${l}" stroke="${f}" stroke-width="5"/>` +
        `<rect x="66" y="16" width="40" height="26" rx="6" fill="${l}" stroke="${f}" stroke-width="5"/>` +
        `<path d="M54 24q6-5 12 0" fill="none" stroke="${f}" stroke-width="4"/>`,
    );
  if (kind === "round")
    return box(
      `${arms}<circle cx="35" cy="30" r="16" fill="${l}" stroke="${f}" stroke-width="4"/>` +
        `<circle cx="85" cy="30" r="16" fill="${l}" stroke="${f}" stroke-width="4"/>` +
        `<path d="M51 28q9-6 18 0" fill="none" stroke="${f}" stroke-width="4"/>`,
    );
  if (kind === "wide")
    return box(
      `${arms}<path d="M12 20q48-10 96 0v12q-6 12-22 12H34q-16 0-22-12z" fill="${l}" stroke="${f}" stroke-width="5"` +
        ` stroke-linejoin="round"/><path d="M54 44q6-6 12 0" fill="none" stroke="${f}" stroke-width="3"/>`,
    );
  return box(
    `${arms}<path d="M14 18h40v8q0 16-20 16t-20-16z" fill="${l}"/><path d="M66 18h40v8q0 16-20 16t-20-16z" fill="${l}"/>` +
      `<path d="M14 22v-4h40v4M66 22v-4h40v4" fill="none" stroke="${f}" stroke-width="7" stroke-linejoin="round"/>` +
      `<path d="M54 21q6-4 12 0" fill="none" stroke="${f}" stroke-width="4"/>`,
  );
}
function cutSvg(cut: string, suit: string, shirt: string, tie: string) {
  const body = `<path d="M30 8l-16 8v40h92V16L90 8" fill="${suit}"/>`;
  const shirtV = `<path d="M44 8h32L60 34z" fill="${shirt}"/>`;
  const tieP = `<path d="M58 12h4l2 4-2 20h-4l-2-20z" fill="${tie}"/>`;
  const btn = (x: number, y: number) => `<circle cx="${x}" cy="${y}" r="2.6" fill="rgba(0,0,0,.45)"/>`;
  const shade = "rgba(0,0,0,.22)";
  const lapL = (c: string) => `<path d="M30 8l14 0 16 26-12 6z" fill="${c}"/>`,
    lapR = (c: string) => `<path d="M90 8H76L60 34l12 6z" fill="${c}"/>`;
  let s = body;
  if (cut === "two") s += `${shirtV}${tieP}${lapL(shade)}${lapR(shade)}${btn(60, 44)}${btn(60, 52)}`;
  if (cut === "double")
    s +=
      `${shirtV}${tieP}<path d="M30 8h14l24 40-8 8z" fill="${shade}"/>${lapR(shade)}` +
      `${btn(52, 44)}${btn(68, 44)}${btn(52, 52)}${btn(68, 52)}`;
  if (cut === "vest")
    s =
      `<path d="M30 8l-16 8v40h92V16L90 8" fill="${shirt}"/><path d="M38 8l-6 48h56L82 8 60 36z" fill="${suit}"/>` +
      `${tieP}${btn(60, 44)}${btn(60, 51)}`;
  if (cut === "open") s += `<path d="M44 8h32l-6 48H50z" fill="${shirt}"/>${tieP}${lapL(shade)}${lapR(shade)}`;
  if (cut === "tux")
    s +=
      `${shirtV}${lapL("#14121a")}${lapR("#14121a")}` +
      `<path d="M52 12l8 4 8-4v8l-8-4-8 4z" fill="#14121a"/>${btn(60, 46)}`;
  return `<svg viewBox="0 0 120 60" aria-hidden="true">${s}</svg>`;
}

// ---- the categories
function headTab(L: MonkeyLook) {
  const X = lookExt(L),
    inner = hexOf(new THREE.Color(L.fur).lerp(new THREE.Color(L.face), 0.5));
  return (
    strip("Fur and skin") +
    swatches("Fur", FUR, L.fur, "fur") +
    swatches("Skin", SKIN, L.face, "face") +
    slider("Head size", "headSize", L.headSize, -0.25, 0.25) +
    strip("Ears") +
    pills("Style", named(["round", "pointy", "floppy"]), L.ears.style, "ears.style") +
    slider("Ear size", "ears.size", L.ears.size, 0.75, 1.35) +
    swatches("Inside", [inner, ...SKIN.slice(0, 4), "#e8a0a0"], X.colors?.innerEar ?? inner, "x.colors.innerEar") +
    strip("Tail") +
    slider("Curl", "tail.curl", L.tail.curl, 0, 1)
  );
}
function faceTab(L: MonkeyLook) {
  const X = lookExt(L),
    g = kitOf(X).glasses,
    f = g.main ?? regionDefault("hat"),
    l = g.accent ?? regionDefault(g.style === "halfrim" ? "glass" : "lens"),
    none = g.style === "none";
  return (
    strip("Glasses") +
    cards(GLASSES, g.style, "x.kit.glasses.style", (v) => glassesSvg(v, f, l)) +
    swatches("Frame", FRAMES, f, "x.kit.glasses.main", none) +
    swatches("Lenses", LENSES, l, "x.kit.glasses.accent", none) +
    `<p class="note">Looks only. Found glasses cover them while worn.</p>` +
    strip("Eyes") +
    pills("Style", named(["round", "sleepy", "sparkle", "beady"]), L.eyes.style, "eyes.style") +
    slider("Eye spacing", "eyes.spacing", L.eyes.spacing, 0.85, 1.15) +
    swatches("Colour", EYE, X.colors?.eyes ?? regionDefault("pupil"), "x.colors.eyes") +
    strip("Brows and mouth") +
    pills("Brows", named(["bold", "thin", "bushy", "none"]), L.brows.style, "brows.style") +
    swatches("Colour", BROWS, X.colors?.brows ?? regionDefault("dark"), "x.colors.brows") +
    slider("Brow mood", "brows.tilt", L.brows.tilt, -1, 1) +
    pills("Mouth", named(["smile", "grin", "smirk", "toothy", "whistle"]), L.mouth, "mouth")
  );
}
function suitTab(L: MonkeyLook) {
  const X = lookExt(L),
    k = kitOf(X),
    shirt = X.colors?.shirt ?? regionDefault("shirt");
  const kitRow = (part: "hat" | "bag", label: string, styles: [string, string][], main: Region, accent: Region) =>
    pills(label, styles, k[part].style, `x.kit.${part}.style`) +
    (k[part].style === "none"
      ? ""
      : swatches("Colour", GEAR, k[part].main ?? regionDefault(main), `x.kit.${part}.main`) +
        swatches("Trim", GEAR, k[part].accent ?? regionDefault(accent), `x.kit.${part}.accent`));
  return (
    strip("Jacket") +
    cards(CUTS, X.jacket ?? "two", "x.jacket", (v) => cutSvg(v, L.suit, shirt, L.tie.color)) +
    swatches("Suit", SUIT, L.suit, "suit") +
    swatches("Shirt", SHIRT, shirt, "x.colors.shirt") +
    swatches("Buttons", METAL, X.colors?.buttons ?? regionDefault("gold"), "x.colors.buttons") +
    swatches("Trousers", SUIT, L.pants, "pants") +
    slider("Build", "x.build", X.build ?? 0, -1, 1) +
    strip("Tie") +
    pills("Style", named(["tie", "bowtie", "none"]), L.tie.style, "tie.style") +
    swatches("Colour", ACCENT, L.tie.color, "tie.color") +
    pills(
      "Pocket",
      [
        ["yes", "On"],
        ["no", "Off"],
      ],
      X.pocketSquare ? "yes" : "no",
      "x.pocketSquare",
    ) +
    (X.pocketSquare ? swatches("Square", ACCENT, X.colors?.square ?? regionDefault("square"), "x.colors.square") : "") +
    strip("Hat and bag") +
    kitRow(
      "hat",
      "Hat",
      [
        ["bowler", "Bowler"],
        ["none", "None"],
      ],
      "hat",
      "band",
    ) +
    kitRow(
      "bag",
      "Bag",
      [
        ["satchel", "Satchel"],
        ["none", "None"],
      ],
      "leather",
      "leather2",
    ) +
    `<p class="note">Looks only. Found hats and packs go on top.</p>` +
    strip("Feet") +
    pills("Style", named(["round", "shoes"]), L.feet.style, "feet.style") +
    swatches("Colour", [...FUR.slice(0, 5), "#2a2a30", "#6e4b2e"], L.feet.color, "feet.color")
  );
}
function presetsTab() {
  const p = LOOK_PRESETS.map((q, i) => `<button class="pill" data-preset="${i}">${q.name}</button>`).join("");
  return `${strip("Presets")}<div class="presets">${p}</div><div class="acts"><button class="v6-btn" data-rand="1">🎲 Randomize</button></div>`;
}
function shareTab(L: MonkeyLook) {
  return (
    `${strip("Share your look")}<textarea class="code" readonly aria-label="Your code">${encodeLook(L)}</textarea>` +
    `<div class="acts"><button class="v6-btn" data-copy="1">Copy code</button></div>` +
    `<input class="paste" placeholder="Paste a friend's code" aria-label="A friend's code">` +
    `<div class="acts"><button class="v6-btn" data-paste="1">Use their code</button></div><p class="msg note" role="status"></p>`
  );
}
/** the whole creator for the picked category */
export function creatorHtml(L: MonkeyLook, tab: Tab, first: boolean) {
  const list = TABS.map(
    ([t, name, svg]) =>
      `<button class="ct" data-tab="${t}" aria-pressed="${t === tab}"><span class="ci"><svg viewBox="0 0 24 24"` +
      ` aria-hidden="true">${svg}</svg></span>${name}</button>`,
  ).join("");
  const body =
    tab === "presets"
      ? presetsTab()
      : tab === "head"
        ? headTab(L)
        : tab === "face"
          ? faceTab(L)
          : tab === "outfit"
            ? suitTab(L)
            : shareTab(L);
  const go = first ? "Let's get to business" : "Done";
  // from the mirror there is a look to go back to: leaving without the changes sits beside Done (Duckov pairs its
  // Confirm with a Give Up; research/duckov-footage/frames/INDEX.md, character-creator)
  const discard = first ? "" : `<button class="v6-btn cdiscard" data-discard="1">Discard changes</button>`;
  return (
    `<div class="ui-ref v6"><div class="v6-panel cats">${list}<div class="cfoot">` +
    `<button class="v6-btn reset" data-reset="1">Reset</button></div></div>` +
    `<div class="v6-panel cbody"><div class="cscroll">${body}</div></div>` +
    `${discard}<button class="go" data-go="1">${go}</button></div>`
  );
}
