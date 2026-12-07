import type { SaveV1 } from "../contracts";
import { packCapacity } from "../loot/equipment";
import { itemDef } from "../loot/items";
import { countItems } from "../loot/stacks";
import { itemType } from "../loot/instances";
import { gunOf } from "../combat/guns";
import { HEALS } from "../combat/weapons";
import { FOODS } from "../core/survival-data";
import { qs } from "../core/quests";
import { storySupplies } from "../ui/story-supplies";
import { GIVER } from "../story/guidance-data";
import { esc } from "../story/dialogue";
import { statsFor } from "../combat/gunstats";
import { departureProfile } from "../core/departure-profile";

export function departureChecklist(save: SaveV1, destination?: string) {
  const profile = departureProfile(save, destination);
  const pack = save.pack ?? [];
  const ammunition = new Map<string, number>();
  for (const slot of save.guns) {
    const gun = slot && gunOf(slot.inst);
    if (gun && slot) ammunition.set(gun.caliber, (ammunition.get(gun.caliber) ?? 0) + statsFor(gun, slot.atts).mag);
  }
  const count = (test: (type: string) => boolean) => countItems(pack.filter(inst => test(itemType(inst))));
  return [
    { label: "Equipped firearm", have: save.guns.filter(slot => slot && gunOf(slot.inst)).length, need: 1 },
    ...[...ammunition].map(([caliber, need]) => ({ label: `${itemDef(caliber).name} · ${profile.magazines} reserve magazine(s) per firearm`, have: countItems(pack, caliber), need: need * profile.magazines })),
    { label: "Healing supply", have: count(type => (HEALS[type]?.heal ?? 0) > 0), need: profile.medical },
    { label: "Food", have: count(type => (FOODS[type]?.energy ?? 0) > 0), need: 1 },
    { label: "Drink / hydrating food", have: count(type => (FOODS[type]?.water ?? 0) > 0), need: 1 },
  ];
}

export function departureLoadoutHtml(save: SaveV1, destination?: string) {
  const profile = departureProfile(save, destination);
  const pack = save.pack ?? [], slots = packCapacity(save.gear, save.upgrades.pack);
  const guns = save.guns.flatMap(slot => slot && gunOf(slot.inst) ? [gunOf(slot.inst)!] : []);
  const calibers = [...new Set(guns.map(gun => gun.caliber))];
  const ammo = calibers.reduce((total, caliber) => total + countItems(pack, caliber), 0);
  const heals = pack.filter(item => (HEALS[itemType(item)]?.heal ?? 0) > 0).reduce((total, item) => total + countItems([item]), 0);
  const foods = pack.filter(item => !!FOODS[itemType(item)]).reduce((total, item) => total + countItems([item]), 0);
  const weight = pack.reduce((total, item) => total + (itemDef(item).weight ?? 1), 0);
  const carriedStory = storySupplies(save, pack).filter(supply => supply.carried > 0 && supply.quest.turnIn === "home");
  return `<section class="departure-loadout"><h3>${profile.title}</h3><p>${profile.threat}</p><ul>` +
    `<li>Firearms equipped: ${guns.length} · Compatible rounds in pack: ${ammo}</li>` +
    `<li>Healing supplies: ${heals} · Food / drinks: ${foods}</li>` +
    `<li>Backpack: ${pack.length}/${slots} slots · ${Math.max(0, slots - pack.length)} free · Contents ${weight.toFixed(1)} kg</li>` +
    `</ul><h4>Suggested minimum · not required to depart</h4><ul class="departure-checklist">` +
    departureChecklist(save, destination).map(row => `<li class="${row.have >= row.need ? "up" : "down"}">${row.have >= row.need ? "✓" : "⚠"} ${esc(row.label)} · ${row.have}/${row.need}${row.have < row.need ? ` · Add ${row.need - row.have}` : " · Ready"}</li>`).join("") + `</ul>` +
    `${profile.cargo ? `<p>${profile.cargo}</p>` : ""}` +
    (carriedStory.length ? `<div class="departure-story-cargo"><h3>Main story supplies still packed</h3>` +
      `<p>Check objectives before leaving. Deliver eligible supplies or store them at home to free backpack space.</p><ul>` +
      carriedStory.map(supply => `<li>${esc(supply.task.noun)} ×${supply.carried} · ${esc(GIVER[supply.quest.giver])} at the vault</li>`).join("") +
      `</ul><p>Departure remains available; no supplies are moved automatically.</p></div>` : "") + `</section>`;
}
