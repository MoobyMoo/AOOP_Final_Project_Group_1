// A station plate's header: the title and an optional small line under it (every vault panel uses it).
export const head = (title: string, sub = "") =>
  `<header><h2>${title}</h2>${sub ? `<small>${sub}</small>` : ""}</header>`;
