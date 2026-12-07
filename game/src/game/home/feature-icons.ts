const paths: Record<string, string> = {
  prepare: '<rect x="5" y="7" width="14" height="15" rx="4"/><path d="M9 7V5a3 3 0 0 1 6 0v2M8 14h8v5H8M5 11H3v7h2m14-7h2v7h-2"/>',
  story: '<path d="M12 22V9m-5 13h10M7 6a7 7 0 0 0 0 10m10-10a7 7 0 0 1 0 10M4 3a11 11 0 0 0 0 16M20 3a11 11 0 0 1 0 16"/><circle cx="12" cy="6" r="2"/>',
  records: '<path d="M7 3h10v6a5 5 0 0 1-10 0ZM7 5H3v3a4 4 0 0 0 5 4m9-7h4v3a4 4 0 0 1-5 4M12 14v5m-5 3v-3h10v3"/>',
  character: '<circle cx="12" cy="7" r="4"/><path d="M4 22v-3a8 8 0 0 1 16 0v3"/>',
  training: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 1v5m0 12v5M1 12h5m12 0h5"/>',
  social: '<circle cx="8" cy="8" r="3"/><circle cx="18" cy="9" r="2.5"/><path d="M2 22v-4a6 6 0 0 1 12 0v4m2-8a5 5 0 0 1 6 5v3"/>',
};
export const featureIcon = (id: string) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${paths[id] ?? paths.prepare}</svg>`;
