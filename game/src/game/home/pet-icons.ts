import { PET_SPECIES, type PetSpecies } from "../core/pets";

const faces: Record<PetSpecies, string> = {
  fox: '<path d="M28 53 24 18 48 36Q64 26 80 36L104 18 100 53Q109 77 87 98L64 111 41 98Q19 77 28 53" fill="#de8b4b" stroke="#70462f" stroke-width="3"/><path d="m30 30 14 13-12 11zm68 0-14 13 12 11" fill="#f4bd9e"/><path d="M27 65q20-8 37 18 17-26 37-18-3 28-37 41Q30 93 27 65" fill="#fff0ce"/><path d="m55 87 9-4 9 4-9 9z" fill="#45372f"/><circle cx="46" cy="64" r="5" fill="#342e2b"/><circle cx="82" cy="64" r="5" fill="#342e2b"/>',
  owl: '<path d="M28 52 25 25 48 37q16-5 32 0l23-12-3 27q13 43-12 55-24 11-48 0Q15 95 28 52" fill="#a397cb" stroke="#514a78" stroke-width="3"/><ellipse cx="46" cy="66" rx="23" ry="26" fill="#f1e9da"/><ellipse cx="82" cy="66" rx="23" ry="26" fill="#f1e9da"/><circle cx="46" cy="65" r="10" fill="#e8be61"/><circle cx="82" cy="65" r="10" fill="#e8be61"/><circle cx="46" cy="65" r="5" fill="#303246"/><circle cx="82" cy="65" r="5" fill="#303246"/><path d="m57 80 7 13 7-13" fill="#df9951"/><path d="m47 103 8 5m18 0 8-5" stroke="#df9951" stroke-width="5" stroke-linecap="round"/>',
  turtle: '<ellipse cx="32" cy="86" rx="15" ry="10" fill="#a3c17a"/><ellipse cx="96" cy="86" rx="15" ry="10" fill="#a3c17a"/><ellipse cx="64" cy="78" rx="39" ry="31" fill="#5d925f" stroke="#385d44" stroke-width="3"/><path d="m49 60 30 0 13 19-18 18H51L36 79zM49 60 40 51m39 9 9-9M74 97l5 10m-28-10-5 10" fill="none" stroke="#b9cf82" stroke-width="4"/><ellipse cx="64" cy="45" rx="23" ry="24" fill="#b5d48b" stroke="#507b50" stroke-width="3"/><circle cx="55" cy="42" r="4" fill="#2e4637"/><circle cx="73" cy="42" r="4" fill="#2e4637"/><path d="M57 54q7 6 14 0" fill="none" stroke="#507b50" stroke-width="3" stroke-linecap="round"/>',
};
export function petPortrait(species: PetSpecies, egg = false) {
  const info = PET_SPECIES[species];
  const art = egg
    ? `<path d="M64 16C45 16 25 60 25 83c0 25 18 35 39 35s39-10 39-35c0-23-20-67-39-67" fill="#f4ead0" stroke="${info.color}" stroke-width="4"/><ellipse cx="48" cy="63" rx="9" ry="12" fill="${info.color}" opacity=".8"/><ellipse cx="82" cy="86" rx="10" ry="13" fill="${info.color}" opacity=".8"/><circle cx="51" cy="101" r="6" fill="${info.color}"/><g transform="translate(76 17) scale(.3)">${faces[species]}</g>`
    : faces[species];
  return `<svg class="pet-portrait" viewBox="0 0 128 128" role="img" aria-label="${info.name}${egg ? " egg" : ""}"><circle cx="64" cy="64" r="61" fill="${info.color}" opacity=".12"/>${art}</svg>`;
}
export function petAbilityIcon(species: PetSpecies) {
  const shape = species === "fox" ? '<path d="m14 2-9 11h6l-1 9 9-12h-6z"/>'
    : species === "owl" ? '<path d="M2 12q10-15 20 0-10 15-20 0z"/><circle cx="12" cy="12" r="3"/>'
      : '<path d="m12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6z"/><path d="m8 12 3 3 5-6"/>';
  return `<svg class="pet-ability-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">${shape}</svg>`;
}
