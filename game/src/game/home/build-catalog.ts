// The blueprint catalog's markup (build mode, home/basebuild.ts). The first build used to put all fifteen cards, each
// with its description and bill, on screen at once: about 420 words at minute 7
// (research/ux/NEXT_STEP_AND_TEXT_AUDIT.md, review verdict 5). Now one recommended card leads with what it does and its
// materials as have/need; every other blueprint sits one click below as a compact row (name, price, what stops it).
// Click a compact row you can't build yet and it takes the top slot, so its bill is never more than a click away.
//
// The recommendation is data, not a hand-kept list: the build the tutorial step or the tracked job asks for, else the
// plan you pinned, else the first blueprint in catalog order that nothing but bananas or materials holds back.
import type { SaveV1 } from "../contracts";
import { G } from "../core/state";
import { homeItems, taskProgress, trackedQuest, tutorialStep } from "../core/quests";
import { CATALOG, builtCount, canBuild, tokens, type FacilityDef } from "./facilities";
import { defOf } from "./facilities-place";
import { matsHtml } from "./econ-line";

/** a gate reason that is only bananas or materials: the blueprint is yours to work toward */
const shortOnly = (reason: string) => reason.startsWith("Needs 🍌") || reason === "Needs materials";
const open = (save: SaveV1, def: FacilityDef) => {
  const can = canBuild(save, def.id);
  return builtCount(save.base, def.id) < def.maxCount && (can.ok || shortOnly(can.reason));
};

/** the blueprint to put first (null when there is nothing left to work toward) */
function recommendedBuild(save: SaveV1): string | null {
  const q = tutorialStep(save) ?? trackedQuest(save);
  if (q) {
    const items = homeItems(save);
    const i = q.tasks.findIndex((_, k) => !taskProgress(save, q, k, items).ok);
    const t = q.tasks[i];
    if (t?.t === "build" && builtCount(save.base, t.facility) === 0) return t.facility;
  }
  const pin = save.base.pin;
  const pinned = pin && !pin.startsWith("lv:") ? defOf(pin) : undefined;
  if (pinned && builtCount(save.base, pinned.id) < pinned.maxCount) return pinned.id;
  return CATALOG.find((d) => !d.decor && open(save, d))?.id ?? null;
}

/** a card's price chip: in storage, or its bananas */
function priceHtml(def: FacilityDef, free: boolean) {
  if (free) return `<span class="bfree">In storage ×${tokens(G.save, def.id)}</span>`;
  return def.cost ? `🍌 ${def.cost}` : `<span class="bfree">Free</span>`;
}
/** what a card says about itself: ready, how many built, or what stops it */
function statusOf(def: FacilityDef) {
  const can = canBuild(G.save, def.id),
    n = builtCount(G.save.base, def.id);
  if (can.ok) return def.maxCount > 1 ? `${n} of ${def.maxCount} built` : "Ready to place";
  return can.reason;
}
/** the full card: what it does (one line per sentence), its bill against your stash, and the pin for its plan, whose
 *  missing materials get the wrench badge in raids (research/look/vault/PROGRESSION.md section 3) */
function fullCard(def: FacilityDef, picked: boolean, label: string) {
  const can = canBuild(G.save, def.id),
    done = builtCount(G.save.base, def.id) >= def.maxCount;
  const cls = can.ok ? "" : done ? " built" : shortOnly(can.reason) ? " poor" : " locked";
  const pinned = G.save.base.pin === def.id,
    unbuilt = !done && !can.free;
  const pin = unbuilt
    ? `<button class="bpin${pinned ? " on" : ""}" data-pin="${def.id}" aria-pressed="${pinned}"
      title="Pin: its missing materials get a 🔧 in raids">${pinned ? "🔧 Pinned" : "Pin its materials"}</button>`
    : "";
  const does = def.does
    .split(/(?<=\.)\s+/)
    .map((line) => `<small>${line}</small>`)
    .join("");
  return `<div class="bcardw blead"><span class="blabel">${label}</span>
    <button class="bcard${cls}${picked ? " on" : ""}" data-b="${def.id}" aria-label="${def.name}">
    <span class="bt"><b>${def.name}</b><span class="bp num">${priceHtml(def, can.free)}</span></span>
    ${does}${unbuilt ? matsHtml(def.mats) : ""}
    <span class="bf"><span class="num">${def.w}×${def.d}</span>${def.decor ? "<span>Decor</span>" : ""}
      <span class="bs">${statusOf(def)}</span></span></button>${pin}</div>`;
}
/** a compact row: name, price and what stops it */
function rowCard(def: FacilityDef, picked: boolean) {
  const can = canBuild(G.save, def.id),
    done = builtCount(G.save.base, def.id) >= def.maxCount;
  const cls = can.ok ? "" : done ? " built" : shortOnly(can.reason) ? " poor" : " locked";
  return `<div class="bcardw"><button class="bcard brow${cls}${picked ? " on" : ""}" data-b="${def.id}"
    aria-label="${def.name}"><span class="bt"><b>${def.name}</b><span class="bp num">${priceHtml(def, can.free)}</span></span>
    <span class="bf"><span class="bs">${statusOf(def)}</span></span></button></div>`;
}

/** the catalog: the lead card (the one you clicked, else the recommendation), then everything else, collapsed */
export function catalogHtml(o: { picked: string | null; focus: string | null; moreOpen: boolean }) {
  const leadId = o.focus ?? recommendedBuild(G.save);
  const lead = leadId ? defOf(leadId) : undefined;
  // Duckov's selection panel: entries you can take first, the ones you can't afford or haven't unlocked at the end
  const rest = CATALOG.filter((d) => d !== lead).sort(
    (a, b) => Number(!canBuild(G.save, a.id).ok) - Number(!canBuild(G.save, b.id).ok),
  );
  const label = o.focus ? "Blueprint" : "Recommended";
  const leadHtml = lead ? fullCard(lead, o.picked === lead.id, label) : "";
  return `${leadHtml}<details class="bmore"${o.moreOpen ? " open" : ""}>
      <summary>All blueprints · ${rest.length}</summary>
      <div class="bcards">${rest.map((d) => rowCard(d, o.picked === d.id)).join("")}</div></details>`;
}
