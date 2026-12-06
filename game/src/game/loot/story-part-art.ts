export const STORY_PART_ART: Record<string, { color: string; shape: string }> = {
  comms_antenna: { color: "#d9b769", shape: '<path d="M19 44h26v10H19zM32 44V13m-7 7 7-7 7 7M17 15q-9 10 0 20m30-20q9 10 0 20"/>' },
  comms_regulator: { color: "#90bb77", shape: '<rect x="17" y="15" width="30" height="37" rx="4"/><path d="M26 15V9h12v6M35 22l-10 14h9l-5 11 12-17h-9z"/>' },
  comms_receiver: { color: "#90afcd", shape: '<rect x="10" y="23" width="44" height="29" rx="4"/><path d="M18 23 37 9M16 30h14v7H16M17 43h13"/><circle cx="43" cy="37" r="7"/>' },
  launch_engine: { color: "#9baeb5", shape: '<path d="M12 25h35v25H12zM18 17h23v8M47 30h9v14h-9M8 30h4M8 43h4M21 25v25m9-25v25m9-25v25"/>' },
  launch_fuel: { color: "#de9b66", shape: '<path d="M16 22h32v32H16zM24 22V12h16v10M20 28l24 20m0-20L20 48M18 12l-5-5 6-4 6 9"/>' },
  launch_navigation: { color: "#c1a8dc", shape: '<circle cx="32" cy="32" r="22"/><path d="m38 19-3 16-15 10 8-18zM32 6v5m0 42v5M6 32h5m42 0h5"/>' },
};
export function storyPartIcon(id: string, size: number) {
  const art = STORY_PART_ART[id];
  return art ? `<svg class="ico story-part-icon" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true"><rect x="2" y="2" width="60" height="60" rx="12" fill="#192f3c"/><g fill="${art.color}22" stroke="${art.color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${art.shape}</g></svg>` : "";
}
