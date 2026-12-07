import type { ItemDef } from "../contracts";
export const PET_FOOD = {
  pet_kibble: { name: "Companion Kibble", hunger: 20, xp: 6, price: 15, color: "#c69d65" },
  pet_biscuit: { name: "Pet Biscuits", hunger: 25, xp: 8, price: 20, color: "#e0b577" },
  pet_mix: { name: "Companion Nutrition Mix", hunger: 35, xp: 12, price: 28, color: "#89b997" },
  pet_feast: { name: "Premium Pet Meal", hunger: 45, xp: 16, price: 36, color: "#bc9cd3" },
};
export const PET_FOOD_ITEMS: Record<string, Omit<ItemDef, "maxStack">> = Object.fromEntries(
  Object.entries(PET_FOOD).map(([id, food]) => [id, { id, name: food.name, icon: "🐾", rarity: "common", value: Math.floor(food.price / 3), weight: .25, kind: "sell" }]),
);
export function petFoodIcon(id: string, size: number) {
  if (!Object.hasOwn(PET_FOOD, id)) return "";
  const food = PET_FOOD[id as keyof typeof PET_FOOD];
  const shape = id === "pet_biscuit" ? '<path d="M14 20q-9-9 0-14 6-2 9 6l18 18q9-3 11 4 3 11-8 11-2 10-10 6-6-3-3-11L14 24q-9 2-8-5" fill="#dbb076" stroke="#876039" stroke-width="3"/>'
    : id === "pet_feast" ? `<ellipse cx="32" cy="16" rx="21" ry="8" fill="#dbc5e6"/><path d="M11 16v33q21 13 42 0V16" fill="${food.color}" stroke="#584563" stroke-width="3"/><path d="M12 26h40M12 44h40" stroke="#e5d9ec" stroke-width="3"/>`
    : `<path d="m15 8 34 0-3 9 5 37q-19 7-38 0l5-37z" fill="${food.color}" stroke="#52656b" stroke-width="3"/><path d="M18 17h28" stroke="#f5e5c6" stroke-width="3"/>`;
  const paw = '<ellipse cx="32" cy="38" rx="9" ry="7"/><ellipse cx="22" cy="29" rx="3" ry="4"/><ellipse cx="29" cy="26" rx="3" ry="4"/><ellipse cx="37" cy="26" rx="3" ry="4"/><ellipse cx="44" cy="30" rx="3" ry="4"/>';
  return `<svg class="ico pet-food-icon" width="${size}" height="${size}" viewBox="0 0 64 64" role="img" aria-label="${food.name}">${shape}<g fill="#334b55">${paw}</g></svg>`;
}
