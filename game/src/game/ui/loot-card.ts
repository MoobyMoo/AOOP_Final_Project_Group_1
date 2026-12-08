// The item card beside a cell (UI v6, HANDOFF "Tooltip"; mockup scenes Pack and Loot): near-black, 320 wide, the name,
// its weight, a one-line blurb, a white kind pill, then label-left value-right rows. A pinned card (clicked, or focused
// with the pad or keys) adds its actions as buttons, each with its pad glyph while a pad is in use. A gun's card holds
// its attachment slots (Duckov shows a gun's slots in its details); a lore note's card is the paper itself.
import { roundsAtHome } from "../loot/rounds-home";
import { jobLabel } from "./questbadge";
import { G } from "../core/state";
import { itemDef } from "../loot/items";
import { isLargeCargo } from "../loot/large-cargo";
import { equipDef, gearStats } from "../loot/equipment";
import { HEALS } from "../combat/weapons";
import { condition } from "./equipui";
import { iconHtml } from "./itemicon";
import { itemCopy } from "./itemcopy";
import { attachmentDef, isAttachment, SLOT_LABEL } from "../loot/attachments";
import { statsFor } from "../combat/gunstats";
import { gunOf } from "../combat/guns";
import { CALIBERS } from "../combat/calibers";
import { tierOf } from "../loot/tiers";
import { lockboxOf, oddsRows } from "../loot/lockbox";
import { itemType } from "../loot/instances";
import { needsOf } from "../core/needs";
import { countItems, quantity } from "../loot/stacks";
import { consumableFacts } from "./survival-hud";
import { itemEffectSummary } from "./item-effects";
import { homeItems, questOf } from "../core/quests";
import { shortName } from "../loot/shortnames";
import { cap, padButton } from "./glyphs";
import { L, attOf, entryAt, esc, gear, gk, home, itemAt, key, lootHooks, pack, stackOf, type Src } from "./loot-state";
import type { AttSlot } from "../contracts";
import { localPlayer } from "../core/players";
import { storySupplies, storySuppliesKey } from "./story-supplies";
import { GIVER } from "../story/guidance-data";
import { PET_FOOD } from "../loot/pet-food-data";

const row = (label: string, value: string, o: { cls?: string; tip?: string } = {}) =>
  `<li><span${o.tip ? ` data-tip="${esc(o.tip)}"` : ""}>${esc(label)}</span>` +
  `<span class="${o.cls ?? "num"}">${value}</span></li>`;
const worth = (v: number, bound?: boolean) => (bound ? "Not for sale" : `🍌 ${v}`);
/** a pinned card's action button: A primary, LT the second action, RT drop (pad glyphs show only on a pad) */
const PAD = { primary: 0, wear: 6, half: 6, use: 6, drop: 7 } as const;
const act = (a: keyof typeof PAD, label: string, pad = true) =>
  `<button class="lv-act${a === "primary" ? " pri" : ""}" data-act="${a}">${pad ? padButton(PAD[a]) : ""}${label}</button>`;
/** on a slotted gun the pad's A opens its parts row (ui/lootview.ts enterParts); it moves out with X */
const PARTS = `<span class="lv-act hint padonly">${padButton(0)}Parts</span>`;
const MOVE = `<span class="lv-act hint padonly">${padButton(2)}Move</span>`;

/** the card for whatever is pinned, else hovered; "" when there is nothing to say */
export function cardHtml(): string {
  const src = L.sel ?? L.hover;
  if (!src) return "";
  if (src.z === "att") return gunCard(src, { z: "gun", s: attOf(src.s)[0] === 1 ? "1" : "0" });
  const inst = itemAt(src);
  if (src.z === "fixed") return caseCard();
  if (!inst) return "";
  if (gunOf(inst)) return gunCard(src, src);
  const d = itemDef(inst);
  if ((d.kind === "note" || lootHooks.readsAs(itemType(inst))) && lootHooks.note) return noteCard(src, inst);
  return itemCard(src, inst);
}
const pinned = (src: Src) => !!L.sel && key(L.sel) === key(src);

function itemCard(src: Src, inst: string) {
  const me = localPlayer();
  const d = itemDef(inst),
    cp = itemCopy(inst),
    e = equipDef(inst);
  const rows: string[] = [row("Rarity", esc(cp.rarity), { cls: "rar" })];
  if (Object.hasOwn(PET_FOOD, itemType(inst))) rows.push(row("Category", "🐾 Pet supplies · Companions only", { cls: "" }));
  const effect = itemEffectSummary(inst, gearStats(me.gear).heal);
  for (const [l, v] of cp.rows) if (!effect || !["Heals", "Takes"].includes(l)) rows.push(row(l, esc(v)));
  rows.push(consumableFacts(itemType(inst), G.save.survival, me.hp, me.maxHp, gearStats(me.gear).heal));
  if (d.kind === "lockbox") rows.push(...lockboxRows(inst));
  if (d.kind === "ammo") rows.push(row("Rounds", `${quantity(inst)}`, { tip: "One cell holds a full stack" }));
  rows.push(...needRows(inst));
  rows.push(...storyDeliveryRows(inst));
  const c = e ? condition(inst) : null;
  if (c !== null) {
    const bar = `<span class="cond"><i style="width:${Math.max(3, c * 100).toFixed(0)}%"></i></span>`;
    rows.push(row("Condition", `${bar}${Math.round(c * 100)}%`, { tip: "Repair at the workbench" }));
  }
  const worn = e && src.z !== "slot" ? gear()[e.slot] : null;
  let comparison = "";
  if (worn && worn !== inst) rows.push(row("Wearing", esc(shortName(worn)), { cls: "" }));
  if (e && src.z !== "slot" && worn !== inst) {
    const oldWeight = worn ? itemDef(worn).weight ?? 0 : 0, newWeight = d.weight ?? 0;
    const oldCondition = worn ? condition(worn) : null, newCondition = condition(inst);
    const durability = (value: number | null) => value === null ? "—" : `${Math.round(value * 100)}%`;
    comparison = `<section class="lv-compare" aria-label="Equipment comparison"><div><small>Currently worn</small>${worn ? iconHtml(worn, 36) : '<span aria-hidden="true">◇</span>'}<b>${worn ? esc(shortName(worn)) : "Empty slot"}</b><small>${oldWeight.toFixed(1)} kg · Durability ${durability(oldCondition)}</small></div><div><small>Selected equipment</small>${iconHtml(inst, 36)}<b>${esc(shortName(inst))}</b><small>${newWeight.toFixed(1)} kg · Durability ${durability(newCondition)}</small></div></section>`;
    const weightDiff = newWeight - oldWeight;
    rows.push(row("Equipped weight change", `${weightDiff > 0 ? "+" : ""}${weightDiff.toFixed(1)} kg`, { cls: weightDiff > 0 ? "down" : weightDiff < 0 ? "up" : "" }));
    if (worn && oldCondition !== null && newCondition !== null) rows.push(row("Durability change", `${oldCondition > newCondition ? "" : "+"}${Math.round((newCondition - oldCondition) * 100)} percentage points`, { cls: newCondition < oldCondition ? "down" : newCondition > oldCondition ? "up" : "" }));
    const before = gearStats(gear()), after = gearStats({ ...gear(), [e.slot]: inst });
    const labels: Record<keyof typeof before, string> = {
      headArmor: "Head armor", bodyArmor: "Body armor", packSlots: "Pack slots", maxWeight: "Weight capacity",
      crit: "Critical chance", critDmg: "Critical damage", aim: "Aim", notice: "Enemy notice range",
      search: "Search time", heal: "Healing", hearing: "Hearing range", speed: "Move speed",
    };
    let changes = 0;
    for (const stat of Object.keys(labels) as (keyof typeof before)[]) {
      const diff = after[stat] - before[stat];
      if (Math.abs(diff) < 0.00001) continue;
      changes++;
      const percent = ["crit", "critDmg", "aim", "notice", "search", "heal", "speed"].includes(stat);
      const format = (n: number) => percent ? `${Number((n * 100).toFixed(1))}%` : `${Number(n.toFixed(1))}`;
      const good = ["notice", "search"].includes(stat) ? diff < 0 : diff > 0;
      rows.push(row(`If equipped · ${labels[stat]}`, `${format(before[stat])} → ${format(after[stat])} (${diff > 0 ? "+" : ""}${format(diff)})`, { cls: good ? "up" : "down" }));
    }
    if (!changes) rows.push(row("If equipped", "No stat changes", { cls: "" }));
  }
  if (src.z === "pack" && me.locked.has(src.i))
    rows.push(row("Locked", "Sort and Store all skip it", { cls: "", tip: "L over the cell unlocks it" }));
  if (isLargeCargo(inst)) rows.push(row("Large cargo", "36 kg · No sprint · Lost if bonked", { cls: "", tip: "Extract safely or recover it from your body" }));
  if (src.z === "pack" && src.i < me.pouchSlots && !isLargeCargo(inst))
    rows.push(row("Pouch", "Kept if bonked", { cls: "", tip: "Cheek pouch" }));
  if (me.lootCtx?.orderNeeds?.includes(itemType(inst))) rows.push(row("Order", "Sal wants it", { cls: "" }));
  if (d.kind !== "ammo" && d.kind !== "key" && d.kind !== "lockbox") {
    rows.push(row("Worth", worth(d.value, e?.bound), { tip: "What the Fence pays at home" }));
  }
  const stats = cp.lines?.length
    ? `<ul class="does stats">${cp.lines.map((l) => `<li class="${l.good ? "up" : "down"}">${esc(l.text)}</li>`).join("")}</ul>`
    : "";
  return shell(
    d.rarity,
    `${head(d.name, d.weight ?? 0, cp.blurb, cp.tag)}${effect ? `<p class="effect-summary">${esc(effect)}</p>` : ""}${comparison}${stats}<ul class="facts">${rows.join("")}</ul>`,
    pinned(src) ? actsFor(src, inst) : "",
  );
}
function head(name: string, kg: number, blurb: string, tag: string) {
  return (
    `<h3>${esc(name)}</h3><p class="kg num">${kg.toFixed(1)} kg</p>` +
    `${blurb ? `<p class="blurb">${esc(blurb)}</p>` : ""}<span class="tag">${esc(tag)}</span>`
  );
}
const shell = (rarity: string, body: string, acts = "") =>
  `<div class="lv-card" style="--rar:var(--rar-${rarity})">${body}${acts ? `<div class="acts">${acts}</div>` : ""}</div>`;

function lockboxRows(inst: string) {
  const box = lockboxOf(itemType(inst));
  if (!box) return [];
  const odds = oddsRows(box).map((r) =>
    row(`${r.name} prize`, `${r.pct}%`).replace(
      "<span>",
      `<span><i class="oddsdot" style="background:${r.color}"></i>`,
    ),
  );
  return [row("Opening fee", `🍌 ${box.fee}`, { tip: "The Fence opens it at home" }), ...odds];
}
/** a row per plan or job that needs this item, with what you own (stash and pack) */
function needRows(inst: string): string[] {
  const me = localPlayer();
  const n = needsOf(G.save, inst, home() ? [] : me.pack);
  return n.needs
    .filter((q) => q.source !== "line")
    .map((q) => {
      const quest = q.source === "quest" ? questOf(q.id) : null;
      const type = itemType(inst);
      const available = quest?.turnIn === "raid" ? countItems(home() ? [] : me.pack, type)
        : quest ? countItems(homeItems(G.save), type) + (home() ? 0 : countItems(me.pack, type)) : n.owned.total;
      const have = Math.min(available, q.need);
      // a job names its giver ("Dial: Flare Parts, 1/2"), the same words as the cell's badge (ui/questbadge.ts)
      const name = q.source === "quest" ? jobLabel(q.id, q.label) : q.label;
      const main = q.source === "quest" && (questOf(q.id)?.main || questOf(q.id)?.tutorial);
      return row(q.source === "plan" ? "🔧 Plan" : main ? "◆ Main Story" : "! Job", `${esc(name)}, ${have}/${q.need}${q.source === "quest" && have < q.need ? ` · ${q.need - have} missing` : ""}`, { cls: "" });
    });
}
/** the buttons on a pinned card (and their pad glyphs) */
function storyDeliveryRows(inst: string) {
  return storySupplies(G.save, pack()).filter(supply => supply.task.item === itemType(inst)).map(supply =>
    row("Deliver to", esc(`${GIVER[supply.quest.giver]} · ${supply.quest.turnIn === "raid" ? "in the field" : "at the vault"}`), { cls: "" }));
}

function actsFor(src: Src, inst: string) {
  const e = equipDef(inst),
    att = isAttachment(inst),
    heal = !!HEALS[itemType(inst)],
    t = L.target;
  const out: string[] = [];
  if (home() && Object.hasOwn(PET_FOOD, itemType(inst))) out.push('<button class="lv-act" data-act="petcare">🐾 Open companion feeding</button>');
  const en = src.z === "them" ? entryAt(src.i) : undefined;
  if (src.z === "them") {
    out.push(act("primary", home() ? "To pack" : "Take"));
    if ((e && !e.bound) || att) out.push(act("wear", att ? "Fit" : "Wear"));
    else if ((en ? stackOf(en) : 0) > 1) out.push(act("half", "Take half"));
  } else if (src.z === "pack") {
    out.push(`<button class="lv-act" data-act="keep" title="Keeps this cell in place during sorting and excludes it from Store all">${localPlayer().locked.has(src.i) ? "☆ Stop keeping this cell" : "★ Keep in pack"}</button>`);
    const prim = t ? (home() ? "Store" : "Leave here") : e ? "Wear" : att ? "Fit" : heal ? "Use" : "";
    if (prim) out.push(act("primary", prim));
    if (t && (e || att)) out.push(act("wear", att ? "Fit" : "Wear"));
    else if (t && heal && !home()) out.push(act("use", "Use"));
    if (!home()) out.push(act("drop", "Drop"));
  } else if (src.z === "slot" && !(e?.bound && !home())) out.push(act("primary", home() ? "To stash" : "Take off"));
  out.push(MOVE);
  return out.join("");
}
function caseCard() {
  const body =
    `<h3>Briefcase</h3><p class="kg num">2.0 kg</p><p class="blurb">${esc(itemCopy("briefcase").blurb)}</p>` +
    `<span class="tag">Melee</span><ul class="facts">${row("Swing", cap("melee"), { cls: "" })}` +
    `${row("Rarity", "Yours for good", { cls: "rar" })}</ul>`;
  return shell("common", body);
}
function noteCard(src: Src, inst: string) {
  if (src === L.sel && (src.z !== "them" || entryAt(src.i)?.revealed)) lootHooks.read(inst);
  const acts = src.z === "pack" ? act("drop", "Drop") : src.z === "them" && !home() ? act("primary", "Take") : "";
  const needs = [...needRows(inst), ...storyDeliveryRows(inst)];
  return (
    `<div class="lv-card note" style="--rar:var(--rar-${itemDef(inst).rarity})">` +
    `${lootHooks.note!(itemType(inst))}${needs.length ? `<ul class="facts">${needs.join("")}</ul>` : ""}` +
    `${pinned(src) && acts ? `<div class="acts">${acts}${MOVE}</div>` : ""}</div>`
  );
}

// ---------------------------------------------------------------- guns and their attachment slots
const zoom = (d: number) => `×${d.toFixed(2).replace(/0$/, "")}`;
/** loaded / reserve for gun slot k (the reserve of its caliber) */
function roundsOf(k: 0 | 1) {
  const me = localPlayer();
  const def = gunOf(G.save.guns[k]?.inst);
  if (!def) return null;
  return { loaded: me.loaded[k], reserve: home() ? roundsAtHome(G.save, def.caliber) : me.reserve[def.caliber] };
}
/** a gun's card: its numbers (with fitted parts), and, when it sits in a gun slot, that slot's attachment row */
function gunCard(src: Src, at: Src) {
  const me = localPlayer();
  const inst = itemAt(at);
  if (!inst) return "";
  const def = gunOf(inst)!,
    t = tierOf(def.tier),
    cp = itemCopy(inst);
  const k = at.z === "gun" ? gk(at.s) : -1,
    gs = k >= 0 ? G.save.guns[k as 0 | 1] : null;
  const st = statsFor(def, gs?.atts ?? { sight: null, muzzle: null, mag: null, laser: null, grip: null, stock: null });
  const r = k >= 0 ? roundsOf(k as 0 | 1) : null;
  const rate = 1 / def.interval;
  const rateTxt = rate >= 2 ? `${Math.round(rate)}/s` : `${def.interval.toFixed(2)} s`;
  const mag = home() ? st.mag : me.slot === k ? me.magSize : st.mag;
  const rows = [
    row("Rarity", esc(t.name), { cls: "rar" }),
    row("Damage", `${def.damage}${def.pellets > 1 ? ` ×${def.pellets}` : ""}`),
    row("Fire rate", rateTxt),
    r ? row("Rounds", `${r.loaded}/${mag} · ${r.reserve} spare`) : row("Magazine", `${st.mag}`),
    row("Caliber", esc(CALIBERS[def.caliber].short)),
    row("Range", `${st.range.toFixed(0)} m · ${zoom(st.adsDist)}`, { tip: "Aim zoom: how far the view leans" }),
    row("Worth", worth(def.value, def.bound)),
  ].join("");
  const parts = gs ? partsHtml(k as 0 | 1, src) : "";
  const body = `${head(def.name, def.weight, cp.blurb, `${cp.tag}`)}<ul class="facts">${rows}</ul>${parts}`;
  return shell(def.tier, body, pinned(src) && src.z !== "att" ? gunActs(src, inst, k) : "");
}
function gunActs(src: Src, inst: string, k: number) {
  const def = gunOf(inst)!;
  if (src.z === "gun") {
    if (def.bound && !home()) return PARTS;
    const label = home() ? (def.bound ? "On the rack" : "To stash") : L.target ? "Leave here" : "To pack";
    return PARTS + act("primary", label, false) + MOVE;
  }
  if (src.z === "pack")
    return (
      act("primary", L.target ? (home() ? "Store" : "Leave here") : "Equip") +
      (home() ? act("wear", "Equip") : act("drop", "Drop")) +
      MOVE
    );
  if (src.z === "them") return act("primary", home() ? "To pack" : "Take") + act("wear", "Equip") + MOVE;
  return k >= 0 ? MOVE : "";
}
/** gun k's attachment slots (G1.5 row 36): drop a part here, double-click or drag it off to remove it */
function partsHtml(k: 0 | 1, src: Src) {
  const gs = G.save.guns[k]!,
    def = gunOf(gs.inst)!;
  const cell = (slot: AttSlot) => {
    const sk = `att:${k}.${slot}`,
      id = gs.atts[slot],
      a = attachmentDef(id);
    const sel = L.sel && key(L.sel) === sk ? " sel" : "";
    const lift = L.moving && key(L.moving) === sk ? " lift" : "";
    const art = id ? iconHtml(id, 40) : "";
    return (
      `<div class="pc"><button class="c6 part${id ? "" : " none"}${sel}${lift}"${
        a ? ` style="--rar:var(--rar-${a.rarity})" data-rar="${a.rarity}"` : ""
      } data-src="${sk}" aria-label="${esc(a ? a.name : SLOT_LABEL[slot])}">${art}</button>` +
      `<span class="lab">${SLOT_LABEL[slot]}</span></div>`
    );
  };
  let detail = "";
  if (src.z === "att") {
    const id = itemAt(src);
    const lines = id ? (itemCopy(id).lines ?? []) : [];
    detail = id
      ? `<p class="part-name">${esc(attachmentDef(id)?.name ?? "")}</p><ul class="does stats">` +
        `${lines.map((l) => `<li class="${l.good ? "up" : "down"}">${esc(l.text)}</li>`).join("")}</ul>` +
        (pinned(src) ? `<div class="acts">${act("primary", "Take off")}${MOVE}</div>` : "")
      : "";
  }
  return `<div class="parts"><div class="parts-row">${def.slots.map(cell).join("")}</div>${detail}</div>`;
}
/** what the card shows depends on these; it redraws only when they change */
export function cardKey() {
  const me = localPlayer();
  const src = L.sel ?? L.hover,
    inst = itemAt(src),
    en = src?.z === "them" ? entryAt(src.i) : undefined;
  const k = src ? key(src) + (src === L.sel ? "!" : "") : "";
  const worn = src?.z === "slot" || src?.z === "pack" ? Object.values(gear() ?? {}).join() : "";
  return [
    k,
    inst ?? "",
    L.target?.name ?? "",
    me.mag,
    me.ammo,
    en ? stackOf(en) : "",
    worn,
    JSON.stringify(G.save.guns),
    me.loaded.join(),
    L.moving ? key(L.moving) : "",
    [...me.locked].join(),
    storySuppliesKey(G.save),
    pack().join(","),
  ].join("|");
}
