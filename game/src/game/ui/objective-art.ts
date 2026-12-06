const shapes: Record<string, string> = {
  fetch: '<path d="m3 7 9-4 9 4v12l-9 3-9-3zM3 7l9 4 9-4M12 11v11"/>',
  extract: '<path d="M13 3H4v18h9M10 12h12m-5-5 5 5-5 5"/>',
  ko: '<path d="m4 3 17 17M3 6l3-3M17 21l4-4M20 3 3 20m0-3 4 4M17 3l4 4"/>',
  visit: '<path d="M19 9c0 6-7 13-7 13S5 15 5 9a7 7 0 0 1 14 0z"/><circle cx="12" cy="9" r="2"/>',
  note: '<path d="M5 2h10l4 4v16H5zM14 2v5h5M8 11h8M8 15h8M8 19h5"/>',
  build: '<path d="m3 11 9-8 9 8M5 10v11h14V10M10 21v-7h4v7"/>',
  act: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  reward: '<path d="M3 8h18v5H3zM5 13v9h14v-9M12 8v14M12 8S3 8 6 3c3-3 6 5 6 5s9 0 6-5c-3-3-6 5-6 5"/>',
};
export const objectiveIcon = (kind: string) => `<svg class="objective-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${shapes[kind] ?? shapes.act}</svg>`;
