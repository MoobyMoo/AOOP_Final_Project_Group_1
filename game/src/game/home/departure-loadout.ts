import type { SaveV1 } from "../contracts";
import { packCapacity, gearStats } from "../loot/equipment";
import { PLAYER } from "../combat/weapons";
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
import { activePet, petGrowthPreview, petSupportForecast } from "../core/pets";
import { petPortrait } from "./pet-icons";
import { iconHtml } from "../ui/itemicon";
import { condition } from "../ui/equipui";
function equipmentConditionHtml(save: SaveV1) {
  const pieces = Object.values(save.gear).filter((inst): inst is string => !!inst).flatMap(inst => {
    const value = condition(inst); return value === null ? [] : [{ inst, value }];
  });
  if (!pieces.length) return "";
  return '<details class="departure-durability"><summary>🛡 Equipment condition · ' +
    (pieces.some(p => p.value <= .25) ? '⚠ Repair recommended' : '✓ Checked') + '</summary>' + pieces.map(p =>
      `<p class="${p.value <= .25 ? "down" : "up"}">${iconHtml(p.inst,28)} ${esc(itemDef(p.inst).name)} · ${Math.round(p.value*100)}%${p.value === 0 ? " · Broken perks and protection are inactive" : p.value <= .25 ? " · Repair before a guarded expedition" : ""}</p>`).join("") + '</details>';
}
function extractionKitHtml(pack: string[], destination?: string) {
  if (destination === "final-evacuation") return "";
  return '<details class="departure-exit-kit"><summary>↗ Optional extraction tools</summary>' +
    [["oar","Boat extraction · tool is kept"],["vine_rope","Tunnel extraction · 1 consumed only on success"]].map(([item, text]) =>
      `<p>${iconHtml(item,28)} ${countItems(pack,item) ? "✓ Packed" : "◇ Not packed"} · ${text}</p>`).join("") +
    '<small>These unlock alternative exits when available. Free hatch and tube routes do not require these tools; check the map after landing.</small></details>';
}
function companionDepartureHtml(save: SaveV1) {
  const pet = activePet(save);
  if (!pet) return "";
  const strength = Math.round(Math.min(1, pet.hunger / 20) * 100), weakIn = Math.floor(petSupportForecast(pet).weakenedIn/60);
  return `<aside class="pet-departure-warning">${petPortrait(pet.species)}<div><b>${esc(pet.name)} · Hunger ${Math.round(pet.hunger)}/100</b>` +
    `<p>${strength < 100 ? `⚠ Hunger reduces ability strength to ${strength}%.` : pet.hunger < 40 ? `⚠ Full ability strength for about ${weakIn} more minute(s) of following.` : "✓ Ready to accompany you."} ${esc(petGrowthPreview(pet).current)}</p>` +
    `<button class="v6-btn" data-pet-before-raid>Feed companion</button><button class="v6-btn" data-pet-rest-before-raid>Let rest at home</button></div></aside>`;
}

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
  const carried = [...pack, ...Object.values(save.gear).filter((i): i is string => !!i), ...save.guns.flatMap(g => g ? [g.inst, ...Object.values(g.atts).filter((i): i is string => !!i)] : [])];
  const weight = carried.reduce((total, item) => total + (itemDef(item).weight ?? 0), 0);
  const limit = PLAYER.maxWeight + 4 * save.upgrades.pack + gearStats(save.gear).maxWeight;
  const carriedStory = storySupplies(save, pack).filter(supply => supply.carried > 0 && supply.quest.turnIn === "home");
  return `<section class="departure-loadout"><h3>${profile.title}</h3><p>${profile.threat}</p><ul>` +
    `<li>Firearms equipped: ${guns.length} · Compatible rounds in pack: ${ammo}</li>` +
    `<li>Healing supplies: ${heals} · Food / drinks: ${foods}</li>` +
    `<li>Backpack: ${pack.length}/${slots} slots · ${Math.max(0, slots - pack.length)} free · Total packed and equipped weight ${weight.toFixed(1)}/${limit} kg</li>` +
    `<li class="${weight > limit || pack.length >= slots ? "down" : "up"}">${weight > limit ? `⚠ Over capacity by ${(weight-limit).toFixed(1)} kg; movement will be slower.` : pack.length >= slots ? "⚠ Backpack full: free a cell before searching for mission supplies." : `✓ ${(limit-weight).toFixed(1)} kg available for collected supplies.`}</li>` +
    `</ul><h4>Suggested minimum · not required to depart</h4><ul class="departure-checklist">` +
    departureChecklist(save, destination).map(row => `<li class="${row.have >= row.need ? "up" : "down"}">${row.have >= row.need ? "✓" : "⚠"} ${esc(row.label)} · ${row.have}/${row.need}${row.have < row.need ? ` · Add ${row.need - row.have}` : " · Ready"}</li>`).join("") + `</ul>` +
    `${equipmentConditionHtml(save)}${extractionKitHtml(pack,destination)}${profile.cargo ? `<p>${profile.cargo}</p>` : ""}${companionDepartureHtml(save)}` +
    (carriedStory.length ? `<div class="departure-story-cargo"><h3>Main story supplies still packed</h3>` +
      `<p>Check objectives before leaving. Deliver eligible supplies or store them at home to free backpack space.</p><ul>` +
      carriedStory.map(supply => `<li>${esc(supply.task.noun)} ×${supply.carried} · ${esc(GIVER[supply.quest.giver])} at the vault</li>`).join("") +
      `</ul><p>Departure remains available; no supplies are moved automatically.</p></div>` : "") + `</section>`;
}
