import { PET_SPECIES, PET_GROWTH_STAGES, type PetSpecies } from "../core/pets";

const faces: Record<PetSpecies, string> = {
  fox: '<path d="M28 53 24 18 48 36Q64 26 80 36L104 18 100 53Q109 77 87 98L64 111 41 98Q19 77 28 53" fill="#de8b4b" stroke="#70462f" stroke-width="3"/><path d="m30 30 14 13-12 11zm68 0-14 13 12 11" fill="#f4bd9e"/><path d="M27 65q20-8 37 18 17-26 37-18-3 28-37 41Q30 93 27 65" fill="#fff0ce"/><path d="m55 87 9-4 9 4-9 9z" fill="#45372f"/><circle cx="46" cy="64" r="5" fill="#342e2b"/><circle cx="82" cy="64" r="5" fill="#342e2b"/>',
  owl: '<path d="M28 52 25 25 48 37q16-5 32 0l23-12-3 27q13 43-12 55-24 11-48 0Q15 95 28 52" fill="#a397cb" stroke="#514a78" stroke-width="3"/><ellipse cx="46" cy="66" rx="23" ry="26" fill="#f1e9da"/><ellipse cx="82" cy="66" rx="23" ry="26" fill="#f1e9da"/><circle cx="46" cy="65" r="10" fill="#e8be61"/><circle cx="82" cy="65" r="10" fill="#e8be61"/><circle cx="46" cy="65" r="5" fill="#303246"/><circle cx="82" cy="65" r="5" fill="#303246"/><path d="m57 80 7 13 7-13" fill="#df9951"/><path d="m47 103 8 5m18 0 8-5" stroke="#df9951" stroke-width="5" stroke-linecap="round"/>',
  turtle: '<ellipse cx="32" cy="86" rx="15" ry="10" fill="#a3c17a"/><ellipse cx="96" cy="86" rx="15" ry="10" fill="#a3c17a"/><ellipse cx="64" cy="78" rx="39" ry="31" fill="#5d925f" stroke="#385d44" stroke-width="3"/><path d="m49 60 30 0 13 19-18 18H51L36 79zM49 60 40 51m39 9 9-9M74 97l5 10m-28-10-5 10" fill="none" stroke="#b9cf82" stroke-width="4"/><ellipse cx="64" cy="45" rx="23" ry="24" fill="#b5d48b" stroke="#507b50" stroke-width="3"/><circle cx="55" cy="42" r="4" fill="#2e4637"/><circle cx="73" cy="42" r="4" fill="#2e4637"/><path d="M57 54q7 6 14 0" fill="none" stroke="#507b50" stroke-width="3" stroke-linecap="round"/>',
};
const eggs: Record<PetSpecies, string> = {
  fox: '<path d="M64 12C45 12 27 57 27 82c0 25 15 36 37 36s37-11 37-36C101 57 83 12 64 12Z" fill="#e7a164" stroke="#9c583c" stroke-width="3"/><path d="M28 78q18-27 44-12 20 10 29-2c2 22-11 44-36 49-23-2-36-14-37-35Z" fill="#fff0d2"/><path d="M35 65q9-25 23-31l-8 27 20-11-10 24" fill="#b45e36"/><path d="M78 37q-8 18 6 28" fill="none" stroke="#ffdd9c" stroke-width="6" stroke-linecap="round"/><ellipse cx="49" cy="34" rx="6" ry="11" transform="rotate(25 49 34)" fill="#fff" opacity=".3"/>',
  owl: '<path d="M64 15C42 15 23 55 23 81c0 25 18 37 41 37s41-12 41-37C105 55 86 15 64 15Z" fill="#8e81ba" stroke="#514777" stroke-width="3"/><path d="m36 72 10-10 10 10-10 10zm25 20 10-10 10 10-10 10zm23-29 8-9 8 9-8 9z" fill="#d1c7ea"/><path d="m54 43 7-4 7 4-7 5zM35 96l6-4 6 4-6 4M83 101l7-4 7 4-7 4" fill="#eed091"/><path d="M75 30a11 11 0 0 0 12 17 12 12 0 0 1-12-17" fill="#fff0b4"/><ellipse cx="45" cy="41" rx="6" ry="12" transform="rotate(25 45 41)" fill="#fff" opacity=".25"/>',
  turtle: '<path d="M64 20C40 20 20 58 20 84c0 23 19 34 44 34s44-11 44-34C108 58 88 20 64 20Z" fill="#bed894" stroke="#527752" stroke-width="3"/><path d="m46 62 29-3 16 22-12 23-29 3-17-23Z" fill="#79a16b" stroke="#4f7853" stroke-width="3"/><path d="m46 62-8-16m37 13 8-17m8 39 16 3m-28 20 8 11m-37-8-6 7M33 84l-12 1" fill="none" stroke="#6c965f" stroke-width="3"/><path d="m56 76 13-2 8 10-6 11-14 1-8-11Z" fill="#d7e7ad"/><ellipse cx="46" cy="42" rx="6" ry="10" transform="rotate(30 46 42)" fill="#fff" opacity=".35"/>',
};
function lifeArt(species: PetSpecies, index: number) {
  const age = index / 4, headScale = .58 - age * .07;
  const head = `<g transform="translate(${64 * (1 - headScale)} 4) scale(${headScale})">${faces[species]}</g>`;
  if (species === "fox") return `<path d="M78 95Q${124 + age * 10} ${106 - age * 30} 99 ${62 - age * 16}Q77 68 78 95" fill="#da864a" stroke="#70462f" stroke-width="2"/><path d="M99 ${62 - age * 16}q10 15 5 27l-13-8z" fill="#fff0ce"/><ellipse cx="64" cy="87" rx="${18 + age * 7}" ry="${19 + age * 5}" fill="#d98a4c"/><ellipse cx="64" cy="87" rx="${11 + age * 2}" ry="17" fill="#fff0ce"/><path d="M49 101v9m30-9v9" stroke="#68432e" stroke-width="9" stroke-linecap="round"/>${head}`;
  if (species === "owl") return `<ellipse cx="64" cy="88" rx="${20 + age * 5}" ry="24" fill="#a397cb"/><ellipse cx="64" cy="89" rx="15" ry="17" fill="#f1e9da"/><path d="M44 73Q${20 - age * 9} 84 39 ${102 + age * 5}l8-18m37-11q${24 + age * 9} 11 5 ${29 + age * 5}l-8-18" fill="#8d7eae" stroke="#514a78" stroke-width="2"/>${Array.from({ length: index + 1 }, (_, i) => `<path d="m${53 + i * 5} 88 2 7 2-7" fill="none" stroke="#b4a5c6" stroke-width="2"/>`).join("")}<path d="m50 111 8-2m12 0 8 2" stroke="#df9951" stroke-width="5" stroke-linecap="round"/>${head}`;
  return `<ellipse cx="${35 - age * 8}" cy="96" rx="13" ry="7" fill="#96bb78"/><ellipse cx="${93 + age * 8}" cy="96" rx="13" ry="7" fill="#96bb78"/><ellipse cx="64" cy="83" rx="${25 + age * 12}" ry="${19 + age * 5}" fill="${index >= 3 ? "#3e724b" : "#79a16b"}" stroke="#385d44" stroke-width="3"/>${Array.from({ length: index + 3 }, (_, i) => { const a = i * Math.PI * 2 / (index + 3); return `<path d="M64 83l${Math.sin(a) * (23 + age * 10)} ${Math.cos(a) * 20}" stroke="#b9cf82" stroke-width="2"/>`; }).join("")}<path d="m53 74 19 0 9 12-11 11H57l-9-12z" fill="#80aa6b" stroke="#c5dc95" stroke-width="2"/><ellipse cx="64" cy="53" rx="${20 - age * 3}" ry="20" fill="#b5d48b" stroke="#507b50" stroke-width="2"/><circle cx="56" cy="51" r="${4 - age}" fill="#2e4637"/><circle cx="72" cy="51" r="${4 - age}" fill="#2e4637"/><path d="M58 62q6 5 12 0" fill="none" stroke="#507b50" stroke-width="2"/>`;
}
export function petPortrait(species: PetSpecies, egg = false, stage?: number) {
  const info = PET_SPECIES[species];
  const art = egg
    ? `<ellipse cx="64" cy="116" rx="39" ry="6" fill="#081825" opacity=".4"/>${eggs[species]}`
    : stage === undefined ? faces[species] : lifeArt(species, Math.max(0, Math.min(4, stage)));
  return `<svg class="pet-portrait" viewBox="0 0 128 128" role="img" aria-label="${info.name}${egg ? " egg" : stage === undefined ? "" : ` · ${PET_GROWTH_STAGES[Math.max(0, Math.min(4, stage))].name}`}"><circle cx="64" cy="64" r="61" fill="${info.color}" opacity=".12"/>${art}</svg>`;
}
export function petAbilityIcon(species: PetSpecies) {
  const shape = species === "fox" ? '<path d="m14 2-9 11h6l-1 9 9-12h-6z"/>'
    : species === "owl" ? '<path d="M2 12q10-15 20 0-10 15-20 0z"/><circle cx="12" cy="12" r="3"/>'
      : '<path d="m12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6z"/><path d="m8 12 3 3 5-6"/>';
  return `<svg class="pet-ability-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">${shape}</svg>`;
}
export type PetEggStatus = "available" | "incubating" | "ready" | "hatched";
export function petEggStateIcon(state: PetEggStatus) {
  const art: Record<PetEggStatus, string> = {
    available: '<path d="M6 8h12l2 13H4zM9 8V6a3 3 0 0 1 6 0v2M12 12v6m-3-3h6"/>',
    incubating: '<circle cx="12" cy="13" r="8"/><path d="M12 8v5l3 2M9 2h6"/>',
    ready: '<path d="M12 3C8 3 4 12 4 17q0 5 8 5t8-5C20 12 16 3 12 3ZM5 13l5 3 3-6 3 5 3-2M2 4l2 2m16-2-2 2"/>',
    hatched: '<path d="m4 13 5 5L20 6"/><circle cx="12" cy="12" r="10"/>',
  };
  return `<svg class="pet-egg-status-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${art[state]}</svg>`;
}
