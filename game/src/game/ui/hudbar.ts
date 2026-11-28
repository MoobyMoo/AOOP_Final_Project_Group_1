// The raid HUD's bottom bar in UI v6 (mockup scene "Raid", HANDOFF section 9 anchors): the health capsule, the weight
// chip, two gun slots plus melee plus six quick slots with keycaps from the live bindings, and the ammo pill with its
// caliber tag above the gun in hand. Every write sits behind a key compare, so an unchanged frame touches no DOM.
// Duckov's slots show only the icon (POLISH_FINDINGS 17); the rounds in hand and in reserve live on the pill.
import { G } from "../core/state";
import { itemDef } from "../loot/items";
import { countItems } from "../loot/stacks";
import { itemType } from "../loot/instances";
import { HEALS } from "../combat/weapons";
import { gunOf } from "../combat/guns";
import { CALIBERS } from "../combat/calibers";
import { carriedWeight } from "../actors/carry";
import { carryLimit } from "./equipui";
import { iconHtml } from "./itemicon";
import { shortName } from "../loot/shortnames";
import { cap } from "./glyphs";
import { QUICK_ACTIONS } from "../core/bindings-data";
import { localPlayer } from "../core/players";

const HEART =
  `<svg class="heart" viewBox="0 0 24 24" aria-hidden="true">` +
  `<path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5` +
  `c2.2 0 3.6 1.2 5.3 3.1 1.7-1.9 3.1-3.1 5.3-3.1 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z" fill="#fc8c8b"/></svg>`;
const CASE =
  `<svg viewBox="0 0 48 48" aria-hidden="true">` +
  `<rect x="6" y="15" width="36" height="25" rx="5" fill="#9a5a2e"/>` +
  `<rect x="6" y="15" width="36" height="9" rx="4" fill="#b8703c"/>` +
  `<path d="M18 15v-4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v4" fill="none" stroke="#5e3418" stroke-width="3"/>` +
  `<rect x="21" y="21" width="6" height="6" rx="1.5" fill="#f2c14e"/></svg>`;
/** section 9: the slot row's right edge sits 42.75 px right of centre; guns 96, melee 60, gaps 15 */
const ROW_RIGHT = 42.75,
  GUN = 96,
  MELEE = 60,
  GAP = 15;

export type BarEls = {
  hp: HTMLElement;
  load: HTMLElement;
  weapons: HTMLElement;
  quick: HTMLElement;
  ammo: HTMLElement;
};
const shown = { hp: "", load: "", g0: "-", g1: "-", slot: -1, quick: "", ammo: "", left: "", reload: "" };
/** quick slots 3-8: each heal type you pick up takes the first free slot and keeps it for the raid (Duckov binds items
 *  to quick slots; ours bind themselves so a first-time player never has to) */
let quick: (string | null)[] = [null, null, null, null, null, null];

const hpText = (v: number, max: number) => `<b class="seg7 num">${v}</b><i>/</i><b class="seg7 num">${max}</b>`;
/** ".45 Rounds" -> ".45 rounds", the mockup's tag case */
const sentence = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

/** the bar's markup inside the HUD's reference layer */
export function buildBar(add: (cls: string, html: string) => HTMLElement): BarEls {
  shown.hp = shown.load = shown.quick = shown.ammo = shown.left = shown.reload = "";
  shown.g0 = shown.g1 = "-";
  shown.slot = -1;
  quick = [null, null, null, null, null, null];
  const hp = add(
    "h3-hp",
    `${HEART}<div class="hpb"><i class="lag"></i><span class="t"></span>` +
      `<div class="fill"><span class="t"></span></div></div>`,
  );
  const load = add("h3-load", `<span>Heavy load</span><span class="v num"></span>`);
  const gunSlot = (i: number) =>
    `<div class="h3-slot gun" data-k="${i}"><div class="art"></div>` +
    `<div class="fx"><i class="draw"></i></div>${cap(`gun${i + 1}`, "under")}</div>`;
  const weapons = add(
    "h3-weapons",
    `${gunSlot(0)}${gunSlot(1)}` + `<div class="h3-slot case" title="Briefcase">${CASE}${cap("melee", "under")}</div>`,
  );
  const quickEl = add("h3-quick", QUICK_ACTIONS.map((id) => `<div class="h3-q">${cap(id, "under")}</div>`).join(""));
  // the tag over the pill is also the one reload indicator (lead's phase 1 review): it fills as the reload runs and
  // shows Cancel's glyph, so the centre action card stays out of reloads
  const ammo = add(
    "h3-ammo none",
    `<span class="c"><i class="k"></i><span class="t"></span>${cap("cancel", "x")}</span>` +
      `<span class="pill"><b class="m num"></b><i>/</i><b class="r num"></b>${cap("reload")}</span>`,
  );
  return { hp, load, weapons, quick: quickEl, ammo };
}

/** the health pill: the coral fill clips a dark copy of the numbers, so they read on coral and on the dark track */
export function drawHealth(el: BarEls, hp: number, max: number) {
  const v = Math.max(0, Math.ceil(hp)),
    k = Math.max(0, Math.min(1, hp / max));
  const key = `${v}|${max}`;
  if (key === shown.hp) return false;
  shown.hp = key;
  const w = `${(k * 100).toFixed(1)}%`;
  const fill = el.hp.querySelector<HTMLElement>(".fill")!;
  fill.style.width = w;
  el.hp.querySelector<HTMLElement>(".lag")!.style.width = w;
  const html = hpText(v, max);
  for (const t of el.hp.querySelectorAll<HTMLElement>(".t")) t.innerHTML = html;
  el.hp.classList.toggle("low", k < 0.3);
  el.hp.setAttribute("aria-label", `Health ${v} of ${max}`);
  return true;
}

/** the weight chip shows only when the load slows you (Duckov's weight states, DESIGN 12) */
export function drawLoad(el: BarEls) {
  const me = localPlayer();
  const w = carriedWeight(me),
    lim = carryLimit(),
    r = w / lim;
  const band = r > 1 ? "over" : r > 0.75 ? "heavy" : r <= 0.25 ? "light" : "normal";
  const key = `${w.toFixed(1)}|${lim}|${band}`;
  if (key === shown.load) return;
  shown.load = key;
  el.load.className = `h3-load ${band}`;
  el.load.firstElementChild!.textContent = band === "over" ? "Overloaded" : "Heavy load";
  el.load.querySelector(".v")!.textContent = `${w.toFixed(1)}/${lim} kg`;
}

/** the gun slots: icon (quality glow), the frame on the one in hand; the ammo block moves over it */
export function drawWeapons(el: BarEls) {
  const me = localPlayer();
  const g0 = G.save.guns[0]?.inst ?? "-";
  const g1 = G.save.guns[1]?.inst ?? "-";
  if (g0 === shown.g0 && g1 === shown.g1 && me.slot === shown.slot) return false;
  shown.g0 = g0;
  shown.g1 = g1;
  shown.slot = me.slot;
  for (const i of [0, 1] as const) {
    const slot = el.weapons.querySelector<HTMLElement>(`[data-k="${i}"]`)!,
      gs = G.save.guns[i],
      def = gunOf(gs?.inst);
    slot.classList.toggle("on", !!def && i === me.slot);
    slot.classList.toggle("none", !def);
    slot.title = def?.name ?? "";
    if (def) slot.style.setProperty("--rar", `var(--rar-${def.tier})`);
    else slot.style.removeProperty("--rar");
    slot.querySelector(".art")!.innerHTML = gs && def ? iconHtml(gs.inst, 76) : "";
  }
  // the ammo block centres on the gun in hand (Duckov's BulletTypeHUD moves to the selected card)
  const centre = me.slot === 0 ? ROW_RIGHT - MELEE - GAP - GUN - GAP - GUN / 2 : ROW_RIGHT - MELEE - GAP - GUN / 2;
  const left = `calc(50% + ${centre}px)`;
  if (left !== shown.left) {
    shown.left = left;
    el.ammo.style.left = left;
  }
  return true;
}

/** the pill: rounds in the gun / rounds of its caliber carried, with Reload's key; the tag names the caliber, or says
 *  what's wrong in two or three words */
export function drawAmmo(el: BarEls) {
  const me = localPlayer();
  const def = gunOf(G.save.guns[me.slot]?.inst);
  const st = !def
    ? "none"
    : me.reloadT >= 0
      ? "reloading"
      : me.mag === 0 && me.ammo === 0
        ? "out"
        : me.mag === 0
          ? "empty"
          : "";
  const cal = def ? sentence(CALIBERS[def.caliber].name) : "";
  const tag = st === "reloading" ? "Reloading" : st === "out" ? `No ${cal.toLowerCase()}` : cal;
  const key = `${me.mag}|${me.ammo}|${st}|${tag}`;
  if (key === shown.ammo) return;
  shown.ammo = key;
  el.ammo.className = `h3-ammo ${st}`;
  el.ammo.querySelector(".c .t")!.textContent = tag;
  el.ammo.querySelector(".m")!.textContent = String(me.mag).padStart(2, "0");
  el.ammo.querySelector(".r")!.textContent = String(me.ammo).padStart(2, "0");
}

function bindQuick() {
  const me = localPlayer();
  for (let k = 0; k < quick.length; k++) quickItem(k);
  for (const id of Object.keys(HEALS)) {
    if (quick.includes(id) || !me.pack.some((inst) => itemType(inst) === id)) continue;
    const k = quick.indexOf(null);
    if (k >= 0) quick[k] = id;
  }
}
/** the heal type in a quick slot (0-5 = slots 3-8). A used-up stack leaves its slot instead of staying as a greyed 0
 *  (Moo, 2026-11-28); the next one picked up is bound again by bindQuick */
export function quickItem(k: number): string | null {
  const id = quick[k] ?? null;
  if (id && !localPlayer().pack.some((inst) => itemType(inst) === id)) quick[k] = null;
  return quick[k] ?? null;
}
/** UI v6 phase 3: bind a heal type to quick slot k (0-5) by hand (the Tab and loot screens: drag it onto the slot,
 *  the pad's Move onto it, or a quick-slot key over it). If it sat in another slot, the two swap. Duckov binds by hand
 *  too; ours still fills free slots by itself, so a first-time player never has to */
export function setQuick(k: number, id: string) {
  const was = quick.indexOf(id);
  if (was >= 0) quick[was] = quick[k];
  quick[k] = id;
}

/** the reload's progress on the ammo tag (0..1), written only when the shown hundredth changes */
export function drawReload(el: BarEls, k: number) {
  const v = k.toFixed(2);
  if (v === shown.reload) return;
  shown.reload = v;
  el.ammo.style.setProperty("--k", v);
}

/** quick slots 3-8: icon, count, name band; the key stays under each */
export function drawQuick(el: BarEls) {
  const me = localPlayer();
  bindQuick();
  const using = me.useItem ? itemType(me.useItem.id) : "";
  const key = quick.map((id) => (id ? `${id}:${countItems(me.pack, id)}` : "")).join(",") + "|" + using;
  if (key === shown.quick) return;
  shown.quick = key;
  el.quick.querySelectorAll<HTMLElement>(".h3-q").forEach((slot, i) => {
    const id = quick[i],
      n = id ? countItems(me.pack, id) : 0;
    slot.classList.toggle("none", !!id && !n);
    slot.classList.toggle("using", !!id && id === using);
    slot.title = id ? itemDef(id).name : "";
    const kc = slot.querySelector(".under")!;
    slot.replaceChildren(kc);
    if (id)
      slot.insertAdjacentHTML(
        "afterbegin",
        `${iconHtml(id, 54)}<span class="n num">${n}</span>` + `<span class="band">${shortName(id)}</span>`,
      );
  });
}
