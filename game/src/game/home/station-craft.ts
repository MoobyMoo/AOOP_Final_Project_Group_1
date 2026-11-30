// The vault's makers and plans (code-health D, split from home/bunker.ts): the first-aid kiosk's and the ammo press's
// recipes, a station's next level paid at its plate, and pinning a plan.
import { roundsAtHome } from "../loot/rounds-home";
import { countItems } from "../loot/stacks";
import { G } from "../core/state";
import { sfx } from "../core/audio";
import { save } from "../core/save";
import { floatText, burst, squash } from "../../fx";
import { iconHtml } from "../ui/itemicon";
import { itemDef } from "../loot/items";
import {
  RECIPES,
  canCraft,
  craft,
  powered,
  stashCapacity,
  stashUsed,
  levelOf,
  levelUp,
  recipesAt,
  togglePin,
  type FacilityId,
} from "./facilities";
import { defOf } from "./facilities-place";
import { levelRowHtml } from "./vaultpanels";
import { head } from "./plate";
import { wantedItems } from "../core/quests";
import { vault } from "./vault-port";
import { Station, room, stations } from "./bunker-state";
import { atFac, facObj } from "./vault-room";
import { money } from "./vault-panel";

export function craftHtml(at: "med" | "press") {
  const sv = G.save,
    recipes = recipesAt(sv, at); // a levelled-up recipe replaces the one it improves
  const rows = recipes
    .map((r) => {
      const can = canCraft(sv, r);
      const need = Object.entries(r.inputs)
        .map(([id, n]) => `${n} ${itemDef(id).name} (${countItems(sv.reserved, id)} in stash)`)
        .join(", ");
      const wanted = Object.keys(r.inputs).some((id) => wantedItems(sv).includes(id)) ? ". A job needs this too" : "";
      return `<div class="row"><b>${iconHtml(r.out === "ammo" ? "ammo45" : r.out, 26)} ${r.name}</b><small>From ${need}${wanted}${can.ok ? "" : `. ${can.reason}`}</small><button class="act" data-a="craft:${r.id}" ${can.ok ? "" : "disabled"}>Make</button></div>`;
    })
    .join("");
  const lv = `Level ${levelOf(sv, at)}`,
    list = `<div class="rows">${rows}${levelRowHtml(sv, at)}</div>`;
  if (at === "med") {
    const quote = `<p class="quote">"Wrap it tight. Drink it slow."</p>`;
    const foot = `<p class="dim" style="margin-top:10px">Heals you make wait in the stash; up to three come along on
      the next raid.</p>`;
    return `${head("First-aid kiosk", `${lv} · ${stashUsed(sv)}/${stashCapacity(sv)} stash`)}${quote}${list}${foot}`;
  }
  const quote = `<p class="quote">"Insert spring. Pull lever. Count to eight."</p>`;
  const carry = `You have ${roundsAtHome(sv, "ammo45")} rounds of .45 at home (stash and pack).`;
  const foot = `<p class="dim" style="margin-top:10px">${carry}</p>`;
  return `${head("Coin-op ammo press", `${lv} · ${powered(sv) ? "powered" : "no power"}`)}${quote}${list}${foot}`;
}
/** the first-aid kiosk and the ammo press: make a recipe */
export function craftAct(a: string): boolean {
  const sv = G.save;
  if (a.startsWith("craft:")) {
    const ok = craft(sv, a.slice(6));
    if (ok) {
      save(sv);
      sfx("buy");
      money();
      const r = RECIPES.find((q) => q.id === a.slice(6))!;
      const o = facObj(r.at);
      if (o) squash(o, 0.12, 0.25);
      floatText(`+ ${r.name}`, atFac(r.at), "#fff3c4", 24);
    } else sfx("nope");
    vault.open(stations.find((q) => q.id === RECIPES.find((r) => r.id === a.slice(6))?.at)!);
    return true;
  }
  return false;
}
/** pin a plan: its materials are kept back from the sell counter */
export function pinAct(a: string): boolean {
  const sv = G.save;
  if (a.startsWith("pin:")) {
    togglePin(sv, a.slice(4));
    save(sv);
    sfx("ui");
    if (room.near) vault.open(room.near);
    return true;
  }
  return false;
}
/** pay a station's next level at its plate: bananas and materials at once */
export function payLevel(id: FacilityId) {
  const sv = G.save,
    uidOf = (q: Station) => sv.base.items.find((i) => i.uid === q.uid)?.def;
  const st = stations.find((q) => q.uid !== undefined && uidOf(q) === id);
  if (!levelUp(sv, id)) sfx("nope");
  else {
    save(sv);
    sfx("buy");
    money();
    const o = facObj(id);
    if (o) {
      squash(o, 0.16, 0.3);
      burst(o.position.clone().setY(1), 22, "#ffd84a", 1);
    }
    G.stage.trauma = 0.15;
    floatText(`${defOf(id)!.name}: level ${levelOf(sv, id)}!`, atFac(id, 3), "#fff3c4", 28);
  }
  if (st) vault.open(st);
}
